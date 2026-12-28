import {readFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const root=new URL("../public/js/vendor/hannun-map-web/",import.meta.url);
export async function verifyMapVendor(){
  const adapter=await readFile(new URL("../../condition-indicator.mjs",root));
  if(createHash("sha256").update(adapter).digest("hex")!=="3ab6eef866559979dced48dfed4575959f274c1d92014650eaa3709898cecde9")throw Error("Indicator template mismatch");
  const raw=await readFile(new URL("release.json",root));
  // softm/hannun-map-web c1146b9b1ae1c11337e442edce5d9f31010c49f7
  if(createHash("sha256").update(raw).digest("hex")!=="36966fcccd90b299005fdac9ac0b9e8a88f7fdbbe46531af571dc131e6b61c1a")throw Error("Shared map release lock mismatch");
  const manifest=JSON.parse(raw);
  if(manifest.version!=="0.4.56")throw Error("Unexpected shared map release");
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
  // Keep the base release and exports locked. Only this workspace adapter
  // is pinned to softm/hannun-map-web ffa827df86efedba77e642eb6b3edbd8d9aea664.
  const workspaceLock={"bytes": 19271, "sha256": "437b9531dcbe38b20106f24f729b6d23b9ec3e4fb2f128c2ad02407a5dbf8592", "gitBlob": "f5dfb11ee2c60c407242c2dfa63b5fc5c659e165"};
  const expected=Object.keys(manifest.files).sort();
  const actual=(await files(root)).filter(f=>f!=="release.json").sort();
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("Shared map file list mismatch");
  for(const path of expected){
    const bytes=await readFile(new URL(path,root)), record=path==="src/service-workspace.mjs"?workspaceLock:manifest.files[path];
    const hash=createHash("sha256").update(bytes).digest("hex");
    const blob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
    if(bytes.length!==record.bytes||hash!==record.sha256||blob!==record.gitBlob)throw Error("Shared map mismatch "+path);
  }
  const exported=Object.keys(await import(new URL("src/index.mjs",root))).sort();
  if(JSON.stringify(exported)!==JSON.stringify([...manifest.publicExports].sort()))throw Error("Shared map exports mismatch");
  return expected.length;
}
