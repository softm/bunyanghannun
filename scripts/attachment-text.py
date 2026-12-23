"""Extract bounded, page/section-attributed text from official document bytes.
PDF physical pages; HWP/HWPX sections are NOT rendered page numbers.
"""
import sys, json, re, subprocess, zipfile, xml.etree.ElementTree as ET, struct, zlib
from pathlib import Path
MAX = 32 * 1024 * 1024

def extract(path):
    with open(path,'rb') as f: magic=f.read(8)
    if magic.startswith(b'%PDF-'):
        data=subprocess.run(['pdftotext','-layout','-enc','UTF-8',str(path),'-'],capture_output=True,check=True,timeout=25).stdout
        if len(data)>MAX: raise ValueError('text-limit')
        return 'pdf', [{'page':i+1,'text':s} for i,s in enumerate(data.decode('utf-8').split('\f')) if s.strip()]
    if magic.startswith(b'PK'):
        with zipfile.ZipFile(path) as z:
            if 'mimetype' not in z.namelist() or z.getinfo('mimetype').file_size>128 or z.read('mimetype').strip()!=b'application/hwp+zip': raise ValueError('not-hwpx')
            sections=sorted((x for x in z.infolist() if re.fullmatch(r'Contents/section\d+\.xml',x.filename)),key=lambda x:int(re.search(r'(\d+)\.xml',x.filename)[1]))
            if not sections or sum(x.file_size for x in sections)>MAX: raise ValueError('section-limit')
            result=[]
            local=lambda el:el.tag.rsplit('}',1)[-1]
            def walk(el):
                kind=local(el)
                if kind=='tr':
                    cells=[' '.join(t.text or '' for t in c.iter() if local(t)=='t') for c in el if local(c)=='tc']
                    # Container tables wrap paragraphs and even inner tables; do not flatten.
                    if any(local(t)=='tbl' for c in el for t in c.iter()):
                        return [v for c in el for v in walk(c)]
                    if len(cells)==1:
                        return [v for c in el for v in walk(c)]
                    return ['  '.join(cells)]
                if kind=='p':
                    chunks=[]; text=[]
                    def visit(node):
                        k=local(node)
                        if k=='tbl':
                            if text:chunks.append(''.join(text));text.clear()
                            chunks.extend(walk(node))
                        elif k=='t':text.append(node.text or '')
                        else:
                            for child in node:visit(child)
                    for child in el:visit(child)
                    if text:chunks.append(''.join(text))
                    return chunks
                if kind=='t':return [el.text or '']
                return [s for child in el for s in walk(child)]
            for x in sections:
                raw=z.read(x)
                if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper(): raise ValueError('unsafe-xml')
                root=ET.fromstring(raw)
                result.append({'section':int(re.search(r'(\d+)\.xml',x.filename)[1]),'text':'\n'.join(walk(root))})
            return 'hwpx',result
    if magic==bytes.fromhex('D0CF11E0A1B11AE1'):
        import olefile
        with olefile.OleFileIO(str(path)) as ole:
            header=ole.openstream('FileHeader').read(256)
            if not header.startswith(b'HWP Document File') or len(header)<40: raise ValueError('not-hwp')
            flags=struct.unpack_from('<I',header,36)[0]
            if flags & ~1: raise ValueError('protected-or-unsupported-hwp')
            names=sorted((x for x in ole.listdir() if len(x)==2 and x[0]=='BodyText' and re.fullmatch(r'Section\d+',x[1])),key=lambda x:int(x[1][7:]))
            result=[]; total=0
            for name in names:
                if ole.get_size(name)>MAX: raise ValueError('stream-limit')
                raw=ole.openstream(name).read()
                if flags&1:
                    d=zlib.decompressobj(-15);raw=d.decompress(raw,MAX+1)
                    if not d.eof or d.unconsumed_tail: raise ValueError('decompression-limit')
                total+=len(raw)
                if total>MAX:raise ValueError('stream-limit')
                pos=0; lines=[]
                while pos+4<=len(raw):
                    h=struct.unpack_from('<I',raw,pos)[0];pos+=4;tag=h&1023;size=h>>20
                    if size==4095:
                        if pos+4>len(raw):raise ValueError('malformed-record')
                        size=struct.unpack_from('<I',raw,pos)[0];pos+=4
                    if pos+size>len(raw):raise ValueError('malformed-record')
                    if tag==67:
                        # HWP has binary inline control tokens: omit whole control sequences.
                        b=raw[pos:pos+size];i=0;chars=[]
                        while i+2<=len(b):
                            c=struct.unpack_from('<H',b,i)[0]
                            if c in (0,10,13):i+=2;continue
                            if c<32:i+=16 if c in (1,2,3,4,5,6,7,8,9,11,12,14,15,16,17,18,21,22,23) else 2;continue
                            chars.append(b[i:i+2]);i+=2
                        lines.append(b''.join(chars).decode('utf-16le','replace'))
                    pos+=size
                result.append({'section':int(name[1][7:]),'text':'\n'.join(lines)})
            return 'hwp',result
    raise ValueError('unsupported-document')
if __name__=='__main__':
    p=Path(sys.argv[1])
    if not p.is_file() or p.stat().st_size>MAX:raise ValueError('file-limit')
    fmt,pages=extract(p)
    print(json.dumps({'format':fmt,'pages':pages},ensure_ascii=False))
