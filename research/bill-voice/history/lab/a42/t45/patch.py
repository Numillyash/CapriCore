from pathlib import Path
src=Path('t44/Bill-Voice44.py').read_text().replace('Bill 44.', 'Bill 45A.').replace('Voice44','Voice45').replace('Bill44-', 'Bill45A-')
src=src.replace('    a = p.parse_args()', '''    p.add_argument("--mode",choices=("full","envelope","texture"), default="full")
    p.add_argument("--mixed", action="store_true",help="apply tone only to existing FX44 --wav input")
    a = p.parse_args()
    if a.mixed and (a.wav is None or a.all or a.strength!=5):
        p.error("--mixed requires --wav without --all or --strength")''')
src=src.replace('    sf.write(d / "dry.wav", x, 24000, subtype="FLOAT")','''    if a.mixed:
        dest=d / ("Bill45A-"+a.mode+".wav")
        z=process(x,a.mode)
        if not np.isfinite(z).all():raise ValueError("Invalid input level")
        sf.write(dest,z,24000,subtype="PCM_24")
        print("FX",dest)
        return 0
    sf.write(d / "dry.wav", x, 24000, subtype="FLOAT")''')
src=src.replace('        dest = d / f"Bill45A-x{mult:g}.wav"', '''        # Quantize like version 44 for a reproducible round trip.
        y = process(np.floor(y * (2**23)) / (2**23), a.mode)
        dest = d / f"Bill45A-x{mult:g}-{a.mode}.wav"''').replace('"seed": a.seed','"mode": a.mode, "seed": a.seed')
dsp=Path('t45/dsp.py').read_text().split('S=24000',1)[1]
src=src.replace('if __name__ == "__main__":','S=24000'+dsp+'\nif __name__ == "__main__":')
Path('t45/Bill-Voice45.py').write_text(src)
