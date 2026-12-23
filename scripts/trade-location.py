"""Exact official legal-locality index. Never infer a missing lot or merge by apt name."""
import csv, hashlib, re, unicodedata
from collections import defaultdict

def norm(s):
    return " ".join(unicodedata.normalize("NFC",str(s or "")).split())

def lot(s):
    s=norm(s)
    if not re.fullmatch(r"[0-9]+(?:-[0-9]+)?",s):return ""
    ns=[int(v) for v in s.split("-")]
    if ns[0]<=0:return ""
    return str(ns[0])+("-"+str(ns[1]) if len(ns)==2 and ns[1] else "")

def index(mois,molit,metadata,decode):
    """Both official files must agree by code and full legal name (spacing only)."""
    sources=metadata.get("sources",{})
    for raw,url in ((mois,"https://www.code.go.kr/stdcode/regCodeL.do"),(molit,"https://www.data.go.kr/data/15063424/fileData.do")):
        if hashlib.sha256(raw).hexdigest()!=sources.get(url,{}).get("sha256"):raise ValueError("official source digest mismatch")
    a=defaultdict(set);b=defaultdict(set)
    for r in csv.DictReader(decode(mois).splitlines(),delimiter="\t"):
        c=r["법정동코드"].strip()
        if r["폐지여부"].strip()=="존재" and re.fullmatch(r"[0-9]{10}",c) and not c.endswith("00000"):a[c].add(norm(r["법정동명"]))
    for r in csv.DictReader(decode(molit).splitlines()):
        c=r["법정동코드"].strip()
        name=norm(" ".join(r.get(k,"") or "" for k in ("시도명","시군구명","읍면동명","리명")))
        if re.fullmatch(r"[0-9]{10}",c) and not c.endswith("00000"):
            b[c].add(name.replace("세종특별자치시 세종시 ","세종특별자치시 ",1))
    choices=defaultdict(set);active={};duplicate_names=set()
    for c,names in a.items():
        if len(names)!=1 or len(b[c])!=1:continue
        name=next(iter(names))
        if name.replace(" ","")!=next(iter(b[c])).replace(" ",""):continue
        if name in active and active[name]!=c:duplicate_names.add(name)
        active[name]=c
        choices[name].add(name)
        # Only a unique legal village within the exact official district can be expanded.
        if name.endswith("리"):
            district=next((p for p,cc in metadata.get("codes",{}).items() if cc==c[:5] and name.startswith(p+" ")),None)
            if district:choices[district+" "+name.split()[-1]].add(name)
    for old,new in metadata.get("aliases",{}).items():
        for name in active:
            if name.startswith(new+" "):choices[old+name[len(new):]].add(name)
    # Explicit official same-territory lineage only, no matching by apartment names.
    for p,h in metadata.get("historyCrosswalk",{}).items():
        for dong,link in h.get("dongMap",{}).items():
            current=p+" "+dong
            if active.get(current)!=link.get("currentCode"):continue
            choices[link["oldDistrict"]+" "+link.get("oldDong",dong)].add(current)
            if link.get("renameFrom"):choices[p+" "+link["oldDong"]].add(current)
    return {k:{"name":next(iter(v)),"code":active[next(iter(v))]} for k,v in choices.items() if len(v)==1 and next(iter(v)) not in duplicate_names}

def query(idx,value,returned=False):
    value=norm(value)
    if re.search(r"(?:\s|^)(?:외|일원|일대|및)(?:\s|$)|외\s*\d+\s*필지|[,~·]",value):return None
    m=re.fullmatch(r"(.+?) ([0-9]+(?:-[0-9]+)?)(?:\s+[^\d\s,~-].*)?" if returned else r"(.+?) ([0-9]+(?:-[0-9]+)?)",value)
    if not m:return None
    hit=idx.get(m[1]);number=lot(m[2])
    if not hit or not number:return None
    return {"address":hit["name"]+" "+number,"code":hit["code"],"lot":number}

def migrate(registry,idx):
    """Reuse a matched parcel only with exact official alias and identical lot.
    Preserve old keys; do not choose between different coordinates.
    """
    groups=defaultdict(list)
    for key,r in registry.items():
        hit=query(idx,key);returned=query(idx,r.get("returnedAddress",""),True)
        if not hit or hit!=returned or r.get("status")!="matched" or r.get("source")!="naver-geocoder" or r.get("address")!=key or r.get("matchedAddress")!=key:continue
        lat,lng=r.get("lat"),r.get("lng")
        if not isinstance(lat,(int,float)) or not isinstance(lng,(int,float)) or not 33<=lat<39 or not 124<lng<132:continue
        groups[hit["address"]].append((key,r,hit))
    copied=conflicts=0
    for target,rs in groups.items():
        points={(r["lat"],r["lng"]) for _,r,_ in rs}
        old=registry.get(target,{})
        if old.get("status")=="matched":points.add((old.get("lat"),old.get("lng")))
        if len(points)!=1:conflicts+=1;continue
        if old.get("status")=="matched":continue
        key,r,hit=rs[0];registry[target]={**r,"address":target,"matchedAddress":target,"officialLegalCode":hit["code"],"aliasOf":key,"validation":"official-alias-forward"}
        copied+=1
    return {"aliasReused":copied,"aliasConflicts":conflicts}
