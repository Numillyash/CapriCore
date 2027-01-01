from pathlib import Path
src=Path('Bill-Voice43.py').read_text().replace('Bill 43.', 'Bill 44.').replace('Voice43','Voice44').replace('Bill43-', 'Bill44-')
src=src.replace('    a = p.parse_args()', '''    p.add_argument("--strength", type=float, default=5.0, help="multiplier over FX43, 0 to 12")
    p.add_argument("--all", action="store_true", help="also export 1, 3, 5 and 8 from this take")
    a = p.parse_args()
    if not 0 <= a.strength <= 12:
        p.error("--strength must be between 0 and 12")''')
src=src[:src.index('    y = mix(x, layer(x)')]+'''    lower = layer(x)
    if len(lower) != len(x) or not np.isfinite(lower).all():
        raise ValueError("Invalid lower voice")
    for mult in dict.fromkeys([a.strength] + ([1, 3, 5, 8] if a.all else [])):
        y = mix(x, lower, 0.095 * mult, 0)
        if not np.isfinite(y).all():
            raise ValueError("Nonfinite output")
        dest = d / f"Bill44-x{mult:g}.wav"
        sf.write(dest, y, 24000, subtype="PCM_24")
        print("FX", dest)
    (d / "settings.json").write_text(json.dumps({
        "seed": a.seed if a.wav is None else None, "strength": a.strength,
        "say": a.say, "dry_sha256": digest(d / "dry.wav"), "all": a.all
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0
\n\n'''+src[src.index('def layer('):]
Path('t44/Bill-Voice44.py').write_text(src)
