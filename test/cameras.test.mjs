import test from 'node:test';import assert from 'node:assert/strict';import {cameraModel,projectPoint,imagePoint} from '../src/cameras.mjs';
test('camera orthographic coordinates match hand calculation',()=>assert.deepEqual(projectPoint([1,2,3],{yaw:0,pitch:0,scale:100,center:[0,0,0]}),[292,-40,3]));
test('camera yaw rotates depth rather than flattening world',()=>{const p=projectPoint([1,0,0],{yaw:90,pitch:0,scale:100,center:[0,0,0]});assert.ok(Math.abs(p[0]-192)<1e-10);assert.ok(Math.abs(p[2]+1)<1e-10);});
test('TRAP-04 camera edit invalidates old projected coordinates',()=>{const a=projectPoint([.5,.3,.7],{yaw:0,pitch:0}),b=projectPoint([.5,.3,.7],{yaw:45,pitch:0});assert.notDeepEqual(a,b);assert.equal(a[0],242);});
test('camera pointer uses original image coordinates under CSS scaling',()=>assert.deepEqual(imagePoint([110,80],{left:10,top:20,width:512,height:384},256,192),[50,30]));
test('camera invalid models reject without mutating input',()=>{const x={yaw:NaN};assert.throws(()=>cameraModel(x));assert.ok(Number.isNaN(x.yaw));assert.throws(()=>cameraModel({scale:0}));});
