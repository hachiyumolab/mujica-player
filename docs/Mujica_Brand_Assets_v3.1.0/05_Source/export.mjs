import sharp from 'sharp'
import fs from 'node:fs'
const d=process.argv[2], master=d+'/01_Master/Mujica_Icon.svg',out=d+'/02_Icons/',imgs={}
for(const n of [16,20,24,32,40,48,64,96,128,180,192,256,512,1024]){
 const png=await sharp(master,{density:144}).resize(n,n).png().toBuffer()
 fs.writeFileSync(out+'PNG/Mujica_'+n+'.png',png);imgs[n]=png
}
let sizes=[16,20,24,32,40,48,64,96,128,256]
let header=Buffer.alloc(6+16*sizes.length),off=header.length;header[2]=1;header[4]=sizes.length
sizes.forEach((n,i)=>{let j=6+16*i;header[j]=header[j+1]=n%256;header[j+4]=1;header[j+6]=32;header.writeUInt32LE(imgs[n].length,j+8);header.writeUInt32LE(off,j+12);off+=imgs[n].length})
fs.writeFileSync(out+'Windows/Mujica.ico',Buffer.concat([header,...sizes.map(n=>imgs[n])]))
let blocks=[Buffer.alloc(8)];for(let [key,n] of Object.entries({icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024,ic11:32,ic12:64,ic13:256,ic14:512})){let h=Buffer.alloc(8);h.write(key);h.writeUInt32BE(imgs[n].length+8,4);blocks.push(h,imgs[n])}
let ic=Buffer.concat(blocks);ic.write('icns');ic.writeUInt32BE(ic.length,4);fs.writeFileSync(out+'macOS/Mujica.icns',ic)
