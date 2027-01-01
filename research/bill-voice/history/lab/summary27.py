from look import *
b=np.load('cal.npy')
def cv(A,k):
 j=round(k/3)
 r=4 if k<36 else 10 if k<90 else 15
 return A[...,j-1:j+2].mean(-1)-.5*(A[...,j-r-1:j-r+2].mean(-1)+A[...,j+r-1:j+r+2].mean(-1))
if __name__=='__main__':
 for h,k in enumerate([25,50,75,100,150,200,300]):
  a=cv(b[:,:],k);D=a[:,1+h*2:3+h*2]-a[:,:1]
  print(k,'raw', np.round(np.percentile(a[:,0],[10,50,90]),3),'diff',np.round(np.median(D,0),3),(D>0).sum(0))
 for j in [slice(33),slice(33,None)]:
  print('profile',np.round(b[j,0].mean(0)[::3][:40],3))
