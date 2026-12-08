import {boneModel,poseRig} from './rig.mjs';
import {FPS,samplePose} from './motion.mjs';
import {projectPoint} from './cameras.mjs';

export const SOURCE_BONES=Object.freeze({upper:1,lower:Math.sqrt(1+.08**2)});
export const LIMITS=Object.freeze({elbowPx:12,wrist:.09});
export const PROP_SPEC=Object.freeze({size:Object.freeze([.12,.12,.08]),grip:.04,grabFrame:6,releaseFrame:16});
export const GRAVITY=Object.freeze([0,-9.81,0]);
export const VARIANT_DEFS=Object.freeze({
  balanced:Object.freeze({label:'均衡',wElbow:1/LIMITS.elbowPx,wWrist:1/LIMITS.wrist}),
  contact:Object.freeze({label:'触点优先',wElbow:1/LIMITS.elbowPx,wWrist:4/LIMITS.wrist}),
});
export const VARIANT_ORDER=Object.freeze(['balanced','contact']);
export const STAGE_WIDTH=384,STAGE_HEIGHT=320;

const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),scale=(a,s)=>a.map(v=>v*s),dist=(a,b)=>Math.hypot(...sub(a,b));
const mulT=(R,p)=>[0,1,2].map(i=>R[0][i]*p[0]+R[1][i]*p[1]+R[2][i]*p[2]);
const mul=(R,p)=>R.map(row=>row.reduce((s,v,i)=>s+v*p[i],0));

export function sourceBonesModel(sourceBones=SOURCE_BONES){return boneModel(sourceBones.upper,sourceBones.lower);}
export function sourceJoints(keys,frame,sourceBones=SOURCE_BONES){const rig=poseRig(sourceBonesModel(sourceBones),samplePose(keys,frame));return rig.joints.map(j=>[...j]);}
export function defaultProp(keys,sourceBones=SOURCE_BONES){return {center0:sourceJoints(keys,PROP_SPEC.grabFrame,sourceBones)[2],size:[...PROP_SPEC.size],grip:PROP_SPEC.grip,grabFrame:PROP_SPEC.grabFrame,releaseFrame:PROP_SPEC.releaseFrame};}
export function validateProp(p){
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('道具设置无效');
  const center0=p.center0;
  if(!Array.isArray(center0)||center0.length!==3||center0.some(x=>!Number.isFinite(x)||Math.abs(x)>20))throw Error('道具初始中心无效');
  const size=p.size??[...PROP_SPEC.size];
  if(!Array.isArray(size)||size.length!==3||size.some(x=>!Number.isFinite(x)||x<=0||x>1))throw Error('道具尺寸无效');
  const grip=p.grip??PROP_SPEC.grip;
  if(!Number.isFinite(grip)||grip<=0||grip>.5)throw Error('握区半径无效');
  const grabFrame=p.grabFrame??PROP_SPEC.grabFrame,releaseFrame=p.releaseFrame??PROP_SPEC.releaseFrame;
  if(!Number.isInteger(grabFrame)||grabFrame<0||grabFrame>23||!Number.isInteger(releaseFrame)||releaseFrame<=grabFrame||releaseFrame>23)throw Error('抓取/释放帧无效');
  return {center0:[...center0],size:[...size],grip,grabFrame,releaseFrame};
}

