import {projectPoint} from './cameras.mjs';
const edge=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
export const PROP_COLOR=[255,176,64];
export function propBox(center,size){
  if(!Array.isArray(center)||center.length!==3||center.some(x=>!Number.isFinite(x)))throw Error('invalid prop center');
  if(!Array.isArray(size)||size.length!==3||size.some(x=>!Number.isFinite(x)||x<=0))throw Error('invalid prop size');
  const [hx,hy,hz]=size.map(v=>v/2),[cx,cy,cz]=center;
  const vertices=[[-hx,-hy,-hz],[hx,-hy,-hz],[hx,hy,-hz],[-hx,hy,-hz],[-hx,-hy,hz],[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz]].map(p=>[p[0]+cx,p[1]+cy,p[2]+cz]);
  const faces=[[0,3,7],[0,7,4],[1,5,6],[1,6,2],[0,1,5],[0,5,4],[3,2,6],[3,6,7],[0,2,1],[0,3,2],[4,5,6],[4,6,7]];
  const normals=[[-1,0,0],[-1,0,0],[1,0,0],[1,0,0],[0,-1,0],[0,-1,0],[0,1,0],[0,1,0],[0,0,-1],[0,0,-1],[0,0,1],[0,0,1]];
  return {vertices,triangles:faces,normals};
}
export function raster(mesh,deformed,camera,texture,width=384,height=320,extras=null){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>2000000)throw Error('invalid output size');
  if(!texture||texture.width<1||texture.height<1||texture.data.length!==texture.width*texture.height*4)throw Error('invalid texture');
  const pixels=new Uint8ClampedArray(width*height*4),depth=new Float64Array(width*height).fill(-Infinity),faces=new Int32Array(width*height).fill(-1);
  for(let i=0;i<width*height;i++)pixels.set([18,27,37,255],i*4);
  const projected=deformed.vertices.map(p=>projectPoint(p,camera,width,height));
  mesh.triangles.forEach((tri,id)=>{
    const q=tri.map(i=>projected[i]),area=edge(q[0],q[1],q[2]);
    if(Math.abs(area)<1e-12)return;
    const min=[0,1].map(k=>Math.max(0,Math.floor(Math.min(...q.map(p=>p[k]))))),max=[width-1,height-1].map((v,k)=>Math.min(v,Math.ceil(Math.max(...q.map(p=>p[k])))));
    for(let y=min[1];y<=max[1];y++)for(let x=min[0];x<=max[0];x++){
      const point=[x+.5,y+.5],w=[edge(q[1],q[2],point)/area,edge(q[2],q[0],point)/area,edge(q[0],q[1],point)/area];
      if(w.some(v=>v<-1e-9))continue;
      const z=w.reduce((s,v,k)=>s+v*q[k][2],0),idx=y*width+x;
      if(z<=depth[idx]+1e-9)continue;
      const uv=[0,1].map(c=>w.reduce((s,v,k)=>s+v*mesh.uv[tri[k]][c],0)),u=Math.max(0,Math.min(texture.width-1,Math.floor(uv[0]*texture.width+1e-9))),v=Math.max(0,Math.min(texture.height-1,Math.floor(uv[1]*texture.height+1e-9))),src=(v*texture.width+u)*4,alpha=texture.data[src+3];
      if(alpha===0)continue;
      const light=.45+.55*Math.abs(deformed.normals[id][2]);
      for(let c=0;c<3;c++)pixels[idx*4+c]=Math.round(texture.data[src+c]*light*alpha/255+pixels[idx*4+c]*(1-alpha/255));
      pixels[idx*4+3]=255;depth[idx]=z;faces[idx]=id;
    }
  });
  if(extras?.prop){
    const box=propBox(extras.prop.center,extras.prop.size),color=extras.prop.color??PROP_COLOR;
    const propProjected=box.vertices.map(p=>projectPoint(p,camera,width,height));
    box.triangles.forEach((tri,id)=>{
      const q=tri.map(i=>propProjected[i]),area=edge(q[0],q[1],q[2]);
      if(Math.abs(area)<1e-12)return;
      const min=[0,1].map(k=>Math.max(0,Math.floor(Math.min(...q.map(p=>p[k]))))),max=[width-1,height-1].map((v,k)=>Math.min(v,Math.ceil(Math.max(...q.map(p=>p[k])))));
      for(let y=min[1];y<=max[1];y++)for(let x=min[0];x<=max[0];x++){
        const point=[x+.5,y+.5],w=[edge(q[1],q[2],point)/area,edge(q[2],q[0],point)/area,edge(q[0],q[1],point)/area];
        if(w.some(v=>v<-1e-9))continue;
        const z=w.reduce((s,v,k)=>s+v*q[k][2],0),idx=y*width+x;
        if(z<=depth[idx]+1e-9)continue;
        const light=.45+.55*Math.abs(box.normals[id][2]);
        for(let c=0;c<3;c++)pixels[idx*4+c]=Math.round(color[c]*light);
        pixels[idx*4+3]=255;depth[idx]=z;
      }
    });
  }
  return {pixels,depth,faces,projected,width,height};
}
export function pickVertex(rendered,mesh,x,y){x=Math.floor(x);y=Math.floor(y);if(x<0||y<0||x>=rendered.width||y>=rendered.height)return null;const face=rendered.faces[y*rendered.width+x];if(face<0)return null;const candidates=mesh.triangles[face];return candidates.reduce((a,b)=>Math.hypot(rendered.projected[a][0]-x,rendered.projected[a][1]-y)<=Math.hypot(rendered.projected[b][0]-x,rendered.projected[b][1]-y)?a:b);}
