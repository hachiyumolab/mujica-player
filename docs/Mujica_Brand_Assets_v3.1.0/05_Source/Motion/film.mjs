import {createCanvas,Path2D} from '@napi-rs/canvas'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const read=f=>JSON.parse(fs.readFileSync(f+'.json'))
const seq=read('seq'),why={},art=read('P'),ch=[...new Set(seq.map(s=>s.ch))],FPS=20,W=1600,H=900
const canvas=createCanvas(W,H),ctx=canvas.getContext('2d'),red='#ff565c',gold='#ffc24b',bg='#101010',white='#ffffff'
const soft=x=>{x=Math.max(0,Math.min(x,1));return x*x*(3-2*x)}
let start=0,chapters=[]
const measure=(s,size,w='normal')=>{ctx.font=w+' '+size+'px "Noto Sans CJK JP"';return ctx.measureText(s).width}
for(let [i,s] of seq.entries()){
 s.i=i;s.group=ch.indexOf(s.ch);s.path=new Path2D(s.d||'M0 0');s.fill=['white','black','gold'].includes(s.kind)
 
 s.l=[0];for(let j=1;j<s.pts.length;j++)s.l.push(s.l.at(-1)+Math.hypot(...s.pts[j].map((x,k)=>x-s.pts[j-1][k])))
}

