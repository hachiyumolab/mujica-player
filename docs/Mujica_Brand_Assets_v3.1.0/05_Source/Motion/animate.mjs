import fs from 'node:fs';
import sharp from 'sharp';
const [shapes,circles]=JSON.parse(fs.readFileSync('paths.json'));
const soft=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)};
const times={outer:1.05,inner:1.3,face:2.45,eye:3.28,front:4,crown:4.55,band0:5.65,band1:5.95,band2:6.1,note:7.32}
function frame(t){
 let s='<svg width="960" height="720" viewBox="0 0 960 720" xmlns="http://www.w3.org/2000/svg"><rect width="960" height="720" fill="#101010"/><g transform="translate(655 '+(375+100*soft((t-8.1)/1.3))+') scale('+(14.65+3.6*soft((t-8.1)/1.3))+')" stroke-linecap="round" stroke-linejoin="round">';
 const progress=(start,duration)=>soft((t-start)/duration)
 const trace=([d,l],c,w,a,b)=>a>0&&b>0?'<path d="'+d+'" fill="none" stroke="'+c+'" opacity="'+b+'" stroke-width="'+w+'" stroke-dasharray="'+(a*l)+' '+(l*1.1)+'"/>':''
 for(const [k,p] of Object.entries(shapes))s+=trace(p,'#a6a6ac',.076,1,.62*(1-progress(6.9,.5)))
 s+='<g opacity="'+(1-progress(7.1,.95))+'">'
 for(let i=0;i<circles.length;i++){
 const a=progress([0,.2,.42,1.72,1.9,3.55,4.9,5.08,5.27][i],1)
 s+=trace(circles[i],'#ff5359',.065,a,.94)
 }
 for(const [j,[x,y,X,Y]] of [[-24,6,10,6],[-8,-23,-8,10],[-24,-12.75,10,-12.75],[-26,3,-14,-14],[-12.5,-18.614,4.165,-8],[0,0,1.884,-7.775],[0,0,-2.461,-7.612]].entries()){
 let a=progress([.55,.94,1.48,3.48,3.93,5.21,5.33][j],.58)
 s+='<path stroke="#ff585d" stroke-width=".05" stroke-dasharray=".22 .23" d="M'+x+' '+y+'L'+(x+(X-x)*a)+' '+(y+(Y-y)*a)+'"/>'
 }
 s+='</g>'
 for(let k of Object.keys(times)){
 const p=shapes[k],a=times[k],f=progress(a+(k=='note'?.96:.61),.45),c=['eye','inner'].includes(k)?'#101010':k=='note'?'#FFC24B':'#FFFFFF'
 if(f)s+='<path d="'+p[0]+'" fill="'+c+'" opacity="'+f+'"/>'
 s+=trace(p,k=='inner'?'#ff525a':c,.112,progress(a,k=='note'?1.05:.71),1-f)
 }
 return Buffer.from(s+'</g></svg>')
}
for(let i=0;i<220;i+=5)await Promise.all(Array.from({length:5},(_,k)=>sharp(frame((i+k)/20)).png({compressionLevel:2}).toFile('frames/'+String(i+k).padStart(3,'0')+'.png')))
