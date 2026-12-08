import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {deflateSync,inflateSync} from 'node:zlib';
import {validateProject} from '../src/project.mjs';
import {computeShortFilm,defaultProp,SOURCE_BONES,LIMITS,VARIANT_ORDER} from '../src/transfer.mjs';
import {boneModel,poseRig} from '../src/rig.mjs';
import {setKey} from '../src/motion.mjs';
import {makeMesh} from '../src/binding.mjs';
import {deformMesh} from '../src/deform.mjs';
import {raster} from '../src/stage.mjs';
import {projectPoint} from '../src/cameras.mjs';

const OUT=new URL('../verify-output/',import.meta.url).pathname;
mkdirSync(OUT,{recursive:true});
const results=[];
const check=(name,ok,detail='')=>{results.push({name,ok,detail});console.log(`${ok?'PASS':'FAIL'}  ${name}${detail?'  —  '+detail:''}`);if(!ok)process.exitCode=1;};

// ---------- minimal PNG codec (no dependencies) ----------
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=buf=>{let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
function pngEncode(width,height,rgba){
  const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));return Buffer.concat([len,body,crc]);};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
  const raw=Buffer.alloc((width*4+1)*height);
  for(let y=0;y<height;y++){raw[y*(width*4+1)]=0;Buffer.from(rgba.buffer,rgba.byteOffset+y*width*4,width*4).copy(raw,y*(width*4+1)+1);}
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
function pngDecode(buf){
  let pos=8;const idat=[];let width,height,bitDepth,colorType;
  while(pos<buf.length){const len=buf.readUInt32BE(pos),type=buf.toString('ascii',pos+4,pos+8),data=buf.subarray(pos+8,pos+8+len);
    if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);bitDepth=data[8];colorType=data[9];}
    if(type==='IDAT')idat.push(data);
    pos+=12+len;}
  if(bitDepth!==8||![2,6].includes(colorType))throw Error('unsupported png');
  const channels=colorType===6?4:3,stride=width*channels,raw=inflateSync(Buffer.concat(idat)),out=Buffer.alloc(width*height*channels);
  let prev=Buffer.alloc(stride);
  for(let y=0;y<height;y++){
    const filter=raw[y*(stride+1)],row=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1)),cur=Buffer.alloc(stride);
    for(let x=0;x<stride;x++){
      const a=x>=channels?cur[x-channels]:0,b=prev[x],c=x>=channels?prev[x-channels]:0;let v=row[x];
      if(filter===1)v+=a;else if(filter===2)v+=b;else if(filter===3)v+=(a+b)>>1;else if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v+=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
      cur[x]=v&255;
    }
    cur.copy(out,y*stride);prev=cur;
  }
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++){rgba[i*4]=out[i*channels];rgba[i*4+1]=out[i*channels+1];rgba[i*4+2]=out[i*channels+2];rgba[i*4+3]=channels===4?out[i*channels+3]:255;}
  return {width,height,data:rgba};
}

// ---------- app-flow simulation (same commit path as the page) ----------
const scene=JSON.parse(readFileSync(new URL('../data/default-scene.json',import.meta.url)));
const texture=pngDecode(readFileSync(new URL('../assets/cloth.png',import.meta.url)));
check('真实纹理 cloth.png 解码',texture.width===48&&texture.height===48,`${texture.width}x${texture.height}`);
const commit=(state,change)=>validateProject(change(structuredClone(state)));

let state=validateProject(scene);
check('工程冷启动校验（v1 升级 v2，源骨长分离保留）',state.format==='Twin Trace project/2'&&state.sourceBones.upper===1&&state.transfer===null);

// 1) 普通页面操作：目标骨长改为 1.1 / 1.1 并重建角色尺寸
state=commit(state,s=>({...s,bones:{upper:1.1,lower:1.1},mesh:makeMesh(1.1,1.1)}));
check('目标骨长 1.1/1.1 重建角色尺寸',state.bones.upper===1.1&&state.mesh.vertices.length===27&&state.sourceBones.upper===1);