function residuals(x,src,bones,camera,wE,wW){
  const rig=poseRig(bones,{root:src.root,shoulderYaw:x[0],shoulderPitch:x[1],elbowYaw:x[2],elbowPitch:x[3]});
  const te=projectPoint(rig.joints[1],camera,STAGE_WIDTH,STAGE_HEIGHT),tw=rig.joints[2];
  return [wE*(te[0]-src.elbowPx[0]),wE*(te[1]-src.elbowPx[1]),wW*(tw[0]-src.wrist[0]),wW*(tw[1]-src.wrist[1]),wW*(tw[2]-src.wrist[2])];
}
function solve4(A,b){
  const M=A.map((row,i)=>[...row,b[i]]);
  for(let col=0;col<4;col++){
    let piv=col;for(let r=col+1;r<4;r++)if(Math.abs(M[r][col])>Math.abs(M[piv][col]))piv=r;
    [M[col],M[piv]]=[M[piv],M[col]];
    const d=M[col][col];if(Math.abs(d)<1e-14)return null;
    for(let r=0;r<4;r++){if(r===col)continue;const f=M[r][col]/d;for(let c=col;c<5;c++)M[r][c]-=f*M[col][c];}
  }
  return [0,1,2,3].map(i=>M[i][4]/M[i][i]);
}
function solveFrame(src,bones,camera,wE,wW,start){
  const cost=r=>r.reduce((s,v)=>s+v*v,0);
  let x=[...start],lambda=1e-4,r=residuals(x,src,bones,camera,wE,wW),c=cost(r);
  for(let it=0;it<300;it++){
    const eps=1e-7,J=[];
    for(let k=0;k<4;k++){const xp=[...x];xp[k]+=eps;const rp=residuals(xp,src,bones,camera,wE,wW);J.push(rp.map((v,i)=>(v-r[i])/eps));}
    const A=[[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]],b=[0,0,0,0];
    for(let i=0;i<4;i++){for(let j=0;j<4;j++){let s=i===j?lambda:0;for(let m=0;m<5;m++)s+=J[i][m]*J[j][m];A[i][j]=s;}b[i]=-J[i].reduce((s,v,m)=>s+v*r[m],0);}
    const d=solve4(A,b);
    if(!d){lambda*=10;if(lambda>1e8)break;continue;}
    const xn=x.map((v,i)=>v+d[i]),rn=residuals(xn,src,bones,camera,wE,wW),cn=cost(rn);
    if(cn<c){x=xn;r=rn;c=cn;lambda=Math.max(1e-9,lambda*.4);}else{lambda*=3;if(lambda>1e8)break;}
    if(Math.max(...d.map(Math.abs))<1e-12)break;
  }
  return x;
}
function frameError(pose,src,bones,camera){
  const rig=poseRig(bones,pose),te=projectPoint(rig.joints[1],camera,STAGE_WIDTH,STAGE_HEIGHT);
  return {elbow:Math.hypot(te[0]-src.elbowPx[0],te[1]-src.elbowPx[1]),wrist:dist(rig.joints[2],src.wrist)};
}
export function solveVariant({keys,camera,bones,sourceBones=SOURCE_BONES,weights}){
  const target=boneModel(bones.upper,bones.lower),srcBones=sourceBonesModel(sourceBones);
  const {wElbow,wWrist}=weights,poses=[],elbow=[],wrist=[];
  let prev=null;
  for(let f=0;f<24;f++){
    const sp=samplePose(keys,f),sj=poseRig(srcBones,sp).joints;
    const src={root:sj[0],elbowPx:projectPoint(sj[1],camera,STAGE_WIDTH,STAGE_HEIGHT),wrist:sj[2]};
    const startAngles=[sp.shoulderYaw,sp.shoulderPitch,sp.elbowYaw,sp.elbowPitch];
    let x=solveFrame(src,target,camera,wElbow,wWrist,prev??startAngles);
    let pose={root:[...sj[0]],shoulderYaw:x[0],shoulderPitch:x[1],elbowYaw:x[2],elbowPitch:x[3]};
    let err=frameError(pose,src,target,camera);
    if(prev&&(err.elbow>LIMITS.elbowPx||err.wrist>LIMITS.wrist)){
      const x2=solveFrame(src,target,camera,wElbow,wWrist,startAngles);
      const pose2={root:[...sj[0]],shoulderYaw:x2[0],shoulderPitch:x2[1],elbowYaw:x2[2],elbowPitch:x2[3]},err2=frameError(pose2,src,target,camera);
      const bad=e=>Math.max(e.elbow/LIMITS.elbowPx,e.wrist/LIMITS.wrist);
      if(bad(err2)<bad(err)){pose=pose2;err=err2;}
    }
    prev=[pose.shoulderYaw,pose.shoulderPitch,pose.elbowYaw,pose.elbowPitch];
    poses.push(pose);elbow.push(err.elbow);wrist.push(err.wrist);
  }
  const max=a=>Math.max(...a),rms=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);
  const errors={elbow,wrist,maxElbow:max(elbow),rmsElbow:rms(elbow),maxWrist:max(wrist),rmsWrist:rms(wrist)};
  errors.withinLimits=errors.maxElbow<=LIMITS.elbowPx&&errors.maxWrist<=LIMITS.wrist;
  return {poses,errors};
}

export function simulateProp(poses,bones,prop){
  prop=validateProp(prop);
  const target=boneModel(bones.upper,bones.lower),n=poses.length,{grabFrame,releaseFrame}=prop;
  const rigAt=f=>poseRig(target,poses[f]);
  const grabRig=rigAt(grabFrame),grabDistance=dist(grabRig.joints[2],prop.center0);
  const still=()=>({centers:Array.from({length:n},()=>[...prop.center0]),states:Array(n).fill('静置')});
  if(!(grabDistance<=prop.grip))return {grabbed:false,grabDistance,localOffset:null,releaseVelocity:null,...still()};
  const localOffset=mulT(grabRig.transforms[1].rotation,sub(prop.center0,grabRig.transforms[1].target));
  const centers=[],states=[];
  for(let f=0;f<=releaseFrame;f++){
    if(f<grabFrame){centers.push([...prop.center0]);states.push('静置');}
    else{const rig=rigAt(f);centers.push(add(rig.transforms[1].target,mul(rig.transforms[1].rotation,localOffset)));states.push('携带');}
  }
  const releaseVelocity=scale(sub(centers[releaseFrame],centers[releaseFrame-1]),FPS);
  for(let f=releaseFrame+1;f<n;f++){
    const t=(f-releaseFrame)/FPS;
    centers.push(add(add(centers[releaseFrame],scale(releaseVelocity,t)),scale(GRAVITY,.5*t*t)));
    states.push('自由');
  }
  return {grabbed:true,grabDistance,localOffset,releaseVelocity,centers,states};
}

export function computeShortFilm({keys,camera,bones,sourceBones=SOURCE_BONES,prop}){
  prop=validateProp(prop);
  const variants={};
  for(const name of VARIANT_ORDER){
    const {poses,errors}=solveVariant({keys,camera,bones,sourceBones,weights:VARIANT_DEFS[name]});
    variants[name]={label:VARIANT_DEFS[name].label,poses,errors,prop:simulateProp(poses,bones,prop)};
  }
  const feasible=VARIANT_ORDER.every(n=>variants[n].errors.withinLimits&&variants[n].prop.grabbed);
  let reason='';
  if(!feasible){
    const parts=[];
    for(const n of VARIANT_ORDER){
      const v=variants[n];
      if(!v.errors.withinLimits)parts.push(`${v.label}版误差超限(肘${v.errors.maxElbow.toFixed(2)}px/腕${v.errors.maxWrist.toFixed(3)})`);
      if(!v.prop.grabbed)parts.push(`${v.label}版第${prop.grabFrame}帧腕距道具中心${v.prop.grabDistance.toFixed(3)}超出握区${prop.grip}`);
    }
    reason=`本次未找到同时满足硬限与抓取的路线（${parts.join('；')}；不表示全局无解）`;
  }
  return {adopted:'balanced',feasible,reason,variants};
}
