import {cameraModel,projectPoint,imagePoint,decodeFrame} from './cameras.mjs';
import {JOINTS,readMarks,setMark,eraseMark,validateMarks} from './marks.mjs';
import {boneModel,poseModel} from './rig.mjs';
import {FPS,FRAME_COUNT,keyframes,setKey,removeKey,samplePose,frameAt} from './motion.mjs';
import {makeMesh,validateMesh,assignGroup,moveVertex} from './binding.mjs';
import {deformMesh,vertexRows} from './deform.mjs';
import {raster,pickVertex} from './stage.mjs';
import {LIMITS,VARIANT_ORDER,computeShortFilm,defaultProp} from './transfer.mjs';
import {validateProject} from './project.mjs';
const $=s=>document.querySelector(s),catalog=await (await fetch('data/catalog.json')).json(),defaults=await (await fetch('data/default-scene.json')).json(),storageKey='twin-trace:project:1';
const angles=['shoulderYaw','shoulderPitch','elbowYaw','elbowPitch'];
const checkedDataURL=x=>typeof x==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x)&&x.length<4000000;
let state=validateProject(defaults),draft=null,selected=0,fixture=false,playing=false,playWall=0,playOrigin=0,renderVersion=0,rendered=null,texture=null,undo=[],redo=[],loadingError='';
let derivedKey='',derivedValue=null,lastValid=null,filmView='adopted',filmPanelKey='';
try{const saved=localStorage.getItem(storageKey);if(saved)state=validateProject(JSON.parse(saved));}catch(error){loadingError=`未载入损坏旧档：${error.message}`;}
const cache=new Map();
function asset(url){if(!cache.has(url))cache.set(url,decodeFrame(url).catch(error=>{cache.delete(url);throw error;}));return cache.get(url);}
async function textureAsset(url){const img=new Image();img.src=url;await img.decode();if(img.width<1||img.height<1||img.width>256||img.height>256)throw Error('纹理须为1..256像素');const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return {width:img.width,height:img.height,data:ctx.getImageData(0,0,img.width,img.height).data};}
function message(text,error=false){$('#status').textContent=text;$('#status').classList.toggle('error',error);}
function persist(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{message('浏览器存储空间不足；请下载工程保留改动',true);}}
function stop(){if(playing){state.frame=frameAt(playOrigin+(performance.now()-playWall)/1000,$('#loop').checked);playing=false;$('#play').textContent='播放';persist();}}
function commit(label,change){try{const before=structuredClone(state),next=validateProject(change(structuredClone(state)));undo.push(before);if(undo.length>60)undo.shift();redo=[];state=next;draft=null;persist();render();message(label);return true;}catch(error){message(error.message,true);return false;}}
function framePose(){return draft??samplePose(state.keys,state.frame);}
function currentDerived(){
  if(!state.transfer)return null;
  const key=JSON.stringify([state.keys,state.bones,state.sourceBones,state.camera,state.transfer.prop]);
  if(key!==derivedKey){derivedKey=key;derivedValue=computeShortFilm({keys:state.keys,camera:state.camera,bones:state.bones,sourceBones:state.sourceBones,prop:state.transfer.prop});if(derivedValue.feasible)lastValid=derivedValue;}
  return derivedValue;
}
function activeDerived(){const d=currentDerived();return d?.feasible?d:lastValid;}
function stageSpec(f=state.frame){
  const d=state.transfer?activeDerived():null;
  if(state.transfer&&d&&filmView!=='source'){
    const name=filmView==='compare'?VARIANT_ORDER.find(v=>v!==state.transfer.adopted):state.transfer.adopted,v=d.variants[name];
    return {pose:v.poses[f],prop:{center:v.prop.centers[f],size:state.transfer.prop.size},film:true,variant:name,label:`${v.label}版 · 道具${v.prop.states[f]}`,derived:d};
  }
  return {pose:f===state.frame?framePose():samplePose(state.keys,f),prop:null,film:false,variant:null,label:'',derived:d};
}
function currentGeometry(){const bones=boneModel(state.bones.upper,state.bones.lower);return deformMesh(state.mesh,bones,stageSpec().pose);}
function paintFilmLabel(ctx,spec){if(spec.film){ctx.font='11px system-ui';ctx.fillStyle='#e8c87a';ctx.fillText(spec.label,8,14);}}
function drawStage(){
  if(!texture)return;
  const spec=stageSpec(),bones=boneModel(state.bones.upper,state.bones.lower),geo=deformMesh(state.mesh,bones,spec.pose);
  rendered=raster(state.mesh,geo,state.camera,texture,384,320,{prop:spec.prop});
  const ctx=$('#stage').getContext('2d');
  ctx.putImageData(new ImageData(rendered.pixels,384,320),0,0);
  paintFilmLabel(ctx,spec);
  $('#counts').textContent=`${state.mesh.vertices.length} 真顶点 · ${state.mesh.triangles.length} 三角面 · ${state.keys.length} 关键姿`;
  const point=geo.vertices[selected];
  $('#vertex-info').textContent=`v${selected} → (${point.map(x=>x.toFixed(3)).join(', ')}) · 骨组 ${state.mesh.groups[selected]}`;
  $('#prop-state').textContent=spec.film?`帧#${state.frame} · ${spec.label} · 中心 [${spec.prop.center.map(v=>v.toFixed(3)).join(', ')}]`:'';
}
async function drawViews(version){for(let c=0;c<2;c++){const url=fixture?catalog.calibration[c]:state.overrides[`${state.frame}:${c}`]??catalog.frames[state.frame].views[c],data=await asset(url);if(version!==renderVersion)return;const canvas=$(c?'#right':'#left'),ctx=canvas.getContext('2d');ctx.drawImage(data.image,0,0);const points=fixture?[]:readMarks(state.marks,state.frame,c);points.forEach((p,i)=>{if(!p)return;ctx.strokeStyle=['#ff8876','#84d778','#78b8ff'][i];ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=1;ctx.beginPath();ctx.arc(p[0],p[1],5,0,Math.PI*2);ctx.stroke();ctx.font='10px system-ui';ctx.fillText(['根','肘','腕'][i],p[0]+7,p[1]-5);});$(c?'#right-marks':'#left-marks').textContent=fixture?'标定原片':`${points.filter(Boolean).length} / 3 实点`;}}
const vec3=v=>`[${v.map(x=>x.toFixed(3)).join(', ')}]`;
function variantLine(name,v){
  const e=v.errors,tag=name===state.transfer.adopted?'已采用':'对照';
  return `<div class="metric-row"><b>${v.label}版</b><span class="tag">${tag}</span> 肘 最大 ${e.maxElbow.toFixed(2)}px / RMS ${e.rmsElbow.toFixed(2)}px（限${LIMITS.elbowPx}） · 腕 最大 ${e.maxWrist.toFixed(4)} / RMS ${e.rmsWrist.toFixed(4)}（限${LIMITS.wrist}）<br>抓取距离 ${v.prop.grabDistance.toFixed(4)}（握区${state.transfer.prop.grip}）${v.prop.grabbed?` · 局部挂接偏移 ${vec3(v.prop.localOffset)} · 释放速度 ${vec3(v.prop.releaseVelocity)}`:' · <b class="error">未抓住</b>'}</div>`;
}
function variantTable(name,v){
  const rows=v.poses.map((_,f)=>{const e=v.errors,c=v.prop;return `<tr><td>${f}</td><td>${e.elbow[f].toFixed(2)}</td><td>${e.wrist[f].toFixed(4)}</td><td>${c.centers[f].map(x=>x.toFixed(3)).join(', ')}</td><td>${c.states[f]}</td></tr>`;}).join('');
  return `<h3>${v.label}版 · 24帧（帧号自0计）</h3><table class="film-table"><thead><tr><th>帧</th><th>肘px</th><th>腕</th><th>道具中心 xyz</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function syncFilmPanel(){
  const has=!!state.transfer;
  $('#film-view').disabled=!has;$('#apply-prop').disabled=!has;$('#film-report').disabled=!has;
  for(const n of ['x','y','z'])$('#prop-'+n).disabled=!has;
  if(has){const c=state.transfer.prop.center0;for(const [n,i] of [['x',0],['y',1],['z',2]])if(document.activeElement!==$('#prop-'+n))$('#prop-'+n).value=+c[i].toFixed(4);}
  if(has)currentDerived();
  const key=has?`${derivedKey}|${derivedValue?.feasible}|${lastValid?1:0}`:'none';
  if(key===filmPanelKey)return;
  filmPanelKey=key;
  if(!has){$('#film-metrics').textContent='尚未生成短片。先把目标骨长改为 1.1 / 1.1 并「重建角色尺寸」，再生成。';$('#film-tables').innerHTML='';return;}
  const d=currentDerived();
  let html=VARIANT_ORDER.map(n=>variantLine(n,d.variants[n])).join('');
  if(!d.feasible)html=`<div class="metric-row error">${d.reason}${lastValid?'；舞台与导出暂保留上次有效成品':'；舞台回退为源动画'}</div>`+html;
  $('#film-metrics').innerHTML=html;
  $('#film-tables').innerHTML=VARIANT_ORDER.map(n=>variantTable(n,d.variants[n])).join('');
}
function syncControls(){
  const pose=framePose();
  $('#frame').value=state.frame;$('#clock').textContent=`${String(state.frame+1).padStart(2,'0')} / 24 · ${(state.frame/FPS).toFixed(2)}s`;
  for(let name of angles){$('#'+name).value=pose[name];$('#'+name+'-value').textContent=`${Math.round(pose[name])}°`;}
  for(let name of ['yaw','pitch','scale']){$('#camera-'+name).value=state.camera[name];$('#camera-'+name+'-value').textContent=Math.round(state.camera[name]);}
  $('#upper').value=state.bones.upper;$('#lower').value=state.bones.lower;
  $('#undo').disabled=!undo.length;$('#redo').disabled=!redo.length;
  $('#fixture-toggle').textContent=fixture?'返回动作原片':'查看标定架原片';
  $('#vertex').innerHTML=state.mesh.vertices.map((_,i)=>`<option value="${i}">v${i} · 骨组${state.mesh.groups[i]}</option>`).join('');
  selected=Math.min(selected,state.mesh.vertices.length-1);$('#vertex').value=selected;
  ['x','y','z'].forEach((name,i)=>$('#vertex-'+name).value=state.mesh.vertices[selected][i]);
  $('#group-from').max=$('#group-to').max=state.mesh.vertices.length-1;
  $('#keys').innerHTML=state.keys.map(k=>`<button data-key="${k.frame}" class="${k.frame===state.frame?'active':''}">${String(k.frame+1).padStart(2,'0')}帧</button>`).join('');
  $('#film-view').value=filmView;
  syncFilmPanel();
}
function render(){const version=++renderVersion;syncControls();drawStage();drawViews(version).catch(e=>message(e.message,true));}
function seek(frame){stop();state.frame=Math.max(0,Math.min(23,frame));draft=null;persist();render();}
function download(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function jsonDownload(name,data){download(name,new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));}
function canvasFor(f){
  const spec=stageSpec(f),bones=boneModel(state.bones.upper,state.bones.lower);
  const image=raster(state.mesh,deformMesh(state.mesh,bones,spec.pose),state.camera,texture,384,320,{prop:spec.prop});
  const c=document.createElement('canvas');c.width=384;c.height=320;
  const ctx=c.getContext('2d');ctx.putImageData(new ImageData(image.pixels,384,320),0,0);
  paintFilmLabel(ctx,spec);
  return c;
}
$('#frame').oninput=e=>seek(+e.target.value);$('#previous').onclick=()=>seek(state.frame-1);$('#next').onclick=()=>seek(state.frame+1);$('#keys').onclick=e=>{if(e.target.dataset.key!==undefined)seek(+e.target.dataset.key);};
$('#play').onclick=()=>{if(playing){stop();render();return;}draft=null;playing=true;playOrigin=state.frame/FPS;playWall=performance.now();$('#play').textContent='暂停';function tick(){if(!playing)return;const elapsed=playOrigin+(performance.now()-playWall)/1000;state.frame=frameAt(elapsed,$('#loop').checked);render();if(!$('#loop').checked&&elapsed>=FRAME_COUNT/FPS){stop();render();return;}requestAnimationFrame(tick);}requestAnimationFrame(tick);};
for(let name of angles)$('#'+name).oninput=e=>{stop();draft={...framePose(),[name]:+e.target.value};syncControls();drawStage();};
$('#store-key').onclick=()=>{const pose=framePose();commit('当前姿态已写入关键帧',s=>({...s,keys:setKey(s.keys,s.frame,pose)}));};$('#delete-key').onclick=()=>commit('已删除本帧关键姿',s=>({...s,keys:removeKey(s.keys,s.frame)}));
for(let name of ['yaw','pitch','scale'])$('#camera-'+name).oninput=e=>{const value=+e.target.value;commit('舞台视角已更新',s=>({...s,camera:{...s.camera,[name]:value}}));};
$('#apply-bones').onclick=()=>{const upper=+$('#upper').value,lower=+$('#lower').value;commit('已按新骨长重建原角色',s=>({...s,bones:{upper,lower},mesh:makeMesh(upper,lower)}));};
$('#vertex').onchange=e=>{selected=+e.target.value;syncControls();drawStage();};$('#move-vertex').onclick=()=>{const p=['x','y','z'].map(n=>+$('#vertex-'+n).value);commit('原顶点位置已更新',s=>({...s,mesh:moveVertex(s.mesh,selected,p)}));};
$('#assign-group').onclick=()=>{const first=+$('#group-from').value,last=+$('#group-to').value,group=+$('#group').value;commit('刚性顶点组已更新',s=>{if(!Number.isInteger(first)||!Number.isInteger(last)||first>last||last-first>512)throw Error('顶点范围无效');return {...s,mesh:assignGroup(s.mesh,Array.from({length:last-first+1},(_,i)=>first+i),group)};});};
for(let c=0;c<2;c++){const canvas=$(c?'#right':'#left');canvas.onclick=async e=>{try{stop();if(fixture)throw Error('请先返回动作原片再描点');const frame=state.frame,url=state.overrides[`${frame}:${c}`]??catalog.frames[frame].views[c],source=await asset(url),point=imagePoint([e.clientX,e.clientY],canvas.getBoundingClientRect(),256,192),joint=$('#joint').value;commit('原片实点已更新',s=>({...s,marks:setMark(s.marks,{frame,view:c,joint,point,rgba:source.rgba})}));}catch(error){message(error.message,true);}};$(c?'#clear-right':'#clear-left').onclick=()=>commit('已清除所选实点',s=>({...s,marks:eraseMark(s.marks,s.frame,c,$('#joint').value)}));$(c?'#replace-right':'#replace-left').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});if(!checkedDataURL(url))throw Error('请使用4MB以内PNG原图');await asset(url);const frame=state.frame;commit('原片已替换；该视图本帧的旧点已清空',s=>{const marks={...s.marks};delete marks[`${frame}:${c}`];return {...s,marks,overrides:{...s.overrides,[`${frame}:${c}`]:url}};});}catch(error){message(error.message,true);}finally{e.target.value='';}};}
$('#fixture-toggle').onclick=()=>{fixture=!fixture;render();};$('#stage').onclick=e=>{if(!rendered)return;const p=imagePoint([e.clientX,e.clientY],$('#stage').getBoundingClientRect(),384,320),id=pickVertex(rendered,state.mesh,...p);if(id!==null){selected=id;syncControls();drawStage();message(`已选可见面上的真实顶点 v${id}`);}};
$('#undo').onclick=()=>{stop();if(!undo.length)return;redo.push(structuredClone(state));state=undo.pop();draft=null;persist();render();message('已撤销');};$('#redo').onclick=()=>{stop();if(!redo.length)return;undo.push(structuredClone(state));state=redo.pop();draft=null;persist();render();message('已重做');};
$('#make-film').onclick=()=>{
  if(state.transfer){message('短片已启用；编辑源关键姿、目标骨长或道具中心会自动按硬限重算');return;}
  lastValid=null;filmView='adopted';
  if(!commit('已请求生成接触短片',s=>({...s,transfer:{adopted:'balanced',prop:defaultProp(s.keys,s.sourceBones)}})))return;
  const d=currentDerived();
  message(d.feasible?'接触短片已生成：两版均在硬限内并完成抓取/释放':d.reason,!d.feasible);
  render();
};
$('#film-view').onchange=e=>{filmView=e.target.value;render();};
$('#apply-prop').onclick=()=>{
  if(!state.transfer){message('请先生成接触短片',true);return;}
  const center0=['x','y','z'].map(n=>+$('#prop-'+n).value);
  if(!commit('道具初始中心已更新',s=>({...s,transfer:{...s.transfer,prop:{...s.transfer.prop,center0}}})))return;
  const d=currentDerived();
  message(d.feasible?'道具位置已更新：抓取/携带/释放已按新中心重算':`${d.reason}；已保留上次有效成品`,!d.feasible);
  render();
};
$('#film-report').onclick=()=>{
  if(!state.transfer){message('请先生成接触短片',true);return;}
  const d=currentDerived();
  jsonDownload('twin-trace-film-report.json',{format:'Twin Trace film report/1',inputs:{keys:state.keys,sourceBones:state.sourceBones,bones:state.bones,camera:state.camera,prop:state.transfer.prop,adopted:state.transfer.adopted},limits:LIMITS,feasible:d.feasible,reason:d.reason,variants:Object.fromEntries(VARIANT_ORDER.map(n=>[n,{label:d.variants[n].label,poses:d.variants[n].poses,errors:d.variants[n].errors,prop:d.variants[n].prop}]))});
  message('短片报告已下载：含两版24帧误差、抓取距离、局部挂接偏移、释放速度与道具世界位置/状态');
};
$('#save-project').onclick=()=>{stop();const out=structuredClone(state);if(state.transfer){const d=currentDerived();if(d.feasible)out.transfer={...out.transfer,derived:d};}persist();jsonDownload('twin-trace-project.json',out);message(state.transfer?'工程已下载；含源关键姿、源/目标骨长、镜头、目标真网格、道具与采用设置':'工程已下载；含真实原顶点、分组、标点与人工关键姿');};
$('#open-project').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;const imported=validateProject(JSON.parse(await file.text())),nextTexture=await textureAsset(imported.textureOverride??'assets/cloth.png');stop();commit('工程已打开',()=>imported);texture=nextTexture;derivedKey='';lastValid=null;filmView='adopted';render();}catch(error){message(error.message,true);}finally{e.target.value='';}};
$('#download-frame').onclick=()=>canvasFor(state.frame).toBlob(blob=>download(`twin-trace-${state.frame+1}.png`,blob),'image/png');
$('#download-strip').onclick=()=>{stop();const c=document.createElement('canvas');c.width=384*24;c.height=320;const ctx=c.getContext('2d');for(let f=0;f<24;f++)ctx.drawImage(canvasFor(f),f*384,0);c.toBlob(blob=>download('twin-trace-24-frame-strip.png',blob),'image/png');message('24帧真实动画帧条已生成');};
$('#download-mesh').onclick=()=>{const spec=stageSpec(),deformed=currentGeometry();jsonDownload('twin-trace-vertices.json',{format:'Twin Trace vertices/1',frame:state.frame,time:state.frame/FPS,pose:spec.pose,bones:state.bones,joints:deformed.rig.joints,prop:spec.prop?{center:spec.prop.center,size:spec.prop.size}:null,vertices:vertexRows(deformed,state.mesh),triangles:state.mesh.triangles,normals:deformed.normals});};
$('#fixture-coordinates').innerHTML=catalog.fixture.map((f,i)=>`<span>${String(i+1).padStart(2,'0')} · (${f.world.join(', ')})</span>`).join('');
texture=await textureAsset(state.textureOverride??'assets/cloth.png');render();message(loadingError||'原片就绪。可独立描点，再在舞台制作人工关键姿。',!!loadingError);
window.twinTrace={get state(){return structuredClone(state);},get draft(){return draft?structuredClone(draft):null;},get rendered(){return rendered;},get playing(){return playing;},get texture(){return texture;},get catalog(){return structuredClone(catalog);},geometry:()=>currentGeometry(),validateProject,seek,ready:true,film:{view:()=>filmView,setView:v=>{filmView=v;render();},current:()=>currentDerived(),active:()=>activeDerived(),spec:f=>stageSpec(f),lastValid:()=>lastValid}};
