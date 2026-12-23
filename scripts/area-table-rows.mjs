// Text-layout parsing of official supply tables. Never infer values from contract or parking area.
const compact=s=>String(s||"").replace(/\s/g,"");
const rounded=v=>+v.toFixed(4);
export const modelKey=v=>compact(v).toUpperCase().replace(/^(\d+)\.(\d{4})/,(_,a,b)=>Number(a)+"."+b);
const pos=(p,line)=>({...p.page?{page:p.page}:{section:p.section},line:line.trim()});
const isDecimal=t=>/^\d{1,3}\.\d{2,4}$/.test(t);
const exact=(a,b)=>Math.abs(a-b)<0.00015;
const near=(a,b)=>Math.abs(a-b)<0.00501;
const sumValid=(a,b,c)=>a>0&&b>0&&c>a&&Math.abs(a+b-c)<0.00015;
const cleaned=line=>line.replace(/[\uE000-\uF8FF㎡²]/g," ").trim().split(/\s+/);
// The header must state exclusive, common and subtotal (or supply); the other common/contract columns anchor the table.
function contextHeader(lines,i,kind){
 const h=compact(lines.slice(Math.max(0,i-7),i+1).join(" "));
 const area=((/전용면적|주거전용/.test(h)&&/공용면적|주거공용/.test(h))||/주거주거/.test(h)&&/전용공용/.test(h))&&/소계|공급면적/.test(h);
 return area&&/계약|기타공용|주차장|대지지분/.test(h)&& (kind==="apt"?/주택형|전용면적기준|모델/.test(h):/타입|호실|주택형/.test(h));
}
export function tableRows(doc,kind="apt"){
 const rows=[];
 for(const p of doc.pages||[]){
  const lines=p.text.split(/\r?\n/);let end=-1;
  for(let i=0;i<lines.length;i++){
   const line=lines[i];if(contextHeader(lines,i,kind))end=i+64;
   if(i>end)continue;
   if(/^\s*[※■❚•]/.test(line)){end=-1;continue;}
   const t=cleaned(line);
   if(kind==="apt"){
    for(let j=0;j<t.length;j++){
     if(!/^\d{1,3}\.\d{4}[A-Z0-9]*$/.test(t[j]))continue;
     // Explicit multi-subtype group: accept only contiguous labelled rows around the merged
     // housing code, with a verified residential subtotal and contract sum on every row.
     if(/^\d{1,3}\.\d{4}[A-Z]$/.test(t[j])){
      const nominal=Math.floor(parseFloat(t[j]))+t[j].slice(-1);
      const label=new RegExp("^"+nominal+"[0-9]*$"), group=[];
      let invalid=false;
      const read=(a,raw)=>{if(!label.test(a[0]))return false;
        if(!a.slice(1,6).every(isDecimal)||a.length<6){invalid=true;return false;}
        const [ex,co,su,other,contract]=a.slice(1,6).map(Number);
        if(Math.floor(ex)!==Math.floor(parseFloat(t[j]))||!sumValid(ex,co,su)||!exact(su+other,contract)){invalid=true;return false;}
        group.push({...pos(p,line+" | "+raw),housingType:t[j],subtype:a[0],variantGroup:(p.page??p.section)+":"+i,exclusiveArea:ex,commonArea:co,supplyArea:su});return true;
      };
      if(label.test(t[j+1]||""))read(t.slice(j+1),line);
      else if(!/^\d+$/.test(t[j+1]||""))invalid=true;
      for(const step of [-1,1])for(let z=i+step;z>=0&&z<lines.length&&Math.abs(z-i)<=6;z+=step){
        const a=cleaned(lines[z]);if(!read(a,lines[z]))break;
        if(Math.abs(z-i)===6)invalid=true;
      }
      if(!invalid&&group.length>1&&new Set(group.map(r=>r.subtype)).size===group.length&&group.some(r=>exact(r.exclusiveArea,parseFloat(t[j]))))rows.push(...group);
     }
     // Merged table cell: an explicit type code is on the middle line of subtype rows.
     // Only adjacent labelled subtypes with the exact private area and a valid contract sum qualify.
     if(/^\d{1,3}\.\d{4}[A-Z]$/.test(t[j])&&/^\d+$/.test(t[j+1]||"")){
      const nominal=Math.floor(parseFloat(t[j]))+t[j].slice(-1);
      const candidates=[];let ambiguous=false;
      for(const step of [-1,1]){
       for(let z=i+step;z>=0&&z<lines.length&&Math.abs(z-i)<=5;z+=step){
        const a=cleaned(lines[z]);
        if(a.some(v=>/^\d{1,3}\.\d{4}[A-Z]$/.test(v)))break;
        if(!new RegExp("^"+nominal+"[0-9]*$").test(a[0]))break;
        if(a.length<6||!a.slice(1,6).every(isDecimal)){ambiguous=true;break;}
        const [ex,co,su,other,contract]=a.slice(1,6).map(Number);
        if(!exact(parseFloat(t[j]),ex)||!sumValid(ex,co,su)||!exact(su+other,contract)){ambiguous=true;break;}
        candidates.push({...pos(p,line+" | "+lines[z]),housingType:t[j],exclusiveArea:ex,commonArea:co,supplyArea:su});
       }
      }
      if(!ambiguous)rows.push(...candidates);
     }
     // The type code must be followed by no more than three nominal/type/count tokens.
     for(let k=j+1;k<=Math.min(j+4,t.length-3);k++){
      if(t.slice(j+1,k).some(x=>!/^\d{1,3}[A-Z0-9-]*$/i.test(x)))break;
      if(!t.slice(k,k+3).every(isDecimal))continue;
      const [exclusiveArea,commonArea,supplyArea]=t.slice(k,k+3).map(Number);
      if(exact(parseFloat(t[j]),exclusiveArea)&&sumValid(exclusiveArea,commonArea,supplyArea)){
       const row={...pos(p,line),housingType:t[j],exclusiveArea,commonArea,supplyArea};
       rows.push(row);
       // Some official tables split the exact numeric code and nominal letter into
       // separate columns (e.g. 59.9668 | 59B). Require both the exact exclusive
       // area and the explicit nominal label, with the contract arithmetic anchored.
       const alias=t[j+1]?.match(/^(\d{1,3})([A-Z][0-9]*)$/);
       if(k===j+2&&/^\d{1,3}\.\d{4}$/.test(t[j])&&alias&&Number(alias[1])===Math.floor(exclusiveArea)&&t.slice(k+3,k+5).every(isDecimal)&&t.length>k+4&&exact(supplyArea+Number(t[k+3]),Number(t[k+4])))rows.push({...row,housingType:t[j]+alias[2],nominalLabel:t[j+1]});
      }
     }
    }
   }else{
    // Office model may contain spaces (A 1, PH F). Require exact labelled type+exclusive, subtotal and contract.
    for(let k=1;k<t.length-4;k++){
     if(!t.slice(k,k+3).every(isDecimal))continue;
     const [exclusiveArea,commonArea,supplyArea]=t.slice(k,k+3).map(Number);
     if(!sumValid(exclusiveArea,commonArea,supplyArea))continue;
     // Contract is subtotal plus one or two explicitly separate common/parking columns.
     for(let c=k+4;c<=Math.min(k+5,t.length-1);c++){
      if(!t.slice(k+3,c+1).every(isDecimal))continue;
      const contractArea=Number(t[c]);
      if(!exact(supplyArea+t.slice(k+3,c).reduce((s,x)=>s+Number(x),0),contractArea))continue;
      // Some official office tables put unit count/line/building in merged cells or on the next row.
      // Match model labels only in the prefix before the area columns, never the area/count values themselves.
      for(let start=0;start<k;start++){
       if(/^\d{10}$/.test(t[start]))continue;
       for(let z=1;z<=3&&start+z<=k;z++){
        const type=t.slice(start,start+z).join(" ");
        if(!/^[A-Z0-9][A-Z0-9 -]*$/i.test(type))continue;
        rows.push({...pos(p,line),housingType:type,exclusiveArea,commonArea,supplyArea,contractArea});
       }
      }
     }
    }
   }
  }
 }
 return rows;
}
export function uniqueRow(rows,m,{office=false,lh=false}={}){
 const matches=rows.filter(r=>(lh||modelKey(r.housingType)===modelKey(m.housingType))&&(lh?near(r.exclusiveArea,m.exclusiveArea):exact(r.exclusiveArea,m.exclusiveArea)));
 const distinct=[...new Map(matches.map(r=>[[r.exclusiveArea,r.commonArea,r.supplyArea,r.contractArea].join("|"),r])).values()];
 return distinct.length===1?distinct[0]:null;
}
// LH nominal type codes differ from the actual private area. Use exact labelled private/common
// columns, require a verified contract sum, and later match each API model by its actual area.
export function lhTableRows(doc){
 const rows=[];
 for(const p of doc.pages||[]){
  const lines=p.text.split(/\r?\n/);let end=-1;
  for(let i=0;i<lines.length;i++){
   const h=lines.slice(Math.max(0,i-7),i+1).join(" ");
   if(/주거\s+주거/.test(h)&&/전용\s+공용\s+공용\s+주차장/.test(h)&&/주택형|주택\s*형|타입|평형/.test(h))end=i+36;
   if(i>end)continue;
   const line=lines[i];if(/^\s*[※■❚•]/.test(line)){end=-1;continue;}
   const t=cleaned(line);
   for(let k=1;k<t.length-4;k++){
    // First decimal group immediately follows a floorplan code, optionally the nominal code.
    const label=t[k-1]==="확장"?t[k-2]:t[k-1];
    if(!/^\d{2,3}[A-Z][A-Z0-9-]*$/i.test(label)||!t.slice(k,k+4).every(isDecimal))continue;
    const [ex,co]=t.slice(k,k+2).map(Number);
    const a=t.slice(k,k+4).map(Number);
    if(ex<=0||co<=0||co>=ex)continue;
    const explicitSubtotal=isDecimal(t[k+4])&&exact(ex+co,a[2])&&isDecimal(t[k+5])&&exact(a[2]+a[3]+Number(t[k+4]),Number(t[k+5]));
    const noSubtotal=isDecimal(t[k+4])&&exact(a.reduce((s,n)=>s+n,0),Number(t[k+4]));
    if(!explicitSubtotal&&!noSubtotal)continue;
    rows.push({...pos(p,line),housingType:label,exclusiveArea:ex,commonArea:co,supplyArea:rounded(ex+co)});
   }
  }
 }
 return rows;
}
// LH office notice explicitly lists private/common/other/parking and contract total.
export function lhOfficeTableRows(doc){
 const rows=[];
 for(const p of doc.pages||[]){
  const lines=p.text.split(/\r?\n/);let end=-1;
  for(let i=0;i<lines.length;i++){
   const h=compact(lines.slice(Math.max(0,i-4),i+1).join(" "));
   if(/전용면적.*공용면적.*기타공용면적.*주차장면적/.test(h)&&/계약면적|계/.test(h)&&/주택형|타입/.test(h))end=i+18;
   if(i>end)continue;
   const line=lines[i];if(/^\s*[※■❚•]/.test(line)){end=-1;continue;}
   const t=cleaned(line);
   for(let j=0;j<t.length-7;j++){
    if(!/^\d{1,3}\.\d{4}[A-Z0-9]*$/.test(t[j])||!/^\d{2,3}[A-Z][A-Z0-9-]*$/i.test(t[j+1])||!/^\d+$/.test(t[j+2])||!t.slice(j+3,j+8).every(isDecimal))continue;
    const [exclusiveArea,commonArea,other,parking,contractArea]=t.slice(j+3,j+8).map(Number);
    if(exact(parseFloat(t[j]),exclusiveArea)&&commonArea>0&&exact(exclusiveArea+commonArea+other+parking,contractArea))rows.push({...pos(p,line),housingType:t[j],exclusiveArea,commonArea,supplyArea:rounded(exclusiveArea+commonArea),contractArea});
   }
  }
 }
 return rows;
}
