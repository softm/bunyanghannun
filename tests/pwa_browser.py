"""Real Chromium service worker, offline shell and build upgrade at a scoped localhost origin."""
import json, os, re, shutil, subprocess, tempfile, threading
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def end_headers(self):
        self.send_header("Cache-Control","no-store")
        super().end_headers()

with tempfile.TemporaryDirectory() as tmp:
    temp=Path(tmp); project=temp/"project";project.mkdir()
    shutil.copytree(ROOT/"public",project/"public")
    (project/"scripts").mkdir();shutil.copy(ROOT/"scripts/build.mjs",project/"scripts/build.mjs")
    def build():
        subprocess.run(["node","scripts/build.mjs"],cwd=project,check=True)
        return re.search(r"data-build=\"([a-f0-9]+)\"",(project/"dist/index.html").read_text())[1]
    old=build()
    web=temp/"web";web.mkdir();shutil.copytree(project/"dist",web/"bunyanghannun")
    server=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(web)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base=f"http://127.0.0.1:{server.server_port}/bunyanghannun/"
    results=[]
    try:
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
            for width,height in [(1440,900),(390,844)]:
                c=b.new_context(viewport={"width":width,"height":height},is_mobile=width<500,has_touch=width<500)
                # Block third-party traffic without routing same-origin requests or SW.
                c.route("https://**/*",lambda r:r.abort())
                page=c.new_page()
                original=build()
                shutil.copytree(project/"dist",web/"bunyanghannun",dirs_exist_ok=True)
                page.goto(base)
                page.wait_for_function("!!navigator.serviceWorker.controller",timeout=30000)
                expect(page.locator("html")).to_have_attribute("data-build",original)
                # Open online documents; previously these overwrote the home cache.
                for path in ["privacy.html","delete-account.html","data-status.html"]:
                    page.goto(base+path);expect(page.locator("html")).to_have_attribute("data-build",original)
                page.goto(base+"?source=pwa")
                expect(page.locator("#bootSplash")).to_be_hidden(timeout=15000)
                page.evaluate("localStorage.setItem('bunyanghannun:saved:v1','[\"offline-sentinel\"]')")
                c.set_offline(True)
                for path,title in [("privacy.html","개인정보처리방침"),("delete-account.html","삭제"),("data-status.html","데이터 수집 현황"),("?source=pwa","분양한눈"),("index.html?phase=open","분양한눈")]:
                    page.goto(base+path,wait_until="domcontentloaded")
                    expect(page).to_have_title(re.compile(title))
                    expect(page.locator("html")).to_have_attribute("data-build",original)
                expect(page.locator("#dataStatusCopy")).to_contain_text("오프라인")
                assert page.evaluate("localStorage.getItem('bunyanghannun:saved:v1')")=='["offline-sentinel"]'
                assert page.evaluate("async()=>{for(const k of await caches.keys())for(const r of await (await caches.open(k)).keys())if(new URL(r.url).pathname.includes('/data/'))return false;return true}")
                c.set_offline(False)
                # Trigger a real HTML-only build revision, not a fabricated SW version.
                html=project/"public/index.html";html.write_text(html.read_text()+f"\n<!-- upgrade {width} -->\n")
                new=build();assert new!=original
                shutil.copytree(project/"dist",web/"bunyanghannun",dirs_exist_ok=True)
                page.evaluate("async()=>{window.previousController=navigator.serviceWorker.controller;await (await navigator.serviceWorker.getRegistration()).update()}")
                page.wait_for_function("navigator.serviceWorker.controller && navigator.serviceWorker.controller!==window.previousController && navigator.serviceWorker.controller.state==='activated'",timeout=30000)
                page.wait_for_function("async v=>(await caches.keys()).filter(k=>k.startsWith('bunyanghannun-shell-')).join(',')==='bunyanghannun-shell-'+v",arg=new,timeout=30000)
                page.goto(base)
                expect(page.locator("html")).to_have_attribute("data-build",new)
                c.set_offline(True);page.goto(base+"?source=pwa&upgrade=1",wait_until="domcontentloaded");page.reload(wait_until="domcontentloaded")
                expect(page.locator("html")).to_have_attribute("data-build",new)
                expect(page.locator("#dataStatusCopy")).to_contain_text("오프라인")
                # Roll back the shell through a real build, preserving user storage.
                c.set_offline(False)
                html.write_text(html.read_text().replace(f"\n<!-- upgrade {width} -->\n",""))
                rollback=build();assert rollback==original
                shutil.copytree(project/"dist",web/"bunyanghannun",dirs_exist_ok=True)
                page.evaluate("async()=>{window.previousController=navigator.serviceWorker.controller;await (await navigator.serviceWorker.getRegistration()).update()}")
                page.wait_for_function("navigator.serviceWorker.controller && navigator.serviceWorker.controller!==window.previousController && navigator.serviceWorker.controller.state==='activated'",timeout=30000)
                page.goto(base)
                expect(page.locator("html")).to_have_attribute("data-build",rollback)
                assert page.evaluate("localStorage.getItem('bunyanghannun:saved:v1')")=='["offline-sentinel"]'
                results.append({"width":width,"old":original,"new":new,"rollback":rollback,"offlinePages":5,"dataCached":False,"savedPreserved":True,"status":"passed"})
                c.close()
            b.close()
    finally:server.shutdown()
    print("PWA_BROWSER",json.dumps(results,ensure_ascii=False))
