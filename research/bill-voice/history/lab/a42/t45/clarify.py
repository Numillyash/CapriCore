from finish import *
def detail(x,klevel,hi):
 # spectral correction for /a/ in the three repetitions
 t=np.arange(len(x))/S
 w=signal.firwin2(321,[0,350,770,1050,1240,1850,2100,2680,3100,3400,3800,4040,4450,4900,6300,12000],10**(hi*np.array([0,0,-1.7,-1,1.2,.3,-1.1,-1.9,1,3.8,5.5,4.7,0,-2,-1,0])/20),fs=S)
 win=sum(np.interp(t,[a-.02,a+.012,b,b+.035],[0,1,1,0]) for a,b in [(.09,.27),(.57,.687),(.999,1.165)])
 y=x+win*(signal.fftconvolve(x,w,mode='same')-x)
 # release from same dry word in Qwen's 3rd 'tak', from original synthetic take only
 release=band(read(dry),850,9500)[round(.821*S):round(.878*S)]
 release*=signal.windows.tukey(len(release),.46)
 for a,fac,rate in [(.372,1,1.04),(.78,1.13,.895),(1.232,.68,1.)]:
  v=np.interp(np.arange(0,len(release)-1,rate),np.arange(len(release)),release)
  i=round(a*S)-np.argmax(abs(v))
  y[i:i+len(v)]+=klevel*fac*v
 return same(x,y)
if __name__=='__main__':
 x=process(read('t45/case.wav'))
 for i,(l,h) in enumerate([(4.7,1),(7,1.16),(3.25,.84),(0,1.0)]):
  y=detail(x,l,h)
  sf.write(f't45/d{i}.wav',y,S,subtype='PCM_24')
  print(i,compact(y,TC)[13:17],compact(y,TC)[-1],compact(y)[:4])
