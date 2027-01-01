from asr42 import *
import sys
model=WhisperModel('sm',device='cpu',compute_type='int8',cpu_threads=3,local_files_only=True)
txt=json.load(open('t47/in/run.json'))['text']
for name in sys.argv[1:]:
 f='t46/ref130.flac' if name=='ref' else ('t47/in/'+name+'.wav' if name in ['44','45','46A','46B','46C','wet','dry'] else 't50/'+name+'.wav')
 x,s=sf.read(f,dtype='float32')
 seg,_=model.transcribe(resample_poly(x,2,3),language='ru',task='transcribe',beam_size=4,temperature=0.,vad_filter=False,condition_on_previous_text=False,max_new_tokens=110,word_timestamps=True)
 words=[(w.word,w.start,w.end,round(float(w.probability),3)) for u in seg for w in u.words]
 text=''.join(w[0] for w in words).strip()
 print(name,errors(norm(json.load(open('t50/run.json'))['rows'][int(name)-1]['text'] if name.isdigit() else txt),norm(text)),text,flush=True)
 Path('t50/'+name+'.json').write_text(json.dumps(words,ensure_ascii=False))
