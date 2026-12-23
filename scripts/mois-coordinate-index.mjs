// Isolated resolver contract for an approved MOIS main-entrance DB import.
// Input must already be transformed using the verified source CRS; never guess it.
import { validSite } from "../public/js/quality.js";
export const MOIS_SOURCE="https://www.data.go.kr/data/15050410/fileData.do";
const key=s=>String(s||"").normalize("NFC").trim().replace(/\s+/g," ");
export function createEntranceIndex(rows, metadata) {
  if(!metadata?.datasetVersion || !metadata?.sourceCrs || metadata.outputCrs!=="EPSG:4326" || metadata.sourceUrl!==MOIS_SOURCE)
    throw Error("Verified MOIS dataset version and CRS required");
  const index=new Map();
  for(const row of rows) {
    if(!row.buildingId || !row.roadAddress || !validSite({...row,address:row.roadAddress})) continue;
    for(const candidate of new Set([row.roadAddress,row.jibunAddress].map(key).filter(Boolean))) {
      if(!index.has(candidate)) index.set(candidate,new Map());
      const group=index.get(candidate);
      // Conflicting coordinates for a building ID remain ambiguous.
      group.set(row.buildingId+":"+row.lat+":"+row.lng,row);
    }
  }
  return address=>{
    const query=key(address);
    if(!query || /외\s*\d*\s*필지|일원|블록|\bBL\b|\dBL\b|지구\s*내|예정지|[,·~]/i.test(query))
      return {status:"unresolved-development-or-multiple"};
    const rows=[...(index.get(query)?.values()||[])];
    if(rows.length!==1) return {status:rows.length?"ambiguous":"not-found"};
    const r=rows[0];
    return {status:"matched-entrance",site:{address:r.roadAddress,lat:r.lat,lng:r.lng,buildingId:r.buildingId,
      source:"mois-address",sourceUrl:MOIS_SOURCE,datasetVersion:metadata.datasetVersion,
      sourceCrs:metadata.sourceCrs,coordinateRole:"main-entrance",precision:"entrance"}};
  };
}
