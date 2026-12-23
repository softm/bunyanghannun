// Draw only the public comparison table, without screenshots, map tiles or personal data.
export function wrapCanvasText(ctx,text,width){
 const result=[];
 for(const paragraph of String(text).split("\n")){
  let line="";
  for(const char of paragraph){
   if(line&&ctx.measureText(line+char).width>width){result.push(line.trim());line="";}
   line+=char;
  }
  result.push(line.trim());
 }
 return result;
}
export function comparisonImage(rows,{title="분양한눈 관심 단지 비교표",area="",date="",note=""}={}){
 if(!rows.length||rows[0].length<2||rows[0].length>5||rows.some(r=>r.length!==rows[0].length))throw Error("invalid comparison table");
 const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
 if(!ctx)throw Error("canvas unavailable");
 const cols=rows[0].length,widths=[185,...Array(cols-1).fill(280)],pad=22,width=widths.reduce((a,b)=>a+b,0)+pad*2,font='18px "SUIT Variable", sans-serif',lineHeight=27;
 ctx.font=font;
 const caption=[area?"전용 "+area+"㎡급":"전체 주택형","공식 공고 비교 · "+date].join("  |  ");
 const layouts=rows.map(r=>r.map((v,i)=>wrapCanvasText(ctx,v,widths[i]-24)));
 const heights=layouts.map(r=>Math.max(...r.map(l=>l.length))*lineHeight+24);
 const notes=wrapCanvasText(ctx,note,width-pad*2),height=110+heights.reduce((a,b)=>a+b,0)+notes.length*lineHeight+pad*2;
 if(height>8192)throw Error("comparison image too large");
 canvas.width=width;canvas.height=height;
 ctx.fillStyle="#ffffff";ctx.fillRect(0,0,width,height);ctx.fillStyle="#173f6b";ctx.font='bold 28px "SUIT Variable", sans-serif';ctx.fillText(title,pad,40);
 ctx.font=font;ctx.fillStyle="#475569";ctx.fillText(caption,pad,76);
 let y=100;
 layouts.forEach((row,i)=>{
  let x=pad;
  row.forEach((lines,j)=>{
   ctx.fillStyle=i===0?"#e5eef6":j===0?"#f1f5f9":"#ffffff";ctx.fillRect(x,y,widths[j],heights[i]);
   ctx.strokeStyle="#ccd6df";ctx.strokeRect(x,y,widths[j],heights[i]);
   ctx.fillStyle="#172b42";ctx.font=font;
   lines.forEach((line,k)=>ctx.fillText(line,x+12,y+25+k*lineHeight));
   x+=widths[j];
  });y+=heights[i];
 });
 ctx.fillStyle="#475569";ctx.font=font;notes.forEach((line,i)=>ctx.fillText(line,pad,y+28+i*lineHeight));
 const encoded=canvas.toDataURL("image/png").split(",")[1];
 return new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:"image/png"});
}
