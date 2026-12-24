import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {previewMapConfig, configurePreviewAtlas, configurePreviewManifest, configurePreviewWorker} from "../scripts/preview-map-config.mjs";
const source=await readFile(new URL("../public/js/atlas.js",import.meta.url),"utf8");
const manifest=JSON.parse(await readFile(new URL("../public/manifest.webmanifest",import.meta.url),"utf8"));
const config=previewMapConfig({BUNYANG_PREVIEW_NAVER_MAP_CLIENT_ID:"testid1234",BUNYANG_PREVIEW_ORIGIN:"https://example.chatgpt.site"});
test("default build retains production SDK and PWA manifest",()=>{
  assert.equal(previewMapConfig({}),null);
  assert.equal(configurePreviewAtlas(source,null),source);
  assert.deepEqual(configurePreviewManifest(manifest,null),manifest);
});
test("Preview SDK uses only isolated public ID and exact origin; manifest root scope",()=>{
  const out=configurePreviewAtlas(source,config);
  assert.match(out,/ncpKeyId=testid1234&submodules=geocoder/);
  assert.doesNotMatch(out,/ncpKeyId=etfcybk8vf/);
  assert.match(out,/if\(window\.location\.origin==="https:\/\/example\.chatgpt\.site"\)document\.head\.append\(script\);else queueMicrotask/);
  assert.deepEqual(configurePreviewManifest(manifest,config),{...manifest,id:"/",scope:"/",start_url:"/?source=pwa"});
});
test("reject incomplete, invalid, production or path-bearing configurations",()=>{
  for(const e of [{BUNYANG_PREVIEW_NAVER_MAP_CLIENT_ID:"testid1234"},{BUNYANG_PREVIEW_ORIGIN:"https://example.chatgpt.site"},
    {BUNYANG_PREVIEW_NAVER_MAP_CLIENT_ID:"bad&id",BUNYANG_PREVIEW_ORIGIN:"https://example.chatgpt.site"},
    ...["https://softm.github.io","https://example.chatgpt.site/path","http://example.chatgpt.site","https://chatgpt.site"].map(BUNYANG_PREVIEW_ORIGIN=>({BUNYANG_PREVIEW_NAVER_MAP_CLIENT_ID:"testid1234",BUNYANG_PREVIEW_ORIGIN}))]) {
    assert.throws(()=>previewMapConfig(e));
  }
  assert.throws(()=>configurePreviewAtlas("unexpected",config));
});

test("root Preview worker recognizes only known extensionless shell aliases",async()=>{
  const worker=await readFile(new URL("../public/sw.js",import.meta.url),"utf8");
  assert.equal(configurePreviewWorker(worker,null),worker);
  const out=configurePreviewWorker(worker,config);
  assert.ok(out.includes("const PAGES=['./','./privacy','./delete-account','./data-status'];"));
  assert.ok(out.includes('path==="./"?"./index.html":path+".html"'));
  assert.match(out,/url\.pathname\.includes\('\/data\/'\)/);
  assert.throws(()=>configurePreviewWorker("unexpected",config));
});
