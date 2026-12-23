"""Obtain public official code files via their normal download flow, independently.
A verified artifact includes source, SHA-256, checked date and exact active names.
Do not use unofficial lists, guessed codes, CAPTCHA bypass or unsupported aliases.
"""
import argparse, csv, datetime as dt, hashlib, io, json, os, re, zipfile
from collections import defaultdict
from pathlib import Path
SOURCE="https://www.code.go.kr/stdcode/regCodeL.do"
MOLIT="https://www.data.go.kr/data/15063424/fileData.do"
MAX_BYTES=20_000_000
def decode(raw):
    if len(raw)>MAX_BYTES:raise ValueError("oversized file")
    if raw.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            files=[f for f in z.infolist() if f.filename.lower().endswith((".txt",".csv")) and f.file_size<MAX_BYTES]
            if len(files)!=1:raise ValueError("ambiguous official archive")
            raw=z.read(files[0])
    for enc in ("utf-8-sig","cp949"):
        try:return raw.decode(enc)
        except UnicodeDecodeError:continue
    raise ValueError("unknown encoding")
def parse(raw,source=SOURCE):
    lines=decode(raw).splitlines()
    if not lines:raise ValueError("empty file")
    sep="\t" if "\t" in lines[0] else ","
    reader=csv.DictReader(lines,delimiter=sep);fields=set(reader.fieldnames or [])
    candidates=defaultdict(set)
    for row in reader:
        if source==SOURCE:
            if not {"법정동코드","법정동명","폐지여부"}<=fields:raise ValueError("unexpected MOIS schema")
            if row["폐지여부"].strip()!="존재":continue
            code=row["법정동코드"].strip();name=" ".join(row["법정동명"].split())
        elif source==MOLIT:
            if not {"법정동코드","시도명","시군구명","읍면동명","리명"}<=fields:raise ValueError("unexpected MOLIT schema")
            if (row["읍면동명"] or "").strip() or (row["리명"] or "").strip():continue
            code=row["법정동코드"].strip();name=" ".join((" ".join((row["시도명"] or "",row["시군구명"] or ""))).split())
        else:raise ValueError("unknown official source")
        if not re.fullmatch(r"\d{5}00000",code):continue
        if not re.fullmatch(r"[^ ]+(?: [^ ]+[시군구]){1,2}",name) and name!="세종특별자치시":continue
        candidates[name].add(code[:5])
    return {p:next(iter(c)) for p,c in candidates.items() if len(c)==1}
def reconcile(sources):
    a=sources.get(SOURCE,{}).get("codes",{});b=sources.get(MOLIT,{}).get("codes",{})
    conflicts={p:{"mois":a[p],"molit":b[p]} for p in a.keys()&b.keys() if a[p]!=b[p]}
    # A conflict is never resolved by precedence or guessed from adjacent region.
    codes={p:c for p,c in {**b,**a}.items() if p not in conflicts}
    evidence={p:"both" if p in a and p in b else "mois" if p in a else "molit" for p in codes}
    return codes,evidence,conflicts
def download(browser,source):
    page=browser.new_page(accept_downloads=True)
    # The MOIS full-file action calls window.confirm before submitting to its hidden
    # iframe. Playwright otherwise dismisses confirmation dialogs automatically.
    # Accept only the documented public download confirmation, not arbitrary prompts.
    def confirmation(dialog):
        if dialog.type=="confirm" and "다운로드" in dialog.message and "자료" in dialog.message:dialog.accept()
        else:dialog.dismiss()
    page.on("dialog",confirmation)
    try:
        page.goto(source,wait_until="domcontentloaded",timeout=45000)
        if source==SOURCE:
            locator=page.get_by_text("법정동 코드 전체자료",exact=True)
        else:
            locator=page.get_by_role("button",name="다운로드",exact=True).first
        try:
            with page.expect_download(timeout=60000) as dl:locator.click(timeout=15000)
            raw=Path(dl.value.path()).read_bytes()
        except Exception:
            if source!=SOURCE:raise
            # Same public form action used by func_fullfileDown on the official
            # page; no alternate/private endpoint or anti-bot bypass. The
            # ordinary download confirmation was already handled above.
            form=page.evaluate("""() => Object.fromEntries(new FormData(document.forms.form))""")
            form["codeseId"]="법정동코드"
            response=page.request.post("https://www.code.go.kr/etc/codeFullDown.do",form=form,headers={"Referer":SOURCE},timeout=60000)
            if not response.ok:raise ValueError("official form HTTP "+str(response.status))
            raw=response.body()
        if len(raw)>MAX_BYTES:raise ValueError("oversized file")
        return raw
    finally:page.close()
def main():
    from playwright.sync_api import sync_playwright
    p=argparse.ArgumentParser();p.add_argument("output");p.add_argument("--evidence");a=p.parse_args();path=Path(a.output)
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
    current=json.loads(path.read_text()) if path.exists() else {}
    sources=current.get("sources",{});errors={}
    evidence_dir=Path(a.evidence) if a.evidence else path.parent/"code-source"
    evidence_dir.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
        for source,slug in ((SOURCE,"mois"),(MOLIT,"molit")):
            previous=sources.get(source,{})
            try:age=(today-dt.date.fromisoformat(previous["checked"])).days
            except (KeyError,ValueError):age=999
            if 0<=age<=7 and len(previous.get("codes",{}))>=200:continue
            try:
                raw=download(b,source);codes=parse(raw,source)
                if len(codes)<200:raise ValueError("incomplete nationwide dataset")
                digest=hashlib.sha256(raw).hexdigest()
                (evidence_dir/(slug+"-official-original.bin")).write_bytes(raw)
                sources[source]={"checked":today.isoformat(),"sha256":digest,"codes":codes}
                print("DISTRICT_CODES",slug,len(codes),digest)
            except Exception as e:
                errors[source]=type(e).__name__;print("DISTRICT_CODES_UNAVAILABLE",slug,type(e).__name__)
        b.close()
    codes,provenance,conflicts=reconcile(sources)
    result={"sourceUrl":SOURCE,"checked":today.isoformat(),"sources":sources,"codes":codes,"provenance":provenance,"conflicts":conflicts,"errors":errors}
    # Legacy cache is not overwritten on a total failure. New official snapshots
    # replace their own source only after complete validation.
    if sources or not path.exists():
        path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(result,ensure_ascii=False)+"\n");tmp.replace(path)
    (evidence_dir/"district-code-evidence.json").write_text(json.dumps(result,ensure_ascii=False)+"\n")
if __name__=="__main__":main()
