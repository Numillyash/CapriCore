from pathlib import Path
src=Path('t45/Bill-Voice45.py').read_text()
import hashlib
dry=hashlib.sha256(Path('qwen-A-34-42029.wav').read_bytes()).hexdigest()
src=src.replace('    a = p.parse_args()', '''    p.add_argument("--match34", action="store_true", help="45B specific reconstruction for the included dry WAV only, requires praat-parselmouth")
    a = p.parse_args()
    if a.match34 and (a.mixed or a.wav is None or a.all or a.strength!=5 or a.mode!="full" or digest(a.wav)!="'''+dry+'''"):
        p.error("--match34 is only for the included qwen-A-34-42029.wav with default settings")''')
src=src.replace('    lower = layer(x)', '''    if a.match34:
        z = prosody(x)
        raw = mix(z,layer(z),.475,0).astype("float32").astype(float)
        y = detail(process(raw),4.7,1,x)
        y = np.floor(y * (2**23)) / (2**23)
        w = np.interp(np.arange(len(y))/S,[4.10,4.18,4.40,4.48],[0,1,1,0])
        dest=d/"Bill45B.wav"
        sf.write(dest,same(y,y+w*(process(raw,"texture")-y)),S,subtype="PCM_24")
        print("FX",dest)
        return 0
    lower = layer(x)''')
intons=Path('t45/inton.py').read_text().split('def prosody')[1].split('if __name__')[0].replace('    # local','    # local')
intons=intons.replace(' # local changes',' import parselmouth as pm\n from parselmouth.praat import call\n # local changes')
clar=Path('t45/clarify.py').read_text().split('def detail')[1].split('if __name__')[0].replace('x,klevel,hi','x,klevel,hi,dry').replace('read(dry)','dry')
src=src.replace('if __name__ == "__main__":','def prosody'+intons+'\ndef detail'+clar+'\nif __name__ == "__main__":')
Path('t45/Bill-Voice45.py').write_text(src)
