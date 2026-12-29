import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const app = await readFile(new URL("../public/js/app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
function render(sources) {
  const context = { URL, state: { envelope: { sources } }, els: { sourceStatusList: { innerHTML: "" } }, formatTimestamp: value => value };
  const names = ["renderSourceStatus", "safeOfficialUrl", "escapeHtml", "escapeAttribute"];
  const functions = names.map(name => app.slice(app.indexOf(`function ${name}(`)).split(/\nfunction /)[0]);
  runInNewContext(functions.join("\n") + "\nrenderSourceStatus();", context);
  return context.els.sourceStatusList.innerHTML;
}

test("old SH metadata uses the corrected source without changing collection status", () => {
  const sources = [{ id: "sh", name: "SH", officialUrl: "https://www.i-sh.co.kr/app/lay2/S1T252C253/contents.do", status: "error", message: "수집 지연" }];
  const before = JSON.stringify(sources);
  const result = render(sources);
  assert.match(result, /https:\/\/housing.seoul.go.kr\/site\/main\/sh\/publicSale\/list/);
  assert.match(result, /확인 필요/);
  assert.match(result, /수집 지연/);
  assert.equal(JSON.stringify(sources), before);
  const other = render([{ id: "lh", name: "<script>alert(1)</script>", officialUrl: "https://www.data.go.kr/data/15058530/openapi.do", status: "partial", message: '"<img>' }]);
  assert.match(other, /15058530\/openapi.do/);
  assert.match(other, /일부/);
  assert.doesNotMatch(other, /<script>|<img>/);
});

test("source disclosure remains available when notice collection cannot load", () => {
  assert.match(render([]), /출처 상태를 불러오지 못했습니다/);
  const dialog = html.split('id="sourceDialog"')[1].split('</dialog>')[0];
  assert.match(dialog, /독립 민간 서비스/);
  assert.match(dialog, /정부기관·공공기관을 대표하거나/);
  assert.match(dialog, /15098547\/openapi.do/);
  assert.match(dialog, /15058530\/openapi.do/);
  assert.match(dialog, /공식 정보 출처/);
  for (const [, url] of dialog.matchAll(/href="(https:[^"]+)"/g)) assert.equal(new URL(url.replaceAll('&amp;', '&')).protocol, 'https:');
});
