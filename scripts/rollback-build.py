"""Archive a verified public build and restore exact bytes without running collectors."""
import argparse, hashlib, json, os, shutil, tempfile, zipfile, tarfile
from pathlib import Path, PurePosixPath

def sha(data):return hashlib.sha256(data).hexdigest()
def files(root):
    root=Path(root);result={}
    for p in sorted(root.rglob("*")):
        if p.is_symlink():raise ValueError("symlink not permitted")
        if p.is_file():
            name=p.relative_to(root).as_posix()
            if any(x in (".cache",".git",".env") or x.startswith(".env.") for x in PurePosixPath(name).parts):raise ValueError("private path in build")
            result[name]=sha(p.read_bytes())
    if not {"index.html","sw.js","data/notices.json"}<=result.keys():raise ValueError("Incomplete build")
    return result
def pack(root,out):
    root=Path(root);out=Path(out)
    if out.exists():raise ValueError("Archive already exists")
    out.mkdir(parents=True);manifest=files(root)
    archive=out/"build.zip"
    with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for name in manifest:z.write(root/name,name)
    release={"schema":1,"archiveSha256":sha(archive.read_bytes()),"files":manifest}
    (out/"manifest.json").write_text(json.dumps(release,sort_keys=True)+"\n")
    print("ROLLBACK_ARCHIVE",json.dumps({"archiveSha256":release["archiveSha256"],"files":len(manifest)}))
    return release
def restore(out,dest,expected):
    out=Path(out);dest=Path(dest)
    if dest.exists():raise ValueError("Refusing to overwrite existing rollback target")
    manifest=json.loads((out/"manifest.json").read_text());archive=out/"build.zip"
    if manifest.get("schema")!=1 or manifest.get("archiveSha256")!=expected or sha(archive.read_bytes())!=expected:raise ValueError("Rollback archive checksum mismatch")
    dest.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as d:
        stage=Path(d)/"build";stage.mkdir()
        with zipfile.ZipFile(archive) as z:
            names=z.namelist()
            if len(set(names))!=len(names) or set(names)!=set(manifest["files"]):raise ValueError("Archive file list mismatch")
            for name in names:
                path=PurePosixPath(name)
                if path.is_absolute() or ".." in path.parts or "\\" in name or not name or name.endswith("/"):raise ValueError("Unsafe archive path")
                data=z.read(name)
                if sha(data)!=manifest["files"][name]:raise ValueError("Rollback file hash mismatch")
                target=stage/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
        if files(stage)!=manifest["files"]:raise ValueError("Restored build mismatch")
        stage.rename(dest)
    return manifest

def unpack_pages(source,dest):
    source=Path(source)
    archives=list(source.glob("*.tar"))+list(source.glob("*.tar.gz"))
    if len(archives)!=1:raise ValueError("Expected exactly one Pages tar artifact")
    dest=Path(dest);dest.mkdir()
    with tarfile.open(archives[0],"r:*") as tar:
        seen=set()
        for item in tar:
            name=item.name.removeprefix("./")
            if not name or name==".":continue
            path=PurePosixPath(name)
            if path.is_absolute() or ".." in path.parts or "\\" in name or not (item.isdir() or item.isfile()):raise ValueError("Unsafe Pages artifact entry")
            if item.isdir():continue
            if name in seen:raise ValueError("Duplicate Pages artifact entry")
            seen.add(name);target=dest/name;target.parent.mkdir(parents=True,exist_ok=True)
            with tar.extractfile(item) as f:target.write_bytes(f.read())
    files(dest)
def preserve_pages(source,out,run):
    with tempfile.TemporaryDirectory() as tmp:
        target=Path(tmp)/"original";unpack_pages(source,target);m=pack(target,out)
        restored=Path(tmp)/"restored";restore(out,restored,m["archiveSha256"])
        assert files(restored)==files(target)
        (Path(out)/"source.json").write_text(json.dumps({"deployedRun":str(run),"archiveSha256":m["archiveSha256"]})+"\n")
        print("PRODUCTION_BASELINE_RESTORED",run,len(m["files"]))
def verify_preserved(source,run,expected=None):
    source=Path(source);meta=json.loads((source/"source.json").read_text())
    if meta["deployedRun"]!=str(run) or (expected and expected!=meta["archiveSha256"]):raise ValueError("Rollback backup is not from the most recent deployed run")
    with tempfile.TemporaryDirectory() as tmp:
        m=restore(source,Path(tmp)/"restored",meta["archiveSha256"])
    print("PREVIOUS_DEPLOYMENT_ROLLBACK_VERIFIED",run,len(m["files"]))

def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=["pack","restore","rehearse","preserve-pages","verify-preserved"]);p.add_argument("source");p.add_argument("dest");p.add_argument("--sha");p.add_argument("--run");a=p.parse_args()
    if a.mode=="pack":pack(a.source,a.dest)
    elif a.mode=="restore":restore(a.source,a.dest,a.sha)
    elif a.mode=="preserve-pages":preserve_pages(a.source,a.dest,a.run)
    elif a.mode=="verify-preserved":verify_preserved(a.source,a.run,a.sha)
    else:
        manifest=pack(a.source,a.dest)
        with tempfile.TemporaryDirectory() as tmp:
            target=Path(tmp)/"rollback";restore(a.dest,target,manifest["archiveSha256"])
            assert files(target)==files(a.source)
            print("ROLLBACK_RESTORED",len(manifest["files"]))
if __name__=="__main__":main()
