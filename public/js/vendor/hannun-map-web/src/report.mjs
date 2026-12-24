// Offline, browser-native Korean PDF. Pages are rasterized with the local font;
// no CDN, server upload, or third-party report service.
const enc=new TextEncoder()
const stringValue=v=>v==null||String(v).trim()===''?'정보 없음':String(v)
function safeFilename(title){return String(title).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,80)+'_'+new Date().toISOString().slice(0,10)+'.pdf'}

// Basic PDF 1.4 image pages; byte offsets are calculated on the actual binary chunks.
function imagePdf(images,width,height){
  const parts=[],offsets=[0];let size=0
  const append=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);size+=b.byteLength}
  const obj=(id,body)=>{offsets[id]=size;append(id+' 0 obj\n');body();append('\nendobj\n')}
  append('%PDF-1.4\n')
  obj(1,()=>append('<< /Type /Catalog /Pages 2 0 R >>'))
  obj(2,()=>append('<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>'))
  for(const [i,jpeg] of images.entries()){
    const page=3+i*3,image=page+1,stream=page+2
    obj(page,()=>append('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 '+image+' 0 R >> >> /Contents '+stream+' 0 R >>'))
    obj(image,()=>{append('<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.byteLength+' >>\nstream\n');append(jpeg);append('\nendstream')})
    const drawing='q 595.28 0 0 841.89 0 0 cm /Im0 Do Q\n'
    obj(stream,()=>append('<< /Length '+enc.encode(drawing).length+' >>\nstream\n'+drawing+'endstream'))
  }
  const xref=size;append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n')
  for(let i=1;i<offsets.length;i++)append(String(offsets[i]).padStart(10,'0')+' 00000 n \n')
  append('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
  return new Blob(parts,{type:'application/pdf'})
}

export async function createMapReportPdf(doc,{title,items,fields,note='',comparison=false,briefing}){
  if(!items.length)throw Error('보고서에 포함할 항목이 없습니다.')
  // Snapshot once so later comparison edits never change an in-progress report.
  const all=[['항목',...items.map(item=>String(item.name))],...fields.map(f=>[f.label,...items.map(item=>stringValue(f.value(item)))])]
  const groups=sections(briefing).map(s=>[String(s.title),...s.lines.map(l=>'• '+l)])
  const differs=row=>comparison&&new Set(row.slice(1)).size>1
  const diffCount=all.slice(1).filter(differs).length
  const batch=comparison?3:items.length
  await Promise.all([doc.fonts?.load('600 24px "Hannun Pretendard"','비교 보고서'),doc.fonts?.load('400 24px "Hannun Pretendard"','비교 보고서')])
  const W=1240,H=1754,M=68,usable=W-2*M,limit=H-100,lh=32
  let grid,widths,offset=0
  const pages=[];let canvas,ctx,y,pageNo=0,headerLines
  const font=(bold=false,size=24)=>(bold?'600 ':'400 ')+size+'px "Hannun Pretendard", "Noto Sans CJK KR", sans-serif'
  function wrap(text,width){const out=[];for(const paragraph of String(text).split(/\r?\n/)){let line='';for(const ch of paragraph){if(line&&ctx.measureText(line+ch).width>width){out.push(line);line=ch}else line+=ch}out.push(line)}return out}
  function drawRow(lines,header=false,diff=false){
    const h=Math.max(1,...lines.map(v=>v.length))*lh+20;let x=M
    for(let i=0;i<lines.length;i++){ctx.fillStyle=header?'#11584f':i===0?(diff?'#cfece4':'#edf5f1'):diff?'#f2faf7':'#fff';ctx.fillRect(x,y,widths[i],h);ctx.strokeStyle='#c9d8d0';ctx.strokeRect(x,y,widths[i],h);ctx.fillStyle=header?'#fff':'#18392d';ctx.font=font(header||i===0);for(const [j,line] of lines[i].entries())ctx.fillText(line,x+10,y+30+j*lh);x+=widths[i]}y+=h
  }
  function start(appendix=false){
    canvas=doc.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#17543e';ctx.font=font(true,38)
    ctx.fillRect(M,34,74,7)
    let top=91;for(const line of wrap(title,usable)){ctx.fillText(line,M,top);top+=46}
    ctx.font=font(false,21);ctx.fillStyle='#4a6458';ctx.fillText((comparison?(appendix?'비교 브리핑':(offset+1)+'–'+(offset+grid[0].length-1)+' / '+items.length+'곳 비교')+'   ·   다른 항목 '+diffCount+'개   ·   ':'')+'작성일: '+new Date().toLocaleDateString('ko-KR'),M,top+3);y=top+37
    pageNo++
    if(appendix)return
    ctx.font=font(true);headerLines=grid[0].map((v,i)=>wrap(v,widths[i]-20));drawRow(headerLines,true)
  }
  async function finish(){
    ctx.font=font(false,20);ctx.fillStyle='#4a6458';ctx.fillText(String(pageNo)+' 페이지',M,H-45)
    const jpeg=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PDF 이미지 생성 실패')),'image/jpeg',.88))
    pages.push(new Uint8Array(await jpeg.arrayBuffer()));canvas.width=canvas.height=1
  }
  for(;offset<items.length;offset+=batch){
    grid=all.map(row=>[row[0],...row.slice(offset+1,offset+1+batch)])
    const count=grid[0].length-1,first=count===1?260:200
    widths=[first,...Array(count).fill(Math.floor((usable-first)/count))]
    if(comparison)grid[0]=grid[0].map((name,i)=>i?(offset+i)+'. '+name:name)
    start()
    for(const [index,row] of grid.slice(1).entries()){
      ctx.font=font();const lines=row.map((v,i)=>wrap(v,widths[i]-20));let pos=0,total=Math.max(...lines.map(v=>v.length))
      while(pos<total){
        let count=Math.floor((limit-y-20)/lh)
        if(count<1){await finish();start();count=Math.floor((limit-y-20)/lh)}
        if(count<1)throw Error('보고서 제목이 너무 깁니다.')
        const take=Math.min(count,total-pos);drawRow(lines.map(v=>v.slice(pos,pos+take)),false,differs(all[index+1]));pos+=take
        if(pos<total){await finish();start()}
      }
    }
    if(offset+batch<items.length)await finish()
  }
  if(groups.length){await finish();start(true)}
  async function paragraph(text,heading=false){
    const face=font(heading,heading?25:22)
    ctx.font=face
    for(const line of wrap(text,usable-32)){
      if(y+(heading?96:44)>limit){await finish();start(true)}
      if(heading){ctx.fillStyle='#e4f4ee';ctx.fillRect(M,y,usable,44)}
      ctx.font=face;ctx.fillStyle=heading?'#07584b':'#304e46'
      ctx.fillText(line,M+12,y+30);y+=heading?48:lh
    }
  }
  for(const [heading,...lines] of groups){
    y+=14
    await paragraph(heading,true)
    for(const line of lines)await paragraph(line)
  }
  if(note){y+=16;await paragraph(note)}
  await finish()
  return new File([imagePdf(pages,W,H)],safeFilename(title),{type:'application/pdf'})
}

function downloadFile(doc,file){
  const url=doc.defaultView.URL.createObjectURL(file),a=doc.createElement('a');a.href=url;a.download=file.name;doc.body.append(a);a.click();a.remove();doc.defaultView.setTimeout(()=>doc.defaultView.URL.revokeObjectURL(url),60000)
}
async function base64File(file){const bytes=new Uint8Array(await file.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}

export function openMapReport(doc,{title,items,fields,note='',comparison=false,briefing}){
  if(!items.length)return null
  // User-facing report always uses the captured item values.
  const snapshots=items.map(item=>({name:item.name,values:fields.map(f=>stringValue(f.value(item)))}))
  const briefText=sections(briefing).map(s=>[s.title,...s.lines.map(l=>'• '+l)].join('\n')).join('\n')
  const report={title,comparison,items:snapshots,fields:fields.map((f,i)=>({label:f.label,value:r=>r.values[i]})),note,briefing:{sections:sections(briefing).map(s=>({title:s.title,lines:[...s.lines]}))}}
  doc.querySelector('.hn-report')?.remove()
  const dialog=doc.createElement('dialog');dialog.className='hn-report';dialog.dataset.comparison=String(comparison)
  const el=(tag,text)=>{const e=doc.createElement(tag);if(text!=null)e.textContent=String(text);return e}
  const header=el('header'),heading=el('h2',title),download=el('button','PDF 다운로드'),share=el('button','카카오톡 등 공유'),close=el('button','닫기')
  const win=doc.defaultView,nav=win.navigator,host=win.HannunReportHost
  const nativeMessage=win.HannunReportNative
  const messageBridge=typeof nativeMessage?.postMessage==='function'
  const native=messageBridge||typeof host?.saveAndSharePdf==='function'
  if(native)download.textContent='PDF 다운로드 · 카카오톡 공유'
  share.hidden=true;share.disabled=true
  const status=el('p','');status.setAttribute('role','status')
  let file=null
  dialog.setAttribute('aria-label',title);download.type=share.type=close.type='button';close.onclick=()=>dialog.close()
  download.onclick=async()=>{
    if(download.disabled)return
    download.disabled=true;status.textContent='PDF 생성 중…'
    try{
      file??=await createMapReportPdf(doc,report)
      if(!dialog.open)return
      if(messageBridge){nativeMessage.onmessage=event=>{try{const result=JSON.parse(event.data);if(result.type==='reportResult')status.textContent=result.message}catch{}};nativeMessage.postMessage(JSON.stringify({type:'saveAndSharePdf',name:file.name,base64:await base64File(file)}));status.textContent='앱 저장 위치를 선택해 주세요.'}
      else if(native){const result=host.saveAndSharePdf(file.name,await base64File(file));if(result===false||result==='false')throw Error('앱의 PDF 저장 요청 실패');status.textContent='앱에 PDF 저장 및 공유를 요청했습니다.'}
      else{downloadFile(doc,file);status.textContent='PDF 다운로드를 요청했습니다.';if(nav.canShare?.({files:[file]})){share.hidden=false;share.disabled=false}else status.textContent+=' 다운로드한 파일을 카카오톡에서 첨부할 수 있습니다.'}
    }catch(e){status.textContent='PDF 처리 실패: '+e.message}
    finally{download.disabled=false}
  }
  share.onclick=()=>{if(!file||!nav.canShare?.({files:[file]}))return;nav.share({files:[file],title}).catch(e=>{if(e.name!=='AbortError')status.textContent='공유할 수 없습니다. 다운로드한 PDF를 첨부해 주세요.'})}
  header.append(heading,download,share,close);dialog.append(header,status,el('p','작성일: '+new Date().toLocaleDateString('ko-KR')))
  const different=fields.map((f,i)=>new Set(snapshots.map(r=>r.values[i])).size>1)
  if(comparison)dialog.append(el('strong',items.length+'곳 비교 · 다른 항목 '+different.filter(Boolean).length+'개 · 전체 항목 수록'))
  if(briefText){const box=renderBriefing(doc,briefing);box.open=true;dialog.append(box)}
  const scroll=el('div');scroll.className='hn-report-scroll';const table=el('table'),head=el('thead'),tr=el('tr')
  tr.append(el('th','항목'));for(const [i,item] of snapshots.entries())tr.append(el('th',comparison?(i+1)+'. '+item.name:item.name));head.append(tr);table.append(head)
  const body=el('tbody')
  for(const [i,field] of fields.entries()){const row=el('tr');if(comparison)row.dataset.diff=String(different[i]);row.append(el('th',field.label));for(const item of snapshots)row.append(el('td',item.values[i]));body.append(row)}
  table.append(body);scroll.append(table);dialog.append(scroll);if(note)dialog.append(el('p',note))
  doc.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();return dialog
}

// Plain text snapshot shared by saved lists, comparison and PDF.
function sections(briefing){
  return (briefing?.sections??[]).filter(s=>s.lines?.length)
}
export function renderBriefing(doc,briefing){
  const box=doc.createElement('details'),summary=doc.createElement('summary')
  box.className='hn-briefing'
  summary.textContent=briefing.title||'비교 브리핑'
  if(briefing.subtitle){
    const subtitle=doc.createElement('small')
    subtitle.textContent=briefing.subtitle
    summary.append(subtitle)
  }
  box.append(summary)
  for(const group of sections(briefing)){
    const heading=doc.createElement('strong'),list=doc.createElement('ul')
    heading.textContent=group.title
    for(const line of group.lines){
      const item=doc.createElement('li')
      item.textContent=line
      list.append(item)
    }
    const section=doc.createElement('section')
    section.append(heading,list)
    box.append(section)
  }
  return box
}
