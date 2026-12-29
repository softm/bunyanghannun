import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
test('source-pinned discovery modules match the reviewed shared release',()=>{
  const base=new URL('../public/js/',import.meta.url);
  const lock=JSON.parse(readFileSync(new URL('map-discovery.lock.json',base)));
  assert.equal(lock.version,'0.4.59');
  assert.equal(lock.commit,'23b108589599cfcd3e0e440e9ec9af4d8a842375');
  for(const [name,digest] of Object.entries(lock.files)){
    assert.equal(createHash('sha256').update(readFileSync(new URL(name,base))).digest('hex'),digest,name);
  }
  assert.match(readFileSync(new URL('app.js',base),'utf8'),/discovery-rail-0\.4\.59\.mjs/);
});
