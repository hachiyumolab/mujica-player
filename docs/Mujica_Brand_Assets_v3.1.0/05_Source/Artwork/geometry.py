from math import *
import json,cmath
from pathlib import Path
from svgpathtools import parse_path
src=json.loads(Path(__file__).with_name('source.json').read_text(encoding='utf-8'))
phi=(1+sqrt(5))/2
def pt(z):return f'{z.real:.8f},{z.imag:.8f}'
def circ(p,r):return 'M'+pt(p+r)+f'A{r},{r} 0 1 0 '+pt(p-r)+f'A{r},{r} 0 1 0 '+pt(p+r)+'Z'
def arc(a,b,r,sw):
 assert abs(b-a)<2*r
 return f'A{r:.9f},{r:.9f} 0 0 {sw} '+pt(b)
def seg(key,fun):
 return ''.join({'moveTo':'M','cubicBezTo':'C','quadBezTo':'Q','lnTo':'L','close':'Z'}[op]+' '.join(pt(fun(complex(x,y)*16)) for x,y in pts) for op,pts in src[key])
def endpoints(k):
 p=parse_path(seg(k,lambda z:z));return [s.start for s in p]
def fit(p,a,b,c,d):return c+(p-a)*(d-c)/(b-a)
def lens(a,b,h,k):
 w=abs(b-a)
 def rad(s):return w*w/(8*s)+s/2
 return 'M'+pt(a)+arc(a,b,rad(h),1)+arc(b,a,rad(k),0)+'Z'
def cross(c,r,d,t):
 v=(d-c)/abs(d-c); a=(r*r-t*t+abs(d-c)**2)/(2*abs(d-c))
 return sorted([c+v*(a+i*sqrt(r*r-a*a)) for i in [1j,-1j]],key=lambda z:z.imag)
def top(c,r,x):return complex(x,c.imag-sqrt(r*r-(x-c.real)**2))
def side(c,r,y,sign=-1):return complex(c.real+sign*sqrt(r*r-(y-c.imag)**2),y)
def design(gold=True):
 # Earmuff center O=0, D=16. Axes right, down.
 D=16; OP=3*D/4; m=OP/2; L=OP/sqrt(3)
 C=-L/2+m*1j; R=abs(C); y8=m-R-8/3; y10=OP+m
 Y=-y10
 Q=-sqrt(100-m*m)+m*1j
 bottom=y10/2; jy=bottom-7
 J=Q.real-sqrt(49-(m-jy)**2)+jy*1j;T=J+7j
 # Face from user: keep expression, replace cheek, trim ear opening
 a=endpoints('顔');p=parse_path(seg('顔',lambda z:z))
 H0=complex(Q.real,-OP-m/8)
 U=cross(0,10,H0,10)[1]
 V=side(H0,10,-10+1/2)
 # lower left jaw start near original chin transition
 K=J-sqrt(49-2.5**2)+2.5j
 face='M'+pt(V)
 for j,s in enumerate(p[:5]):
  A=V if j==0 else s.start; B=K if j==4 else s.end
  if hasattr(s,'control1'):face+='C'+pt(s.control1+A-s.start)+' '+pt(s.control2+B-s.end)+' '+pt(B)
  else:face+='Q'+pt(s.control if j!=4 else K+(K-J)*1j*.16)+' '+pt(B)
 face+=arc(K,T,7,0)+arc(T,Q,7,0)+arc(Q,U,10,1)
 face+=arc(U,V,10,1)+'Z'
 # front hair inner/outer share 2 tips. Crown outer is exact circle.
 F=complex(Q.real-y10,m/2);G=complex(Q.real-m,-OP-2);H=m-1/2
 front=lens(F,G,H,H/(phi**2 if gold else 2.5))
 B=complex(-10/2,-OP); A=top(B,10,B.real-10*3/4);Z=side(B,10,-8,1)
 h=10-sqrt(100-abs(A-Z)**2/4)
 crown=lens(A,Z,h,h/(phi if gold else 1.5))
 # Band endpoints are intersections with the white disk

 E=complex(-OP-0.5,-(10-8));I=complex(-y10+1,m/2)
 re=D-1/2;ri=y10
 W=cross(E,re,0,8)[0]; X=cross(I,ri,0,8)[0]
 B1=top(E,re,-y10-1/2);B3=top(I,ri,-y10+1/4)
 # Two tangent joins and a pointed return
 band='M'+pt(W)+arc(W,B1,re,0)
 def tangent(a,b,r,sw,at):
  mid=(a+b)/2;cc=mid+(1j if sw else -1j)*(b-a)/abs(b-a)*sqrt(r*r-abs(b-a)**2/4)
  return (at-cc)*(1j if sw else -1j)/r
 tip=B3-0.4+0.85j
 c1=B1+1.25*tangent(W,B1,re,0,B1)
 c2=tip-1.4-0.75j
 c3=tip-0.55-0.38j
 c4=B3-0.88*tangent(B3,X,ri,1,B3)
 band+='C'+' '.join(pt(z) for z in [c1,c2,tip])+'C'+' '.join(pt(z) for z in [c3,c4,B3])
 band+=arc(B3,X,ri,1)+'Z'
 # The note is centered on N, using its exact curve bounds
 N0=H0-1+0.5j; nw=OP-1/2
 def place(key,c,width):
  box=parse_path(seg(key,lambda z:z)).bbox()
  center=complex(sum(box[:2])/2,sum(box[2:])/2)
  return seg(key,lambda z:c+(z-center)*width/(box[1]-box[0]))
 note=place('ノート',N0,nw)
 eye=place('目',complex(J.real-1.5,m/8),m+1/4)
 return dict(crown=crown,front=front,band=band,face=face,eye=eye,outer=circ(0,8),inner=circ(0,4),note=note),locals()
def svg(art):
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-30.5 -27 42 42" width="1024" height="1024"><rect x="-30.5" y="-27" width="42" height="42" rx="9" fill="#101010"/>'+''.join(f'<path id="{k}" fill="'+('#FFC24B' if k=='note' else '#101010' if k in ('inner','eye') else '#FFFFFF')+f'" d="{p}"/>' for k,p in art.items())+'</svg>'
