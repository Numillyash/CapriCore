from env29 import *
Y=np.load('stp29.npy')
if __name__=='__main__':
 import matplotlib.pyplot as plt
 fig,axs=plt.subplots(3,4,figsize=(13,7),layout='constrained')
 for j,(A,step) in enumerate(zip(Y.mean(0),[3,2,2])):
  for ax,(u,v,name) in zip(axs[j],[(0,1,'L-R'),(2,3,'M-S'),(4,4,'M-M'),(5,5,'S-S')]):
   y=np.r_[A[1:,v][::-1,::-1],A[:,u]]
   ax.imshow(y.T,extent=(-93,93,-260*step,260*step),origin='lower',aspect='auto',cmap='inferno',vmin=-.012,vmax=.055);ax.set_ylim(-180,180);ax.set_title(name)
   T=y[:,260:];ix,k=np.unravel_index(T.argmax(),T.shape);print(j,name,6*(ix-15),k*step,round(T[ix,k],3),'maxS',6*(y[:,260].argmax()-15))
 fig.savefig('sth29.png')