let cuts=fs.readFileSync('cuts.txt','utf8').trim().split('\n').map((row,k)=>{
 let [sec,ids,title,...desc]=row.split('|'),g=ids.split(' ').map(a=>a.split(',').map(Number)),d=seq[g[0][0]-1],group=d.group
 if(!k||chapters.at(-1).title!==d.ch)chapters.push({start,title:d.ch})
 let c={start,frames:sec*FPS,group,ch:d.ch,title,desc,g,k,cam:d.cam}
 start+=c.frames
 for(let line of desc)if(measure(line,26)>590)console.log('width',line)
 return c
})
for(let id of [55,68,85])seq[id-1].pts.reverse()
for(let d of seq){d.l=[0];for(let j=1;j<d.pts.length;j++)d.l.push(d.l.at(-1)+Math.hypot(...d.pts[j].map((x,k)=>x-d.pts[j-1][k])))}
fs.writeFileSync('chapters.txt',';FFMETADATA1\ntitle=Muj¡c@  作図の手順\nartist=HachiyumoLab\n'+chapters.map((c,i)=>'[CHAPTER]\nTIMEBASE=1/20\nSTART='+c.start+'\nEND='+(chapters[i+1]?.start??start)+'\ntitle='+c.title+'\n').join(''))
console.log(start/FPS,chapters)
function text(t,x,y,size,c,bold=false,align='left'){
 ctx.font=(bold?'bold ':'normal ')+size+'px "Noto Sans CJK JP"';ctx.fillStyle=c;ctx.textAlign=align;ctx.fillText(t,x,y)
}
const num=(n,len=2)=>String(n).padStart(len,'0')
function mark(s,scale,age){
 let [x,y]=s.at;ctx.save();ctx.translate(x,y);ctx.scale(1/scale,1/scale)
 ctx.fillStyle=age===0?gold:red;ctx.beginPath();ctx.arc(0,0,age===0?6:4,0,7);ctx.fill()
 let dx=[53,66,22,27,35,37,48,50,62,80].includes(s.i+1)?-24:22,dy=[1,17,35,48,51,64,79,80,89].includes(s.i+1)?28:-12
 ctx.font='bold 22px "Noto Sans CJK JP"';ctx.textAlign='center';ctx.lineWidth=5;ctx.strokeStyle=bg;ctx.strokeText(s.tag,dx,dy);ctx.fillStyle=age===0?gold:white;ctx.fillText(s.tag,dx,dy);ctx.restore()
}
function render(s,f){
 let t=f/FPS,finish=s.k===29,zoom=finish?soft(t/1.2):0
 let cam=s.cam
 if(s.k===21)cam=[0,-6,23]
 if(s.k>=23&&s.k<=27)cam=[-9,-12,24]
 let [cx,cy,width]=cam,scale=770/width
 if(finish){cx=-9.5;cy=-6.5;scale=18.8+zoom*2.1}
 ctx.resetTransform();ctx.globalAlpha=1;ctx.fillStyle=bg;ctx.fillRect(0,0,W,H)
 ctx.save();ctx.beginPath();ctx.rect(0,0,915,H);ctx.clip()
 if(finish){ctx.restore();ctx.save()}
 ctx.translate(465+335*zoom,450);ctx.scale(scale,scale);ctx.translate(-cx,-cy)
 ctx.lineCap='round';ctx.lineJoin='round'
 function paint(d,p,age){
  const kind=d.kind
  if(!p)return
  if(d.fill){ctx.globalAlpha=p;ctx.fillStyle=kind==='black'?bg:kind==='gold'?gold:white;ctx.fill(d.path);return}
  if(kind==='point'){ctx.globalAlpha=p;mark(d,scale,age);return}
  let guide=['circle','guide'].includes(kind),active=!age
  ctx.globalAlpha=active?1:guide?.66:kind==='temp'?.52:1
  ctx.strokeStyle=kind==='note'?gold:guide?red:kind==='temp'?'#c1c6cf':white
  ctx.lineWidth=(active?4:guide?1.9:2.7)/scale
  ctx.setLineDash(kind==='guide'&&!active?[7/scale,6/scale]:[])
  if(!active)ctx.stroke(d.path)
  else{
   let end=d.l.at(-1)*p;ctx.beginPath();ctx.moveTo(...d.pts[0]);let a=d.pts[0]
   for(let j=1;j<d.pts.length;j++){let b=d.pts[j];if(d.l[j]>end){a=b.map((v,k)=>a[k]+(v-a[k])*(end-d.l[j-1])/(d.l[j]-d.l[j-1]));ctx.lineTo(...a);break}ctx.lineTo(...b);a=b}
   ctx.stroke();ctx.fillStyle=gold;ctx.beginPath();ctx.arc(...a,5/scale,0,7);ctx.fill()
  }
  ctx.setLineDash([])
 }

 let statuses=new Map()
 for(let c of cuts.slice(0,s.k+1)){
  for(let [j,list] of c.g.entries())for(let n of list){
   let p=c===s?soft((f-4-j*(s.frames*.62)/c.g.length)/(s.frames*.69/c.g.length)):1
   statuses.set(n,[p,s.k-c.k])
  }
 }
 for(let [n,[p,age]] of statuses){
  let d=seq[n-1]
  if(d.fill)paint(d,p,age)
 }
 if(!finish){
 for(let [n,[p,age]] of statuses){
  let d=seq[n-1]
  if(d.fill||d.kind==='point')continue
  if(['circle','guide'].includes(d.kind)){
   if((d.group===s.group&&age<=3)||(n===5&&s.group<=2)||(n===12&&s.k<=6))paint(d,p,age)
  }else{
   let end=n<=43?44:n<=46?47:n<=55?56:n<=68?69:n<=85?103:n<=101?108:n+1
   if((statuses.get(end)?.[0]||0)<.97)paint(d,p,age)
  }
 }
 for(let [n,[p,age]] of statuses){let d=seq[n-1];if(d.kind==='point'&&((age<=1&&d.group===s.group)||n===11&&s.k===6||n===22&&s.k===7||[1,9,13,14].includes(n)&&s.k===4))paint(d,p,age)}
 }
 ctx.restore()
 if(finish){ctx.globalAlpha=soft((t-.8)/.6);text('Muj¡c@',800,860,42,gold,true,'center');return}
 ctx.globalAlpha=1
 text('Muj¡c@',943,113,42,white,true)
 text('HachiyumoLab',1534,111,22,'#b3b3b7',false,'right')
 text(num(s.group+1)+'    '+s.ch,945,228,27,gold,true)
 text(num(s.k+1)+' / 30',1535,228,23,'#b9b9bc',false,'right')
 ctx.fillStyle='#363636';ctx.fillRect(945,257,590,3);ctx.fillStyle=gold;ctx.fillRect(945,257,590*(s.k+1)/30,3)
 let enter=soft((f+1)/5)
 ctx.save();ctx.translate((1-enter)*32,0);ctx.globalAlpha=enter
 text(s.title,942,388,39,white,true)
 for(let [j,l] of s.desc.entries())text(l,943,482+46*j,26,'#eeeeef')
 ctx.restore()
 text('1u = イヤーパッドの直径の 1/16',945,794,21,'#a9a9ad')
}
let part=Number(process.argv[2]??-1)
if(part<0){for(let s of cuts){render(s,s.frames-1);fs.writeFileSync('test/'+num(s.k+1)+'.jpg',canvas.toBuffer('image/jpeg',92))}}
else{
const proc=spawn('ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1600x900','-r','20','-i','-','-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast','-threads','2','-crf','16','-g','40','part'+part+'.mp4'],{stdio:['pipe','inherit','inherit']})

for(let s of cuts.filter(s=>s.group===part)){
 let prev=-1,buf
 for(let j=0;j<s.frames;j++){
 let f=Math.min(j,s.k===29?32:Math.ceil(s.frames*.71)+5)
 if(f!==prev){render(s,f);buf=Buffer.from(canvas.data());prev=f}
 if(!proc.stdin.write(buf))await once(proc.stdin,'drain')
}}
proc.stdin.end();await once(proc,'exit')}
