import {poseModel} from './rig.mjs';
export const FPS=12,FRAME_COUNT=24;
export function angleLerp(a,b,t){let delta=((b-a+180)%360+360)%360-180;return a+t*delta;}
export function keyframes(input){if(!Array.isArray(input)||input.length<1||input.length>24)throw Error('one to24 keys required');const seen=new Set();return input.map(k=>{if(!Number.isInteger(k.frame)||k.frame<0||k.frame>=24||seen.has(k.frame))throw Error('invalid/duplicate key frame');seen.add(k.frame);return {frame:k.frame,pose:poseModel(k.pose)};}).sort((a,b)=>a.frame-b.frame);}
export function setKey(input,frame,pose){return keyframes([...input.filter(k=>k.frame!==frame),{frame,pose}]);}
export function removeKey(input,frame){const rest=input.filter(k=>k.frame!==frame);if(!rest.length)throw Error('retain at least one key');return keyframes(rest);}
export function samplePose(input,frame){if(!Number.isFinite(frame))throw Error('invalid frame time');const keys=keyframes(input);let right=keys.findIndex(k=>k.frame>=frame);if(right===0)return structuredClone(keys[0].pose);if(right<0)return structuredClone(keys.at(-1).pose);const a=keys[right-1],b=keys[right],t=(frame-a.frame)/(b.frame-a.frame),p={root:a.pose.root.map((v,i)=>v+(b.pose.root[i]-v)*t)};for(let name of ['shoulderYaw','shoulderPitch','elbowYaw','elbowPitch'])p[name]=angleLerp(a.pose[name],b.pose[name],t);return p;}
export function frameAt(seconds,loop=true){if(!Number.isFinite(seconds))throw Error('invalid time');let f=Math.max(0,Math.floor(seconds*FPS+1e-10));return loop?f%FRAME_COUNT:Math.min(FRAME_COUNT-1,f);}
