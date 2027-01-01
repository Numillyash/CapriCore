"""Check the exact Qwen A adapter from Train41. No network or deserialization."""
import argparse
import hashlib
from pathlib import Path
import zipfile

EXPECTED={
    'results/qwen/A/best.safetensors':'6330d069ef91e73d8a2e973351ee6bbfd92284c7dec1bdd971187b4e9ae7f71b',
    'source/engine.py':'af76e22582e6dc095eec0aef1dc4eb24e0ffb787ffa7898d1fb43826e1c3305b',
    'source/models.json':'12cd639298e68ebcff3053d4db92744a5d4cd0c027e0be044cae6942e2faa3b9',
    'source/b/8.wav':'4ec01c504b4d72bdc0a7a2bc8d16854d66f5664c7ec3ac9bfb04f739ab57258e'
}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path('M:/AI/BillDataset/Train41/abc70dc5'))
    parser.add_argument('--out',type=Path,help='Optional new private ZIP, preferably on another disk')
    a=parser.parse_args()
    errors=[]
    for name,value in EXPECTED.items():
        p=a.root/name
        if not p.is_file():
            errors.append(name+' missing')
        elif hashlib.sha256(p.read_bytes()).hexdigest()!=value:
            errors.append(name+' wrong SHA-256')
        else: print('OK',name)
    if errors: raise SystemExit('\n'.join(errors))
    if a.out:
        paths=set(EXPECTED)
        for folder in ['qwen','mtl']:
            for group in 'ABC':
                for kind in ['best','last']:
                    p=a.root/'results'/folder/group/(kind+'.safetensors')
                    if p.is_file():paths.add(p.relative_to(a.root).as_posix())
        with zipfile.ZipFile(a.out,'x',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
            for name in sorted(paths):
                z.write(a.root/name,'abc70dc5/'+name)
        with zipfile.ZipFile(a.out) as z:
            if z.testzip() is not None:raise SystemExit('Damaged ZIP')
            for name,digest in EXPECTED.items():
                if hashlib.sha256(z.read('abc70dc5/'+name)).hexdigest()!=digest:
                    raise SystemExit('Content changed. Inspect '+name)
        print('Verified',a.out,len(paths),'files')
if __name__=='__main__':main()
