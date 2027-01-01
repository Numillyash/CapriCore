"""Check a voice checkpoint or its historical exports, using only Python stdlib."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for buf in iter(lambda:f.read(1024*1024),b''): h.update(buf)
    return h.hexdigest()

def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('--audio',action='store_true',help='Check the separate replay inputs and WAV files')
    a.add_argument('--archive',type=Path,help='Folder with the 133 original files')
    a.add_argument('--part',type=int,choices=[1,2,3])
    args=a.parse_args()
    if args.part and not args.archive: a.error('Use --part together with --archive')
    if args.archive:
        root=args.archive
        rows=[(d['file'],d['sha256']) for d in json.loads((ROOT/'catalog.json').read_text('utf-8')) if not args.part or args.part==d['part']]
    else:
        root=ROOT
        rows=[(s[66:],s[:64]) for s in (ROOT/('SHA256AUDIO' if args.audio else 'SHA256SUMS')).read_text('utf-8').splitlines()]
    bad=[]
    for name,sha in rows:
        path=root/name
        if not path.is_file() or digest(path)!=sha: bad.append(name)
    if bad or not rows: raise SystemExit('Missing or changed files: '+', '.join(bad))
    print('PASS',len(rows),'files')
if __name__=='__main__':main()
