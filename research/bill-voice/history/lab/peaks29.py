from full29 import *
X=np.load('full29.npy')
lag=np.array([0,69,379,1025,1093,1456,1525,1937,2006,2607,2676,3041,3109,3137,3828,3896,4172,4241,4673,4742,5112,5181,6762])
if __name__=='__main__':
 for k in [0,1,4,5]:
  print(K[k],np.round(X[:,k,:13].mean(0),3))
 print(np.round(1000*X[:,:,lag].mean(0).T,1))
 print('samples')
 print(np.round(1000*np.c_[X[:,4,lag[[3,4,7,8,11,12,16,17,20,21]]],X[:,5,lag[[5,6,9,10,14,15,18,19]]]]).astype(int))
