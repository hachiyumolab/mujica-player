from pathlib import Path
import sys
M=Path(sys.argv[1])
for folder in ['Lockups','Symbol']:(M/folder).mkdir(exist_ok=True)
icon=(M/'Mujica_Icon.svg').read_text().split('>',1)[1].split('</svg>')[0]
sym=icon[icon.index('<path'):]
def make(body,w,h):return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img"><title>Muj¡c@</title>{body}</svg>'
def group(body,x,y,k=1,ky=None):return f'<g transform="translate({x} {y}) scale({k} {ky or k})">{body}</g>'
def ic(x,y,w,body=icon):return group(body,x+30.5*w/42,y+27*w/42,w/42)
def wm(x,y,h,dark=True):
 a=(M/('Wordmark/Mujica_Wordmark_on_'+('dark' if dark else 'light')+'.svg')).read_text()
 return group(group(a[a.index('<g '):a.index('</svg>')],-40,-40),x,y,h/180)
def lock(x,y,k=1,dark=True,vert=False):
 b=ic(65,0,260)+wm(0,300,110,dark) if vert else ic(0,0,224)+wm(272,44.5,135,dark)
 return group(b,x,y,k)
for dark in [True,False]:
 for vert in [True,False]:
  (M/'Lockups'/('Mujica_'+('Vertical' if vert else 'Horizontal')+'_on_'+('dark' if dark else 'light')+'.svg')).write_text(make(lock(0,0,1,dark,vert),391 if vert else 752,410 if vert else 224))
(M/'Symbol/Mujica_Symbol_on_black.svg').write_text(make(ic(0,0,1024,sym),1024,1024))
