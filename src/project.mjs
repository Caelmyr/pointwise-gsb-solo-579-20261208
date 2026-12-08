import {boneModel} from './rig.mjs';
import {cameraModel} from './cameras.mjs';
import {keyframes} from './motion.mjs';
import {validateMarks} from './marks.mjs';
import {makeMesh,validateMesh} from './binding.mjs';
import {SOURCE_BONES,VARIANT_ORDER,computeShortFilm,validateProp} from './transfer.mjs';

export const FORMAT='Twin Trace project/2';
const LEGACY='Twin Trace project/1';
const checkedDataURL=x=>typeof x==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x)&&x.length<4000000;

function validateTransfer(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('短片设置无效');
  if(!VARIANT_ORDER.includes(input.adopted))throw Error('短片采用设置无效');
  const prop=validateProp(input.prop);
  const derived=input.derived??null;
  if(derived!==null&&(typeof derived!=='object'||Array.isArray(derived)))throw Error('短片派生数据无效');
  return {adopted:input.adopted,prop,derived};
}
const close=(a,b,t=1e-6)=>typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=t;
const closeVec=(a,b,t=1e-6)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>close(v,b[i],t));
function variantMatches(fresh,stored){
  if(!stored||typeof stored!=='object')return false;
  if(!Array.isArray(stored.poses)||stored.poses.length!==24)return false;
  for(let f=0;f<24;f++){
    const p=stored.poses[f],q=fresh.poses[f];
    if(!p||!closeVec(p.root,q.root))return false;
    for(const k of ['shoulderYaw','shoulderPitch','elbowYaw','elbowPitch'])if(!close(p[k],q[k]))return false;
  }
  const sp=stored.prop,fp=fresh.prop;
  if(!sp||typeof sp!=='object'||sp.grabbed!==fp.grabbed)return false;
  if(!close(sp.grabDistance,fp.grabDistance))return false;
  if(fp.grabbed&&(!closeVec(sp.localOffset,fp.localOffset)||!closeVec(sp.releaseVelocity,fp.releaseVelocity)))return false;
  if(!Array.isArray(sp.centers)||sp.centers.length!==24||!Array.isArray(sp.states)||sp.states.length!==24)return false;
  for(let f=0;f<24;f++)if(!closeVec(sp.centers[f],fp.centers[f])||sp.states[f]!==fp.states[f])return false;
  return true;
}
export function derivedMatches(fresh,derived){
  if(!derived||typeof derived!=='object')return false;
  if(derived.feasible!==fresh.feasible||derived.adopted!==fresh.adopted)return false;
  const stored=derived.variants;
  if(!stored||typeof stored!=='object')return false;
  return VARIANT_ORDER.every(name=>variantMatches(fresh.variants[name],stored[name]));
}

export function validateProject(input){
  if(input?.format!==FORMAT&&input?.format!==LEGACY)throw Error('不是 Twin Trace 工程');
  const b=boneModel(input.bones?.upper,input.bones?.lower),camera=cameraModel(input.camera),keys=keyframes(input.keys),marks=validateMarks(input.marks),frame=input.frame??0;
  if(!Number.isInteger(frame)||frame<0||frame>=24)throw Error('工程帧号无效');
  const mesh=input.mesh?validateMesh(input.mesh):makeMesh(b.upper,b.lower),overrides=input.overrides??{};
  if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw Error('原片替换数据无效');
  for(let [key,url] of Object.entries(overrides))if(!/^(?:[0-9]|1[0-9]|2[0-3]):[01]$/.test(key)||!checkedDataURL(url))throw Error('原片数据无效');
  if(input.textureOverride&&!checkedDataURL(input.textureOverride))throw Error('纹理数据无效');
  const sb=input.sourceBones?boneModel(input.sourceBones.upper,input.sourceBones.lower):boneModel(SOURCE_BONES.upper,SOURCE_BONES.lower);
  const transfer=input.transfer?validateTransfer(input.transfer):null;
  const state={format:FORMAT,bones:{upper:b.upper,lower:b.lower},camera,keys,marks,frame,mesh,overrides,textureOverride:input.textureOverride??null,sourceBones:{upper:sb.upper,lower:sb.lower},transfer};
  if(transfer?.derived){
    const fresh=computeShortFilm({keys:state.keys,camera:state.camera,bones:state.bones,sourceBones:state.sourceBones,prop:transfer.prop});
    if(!derivedMatches(fresh,transfer.derived))throw Error('工程派生数据与本次输入重放不符');
  }
  return state;
}
