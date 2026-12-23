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
        if not re.fullmatch(r"\d{5}00000",code) or code[2:5]=="000":continue
        if source==MOLIT and name=="세종특별자치시 세종시":name="세종특별자치시"
        if not re.fullmatch(r"[^ ]+(?: [^ ]+[시군구]){1,2}",name) and name!="세종특별자치시":continue
        candidates[name].add(code[:5])
    return {p:next(iter(c)) for p,c in candidates.items() if len(c)==1}
# Effective dates: official Incheon reorganization law (2026-07-01),
# Hwaseong city administrative district announcement (2026-02-01).
RETIRED={"인천광역시 중구":"28110","인천광역시 동구":"28140","인천광역시 서구":"28260"}
NEW_INCHEON=("제물포구","영종구","서해구","검단구")
NEW_HWASEONG=("만세구","효행구","동탄구","병점구")
def retired_codes(raw):
    reader=csv.DictReader(decode(raw).splitlines(),delimiter="\t")
    return {r["법정동명"].strip():r["법정동코드"][:5] for r in reader
        if r["폐지여부"].strip()=="폐지" and r["법정동명"].strip() in RETIRED
        and r["법정동코드"].strip()==RETIRED[r["법정동명"].strip()]+"00000"}
def transitions(codes,provenance,sources):
    aliases={};periods={};historical={}
    for name,code in sources.get(SOURCE,{}).get("retired",{}).items():
        if RETIRED.get(name)==code:
            historical[name]=code;periods[name]={"through":"202606"}
    for gu in NEW_INCHEON:
        name="인천광역시 "+gu
        if provenance.get(name)=="both":periods[name]={"from":"202607"}
    for gu in NEW_HWASEONG:
        name="경기도 화성시 "+gu
        if provenance.get(name)=="both":
            aliases["경기도 화성특례시 "+gu]=name;periods[name]={"from":"202602"}
    # City-wide RTMS code is not interchangeable with newly introduced gu codes.
    if any(p.startswith("경기도 화성시 ") for p in periods):periods["경기도 화성시"]={"through":"202601"}
    return aliases,periods,historical
def history_crosswalk(raw,codes,provenance,periods,historical):
    """Exact official legal-dong lineage within documented predecessor districts.
    Multiple retired codes for the same name are deliberately left unresolved.
    """
    rows=list(csv.DictReader(decode(raw).splitlines(),delimiter="\t"))
    result={}
    # Explicit rename, not a fuzzy match. MOIS notice 124059 and ordinance 2558,
    # effective 2026-03-01. Require all three exact records with correct states.
    rename_records={
        ("4159012900","경기도 화성시 오산동","폐지"),
        ("4159710400","경기도 화성시 동탄구 오산동","폐지"),
        ("4159711500","경기도 화성시 동탄구 여울동","존재"),
    }
    official_records={(r["법정동코드"].strip()," ".join(r["법정동명"].split()),r["폐지여부"].strip()) for r in rows}
    for p,period in periods.items():
        if "from" not in period or provenance.get(p)!="both":continue
        parents=(["경기도 화성시"] if p.startswith("경기도 화성시 ") else
                 ["인천광역시 중구","인천광역시 동구"] if p.endswith(("제물포구","영종구")) else ["인천광역시 서구"])
        old_codes={q:historical.get(q) or codes.get(q) for q in parents}
        old=defaultdict(set);new=defaultdict(set)
        for r in rows:
            code=r["법정동코드"].strip();name=" ".join(r["법정동명"].split());state=r["폐지여부"].strip()
            if not re.fullmatch(r"\d{10}",code) or code.endswith("00000"):continue
            if code[:5]==codes[p] and name.startswith(p+" ") and state=="존재":
                new[name[len(p)+1:]].add(code)
            for q,oc in old_codes.items():
                if oc and code[:5]==oc and name.startswith(q+" ") and state=="폐지":
                    old[name[len(q)+1:]].add((q,code))
        mapped={};unresolved=[]
        for name,current in sorted(new.items()):
            if len(current)==1 and len(old[name])==1:
                q,previous=next(iter(old[name]))
                mapped[name]={"currentCode":next(iter(current)),"oldCode":previous,"oldDistrict":q}
            else:unresolved.append(name)
        renames={}
        if p=="경기도 화성시 동탄구" and codes[p]=="41597" and old_codes.get("경기도 화성시")=="41590" and rename_records<=official_records:
            mapped["여울동"]={"currentCode":"4159711500","oldCode":"4159012900","oldDistrict":"경기도 화성시","oldDong":"오산동","currentDong":"여울동","renameFrom":"202603","intermediateCode":"4159710400"}
            unresolved=[x for x in unresolved if x!="여울동"]
            renames["오산동"]={"currentDong":"여울동","effectiveFrom":"202603","moisNotice":"https://www.mois.go.kr/frt/bbs/type001/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000052&nttId=124059","ordinance":"https://www.law.go.kr/LSW/ordinInfoP.do?ordinSeq=2113885"}
        result[p]={"renames":renames,"code":codes[p],"effectiveFrom":period["from"],"effectiveDate":period["from"][:4]+"-"+period["from"][4:]+"-01","predecessors":old_codes,"dongMap":mapped,"unresolved":unresolved}
    return result
