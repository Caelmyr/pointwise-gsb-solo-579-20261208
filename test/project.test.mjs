import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SOURCE_BONES,defaultProp,computeShortFilm} from '../src/transfer.mjs';
import {validateProject,derivedMatches,FORMAT} from '../src/project.mjs';
import {setKey} from '../src/motion.mjs';

const scene=JSON.parse(readFileSync(new URL('../data/default-scene.json',import.meta.url)));
const withFilm=()=>{
  const base=validateProject(scene);
  const state={...base,bones:{upper:1.1,lower:1.1}};
  const transfer={adopted:'balanced',prop:defaultProp(state.keys)};
  const derived=computeShortFilm({keys:state.keys,camera:state.camera,bones:state.bones,sourceBones:state.sourceBones,prop:transfer.prop});
  return {...state,transfer:{...transfer,derived}};
};

test('project v1 default scene upgrades with separate source bones and no film',()=>{
  const s=validateProject(scene);
  assert.equal(s.format,FORMAT);
  assert.equal(s.transfer,null);
  assert.equal(s.sourceBones.upper,1);
  assert.ok(Math.abs(s.sourceBones.lower-Math.sqrt(1+.08**2))<1e-12);
  assert.equal(s.bones.upper,1);
  assert.ok(Math.abs(s.bones.lower-Math.sqrt(1+.08**2))<1e-12,'default project keeps original target bones alongside separate source bones');
});

test('project v2 round trip keeps source/target bones, camera, mesh, prop and adoption',()=>{
  const file=JSON.parse(JSON.stringify(withFilm()));
  const s=validateProject(file);
  assert.equal(s.bones.upper,1.1);assert.equal(s.bones.lower,1.1);
  assert.equal(s.sourceBones.upper,1);assert.notEqual(s.sourceBones.lower,s.bones.lower);
  assert.equal(s.transfer.adopted,'balanced');
  assert.deepEqual(s.transfer.prop.center0,file.transfer.prop.center0);
  assert.equal(s.transfer.derived.variants.balanced.poses.length,24);
  assert.equal(s.mesh.vertices.length,file.mesh.vertices.length);
  assert.deepEqual(s.camera,file.camera);
});

test('project rejects file whose derived prop coordinate was faked',()=>{
  const file=JSON.parse(JSON.stringify(withFilm()));
  file.transfer.derived.variants.balanced.prop.centers[20][1]+=0.05;
  assert.throws(()=>validateProject(file),/重放不符/);
  const file2=JSON.parse(JSON.stringify(withFilm()));
  file2.transfer.derived.variants.contact.prop.centers[9][0]+=1e-3;
  assert.throws(()=>validateProject(file2),/重放不符/);
});

test('project rejects file whose derived pose was faked',()=>{
  const file=JSON.parse(JSON.stringify(withFilm()));
  file.transfer.derived.variants.balanced.poses[12].shoulderYaw+=0.5;
  assert.throws(()=>validateProject(file),/重放不符/);
});

test('project accepts film settings without derived block and recomputes honestly',()=>{
  const file=JSON.parse(JSON.stringify(withFilm()));
  delete file.transfer.derived;
  const s=validateProject(file);
  assert.equal(s.transfer.derived,null);
  const fresh=computeShortFilm({keys:s.keys,camera:s.camera,bones:s.bones,sourceBones:s.sourceBones,prop:s.transfer.prop});
  assert.ok(fresh.feasible);
  assert.ok(derivedMatches(fresh,withFilm().transfer.derived));
});

test('project release replay after frame-12 edit stays consistent with stored derived',()=>{
  const file=JSON.parse(JSON.stringify(withFilm()));
  const s=validateProject(file);
  const edited={...s,keys:setKey(s.keys,12,{...s.keys.find(k=>k.frame===12).pose,shoulderYaw:45})};
  const fresh=computeShortFilm({keys:edited.keys,camera:edited.camera,bones:edited.bones,sourceBones:edited.sourceBones,prop:edited.transfer.prop});
  assert.ok(fresh.feasible);
  assert.ok(!derivedMatches(fresh,s.transfer.derived),'old release trajectory must not validate against new inputs');
  const republished={...edited,transfer:{...edited.transfer,derived:fresh}};
  assert.doesNotThrow(()=>validateProject(JSON.parse(JSON.stringify(republished))));
});

test('project rejects invalid film settings and formats',()=>{
  const good=JSON.parse(JSON.stringify(withFilm()));
  const bad=mutate=>{const f=JSON.parse(JSON.stringify(good));mutate(f);return f;};
  assert.throws(()=>validateProject(bad(f=>{f.format='Twin Trace project/9';})));
  assert.throws(()=>validateProject(bad(f=>{f.transfer.adopted='whatever';})));
  assert.throws(()=>validateProject(bad(f=>{f.transfer.prop.grip=-.1;})));
  assert.throws(()=>validateProject(bad(f=>{f.transfer.prop.grabFrame=20;})));
  assert.throws(()=>validateProject(bad(f=>{f.transfer.prop.center0=[0,0,0,0];})));
  assert.throws(()=>validateProject(bad(f=>{f.sourceBones={upper:0,lower:1};})));
  assert.throws(()=>validateProject(bad(f=>{f.transfer.prop.size=[.12,.12];})));
});

test('project validation never trusts cached derived flags alone',()=>{
  const file=JSON.parse(JSON.stringify(withFilm()));
  file.transfer.derived.feasible=true;
  file.transfer.derived.variants.balanced.prop.states[23]='携带';
  assert.throws(()=>validateProject(file),/重放不符/);
});
