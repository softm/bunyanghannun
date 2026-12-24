import test from "node:test";
import assert from "node:assert/strict";
import {groupSaleSites,createSaleMarkerLayer} from "../public/js/map-adapter.mjs";
import {verifyMapVendor} from "../scripts/verify-map-vendor.mjs";
test("pinned vendor integrity and public exports",async()=>assert.equal(await verifyMapVendor(),29));
test("distinct site precision, multiple parcels and duplicate notice IDs",()=>{
 const site={lat:37.5,lng:127}, second={lat:37.51,lng:127};
 const rows=[{id:"a",sites:[site,site,second]},{id:"b",sites:[{...site,representative:true}]},{id:"c",sites:[{...site,approximate:true}]},{id:"d",sites:[site]}];
 const groups=groupSaleSites(rows,r=>r.sites);
 assert.equal(groups.size,4);
 assert.deepEqual(groups.get("site:37.5,127").rows.map(r=>r.id),["a","d"]);
 assert.equal(groups.get("representative:37.5,127").rows[0].id,"b");
 assert.equal(groups.get("area:37.5,127").rows[0].id,"c");
});
test("semantic marker updates, unchanged icon and fresh click group",()=>{
 const patches=[],layer=createSaleMarkerLayer({patch:p=>patches.push(p)});
 const group=(title)=>new Map([["site:37,127",{lat:37,lng:127,rows:[{id:"a",title}]}]]);
 const render=html=>()=>({html,selected:false});
 layer.update(group("old"),render("8억"));
 layer.update(group("new"),render("8억"));
 assert.equal(patches[1].update.length,0);
 assert.equal(layer.group("site:37,127").rows[0].title,"new");
 layer.update(group("new"),render("평당 2천"));
 assert.equal(patches[2].update[0].html,"평당 2천");
 layer.update(new Map(),render(""));
 assert.deepEqual(patches[3].remove,["site:37,127"]);
});
