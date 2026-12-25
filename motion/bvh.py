import numpy as np
def load(path):
    t=open(path).read().split(); i=0; J=[]; stack=[]; par=-1
    while t[i]!='MOTION':
        w=t[i]
        if w in('ROOT','JOINT'): J.append(dict(name=t[i+1],parent=stack[-1] if stack else -1,ch=[])); cur=len(J)-1; i+=2
        elif w=='End': J.append(dict(name=J[stack[-1]]['name']+'_end',parent=stack[-1],ch=[])); cur=len(J)-1; i+=2
        elif w=='{': stack.append(cur); i+=1
        elif w=='}': stack.pop(); i+=1
        elif w=='OFFSET': J[cur]['off']=np.array([float(x) for x in t[i+1:i+4]]); i+=4
        elif w=='CHANNELS': n=int(t[i+1]); J[cur]['ch']=t[i+2:i+2+n]; i+=2+n
        else: i+=1
    n=int(t[i+2]); dt=float(t[i+5]); d=np.array(t[i+6:],float).reshape(n,-1)
    P=np.zeros((n,len(J),3)); R=np.zeros((n,len(J),3,3)); c=0
    for k,j in enumerate(J):
        off=np.tile(j['off'],(n,1)); r=np.tile(np.eye(3),(n,1,1))
        for ch in j['ch']:
            v=d[:,c]; c+=1
            if ch.endswith('position'): off[:,'XYZ'.index(ch[0])]+=v if j['parent']<0 else 0
            else:
                a=np.radians(v); C,S=np.cos(a),np.sin(a); m=np.tile(np.eye(3),(n,1,1)); x='XYZ'.index(ch[0]); p,q=(x+1)%3,(x+2)%3
                m[:,p,p]=C;m[:,q,q]=C;m[:,p,q]=-S;m[:,q,p]=S; r=r@m
        if j['parent']<0: P[:,k]=off; R[:,k]=r
        else: pr=R[:,j['parent']]; P[:,k]=P[:,j['parent']]+np.einsum('nij,nj->ni',pr,off); R[:,k]=pr@r
    return [j['name'] for j in J],[j['parent'] for j in J],P,R,dt