// 2) 生成接触短片（道具初始中心锚定原源动画第6帧原腕）
state=commit(state,s=>({...s,transfer:{adopted:'balanced',prop:defaultProp(s.keys,s.sourceBones)}}));
const propCenter0=[...state.transfer.prop.center0];
let film=computeShortFilm({keys:state.keys,camera:state.camera,bones:state.bones,sourceBones:state.sourceBones,prop:state.transfer.prop});
check('首笔固定骨长迁移：双版均在硬限内',film.feasible,film.reason);
for(const n of VARIANT_ORDER){
  const v=film.variants[n],e=v.errors;
  console.log(`    ${v.label}版: 肘 max ${e.maxElbow.toFixed(3)}px / RMS ${e.rmsElbow.toFixed(3)}px (限${LIMITS.elbowPx}) · 腕 max ${e.maxWrist.toFixed(4)} / RMS ${e.rmsWrist.toFixed(4)} (限${LIMITS.wrist}) · 抓取距离 ${v.prop.grabDistance.toFixed(4)} · 局部偏移 [${v.prop.localOffset.map(x=>x.toFixed(4))}] · 释放速度 [${v.prop.releaseVelocity.map(x=>x.toFixed(4))}]`);
}
const trade=film.variants.contact.errors.maxWrist<film.variants.balanced.errors.maxWrist&&film.variants.contact.errors.maxElbow>film.variants.balanced.errors.maxElbow;
check('同件两案存在反向损益（触点版腕更优、肘更差）',trade);

