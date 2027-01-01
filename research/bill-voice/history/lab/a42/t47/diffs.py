from contour import *
segs=[(.005,.68),(.68,1.35),(1.35,2.104),(2.12,3.33),(3.33,4.36),(4.5,5.25),(5.25,5.6),(5.6,6.305)]
refs=[(.182,.96),(.96,1.715),(1.715,2.646),(2.646,3.946),(3.946,5.10),(5.11,5.955),(5.955,6.405),(6.405,7.77)]
def sub(x,s):
 t,h,u,w,e=marks(x)
 out=[]
 for a,b in s:
  v=(t>=a)&(t<b)&u
  out.append([round(np.median(h[v])),int(round(len(h[v])*5))])
 return np.array(out)[:,0]
if __name__=='__main__':
 tar=inp('ref');buf=bands(ltas(tar[:-30000]))
 for n in ['ref','dry','46B','47A','lead']:
  x=inp(n)
  s=refs if n=='ref' else segs if n in ['dry','46B'] else warp(segs)
  print(n,sub(x,s))
  print((bands(ltas(x))-buf).round(1))
 print('overall target',buf.round(1));print(edges[:-1])
 print('window times',warp(segs))
