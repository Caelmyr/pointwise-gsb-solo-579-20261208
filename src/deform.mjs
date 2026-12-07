import {apply,poseRig} from './rig.mjs';
import {validateMesh} from './binding.mjs';
export function deformMesh(mesh,bones,pose){mesh=validateMesh(mesh);const rig=poseRig(bones,pose),vertices=mesh.vertices.map((p,i)=>{const T=rig.transforms[mesh.groups[i]],local=p.map((v,k)=>v-T.pivot[k]);return apply(T.rotation,local).map((v,k)=>v+T.target[k]);});const normals=mesh.triangles.map(tri=>{const [p,q,r]=tri.map(i=>vertices[i]),a=q.map((v,k)=>v-p[k]),b=r.map((v,k)=>v-p[k]),n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],length=Math.hypot(...n);return length<1e-12?[0,0,0]:n.map(x=>x/length);});return {vertices,normals,rig};}
export function vertexRows(deformed,mesh){return deformed.vertices.map((p,i)=>({id:i,position:[...p],group:mesh.groups[i],uv:[...mesh.uv[i]]}));}
