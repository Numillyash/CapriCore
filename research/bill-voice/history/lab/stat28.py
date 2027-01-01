from result28 import *
def auc(x,y):
 h=x[:,None]-y[None,:]
 return np.mean((h>0)+.5*(h==0))
for eps in [ep[:1],ep[1:3],ep[3:]]:
 l,t,m,s=pack(eps)
 for mask in [l>0,l==0]:
  keep=mask&(s[:,8]>-65)&(m[:,8]>-65)
  print(eps,mask.sum(),keep.sum(),'sign',sum(keep&(m[:,4]<0)&(s[:,4]>0)),'contrast',sum(keep&(m[:,4]<-.015)&(s[:,4]>0)), 'side amplitude median',np.median((m-s)[keep,8]),'mid vs side',np.round(np.median(np.c_[m[:,4],s[:,4],m[:,6:8]][keep],0),4),'hz',sum(keep&(m[:,6]>.015)&(m[:,7]>.015)))
 print('auc',auc(m[l>0,0],m[l==0,0]),'sidemid',auc((s-m)[l>0,4],(s-m)[(l==0)&(s[:,8]>-65),4]))
 if len(eps)==2:
  print('strongest other',[(float(t[j]),round(m[j,4],3),round(s[j,4],3),round(m[j,8]-s[j,8],1)) for j in np.flatnonzero((l==0)&(m[:,4]<-.015)&(s[:,4]>0)&(s[:,8]>-65))])
 if 'S01E19' in eps:
  for mask in [l>0,l==0,(l==0)&(m[:,9]>=.5)&(m[:,10]>260)&(m[:,8]>-34)]:
   print('s1',mask.sum(),sum(mask&(m[:,1]>.025)),sum(mask&(m[:,1]>.025)&(m[:,0]>.025)),np.round(np.median(m[mask,:3],0),4))
  for j in np.flatnonzero((l==0)&(m[:,0]>.025)|(l>0)&(m[:,0]<=.025)|(l==8)):
   a=np.array(d[eps[0]]['items'][j]['mid']['detune']['area'])[:,46:56]
   r,k=np.unravel_index(a.argmax(),a.shape)
   print(int(l[j]),t[j],r*6,32+k*2,round(a.max(),4),m[j,0])
