import {readFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const root=new URL("../public/js/vendor/hannun-map-web/",import.meta.url);
export async function verifyMapVendor(){
  const raw=await readFile(new URL("release.json",root));
  // softm/hannun-map-web 49e80d26a87e127e81c7d4081896148b31d146b6
  if(createHash("sha256").update(raw).digest("hex")!=="f84b8da325660c6c5172eb014a6f92324b01c639469b9c86dbcb1402de787304")throw Error("Shared map release lock mismatch");
  const manifest=JSON.parse(raw);
  if(manifest.version!=="0.4.31")throw Error("Unexpected shared map release");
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
