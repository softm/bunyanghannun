// Conservative document analysis. Keep listed prices separate from average and ApplyHome maximum prices.
const money = s => Number(s.replaceAll(",",""));
const compact = s=>s.replace(/\s+/g,"");
const values = s=>[...s.matchAll(/(?<![\d,.])\d{1,3}(?:,\d{3})+(?![\d,.])/g)].map(m=>({value:money(m[0]),index:m.index,end:m.index+m[0].length}));
const decimals = s=>[...s.matchAll(/(?<![\d,.])\d{1,3}\.\d{1,4}(?![\d,.])/g)].map(m=>Number(m[0]));
const locator=(p,i)=>p.page?{page:p.page,line:i+1}:{section:p.section,line:i+1};
const validPrice = won => Number.isSafeInteger(won)&&won>=10000000&&won<=10000000000;
const near = (a,b)=>Math.abs(a-b)<0.015;
export function parseAttachment(doc,notice) {
  const listed=[], land=[], months=[], floorAreas=[], supply=[], shUnits=new Map(), shExpected=new Set(); let continuation=null;
  for(const p of doc.pages) {
    const lines=p.text.split(/\r?\n/);
    let areaTable=-100, table=null, modelArea=null, lastData=-100, shColumns=null, shRentColumn=false, shUnitTable=false;
    for(let i=0;i<lines.length;i++){
      const line=lines[i], c=compact(line), context=compact(lines.slice(Math.max(0,i-6),i+9).join(" "));
      const loc=locator(p,i);
      const date=c.match(/입주예정(?:시기|일|월)?(?:은|는|:)?(?:약)?[‘’'\x22]?(20\d{2}|\d{2})년(\d{1,2})월/);
      if(date){
        const year=date[1].length===2?2000+Number(date[1]):Number(date[1]), month=Number(date[2]);
        const val=year+"-"+String(month).padStart(2,"0");
        if(year>=2020&&year<=2100&&month>=1&&month<=12&&val>=(notice.publishedAt||"").slice(0,7))months.push({value:val,...loc});
      }
      // SH explicitly labelled one-line amount, only unambiguous won or 만원 boundaries.
      if(notice.source==="sh" && /토지임대부/.test(notice.title)){
        const total=c.match(/공급대상[:：]?토지임대부분양주택(\d{1,3}(?:,\d{3})*|\d+)세대/);
        if(total)shExpected.add(money(total[1]));
        // Actual corrected SH notice: monthly rent table is separate from building price.
        // Exclude deposit-conversion examples by requiring the original exact column label.
        if(/전용면적\([^)]*\).*토지임대료\(원\/월\).*비고/.test(c))shRentColumn=true;
        else if(shRentColumn){
          const row=line.trim().match(/^(\d{2,3})\s+(\d{1,3}(?:,\d{3})+)\s+전용\s*\d{2,3}.*전체\s*주택형.*동일\s*적용/);
          if(row){const won=money(row[2]);if(won>0&&won<=10000000)land.push({won,exclusiveArea:Number(row[1]),...loc});}
          else if(c&&!/^[-─]+$/.test(c))shRentColumn=false;
        }
        if(/주택가격\(천원\)/.test(c)&&/주택형/.test(context)&&/평면유형/.test(context)&&/계약금/.test(context)&&/잔금/.test(context))shUnitTable=true;
        if(/^[※■❚]|^\d+\.(?:발코니|토지임대료|분양금)/.test(c))shUnitTable=false;
        if(shUnitTable){
          const row=line.trim().match(/^(\d{3})\s+(\d{2,4})\s+(0\d{2}\.\d{4}[A-Z])\s+\d{2,3}[A-Z][A-Z0-9]*\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)$/);
          if(row){const won=money(row[4])*1000;
            if(validPrice(won)&&Math.abs(money(row[4])-money(row[5])-money(row[6]))<=1){
              const key=row[1]+":"+row[2], item={won,exclusiveArea:Number(row[3].slice(0,3)),...loc};
              if(!shUnits.has(key))shUnits.set(key,item);else if(shUnits.get(key)?.won!==won)shUnits.set(key,null);
            }
          }
        }
        const cols=line.trim().split(/\s{2,}/).map(compact);
        const building=cols.findIndex(v=>/^건물분양(?:가격|가)\((?:원|만원)\)$/.test(v));
        const rent=cols.findIndex(v=>/^(?:월토지임대료|토지임대료\(월\))\((?:원|만원)\)$/.test(v));
        if(building>=0&&rent>=0&&cols.length>=3&&cols.length<=8){
          shColumns={count:cols.length,building,rent,buildingScale:cols[building].includes("만원")?10000:1,rentScale:cols[rent].includes("만원")?10000:1};
        }else if(shColumns){
          if(/^[※■❚]/.test(c)||cols.length!==shColumns.count)shColumns=null;
          else if(/^\d{1,3}(?:\.\d+)?[A-Z]?$/.test(cols[0])&&[cols[shColumns.building],cols[shColumns.rent]].every(v=>/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v))){
            const b=money(cols[shColumns.building])*shColumns.buildingScale,r=money(cols[shColumns.rent])*shColumns.rentScale;
            if(validPrice(b)&&r>0&&r<=10000000){listed.push({won:b,...loc});land.push({won:r,...loc});}
          }
        }
        const m=c.match(/^(?:[■○※•])?(건물분양가격|건물분양가|월토지임대료|토지임대료\(월\))[:：]?(\d{1,3}(?:,\d{3})+|\d+)(만원|원)(?:\/월|월)?[.。]?$/);
        if(m){const won=money(m[2])*(m[3]==="만원"?10000:1);if(m[1].startsWith("건물")&&validPrice(won))listed.push({won,...loc});else if(m[1].includes("임대료")&&won>0&&won<=10000000)land.push({won,...loc});}
      }
      if(notice.source!=="lh")continue;
      // Explicit residential-exclusive/common columns, never contract/common parking area.
      if(/주거전용\s+주거공용/.test(line)&&/기타공용|지하주차장/.test(line)||/전용\s+공용\s+공용\s+주차장/.test(line)&&/주거\s+주거/.test(lines.slice(Math.max(0,i-5),i).join(" ")))areaTable=i;
      if(i>areaTable&&i-areaTable<35){
        if(/^[※■❚]/.test(c))areaTable=-100;
        const row=line.match(/^\s*(?:\d+\s+)?(\d{2,3}\.\d{2,4})[A-Z0-9]*\s+(?:\d{2,3}[A-Z][A-Z0-9]*\s+)?(?:확장\s+)?(\d{2,3}\.\d{1,4})\s+(\d{1,3}\.\d{1,4})(?=\s)/);
        if(row&&near(Number(row[1]),Number(row[2]))&&Number(row[3])>0&&Number(row[3])<Number(row[2])){
          const exclusiveArea=Number(row[2]),commonArea=Number(row[3]);
          supply.push({value:Number((exclusiveArea+commonArea).toFixed(4)),exclusiveArea,commonArea,basis:"exclusive-plus-residential-common",...loc});
        }
      }
      // General-sale table: explicit price unit, exclusive/common/supply columns, payment components.
      if(/(?:분양|공급)가격\(원\)/.test(c)&&/주거전용|주거공용/.test(context)&&/계약금/.test(context)&&/잔금/.test(context)) table={kind:"resale",scale:1};
      // Floor price table: require housing price and payment columns, explicit currency unit.
      if(/주택가격/.test(c)&&/층별/.test(context)&&/계약금/.test(context)&&/잔금/.test(context)){
        const unit=compact(lines.slice(Math.max(0,i-8),i+3).join(" ")).match(/단위[:：]?(천원|원)/)?.[1];
        if(unit) table={kind:"floor",scale:unit==="천원"?1000:1};
        else if(continuation?.kind==="floor"&&i<12)table=continuation;
      }
      // PDF continuing table begins immediately after page break, with no new section heading.
      if(!table&&i<12&&continuation&&/^[\s\d.A-Z가-힣~∼-]*\d{1,3}(?:,\d{3})+/.test(line))table=continuation;
      if(!table)continue;
      if(/^[※■❚]|^(?:\d+\.|[ⅠⅡⅢⅣⅤ])/.test(c)&&!/^\d+\.\d/.test(c)){
        if(lastData>=0){table=null;continue;}
      }
      if(table.kind==="floor") { const type=line.match(/(?<!\d)(\d{2,3}\.\d{4})[A-Z]{0,3}(?=\s)/); if(type) { modelArea=Number(type[1]); if(modelArea>=10&&modelArea<=300) floorAreas.push({value:modelArea,...loc}); } }
      const nums=values(line);
      if(table.kind==="resale" && nums.length>=3 && nums.length<=4 && validPrice(nums[0].value) && nums.slice(1).reduce((s,n)=>s+n.value,0)===nums[0].value){
        const a=decimals(line.slice(0,nums[0].index));
        if(a.length>=3&&a.length<=7&&a[0]>=10&&a[0]<=300&&near(a[0]+a[1],a[2])){
          listed.push({won:nums[0].value,exclusiveArea:a[0],supplyArea:a[2],...loc});supply.push({value:a[2],exclusiveArea:a[0],commonArea:a[1],basis:"official-subtotal",...loc});lastData=i;
        }
      }
      if(table.kind==="floor"&&/층/.test(line)&&nums.length>=4){
        const won=nums[0].value*table.scale;
        // Daejeon: price=deposit+balance+loan; Iksan: price=deposit+balance+installment (discount excluded).
        if(validPrice(won)&&nums.slice(1,4).reduce((s,n)=>s+n.value,0)===nums[0].value){
          const type=line.match(/(?<!\d)(\d{2,3}\.\d{4})[A-Z]{0,3}(?=\s)/);
          if(type)modelArea=Number(type[1]);
          listed.push({won,...(modelArea?{exclusiveArea:modelArea}:{}),...loc});lastData=i;
        }
      }
    }
    continuation=table&&lastData>=0?table:null;
  }
  if(shExpected.size===1&&shUnits.size===[...shExpected][0]&&[...shUnits.values()].every(Boolean))listed.push(...shUnits.values());
  const range=rows=>rows.length?{min:rows.reduce((a,b)=>a.won<=b.won?a:b),max:rows.reduce((a,b)=>a.won>=b.won?a:b),count:rows.length}:null;
  const uniqueMonths=[...new Map(months.map(m=>[m.value,m])).values()];
  // Do not guess a move-in month for already-completed resale properties.
  return {price:range(listed),landRent:range(land),moveIn:uniqueMonths.length===1&&!/일반매각/.test(notice.title)?uniqueMonths[0]:null,
    months:uniqueMonths,areaEvidence:[...floorAreas,...listed.filter(r=>r.exclusiveArea).map(r=>({value:r.exclusiveArea,...(r.page?{page:r.page}:{section:r.section}),line:r.line}))],areas:[...new Set([...floorAreas.map(r=>r.value),...listed.map(r=>r.exclusiveArea)].filter(Boolean))],supplyEvidence:supply,supplyAreas:[...new Set(supply.map(r=>r.value))]};
}
