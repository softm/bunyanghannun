import {readFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const root=new URL("../public/js/vendor/hannun-map-web/",import.meta.url);
export async function verifyMapVendor(){
  const adapter=await readFile(new URL("../../condition-indicator.mjs",root));
  if(createHash("sha256").update(adapter).digest("hex")!=="3ab6eef866559979dced48dfed4575959f274c1d92014650eaa3709898cecde9")throw Error("Indicator template mismatch");
  const raw=await readFile(new URL("release.json",root));
  // softm/hannun-map-web 88aa4cbcc574e46e8d7279d2b6e7fea8fd1ab5d0
  if(createHash("sha256").update(raw).digest("hex")!=="17bdd463a4460dabd0cb1cae0144ac7527dc4c61238fcf01a1de24b3a7a843c5")throw Error("Shared map release lock mismatch");
  const manifest=JSON.parse(raw);
  if(manifest.version!=="0.4.36")throw Error("Unexpected shared map release");
  async function files(dir,prefix=""){
    const out=[];
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const name=prefix+entry.name;
      if(entry.isDirectory())out.push(...await files(new URL(entry.name+"/",dir),name+"/"));
      else if(entry.isFile())out.push(name);
      else throw Error("Unexpected vendor entry "+name);
    }
    return out;
  }
  const expected=Object.keys(manifest.files).sort();
  const actual=(await files(root)).filter(f=>f!=="release.json").sort();
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("Shared map file list mismatch");
  for(const path of expected){
    const bytes=await readFile(new URL(path,root)), record=manifest.files[path];
    const hash=createHash("sha256").update(bytes).digest("hex");
    const blob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
    if(bytes.length!==record.bytes||hash!==record.sha256||blob!==record.gitBlob)throw Error("Shared map mismatch "+path);
  }
  const exported=Object.keys(await import(new URL("src/index.mjs",root))).sort();
  if(JSON.stringify(exported)!==JSON.stringify([...manifest.publicExports].sort()))throw Error("Shared map exports mismatch");
  return expected.length;
}
