from asr42 import *
model=WhisperModel('sm',device='cpu',compute_type='int8',cpu_threads=2,local_files_only=True)
for path in ['/mnt/data/Bill-46B.wav','t46/ref130.flac','t46/Qwen-45.wav','t46/Qwen-46C.wav']:
 x,s=sf.read(path,dtype='float32')
 seg,_=model.transcribe(resample_poly(x,2,3),language='ru',task='transcribe',beam_size=4,temperature=0.,vad_filter=False,condition_on_previous_text=False,max_new_tokens=115)
 print(path,''.join(v.text for v in seg).strip(),flush=True)
