import {FPS,FRAME_COUNT,frameAt} from './motion.mjs';
import {boneModel} from './rig.mjs';
import {deformMesh} from './deform.mjs';
import {raster} from './stage.mjs';
import {LIMITS,VARIANT_ORDER,computeShortFilm} from './transfer.mjs';
import {validateProject} from './project.mjs';
const $=s=>document.querySelector(s);
let state=null,derived=null,texture=null,frame=0,playing=false,playWall=0,playOrigin=0,view='adopted';
async function textureAsset(url){const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return {width:img.width,height:img.height,data:ctx.getImageData(0,0,img.width,img.height).data};}
function message(text,error=false){$('#status').textContent=text;$('#status').classList.toggle('error',error);}
const vec3=v=>`[${v.map(x=>x.toFixed(3)).join(', ')}]`;
function variantName(){return view==='compare'?VARIANT_ORDER.find(v=>v!==state.transfer.adopted):state.transfer.adopted;}
function draw(){
  if(!state||!derived||!texture)return;
  const v=derived.variants[variantName()],bones=boneModel(state.bones.upper,state.bones.lower);
  const image=raster(state.mesh,deformMesh(state.mesh,bones,v.poses[frame]),state.camera,texture,384,320,{prop:{center:v.prop.centers[frame],size:state.transfer.prop.size}});
  const ctx=$('#stage').getContext('2d');
  ctx.putImageData(new ImageData(image.pixels,384,320),0,0);
  ctx.font='11px system-ui';ctx.fillStyle='#e8c87a';ctx.fillText(`${v.label}版 · 道具${v.prop.states[frame]}`,8,14);
  $('#clock').textContent=`${String(frame+1).padStart(2,'0')} / 24 · ${(frame/FPS).toFixed(2)}s`;
  $('#frame').value=frame;
}
function fillPanels(){
  const t=state.transfer;
  $('#metrics').innerHTML=VARIANT_ORDER.map(n=>{const v=derived.variants[n],e=v.errors,tag=n===t.adopted?'已采用':'对照';
    return `<div class="metric-row"><b>${v.label}版</b><span class="tag">${tag}</span> 肘 最大 ${e.maxElbow.toFixed(2)}px / RMS ${e.rmsElbow.toFixed(2)}px（限${LIMITS.elbowPx}） · 腕 最大 ${e.maxWrist.toFixed(4)} / RMS ${e.rmsWrist.toFixed(4)}（限${LIMITS.wrist}）<br>抓取距离 ${v.prop.grabDistance.toFixed(4)}（握区${t.prop.grip}） · 局部挂接偏移 ${vec3(v.prop.localOffset)} · 释放速度 ${vec3(v.prop.releaseVelocity)}</div>`;}).join('');
  $('#tables').innerHTML=VARIANT_ORDER.map(n=>{const v=derived.variants[n];
    const rows=v.poses.map((_,f)=>`<tr><td>${f}</td><td>${v.errors.elbow[f].toFixed(2)}</td><td>${v.errors.wrist[f].toFixed(4)}</td><td>${v.prop.centers[f].map(x=>x.toFixed(3)).join(', ')}</td><td>${v.prop.states[f]}</td></tr>`).join('');
    return `<h3>${v.label}版 · 24帧（帧号自0计）</h3><table class="film-table"><thead><tr><th>帧</th><th>肘px</th><th>腕</th><th>道具中心 xyz</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table>`;}).join('');
}
function stop(){if(playing){frame=frameAt(playOrigin+(performance.now()-playWall)/1000,$('#loop').checked);playing=false;$('#play').textContent='播放';draw();}}
$('#play').onclick=()=>{if(!derived)return;if(playing){stop();return;}playing=true;playOrigin=frame/FPS;playWall=performance.now();$('#play').textContent='暂停';function tick(){if(!playing)return;const elapsed=playOrigin+(performance.now()-playWall)/1000;frame=frameAt(elapsed,$('#loop').checked);draw();if(!$('#loop').checked&&elapsed>=FRAME_COUNT/FPS){stop();return;}requestAnimationFrame(tick);}requestAnimationFrame(tick);};
$('#frame').oninput=e=>{stop();frame=Math.max(0,Math.min(23,+e.target.value));draw();};
$('#variant').onchange=e=>{view=e.target.value;draw();};
$('#open-project').onchange=async e=>{
  try{
    const file=e.target.files[0];if(!file)return;
    const imported=validateProject(JSON.parse(await file.text()));
    if(!imported.transfer)throw Error('该工程不含接触短片设置');
    const fresh=computeShortFilm({keys:imported.keys,camera:imported.camera,bones:imported.bones,sourceBones:imported.sourceBones,prop:imported.transfer.prop});
    if(!fresh.feasible)throw Error(`工程短片按输入重放不可行：${fresh.reason}`);
    stop();state=imported;derived=fresh;frame=Math.min(imported.frame,23);view='adopted';$('#variant').value='adopted';
    texture=await textureAsset(imported.textureOverride??'assets/cloth.png');
    fillPanels();draw();
    message('工程已校验并按实际输入重建同件：源关键姿/源骨长/目标骨长/镜头/网格/道具/采用设置均来自文件，派生数据重放相合。');
  }catch(error){message(`拒收：${error.message}`,true);}finally{e.target.value='';}
};
textureAsset('assets/cloth.png').then(t=>{texture=t;draw();});
window.twinTracePlayer={get state(){return state;},get derived(){return derived;},get frame(){return frame;}};
