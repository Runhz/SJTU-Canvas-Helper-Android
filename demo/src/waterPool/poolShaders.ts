import {POOL_FLOOR,POOL_CEILING} from './poolDimensions';
const bounds=`const float poolFloor=${POOL_FLOOR.toFixed(3)};const float poolCeiling=${POOL_CEILING.toFixed(3)};`;
// Optical model: ray refraction + Beer-Lambert absorption, Fresnel reflection.
// Caustic area-ratio projection follows Evan Wallace / Yong Su's MIT implementation.
export const common=`${bounds}
uniform sampler2D water;uniform sampler2D caustics;uniform float level;uniform float dark;uniform vec2 tilt;
varying vec3 vWorld;
const vec3 lamp=vec3(-0.43,0.85,0.31);
vec3 environment(vec3 d){
  vec3 sky=mix(vec3(.56,.63,.67),vec3(.96,.95,.92),smoothstep(-.35,.85,d.y));
  sky=mix(sky,vec3(.24,.28,.31)*mix(.55,1.,smoothstep(-.2,.8,d.y)),dark);
  float keyGlow=pow(max(0.,dot(d,normalize(vec3(-.58,.86,.52)))),22.);
  float rimGlow=pow(max(0.,dot(d,normalize(vec3(.65,.78,-.42)))),36.);
  return sky+vec3(1.,.97,.91)*keyGlow*.58+vec3(.88,.95,.97)*rimGlow*.28;
}
vec3 floorColor(vec2 p){
  float radial=smoothstep(1.25,.05,length(p));
  vec3 deep=mix(vec3(.13,.38,.45),vec3(.07,.20,.26),dark);
  vec3 shallow=mix(vec3(.30,.60,.66),vec3(.14,.33,.39),dark);
  vec3 base=mix(deep,shallow,radial*.65+.2);
  float focus=smoothstep(.04,.85,texture2D(caustics,clamp(p*.5+.5,.02,.98)).r);
  vec3 causticTint=mix(vec3(.64,.87,.91),vec3(.36,.64,.70),dark);
  return base+causticTint*focus*mix(.46,.34,dark);
}
vec2 sideNormalXZ(vec2 p){
  float inner=0.62;
  vec2 q=abs(p)-vec2(inner);
  vec2 corner=max(q,0.);
  float len=length(corner);
  vec2 n=len>.0001?(corner/len):(abs(q.x)>abs(q.y)?vec2(1.,0.):vec2(0.,1.));
  return normalize(n*vec2(p.x>=0.?1.:-1.,p.y>=0.?1.:-1.));
}
vec3 waterNormal(vec2 p){vec2 n=texture2D(water,clamp(p,0.,1.)).ba*min(1.,max(0.,level-poolFloor)/.16);return normalize(vec3(n.x+tilt.x,sqrt(max(.02,1.-min(.98,dot(n,n)))),n.y+tilt.y));}
`;
export const surfaceVertex=`${bounds}uniform sampler2D water;uniform float level;uniform vec2 tilt;varying vec3 vWorld;
void main(){vec3 p=vec3(position.x,level+texture2D(water,uv).r*min(1.,max(0.,level-poolFloor)/.16),position.y);p.y=clamp(p.y-dot(p.xz,tilt),poolFloor+.001,poolCeiling);vWorld=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`;
export const surfaceFragment=common+`
void main(){
 vec3 n=waterNormal(vWorld.xz/vec2(2.)+.5),view=normalize(cameraPosition-vWorld);
 vec3 ray=refract(-view,n,1./1.333);float dist=max(.001,(poolFloor-vWorld.y)/min(-.02,ray.y));
 vec2 hit=vWorld.xz+ray.xz*dist;vec3 bed=floorColor(clamp(hit,-.98,.98));
 vec3 transmission=exp(-vec3(1.18,.34,.19)*dist);
 vec3 scatter=mix(vec3(.16,.58,.68),vec3(.09,.33,.41),dark);
 vec3 refracted=bed*transmission+scatter*(1.-transmission)*.48;
 float fresnel=.022+.978*pow(1.-max(0.,dot(view,n)),5.);
 vec3 reflected=environment(reflect(-view,n));
 float spec=pow(max(0.,dot(n,normalize(lamp+view))),110.);
 float edgeWall=length(max(abs(vWorld.xz)-vec2(.62),0.))-.38;
 float meniscus=exp(-pow(max(0.,-edgeWall)/.06,2.))*.14;
 vec3 c=mix(refracted,reflected,clamp(fresnel,.02,.76))+vec3(1.,.98,.93)*spec*.72+vec3(.78,.93,.96)*meniscus;
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
export const worldVertex=`varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`;
export const sideVertex=`${bounds}uniform sampler2D water;uniform float level;uniform vec2 tilt;varying vec3 vWorld;varying float vWall;void main(){vec3 p=position;vWall=1.-abs(normal.y);if(p.y>poolFloor+.01)p.y=clamp(level+texture2D(water,p.xz/vec2(2.)+.5).r*min(1.,max(0.,level-poolFloor)/.16)-dot(p.xz,tilt),poolFloor+.001,poolCeiling);vWorld=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`;
export const sideFragment=common+`varying float vWall;
void main(){if(vWall<.5)discard;
 vec3 view=normalize(cameraPosition-vWorld);
 vec2 nxz=sideNormalXZ(vWorld.xz);
 vec3 n=vec3(nxz.x,0.,nxz.y);
 if(dot(n,view)<0.)n=-n;
 float waterHeight=max(.08,level-poolFloor);
 float depth=clamp((level-vWorld.y)/waterHeight,0.,1.);
 float thickness=.55+.45*(1.-abs(dot(view,n)));
 vec3 absorption=exp(-vec3(.92,.26,.14)*(thickness*.58+depth*.35));
 vec3 shallowWater=mix(vec3(.42,.79,.84),vec3(.24,.56,.63),dark);
 vec3 deepWater=mix(vec3(.12,.45,.56),vec3(.07,.24,.32),dark);
 vec3 bodyColor=mix(deepWater,shallowWater,absorption.g*.65+(1.-depth)*.35);
 float causticGlow=texture2D(caustics,clamp(vWorld.xz*.5+.5,.04,.96)).r;
 bodyColor+=mix(vec3(.42,.74,.80),vec3(.22,.48,.55),dark)*causticGlow*smoothstep(.52,1.,depth)*.18;
 float meniscus=exp(-pow((level-vWorld.y)/.042,2.))*max(.15,level-poolFloor);
 bodyColor+=vec3(.78,.93,.96)*meniscus*.22;
 float fresnel=.025+.975*pow(1.-max(0.,dot(n,view)),4.2);
 vec3 c=mix(bodyColor,environment(reflect(-view,n)),fresnel*.38);
 gl_FragColor=vec4(c,clamp(.52+depth*.22+fresnel*.14,.48,.86));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
export const floorFragment=common+`void main(){gl_FragColor=vec4(floorColor(vWorld.xz),.78);#include <tonemapping_fragment>
#include <colorspace_fragment>
}`.replace(';#include',';\n#include');
export const glassVertex=`varying vec3 vWorld;varying vec3 vGlassNormal;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;vGlassNormal=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`;
export const glassFragment=`uniform float dark;varying vec3 vWorld;varying vec3 vGlassNormal;
void main(){vec3 n=normalize(vGlassNormal),v=normalize(cameraPosition-vWorld);float f=pow(1.-abs(dot(n,v)),3.4);
 float heightFade=smoothstep(-1.04,-.76,vWorld.y)*(1.-smoothstep(.86,1.03,vWorld.y));
 float gleam=pow(max(0.,dot(reflect(-v,n),normalize(vec3(-.55,.32,.78)))),36.)*.11;
 vec3 glass=mix(vec3(.88,.93,.94),vec3(.68,.78,.82),dark);
 gl_FragColor=vec4(mix(glass,vec3(1.),min(1.,gleam+f*.35)),.012+f*.11*heightFade+gleam*heightFade);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
export const causticVertex=`${bounds}uniform sampler2D water;uniform float level;uniform vec2 tilt;varying vec3 oldPos;varying vec3 newPos;
void main(){vec2 uv=position.xy*.5+.5;vec4 info=texture2D(water,uv);float waveScale=min(1.,max(0.,level-poolFloor)/.16);vec2 slope=info.ba*.6*waveScale+tilt;vec3 n=normalize(vec3(slope.x,sqrt(max(.01,1.-dot(slope,slope))),slope.y));vec3 light=normalize(vec3(-.43,.85,.31));vec3 flatRay=refract(-light,vec3(0.,1.,0.),1./1.333);vec3 ray=refract(-light,n,1./1.333);vec3 p=vec3(position.x,level,position.y);oldPos=p+flatRay*((poolFloor-p.y)/flatRay.y);p.y=clamp(p.y+info.r*waveScale-dot(p.xz,tilt),poolFloor+.001,poolCeiling);newPos=p+ray*((poolFloor-p.y)/ray.y);gl_Position=vec4(newPos.x,newPos.z,0.,1.);}`;
export const causticFragment=`varying vec3 oldPos;varying vec3 newPos;void main(){float a=length(dFdx(oldPos))*length(dFdy(oldPos));float b=max(.0000001,length(dFdx(newPos))*length(dFdy(newPos)));float focus=clamp((a/b-.995)*1.15,0.,.85);gl_FragColor=vec4(vec3(focus),1.);}`;
