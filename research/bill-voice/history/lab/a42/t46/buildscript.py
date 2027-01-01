from pathlib import Path
import base64,re
P=Path('t46')
source=Path('t45/Bill-Voice45.py').read_text()
a=source[source.index('import argparse'):source.index('def main()')]
a=re.sub(r'\bS\b','SOURCE',a)
f=source[source.index('def layer('):source.index('def prosody(')]
u=(P/'utility.py').read_text().split('import base64')[1].split('def loudness')[1]
r=(P/'render.py').read_text().split('def power(')[1]
head='''"""Bill-Voice46. Uses the user's existing Train41 setup. No installs or uploads."""
import io, base64, zipfile
'''
text='Круг работает, только если взяться за руки! И при этом здесь все, кто для меня опасен, так что я всех разом и уничтожу!'
src=head+a+f+'\nmatch=same\n'+'\ndef power('+r+'\ndef loudness'+u+'\n'+(P/'main.txt').read_text()+'\nDEFAULT='+repr(text)+'\nHTML='+repr((P/'player.html').read_text())+'\nREF='+repr(base64.b64encode((P/'ref130.flac').read_bytes()).decode())+'\nif __name__=="__main__":\n    sys.exit(main())\n'
assert 'S=24000' in src and 'SOURCE / "engine.py"' in src
Path('/mnt/data/Bill-Voice46.py').write_text(src)