def reconcile(sources):
    a=sources.get(SOURCE,{}).get("codes",{});raw_b=sources.get(MOLIT,{}).get("codes",{})
    compact=defaultdict(list)
    for name in a:compact[name.replace(" ","")].append(name)
    b={}
    for name,code in raw_b.items():
        if code[2:]=="000":continue
        if name=="세종특별자치시 세종시":name="세종특별자치시"
        matches=compact[name.replace(" ","")]
        canonical=matches[0] if len(matches)==1 else name
        if canonical in b and b[canonical]!=code:raise ValueError("ambiguous MOLIT district")
        b[canonical]=code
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
            raw_path=path.parent/"code-source"/(slug+"-official-original.bin")
            if 0<=age<=7 and len(previous.get("codes",{}))>=200 and previous.get("parserVersion")==2 and raw_path.exists() and hashlib.sha256(raw_path.read_bytes()).hexdigest()==previous.get("sha256"):
                (evidence_dir/raw_path.name).write_bytes(raw_path.read_bytes());continue
            try:
                raw=download(b,source);codes=parse(raw,source)
                if len(codes)<200:raise ValueError("incomplete nationwide dataset")
                digest=hashlib.sha256(raw).hexdigest()
                (evidence_dir/(slug+"-official-original.bin")).write_bytes(raw)
                raw_path.parent.mkdir(parents=True,exist_ok=True);raw_path.write_bytes(raw)
                sources[source]={"checked":today.isoformat(),"sha256":digest,"codes":codes,"parserVersion":2}
                if source==SOURCE:sources[source]["retired"]=retired_codes(raw)
                print("DISTRICT_CODES",slug,len(codes),digest)
            except Exception as e:
                errors[source]=type(e).__name__;print("DISTRICT_CODES_UNAVAILABLE",slug,type(e).__name__)
        b.close()
    codes,provenance,conflicts=reconcile(sources)
    aliases,periods,historical=transitions(codes,provenance,sources)
    history={}
    raw_path=path.parent/"code-source"/"mois-official-original.bin"
    if raw_path.exists():
        raw=raw_path.read_bytes()
        if hashlib.sha256(raw).hexdigest()==sources.get(SOURCE,{}).get("sha256"):
            history=history_crosswalk(raw,codes,provenance,periods,historical)
    result={"historyCrosswalk":history,"aliases":aliases,"periods":periods,"historical":historical,"sourceUrl":SOURCE,"checked":today.isoformat(),"sources":sources,"codes":codes,"provenance":provenance,"conflicts":conflicts,"errors":errors}
    # Legacy cache is not overwritten on a total failure. New official snapshots
    # replace their own source only after complete validation.
    if sources or not path.exists():
        path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(result,ensure_ascii=False)+"\n");tmp.replace(path)
    (evidence_dir/"district-code-evidence.json").write_text(json.dumps(result,ensure_ascii=False)+"\n")
if __name__=="__main__":main()
