import test from 'node:test';import assert from 'node:assert/strict';import {keyframes,samplePose,setKey,removeKey,angleLerp,frameAt} from '../src/motion.mjs';
const keys=[{frame:0,pose:{shoulderYaw:0}},{frame:12,pose:{shoulderYaw:60}},{frame:23,pose:{shoulderYaw:0}}];
test('motion interpolates actual pose angles and translations',()=>{const p=samplePose([{frame:0,pose:{root:[0,0,0]}},{frame:10,pose:{root:[1,2,3],elbowYaw:100}}],5);assert.deepEqual(p.root,[.5,1,1.5]);assert.equal(p.elbowYaw,50);});
test('motion key replacement is immutable and unique',()=>{const out=setKey(keys,12,{elbowYaw:20});assert.equal(out.length,3);assert.equal(out[1].pose.elbowYaw,20);assert.equal(keys[1].pose.shoulderYaw,60);assert.throws(()=>keyframes([...keys,keys[0]]));});
test('TRAP-07 reverse seek evaluates same key history without wall clock',()=>{const first=samplePose(keys,17);samplePose(keys,3);assert.deepEqual(samplePose(keys,17),first);assert.equal(samplePose(keys,3).shoulderYaw,15);});
test('motion uses shortest angle arc through wrap boundary',()=>assert.equal(angleLerp(170,-170,.5),180));
test('motion loop boundaries and last-key deletion are exact',()=>{assert.equal(frameAt(2),0);assert.equal(frameAt(2,false),23);assert.equal(frameAt(-1),0);assert.throws(()=>removeKey([{frame:0,pose:{}}],0));});
