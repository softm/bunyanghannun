"""Fetch active district codes only from the official administrative code download.
No third-party lookup, no guessed codes. Failure leaves existing cache untouched.
"""
import argparse, csv, datetime as dt, io, json, os, re, zipfile
from collections import defaultdict
from pathlib import Path
SOURCE="https://www.code.go.kr/stdcode/regCodeL.do"
def parse(raw):
    if raw.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            files=[f for f in z.infolist() if f.filename.lower().endswith((".txt",".csv")) and f.file_size<20_000_000]
            if len(files)!=1:raise ValueError("ambiguous official archive")
            raw=z.read(files[0])
    for enc in ("utf-8-sig","cp949"):
        try:text=raw.decode(enc);break
        except UnicodeDecodeError:continue
    else:raise ValueError("unknown encoding")
    lines=text.splitlines();sep="\t" if "\t" in lines[0] else ","
    reader=csv.DictReader(lines,delimiter=sep);fields=set(reader.fieldnames or [])
    if not {"법정동코드","법정동명","폐지여부"}<=fields:raise ValueError("unexpected code schema")
    candidates=defaultdict(set)
    for row in reader:
        code=row["법정동코드"].strip();name=row["법정동명"].strip()
        if row["폐지여부"].strip()!="존재" or not re.fullmatch(r"\d{5}00000",code):continue
        if not re.fullmatch(r"[^ ]+(?: [^ ]+[시군구]){1,2}",name) and name!="세종특별자치시":continue
        candidates[name].add(code[:5])
    return {p:next(iter(c)) for p,c in candidates.items() if len(c)==1}
def main():
    from playwright.sync_api import sync_playwright
    p=argparse.ArgumentParser();p.add_argument("output");a=p.parse_args();path=Path(a.output)
    try:
        if path.exists():
            current=json.loads(path.read_text())
            age=(dt.date.today()-dt.date.fromisoformat(current["checked"])).days
            if 0<=age<=7 and current["sourceUrl"]==SOURCE and len(current["codes"])>=200:return
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),args=["--no-sandbox"])
            page=b.new_page(accept_downloads=True);page.goto(SOURCE,timeout=30000)
            with page.expect_download(timeout=30000) as dl:page.get_by_text("법정동 코드 전체자료",exact=True).click(timeout=10000)
            obj=dl.value;raw=Path(obj.path()).read_bytes();b.close()
        codes=parse(raw)
        if len(codes)<200:raise ValueError("incomplete nationwide dataset")
        path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps({"sourceUrl":SOURCE,"checked":dt.date.today().isoformat(),"codes":codes},ensure_ascii=False)+"\n")
        print("DISTRICT_CODES",len(codes))
    except Exception as e:
        print("DISTRICT_CODES_UNAVAILABLE",type(e).__name__)
if __name__=="__main__":main()
