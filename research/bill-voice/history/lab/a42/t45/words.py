from asr42 import *
from inspect45 import *
model=WhisperModel('sm',device='cpu',compute_type='int8',cpu_threads=2,local_files_only=True)
for f in [ori,dry,fx,'Bill-Turbo39/b/34.wav']:
 seg,_=model.transcribe(resample_poly(read(f).astype('float32'),2,3),language='ru',task='transcribe',beam_size=4,temperature=0.,vad_filter=False,condition_on_previous_text=False,word_timestamps=True,max_new_tokens=70)
 print(f,[(w.word,w.start,w.end) for s in seg for w in s.words],flush=True)
