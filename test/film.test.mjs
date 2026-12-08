import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boneModel,poseRig} from '../src/rig.mjs';
import {setKey} from '../src/motion.mjs';
import {makeMesh} from '../src/binding.mjs';
import {deformMesh} from '../src/deform.mjs';
import {raster} from '../src/stage.mjs';
import {SOURCE_BONES,LIMITS,PROP_SPEC,GRAVITY,VARIANT_ORDER,sourceJoints,defaultProp,validateProp,solveVariant,simulateProp,computeShortFilm} from '../src/transfer.mjs';

const scene=JSON.parse(readFileSync(new URL('../data/default-scene.json',import.meta.url)));
const keys=scene.keys,camera=scene.camera,bones={upper:1.1,lower:1.1};
const film=computeShortFilm({keys,camera,bones,sourceBones:SOURCE_BONES,prop:defaultProp(keys)});
const near=(a,b,t=1e-9,msg='')=>assert.ok(Math.abs(a-b)<t,`${a} != ${b} ${msg}`);
const vecNear=(a,b,t=1e-9)=>a.forEach((v,i)=>near(v,b[i],t));

test('film source joints use original bones, kept separate from target bones',()=>{
  const src=sourceJoints(keys,6),rig=poseRig(boneModel(1,Math.sqrt(1+.08**2)),{});
  near(Math.hypot(...src[1].map((v,i)=>v-src[0][i])),1);
  const prop=defaultProp(keys);
  assert.deepEqual(prop.center0,src[2]);
  assert.deepEqual(prop.size,[.12,.12,.08]);
  assert.equal(prop.grip,.04);assert.equal(prop.grabFrame,6);assert.equal(prop.releaseFrame,16);
  const other=sourceJoints(keys,6,{upper:1.3,lower:1.2});
  assert.notDeepEqual(other[2],src[2]);
});

test('film migration keeps root fixed and exact target bone lengths on every frame',()=>{
  const target=boneModel(1.1,1.1);
  for(const name of VARIANT_ORDER){
    const v=film.variants[name];
    for(let f=0;f<24;f++){
      assert.deepEqual(v.poses[f].root,sourceJoints(keys,f)[0]);
      const rig=poseRig(target,v.poses[f]);
      near(Math.hypot(...rig.joints[1].map((x,i)=>x-rig.joints[0][i])),1.1,1e-9,`${name} f${f} upper`);
      near(Math.hypot(...rig.joints[2].map((x,i)=>x-rig.joints[1][i])),1.1,1e-9,`${name} f${f} lower`);
    }
  }
});

test('film both variants meet hard limits with real reverse trade-off and honest stats',()=>{
  assert.ok(film.feasible,film.reason);
  const a=film.variants.balanced.errors,b=film.variants.contact.errors;
  for(const e of [a,b]){
    assert.ok(e.maxElbow<=LIMITS.elbowPx&&e.maxWrist<=LIMITS.wrist);
    near(e.maxElbow,Math.max(...e.elbow));near(e.maxWrist,Math.max(...e.wrist));
    near(e.rmsElbow,Math.sqrt(e.elbow.reduce((s,v)=>s+v*v,0)/24));
    near(e.rmsWrist,Math.sqrt(e.wrist.reduce((s,v)=>s+v*v,0)/24));
    assert.equal(e.elbow.length,24);assert.equal(e.wrist.length,24);
  }
  assert.ok(b.maxWrist<a.maxWrist,'contact variant wins on wrist');
  assert.ok(b.maxElbow>a.maxElbow,'balanced variant wins on elbow');
});

test('film migration is deterministic',()=>{
  const again=computeShortFilm({keys,camera,bones,sourceBones:SOURCE_BONES,prop:defaultProp(keys)});
  assert.equal(JSON.stringify(again),JSON.stringify(film));
});

test('film prop really grabbed, carried by forearm, released with ballistic replay',()=>{
  const target=boneModel(1.1,1.1),prop=defaultProp(keys);
  for(const name of VARIANT_ORDER){
    const v=film.variants[name],p=v.prop;
    assert.ok(p.grabbed,`${name} not grabbed`);
    assert.ok(p.grabDistance<=PROP_SPEC.grip);
    const grabRig=poseRig(target,v.poses[6]);
    near(p.grabDistance,Math.hypot(...grabRig.joints[2].map((x,i)=>x-prop.center0[i])),1e-9,'grab distance is real wrist-center gap');
    const R=grabRig.transforms[1].rotation,j1=grabRig.transforms[1].target;
    const rebuilt=j1.map((x,k)=>x+R[k].reduce((s,w,i)=>s+w*p.localOffset[i],0));
    vecNear(rebuilt,prop.center0,1e-9,'local offset rebuilds grab position');
    for(let f=0;f<6;f++){vecNear(p.centers[f],prop.center0);assert.equal(p.states[f],'静置');}
    vecNear(p.centers[6],prop.center0,1e-9,'no jump at grab');
    for(let f=7;f<=16;f++){
      const rig=poseRig(target,v.poses[f]),expect=rig.transforms[1].target.map((x,k)=>x+rig.transforms[1].rotation[k].reduce((s,w,i)=>s+w*p.localOffset[i],0));
      vecNear(p.centers[f],expect,1e-9,`carried frame ${f} follows forearm`);
      assert.equal(p.states[f],'携带');
    }
    vecNear(p.releaseVelocity,p.centers[16].map((x,i)=>(x-p.centers[15][i])*12),1e-9,'release velocity from real carried displacement');
    for(let f=17;f<24;f++){
      const t=(f-16)/12,expect=p.centers[16].map((x,i)=>x+p.releaseVelocity[i]*t+.5*GRAVITY[i]*t*t);
      vecNear(p.centers[f],expect,1e-9,`ballistic frame ${f}`);
      assert.equal(p.states[f],'自由');
    }
  }
});