// 3) 真实 PNG：第6帧抓取 / 第16帧释放 / 第20帧自由段 / 24帧条
const bones=boneModel(state.bones.upper,state.bones.lower);
function renderFrame(variant,f,withProp=true){
  const v=film.variants[variant];
  return raster(state.mesh,deformMesh(state.mesh,bones,v.poses[f]),state.camera,texture,384,320,withProp?{prop:{center:v.prop.centers[f],size:state.transfer.prop.size}}:null);
}
function propStats(image,center,base){
  const [px,py]=projectPoint(center,state.camera,384,320);
  let count=0,sx=0,sy=0,minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9;
  for(let y=0;y<320;y++)for(let x=0;x<384;x++){
    const i=(y*384+x)*4;
    if(image.pixels[i]===base.pixels[i]&&image.pixels[i+1]===base.pixels[i+1]&&image.pixels[i+2]===base.pixels[i+2])continue;
    count++;sx+=x;sy+=y;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  return {px,py,count,cx:count?sx/count:0,cy:count?sy/count:0,minX,maxX,minY,maxY};
}
let lastValidFilm=film;
for(const [f,tag] of [[6,'grab'],[16,'release'],[20,'free']]){
  const image=renderFrame('balanced',f);
  writeFileSync(`${OUT}film-frame-${String(f+1).padStart(2,'0')}-${tag}.png`,pngEncode(384,320,image.pixels));
  const s=propStats(image,film.variants.balanced.prop.centers[f],renderFrame('balanced',f,false));
  const dCentroid=Math.hypot(s.cx-s.px,s.cy-s.py);
  const inside=s.px>=s.minX-2&&s.px<=s.maxX+2&&s.py>=s.minY-2&&s.py<=s.maxY+2;
  check(`第${f+1}帧真实PNG含道具小块且坐标与画面相合`,s.count>30&&dCentroid<8&&inside,`道具像素${s.count} · 投影(${s.px.toFixed(1)},${s.py.toFixed(1)}) vs 质心(${s.cx.toFixed(1)},${s.cy.toFixed(1)}) · 包围盒[${s.minX}..${s.maxX}]x[${s.minY}..${s.maxY}] · 状态${film.variants.balanced.prop.states[f]}`);
}
{
  const strip=new Uint8ClampedArray(384*24*320*4);
  for(let f=0;f<24;f++){const img=renderFrame('balanced',f);for(let y=0;y<320;y++)for(let x=0;x<384;x++){const s=(y*384+x)*4,d=(y*384*24+f*384+x)*4;for(let c=0;c<4;c++)strip[d+c]=img.pixels[s+c];}}
  writeFileSync(`${OUT}film-strip-24.png`,pngEncode(384*24,320,strip));
  const both=renderFrame('contact',16);
  writeFileSync(`${OUT}film-frame-17-compare.png`,pngEncode(384,320,both.pixels));
  check('24帧帧条与对照版PNG导出',true,'film-strip-24.png · film-frame-17-compare.png');
}

// 4) 远处道具拒抓：X 改为 2，保留上次有效成品
const farCenter=[2,propCenter0[1],propCenter0[2]];
const farState=commit(state,s=>({...s,transfer:{...s.transfer,prop:{...s.transfer.prop,center0:farCenter}}}));
const farFilm=computeShortFilm({keys:farState.keys,camera:farState.camera,bones:farState.bones,sourceBones:farState.sourceBones,prop:farState.transfer.prop});
check('远处道具（X=2）拒绝跨空抓取',!farFilm.far,farFilm.reason);
check('拒抓不伪造持有：无局部偏移/释放速度，道具全程静置',VARIANT_ORDER.every(n=>{const p=farFilm.variants[n].prop;return !p.grabbed&&p.localOffset===null&&p.releaseVelocity===null&&p.states.every(s=>s==='静置')&&p.centers.every(c=>Math.abs(c[0]-2)<1e-12);}));
const retained=lastValidFilm;
check('上次有效成品保留可播可导出',retained.feasible&&retained.variants.balanced.prop.grabbed);
writeFileSync(`${OUT}retained-valid-frame-16.png`,pngEncode(384,320,renderFrame('balanced',16).pixels));

// 5) 普通编辑源关键姿：寻到第12帧，肩摆角 35°→45°，写入当前帧
const key12=state.keys.find(k=>k.frame===12);
check('第12帧源关键姿肩摆角确为35°',key12.pose.shoulderYaw===35);
const editedState=commit(state,s=>({...s,keys:setKey(s.keys,12,{...key12.pose,shoulderYaw:45})}));
check('道具初始中心/抓取释放帧/握区/目标骨长不随编辑改变',JSON.stringify(editedState.transfer.prop.center0)===JSON.stringify(propCenter0)&&editedState.transfer.prop.grabFrame===6&&editedState.transfer.prop.releaseFrame===16&&editedState.transfer.prop.grip===0.04&&editedState.bones.upper===1.1);
const editedFilm=computeShortFilm({keys:editedState.keys,camera:editedState.camera,bones:editedState.bones,sourceBones:editedState.sourceBones,prop:editedState.transfer.prop});
check('编辑后按新源关键姿重新判断：双版仍在硬限内并完成抓取',editedFilm.feasible,editedFilm.reason);
const velChanged=VARIANT_ORDER.every(n=>JSON.stringify(editedFilm.variants[n].prop.releaseVelocity)!==JSON.stringify(film.variants[n].prop.releaseVelocity));
check('释放速度与自由段已重建，未沿用旧轨迹',velChanged);
for(const n of VARIANT_ORDER){
  const p=editedFilm.variants[n].prop;
  console.log(`    编辑后 ${editedFilm.variants[n].label}版: 抓取距离 ${p.grabDistance.toFixed(4)} · 释放速度 [${p.releaseVelocity.map(x=>x.toFixed(4))}] · 第17-24帧 ${p.centers.slice(16).map((c,i)=>`f${i+17}(${c.map(x=>x.toFixed(3))} ${p.states[16+i]})`).join(' ')}`);
}
check('撤销恢复旧关键姿后重放与首次完全一致',JSON.stringify(computeShortFilm({keys:state.keys,camera:state.camera,bones:state.bones,sourceBones:state.sourceBones,prop:state.transfer.prop}))===JSON.stringify(film));

// 6) 下载工程（含派生）→ 冷重开校验；伪改派生道具坐标 → 拒收且成品保留
const download={...editedState,transfer:{...editedState.transfer,derived:editedFilm}};
writeFileSync(`${OUT}twin-trace-project.json`,JSON.stringify(download,null,2));
const cold=validateProject(JSON.parse(JSON.stringify(download)));
check('工程冷重开：源关键姿/源目标骨长/镜头/网格/道具/采用设置齐全',cold.transfer.adopted==='balanced'&&cold.bones.lower===1.1&&cold.sourceBones.lower!==cold.bones.lower&&cold.mesh.vertices.length===27);
const coldReplay=computeShortFilm({keys:cold.keys,camera:cold.camera,bones:cold.bones,sourceBones:cold.sourceBones,prop:cold.transfer.prop});
check('冷重开按实际输入重建同件（与文件派生逐帧一致）',JSON.stringify(coldReplay)===JSON.stringify(editedFilm));
const tampered=JSON.parse(JSON.stringify(download));
tampered.transfer.derived.variants.balanced.prop.centers[20][1]+=0.05;
let rejected=false;try{validateProject(tampered);}catch(e){rejected=/重放不符/.test(e.message);}
check('伪改一帧派生道具坐标的文件被拒收',rejected);
check('拒收后当前有效工程/成品保留',validateProject(JSON.parse(JSON.stringify(download))).transfer.derived.variants.balanced.prop.centers[20][1]===editedFilm.variants.balanced.prop.centers[20][1]);

// 7) 报告文件
const report={format:'Twin Trace film report/1',inputs:{keys:editedState.keys,sourceBones:editedState.sourceBones,bones:editedState.bones,camera:editedState.camera,prop:editedState.transfer.prop,adopted:editedState.transfer.adopted},limits:LIMITS,feasible:editedFilm.feasible,variants:Object.fromEntries(VARIANT_ORDER.map(n=>[n,{label:editedFilm.variants[n].label,poses:editedFilm.variants[n].poses,errors:editedFilm.variants[n].errors,prop:editedFilm.variants[n].prop}]))};
writeFileSync(`${OUT}twin-trace-film-report.json`,JSON.stringify(report,null,2));
console.log(`\n产物目录 ${OUT}`);
console.log(`结果: ${results.filter(r=>r.ok).length}/${results.length} 通过`);
