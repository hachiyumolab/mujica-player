from geometry import *
import subprocess,tempfile
from xml.etree import ElementTree as ET
def cut(g):
 o,v=design()
 W=cross(v['E'],v['re'],0,8+g)[0];X=cross(v['I'],v['ri'],0,8+g)[0]
 band='M'+pt(W)+arc(W,v['B1'],v['re'],0)+o['band'][o['band'].index('C'):o['band'].rindex('A')]+arc(v['B3'],X,v['ri'],1)+arc(X,W,8+g,1)+'Z'
 with tempfile.TemporaryDirectory() as tmp:
  a=Path(tmp)/'a.svg';b=Path(tmp)/'b.svg'
  a.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="-30.5 -27 42 42"><path id="strip" d="{band}"/><path id="hole" d="{o["note"]}" fill="black" stroke="black" stroke-width="{4/phi**3}" stroke-linejoin="round"/></svg>')
  subprocess.run(['inkscape',str(a),'--actions=select-by-id:hole;object-stroke-to-path;selection-ungroup;path-union;select-clear;select-all;path-difference;export-filename:'+str(b)+';export-do'],check=True,stderr=subprocess.DEVNULL)
  paths=list(ET.parse(b).iter('{http://www.w3.org/2000/svg}path'))
  assert len(paths)==1,len(paths)
  return parse_path(paths[0].get('d')).continuous_subpaths()
def variant(g):
 o,v=design(); pieces=cut(g); out={}
 for k,d in o.items():
  if k=='band':
   for j,p in enumerate(pieces):# Close the joint with the chord under the white earcup.
    if g==0:
     from svgpathtools import Arc,Line
     for i,seg in enumerate(p):
      if isinstance(seg,Arc) and abs(seg.center)<0.002 and abs(seg.radius.real-8)<0.002:
       p[i]=Line(seg.start,seg.end)
    out['band'+str(j)]=p.d()+' Z'
  else:out[k]=d
 return out
if __name__=='__main__':
    dest=Path(__file__).resolve().parent/'build'
    dest.mkdir(exist_ok=True)
    art=variant(0)
    (dest/'Mujica_Icon.svg').write_text(svg(art), encoding='utf-8')
    print(dest)