test('film far prop is refused without faking an offset',()=>{
  const prop={...defaultProp(keys),center0:[2,defaultProp(keys).center0[1],defaultProp(keys).center0[2]]};
  const out=computeShortFilm({keys,camera,bones,sourceBones:SOURCE_BONES,prop});
  assert.ok(!out.feasible);
  assert.match(out.reason,/未找到/);
  assert.match(out.reason,/不表示全局无解/);
  for(const name of VARIANT_ORDER){
    const p=out.variants[name].prop;
    assert.ok(!p.grabbed);
    assert.equal(p.localOffset,null);assert.equal(p.releaseVelocity,null);
    for(let f=0;f<24;f++){assert.deepEqual(p.centers[f],prop.center0);assert.equal(p.states[f],'静置');}
  }
});

test('film frame-12 key edit rebuilds carry, release velocity and free segment',()=>{
  const edited=setKey(keys,12,{...keys.find(k=>k.frame===12).pose,shoulderYaw:45});
  const prop=defaultProp(keys);
  const before=computeShortFilm({keys,camera,bones,sourceBones:SOURCE_BONES,prop});
  const after=computeShortFilm({keys:edited,camera,bones,sourceBones:SOURCE_BONES,prop});
  assert.ok(after.feasible,after.reason);
  assert.deepEqual(after.variants.balanced.poses[0].root,[0,0,0]);
  for(const name of VARIANT_ORDER){
    const b=before.variants[name].prop,a=after.variants[name].prop;
    assert.ok(a.grabbed&&a.grabDistance<=PROP_SPEC.grip,`${name} lost grab after edit`);
    assert.notDeepEqual(a.releaseVelocity,b.releaseVelocity,`${name} kept old release velocity`);
    assert.notDeepEqual(a.centers[20],b.centers[20],`${name} kept old free segment`);
    vecNear(a.centers[6],prop.center0,1e-9,'prop stage position never moved');
  }
});

test('film solved poses drive real target mesh through rigid bone pivots',()=>{
  const mesh=makeMesh(1.1,1.1),target=boneModel(1.1,1.1);
  const pose=film.variants.balanced.poses[9];
  const d=deformMesh(mesh,target,pose);
  const dist=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]));
  for(const [a,b] of [[0,8],[15,26]])near(dist(d.vertices[a],d.vertices[b]),dist(mesh.vertices[a],mesh.vertices[b]),1e-9,'rigid group distance');
  assert.notDeepEqual(d.vertices[14],mesh.vertices[14]);
});

test('film prop box enters real raster with shared projection and depth',()=>{
  const cam={yaw:0,pitch:0,scale:10,center:[0,0,0]},texture={width:2,height:1,data:new Uint8ClampedArray([255,0,0,255,0,255,0,255])};
  const tri=[[-1,-1,0],[1,-1,0],[0,1,0]],mesh={vertices:tri,triangles:[[0,1,2]],uv:[[0,0],[1,0],[.5,1]],groups:[0,0,0]},geo={vertices:tri,normals:[[0,0,1]]};
  const front=raster(mesh,geo,cam,texture,32,32,{prop:{center:[0,0,1],size:[1,1,.5]}});
  assert.deepEqual([...front.pixels.slice((16*32+16)*4,(16*32+16)*4+4)],[255,176,64,255]);
  assert.equal(front.faces[16*32+16],0,'prop never claims mesh face ownership');
  const behind=raster(mesh,geo,cam,texture,32,32,{prop:{center:[0,0,-1],size:[1,1,.5]}});
  assert.deepEqual([...behind.pixels.slice((16*32+16)*4,(16*32+16)*4+4)],[0,255,0,255]);
  const bare=raster(mesh,geo,cam,texture,32,32);
  assert.deepEqual([...bare.pixels.slice(0,4)],[18,27,37,255]);
});

test('film prop settings validate strictly',()=>{
  const good=defaultProp(keys);
  assert.deepEqual(validateProp(good),good);
  assert.throws(()=>validateProp({...good,center0:[NaN,0,0]}));
  assert.throws(()=>validateProp({...good,center0:[0,0]}));
  assert.throws(()=>validateProp({...good,grip:0}));
  assert.throws(()=>validateProp({...good,size:[.12,-.12,.08]}));
  assert.throws(()=>validateProp({...good,grabFrame:16,releaseFrame:6}));
  assert.throws(()=>validateProp({...good,releaseFrame:24}));
});
