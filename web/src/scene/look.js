// The look of the yard: one material for everything, one shadow pass from the sun,
// one composite pass that draws the ink line, the coloured shade in corners, fog and grade.
import * as T from 'three';

export const MAT = {
  PLAIN: 0, SHAKE: 1, SIDING: 2, BOARD: 3, STONE: 4, METAL: 5, GLOW: 6, GLASS: 7, LEAF: 8, WATER: 9, GRASS: 10, GROUND: 11, ROOM: 12, WIRE: 14, LAMP: 20, BARK: 25,
};

const NOISE = /* glsl */`
float h11(float n){return fract(sin(n*127.1)*43758.5453);}
float h21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}
`;

const VERT = /* glsl */`
precision highp float; precision highp int;
in vec3 aC; in vec2 aU; in vec4 aK;          // colour, metres on the surface, (material, line id, house, extra)
#ifdef INST
in float aSway; in vec4 iTint;                // rgb tint, a = own number
#endif
#ifdef DYN
in float aBone;
uniform highp sampler2D uBones; mat3x4 bone(float f){ int b=int(f+.5); ivec2 t=ivec2((b%64)*3,b/64); return mat3x4(texelFetch(uBones,t,0),texelFetch(uBones,t+ivec2(1,0),0),texelFetch(uBones,t+ivec2(2,0),0)); }
#endif
uniform float uT, uWind; uniform sampler2D uPaint; uniform highp sampler2D uState; uniform vec4 uPaintBox; uniform mat4 uShadowM;
out vec3 vC, vN, vW; out vec2 vU; out float vX; flat out float vM; flat out float vId; flat out float vB; flat out float vR;
void main(){
  vec3 p=position, n=normal; vC=aC; vU=aU; vM=aK.x; vId=aK.y; vB=aK.z; vX=aK.w; vR=0.;
  vec4 w;
#ifdef DYN
  mat3x4 R=bone(aBone);
  w=vec4(vec4(p,1.)*R,1.); n=normalize(vec4(n,0.)*R);
#elif defined(INST)
  w=instanceMatrix*vec4(p,1.); n=normalize(mat3(instanceMatrix)*n);
  vR=iTint.a; if(vM!=25.) vC*=iTint.rgb; vId=fract(vId+iTint.a);
  vec2 o=instanceMatrix[3].xz;
  float g=sin(uT*1.15+(o.x+p.x)*.35+(o.y+p.z)*.22)*.6+sin(uT*2.6+o.x*1.7+p.y*2.+p.x*3.)*.4;
  w.x+=g*aSway*uWind; w.z+=g*aSway*uWind*.45;
  #ifdef TUFT
  vec2 guv=(o-uPaintBox.xy)/uPaintBox.zw; vec3 base=texture(uPaint,vec2(guv.x,1.-guv.y)).rgb;
  vC=mix(base*.96,base*vC*1.30+vec3(.05,.05,.0),clamp(p.y*2.4,0.,1.)); n=vec3(0.,1.,0.);
  #endif
#else
  w=vec4(p,1.);
  if(vM==14.){ float d=length(cameraPosition-w.xyz); w.xyz+=n*max(.0025,aU.x*d*.0145); }
#endif
  vW=w.xyz; vN=n;
#ifdef SHADOW
  gl_Position=uShadowM*w;
#else
  gl_Position=projectionMatrix*viewMatrix*w;
#endif
}`;

const FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oN;
in vec3 vC, vN, vW; in vec2 vU; in float vX; flat in float vM; flat in float vId; flat in float vB; flat in float vR;
uniform vec3 uSun, uSunC, uSky, uGnd, uFogC, uEye, uGlassSky; uniform float uT, uEve;
uniform sampler2D uPaint; uniform vec4 uLit[7]; uniform highp sampler2D uState; uniform vec4 uPaintBox; uniform sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowPx;
${NOISE}
float shadow(vec3 W,vec3 N){
  vec4 s=uShadowM*vec4(W+N*.05+uSun*.04,1.); vec3 c=s.xyz*.5+.5;
  if(c.x<.005||c.x>.995||c.y<.005||c.y>.995||c.z>1.) return 1.;
  float a=0.; vec2 q=vec2(uShadowPx);
  a+=texture(uShadow,vec3(c.xy+q*vec2(-.9,-.4),c.z)); a+=texture(uShadow,vec3(c.xy+q*vec2(.9,.4),c.z));
  a+=texture(uShadow,vec3(c.xy+q*vec2(-.4,.9),c.z)); a+=texture(uShadow,vec3(c.xy+q*vec2(.4,-.9),c.z));
  a+=texture(uShadow,vec3(c.xy,c.z)); a/=5.;
  return smoothstep(.12,.88,a);
}
vec4 stateOf(float b){return texelFetch(uState,ivec2(int(b+.5),0),0);}  // r windows, g sign, b lamps, a spare
float line(float x,float w){float f=fwidth(x);x=abs(fract(x-.5)-.5);return 1.-smoothstep(w,w+f*1.4,x);}
float cellEdge(vec2 c,vec2 w){vec2 f=fwidth(c);vec2 d=min(fract(c),1.-fract(c));vec2 e=1.-smoothstep(w,w+f*1.3,d);return max(e.x,e.y);}
void main(){
  int m=int(vM+.5); vec3 N=normalize(vN); vec3 A=vC; vec3 V=normalize(uEye-vW); vec3 E=vec3(0.); float dist=length(uEye-vW);
  float lineOn=1.; float nlAdd=0.; float ambK=1.; vec3 Nout=N; float id=vId; float fine=1.-smoothstep(60.,210.,dist);
  float brush=vn(vU*1.7+vId*37.)*.6+vn(vU*5.3+vId*11.)*.4; vec4 st=stateOf(vB);
  if(m==${MAT.PLAIN}){ A*=.95+.09*brush; }
#ifdef FULL
  else if(m==${MAT.SHAKE}){                      // hand-split shakes, each its own shade. A frozen seat has snow on its roof
    float row=floor(vU.y/.46); float off=h11(row*3.7+vId*50.)*2.; float cx=(vU.x+off)/.62; float cell=floor(cx);
    float j=h21(vec2(cell,row)+vId*91.); float k=h21(vec2(cell*1.7,row*2.3)+7.+vId*31.);
    float ex=line(cx,.03+.02*k);
    A*=.80+.38*j; A=mix(A,A.bgr*.9+.06,.12*step(.82,k)); A=mix(A,A*vec3(1.12,1.02,.82),step(.7,j)*.5);
    A*=1.-.42*ex*fine; A*=.93+.12*vn(vec2(vU.x*9.,vU.y*1.3));
    float snow=smoothstep(.0,.35,st.g*1.35-vn(vU*.8+vId*9.)); A=mix(A,vec3(.60,.80,1.04),snow*step(.2,N.y));
  } else if(m==${MAT.SIDING}){ float r=vU.y/.24; float f=fract(r); A*=1.-.24*(1.-smoothstep(0.,.16+fwidth(r),f))*fine; A*=.965+.06*h11(floor(r)+vId*9.)+.04*(brush-.5); }
  else if(m==${MAT.BOARD}){ float r=vU.x/.42; A*=1.-.30*line(r,.045)*fine; A*=.93+.14*h11(floor(r)+vId*7.); A*=.96+.08*vn(vec2(vU.x*7.,vU.y*.7)); }
  else if(m==${MAT.STONE}){ float row=floor(vU.y/.34); vec2 c=vec2(vU.x/(.52+.16*h11(row*1.7+vId*3.))+h11(row+vId*5.)*3.,vU.y/.34); float j=h21(floor(c)+vId*17.); A*=.84+.30*j; A=mix(A,A*.52,cellEdge(c,vec2(.035,.055))*fine); A*=.93+.12*vn(vU*4.); }
  else if(m==${MAT.METAL}){ vec3 R=reflect(-V,N); float g=smoothstep(.0,.9,R.y*.5+.5); A*=.70+.55*g; A+=uSunC*.16*smoothstep(.86,.94,dot(R,uSun)); A*=.95+.07*vn(vU*vec2(2.,9.)); }
#endif
#if defined(FULL)||defined(INST)
  else if(m==${MAT.BARK}){ A*=.78+.36*vn(vec2(vU.x*5.,vU.y*1.1)+vId*5.); }
#endif
#ifdef FULL
  if(m==${MAT.GLASS}){                           // a window. Its light is a vote
    vec3 R=reflect(-V,N); float fr=pow(1.-max(dot(N,V),0.),3.); float up=clamp(R.y*.5+.5,0.,1.); float sk=fract((vU.x+vU.y*.7)*.33+vId*3.);
    vec3 sky=mix(uFogC*.75,uGlassSky,smoothstep(.45,.9,up)); float streak=smoothstep(.46,.5,sk)*(1.-smoothstep(.68,.72,sk));
    vec3 glass=mix(vC,sky,.20+.55*fr)+sky*.09*streak;
    float on=st.r*vX; vec2 q=vU; float cur=smoothstep(.0,.05,fract(q.x*2.4)-.5);
    vec3 room=vec3(1.62,.93,.40)*(.76+.30*vn(q*2.3+vId*77.)+.10*cur); room=mix(room,vec3(.95,.46,.20),(1.-smoothstep(0.,.55,vU.y))*.45);
    A=glass; E=room*on*(.55+.85*uEve); A*=1.-.85*on;
  }
  if(m==${MAT.ROOM}){ E=vC*vec3(1.75,1.16,.72)*(.45+.55*(1.-smoothstep(.5,6.5,vX)))*(.40+.60*uEve)*.42; A*=.45*(.8+.3*brush)*(1.-.25*line(vU.x/.42,.04)); }
  if(m==${MAT.LAMP}){ float on=st.b*(1.-smoothstep(st.a-.03,st.a+.03,vX)); E=vC*vec3(2.3,1.22,.44)*on*(.35+.75*uEve); A*=mix(.62,.3,on); lineOn=mix(1.,0.,step(.5,on)); }
  if(m==${MAT.GLOW}){ A*=.90+.16*vn(vU*3.+vId*40.); E=mix(vec3(.03,.52,.42),vec3(1.9,1.12,.46),vX)*st.g*(.35+.75*uEve); A*=1.-.6*st.g; }
#endif
  if(m==${MAT.WIRE}){ lineOn=0.; }
#ifdef TERRAIN
  { vec2 u=(vW.xz-uPaintBox.xy)/uPaintBox.zw; float ed=min(min(u.x,1.-u.x),min(u.y,1.-u.y)); vec3 near=texture(uPaint,vec2(u.x,1.-u.y)).rgb; float k=smoothstep(.0,.04,ed)*(1.-smoothstep(4.,9.,vW.y));
    A=mix(vC,near,k); float n1=fbm(vW.xz*.09), n2=vn(vW.xz*vec2(1.9,.55)+n1*4.), n3=vn(vW.xz*vec2(6.5,1.6)); float n4=vn(vW.xz*vec2(.55,.20)+n1*3.);
    float mx=max(A.r,max(A.g,A.b)), mn=min(A.r,min(A.g,A.b)); float soft=smoothstep(.22,.42,(mx-mn)/mx);   // paving is grey, soft ground is not
    A*=mix(.97+.05*n3,.80+.22*n1+.13*n2*fine+.10*n3*fine+.12*step(.55,n4)*(1.-k*.5),soft);
    vec3 pl=vec3(0.); for(int i=0;i<7;i++){ vec2 q=vW.xz-uLit[i].xy; float r=length(q)/uLit[i].w; pl+=(i==6?vec3(1.7,1.12,.52):vec3(1.7,.98,.42))*uLit[i].z*pow(max(1.-r,0.),2.2); } E=A*pl*uEve;
    nlAdd=(n2-.5)*.16*soft; id=.02+.04*(1.-soft)*0.; Nout=normalize(mix(N,vec3(0.,1.,0.),.6)); }
#endif
#ifdef FULL
  if(m==${MAT.WATER}){                           // still water with the evening in it
    vec3 R=reflect(-V,vec3(0.,1.,0.)); float fr=pow(1.-max(V.y,0.),4.); float rip=vn(vW.xz*vec2(.022,.13)+vec2(uT*.06,uT*.03)); float rip2=vn(vW.xz*vec2(.05,.55)-vec2(uT*.10,0.));
    vec3 sky=mix(uFogC,uGlassSky,.25+.45*rip); float gl=smoothstep(.64,.80,rip*.6+rip2*.5);
    A=mix(A*(.90+.20*rip),sky,.24+.5*fr); A=mix(A,A*.6+uSunC*.30+.10,gl*.38); N=vec3(0.,1.,0.); nlAdd=.3; ambK=1.15; Nout=N; }
#endif
  float sh=shadow(vW,N);
  float nl=dot(N,uSun)+nlAdd;
#ifdef INST
  if(m==${MAT.LEAF}){ float r=h11(vX*91.7+vR*13.); nl+=(r-.5)*.40; A*=.88+.22*h11(vX*17.3+vR*5.); float bk=max(dot(-V,uSun),0.); A+=vec3(.10,.09,.0)*bk*sh; sh=mix(sh,1.,.12); Nout=vec3(0.);}
  if(m==${MAT.GRASS}){ nl=uSun.y+.18+(h11(vR*77.)-.5)*.5; lineOn=0.; Nout=vec3(0.,1.,0.); }
#endif
  float edge=(brush-.5)*.10;
  float lit=smoothstep(-.015,.075,nl+edge)*sh; float hi=smoothstep(.40,.52,nl+edge)*sh;
  vec3 amb=mix(uGnd,uSky,N.y*.5+.5)*ambK;
  vec3 col=A*(amb+uSunC*(lit*.70+hi*.34));
#ifdef FULL
  if(m!=${MAT.GLASS}){ float rim=pow(1.-max(dot(N,V),0.),3.); col+=A*uSky*rim*.35*step(.5,lineOn); }
#endif
  if(m==${MAT.WIRE}) col=vC*(uSky*.8+.12);
  col+=E;
  oC=vec4(col,1.); oN=vec4(Nout*.5+.5,lineOn<.5?.04:clamp(.10+id*.84,.0,.95)); 
#ifdef WIRES
  oN=vec4(0.);
#endif

#ifdef TERRAIN
  oN.a=id;
#endif
}`;

const SHADOW_FRAG = `precision highp float; out vec4 o; void main(){o=vec4(1.);}`;

export function makeLook(renderer, q) {
  const U = {
    uT: { value: 0 }, uWind: { value: .06 }, uSun: { value: new T.Vector3(-.8, .25, .5).normalize() }, uSunC: { value: new T.Color() }, uSky: { value: new T.Color() },
    uGnd: { value: new T.Color() }, uFogC: { value: new T.Color() }, uGlassSky: { value: new T.Color() }, uEye: { value: new T.Vector3() }, uEve: { value: 1 },
    uPaint: { value: null }, uLit: { value: Array.from({ length: 7 }, () => new T.Vector4(0, 0, 0, 1)) }, uPaintBox: { value: new T.Vector4(0, 0, 1, 1) }, uState: { value: null },
    uShadow: { value: null }, uShadowM: { value: new T.Matrix4() }, uShadowPx: { value: 1 / q.shadow }, uBones: { value: null },
  };
  const mk = (defs, opt = {}) => new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: U, defines: defs, vertexShader: VERT, fragmentShader: FRAG, side: T.FrontSide, ...opt });
  const mkS = (defs, opt = {}) => new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: U, defines: { ...defs, SHADOW: 1 }, vertexShader: VERT, fragmentShader: SHADOW_FRAG, side: T.DoubleSide, ...opt });
  const mats = {
    solid: mk({ FULL: 1 }, { side: T.DoubleSide }), land: mk({ TERRAIN: 1 }), leaf: mk({ INST: 1 }, { side: T.DoubleSide }), tuft: mk({ INST: 1, TUFT: 1 }, { side: T.DoubleSide }), dyn: mk({ DYN: 1, FULL: 1 }, { side: T.DoubleSide }), wire: mk({ WIRES: 1 }, { side: T.DoubleSide, transparent: true, depthWrite: false }),
  };
  const smats = { solid: mkS({}), leaf: mkS({ INST: 1 }), dyn: mkS({ DYN: 1 }) };

  // shadow target
  const srt = new T.WebGLRenderTarget(q.shadow, q.shadow, { depthTexture: new T.DepthTexture(q.shadow, q.shadow, T.UnsignedIntType), minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  srt.depthTexture.compareFunction = T.LessEqualCompare; srt.depthTexture.minFilter = srt.depthTexture.magFilter = T.LinearFilter;
  const shadowScene = new T.Scene();
  const shadowCam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 600);
  function fitShadow(center, half) {
    shadowCam.near = 1; shadowCam.far = 620; shadowCam.up.set(0, 1, 0);
    shadowCam.position.copy(center).addScaledVector(U.uSun.value, 280); shadowCam.lookAt(center); shadowCam.updateMatrixWorld(true);
    // snap to texels so the edges do not crawl when the camera drifts
    const px = 2 * half / q.shadow; const o = new T.Vector3(0, 0, 0).applyMatrix4(shadowCam.matrixWorldInverse); const ox = o.x - Math.round(o.x / px) * px, oy = o.y - Math.round(o.y / px) * px;
    shadowCam.left = -half + ox; shadowCam.right = half + ox; shadowCam.top = half + oy; shadowCam.bottom = -half + oy; shadowCam.updateProjectionMatrix();
    U.uShadowM.value.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);
  }

  // main target: colour + (normal, line id) + depth
  const size = new T.Vector2(1, 1);
  const rt = new T.WebGLRenderTarget(4, 4, { count: 2, samples: q.msaa, type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthTexture: new T.DepthTexture(4, 4, T.UnsignedIntType) });
  rt.textures[1].type = T.UnsignedByteType; rt.textures[1].minFilter = rt.textures[1].magFilter = T.NearestFilter;
  rt.depthTexture.minFilter = rt.depthTexture.magFilter = T.NearestFilter;

  const CU = {
    tC: { value: rt.textures[0] }, tN: { value: rt.textures[1] }, tD: { value: rt.depthTexture }, uPx: { value: new T.Vector2() }, uNear: { value: .5 }, uFar: { value: 1400 }, uInvVP: { value: new T.Matrix4() },
    uEye: U.uEye, uFogC: U.uFogC, uFogSun: { value: new T.Color() }, uSun: U.uSun, uT: U.uT, uFogD: { value: .0019 }, uMist: { value: 0 }, uMistC: { value: new T.Color() }, uShadeC: { value: new T.Color(.42, .44, .66) }, uInk: { value: new T.Color(.12, .07, .10) },
    uLine: { value: 1 }, uAO: { value: q.ao }, uGrade: { value: new T.Vector3(1, 1, 1) }, uSat: { value: 1.06 }, uDpr: { value: 1 },
  };
  const comp = new T.ShaderMaterial({
    glslVersion: T.GLSL3, uniforms: CU, depthTest: false, depthWrite: false,
    vertexShader: `out vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: /* glsl */`
precision highp float; in vec2 v; out vec4 o; uniform sampler2D tC,tN; uniform highp sampler2D tD; uniform vec2 uPx; uniform float uNear,uFar,uT,uFogD,uMist,uLine,uAO,uSat,uDpr; uniform mat4 uInvVP; uniform vec3 uEye,uFogC,uFogSun,uSun,uMistC,uShadeC,uInk,uGrade;
${NOISE}
float lin(float d){float z=d*2.-1.;return 2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear));}
float dz(vec2 u){return lin(texture(tD,u).r);}
void main(){
  vec3 c=texture(tC,v).rgb; vec4 n0=texture(tN,v); float raw=texture(tD,v).r; float d0=lin(raw);
  vec4 wp=uInvVP*vec4(v*2.-1.,raw*2.-1.,1.); vec3 W=wp.xyz/wp.w; float sky=step(.99999,raw);
  // ink line: where the surface, the part or the depth changes
  float e=0.; vec2 r=uPx*uDpr*uLine; vec3 N0=n0.rgb*2.-1.; float leaf=step(dot(N0,N0),.2); float wire=step(.985,n0.a);
  float dl=dz(v-vec2(r.x,0.)),dr=dz(v+vec2(r.x,0.)),du=dz(v+vec2(0.,r.y)),dd=dz(v-vec2(0.,r.y));
  float dm=min(d0,min(min(dl,dr),min(du,dd))); float open=1.;
  vec4 nn[4]; nn[0]=texture(tN,v+vec2(r.x,0.)); nn[1]=texture(tN,v-vec2(r.x,0.)); nn[2]=texture(tN,v+vec2(0.,r.y)); nn[3]=texture(tN,v-vec2(0.,r.y));
  for(int i=0;i<4;i++) open*=1.-step(.965,nn[i].a);
  float cur=max(abs(dl+dr-2.*d0),abs(du+dd-2.*d0))/dm;
  e=smoothstep(.010,.035,cur*mix(1.,.26,leaf))*mix(1.,.62,leaf);
  for(int i=0;i<4;i++){ vec3 N1=nn[i].rgb*2.-1.; float lf=step(dot(N1,N1),.2);
    if(leaf<.5&&lf<.5) e=max(e,smoothstep(.10,.42,1.-dot(normalize(N0),normalize(N1)))*.80);
    e=max(e,smoothstep(.006,.03,abs(n0.a-nn[i].a))*mix(.74,.30,max(leaf,lf)*step(.5,leaf+lf-.5))); }
  e*=open*(1.-wire);
  float far=1.-smoothstep(90.,300.,dm); e*=far*(1.-sky*step(400.,dm));
  // shade that gathers in corners, coloured
  float ao=0.; if(uAO>.5&&sky<.5&&d0<260.){ float rad=1.12/d0; float ang=h21(gl_FragCoord.xy)*6.283;
    for(int i=0;i<8;i++){ float a=ang+float(i)*2.399; float rr=rad*sqrt((float(i)+.7)/8.); vec2 o2=vec2(cos(a)*uPx.x/uPx.y,sin(a))*rr; float df=d0-dz(v+o2); ao+=smoothstep(.04,.45,df)*(1.-smoothstep(1.4,3.4,df)); }
    ao=clamp(ao/8.*1.55,0.,1.)*(1.-smoothstep(140.,260.,d0)); }
  float lum=dot(c,vec3(.3,.59,.11));
  c=mix(c,c*uShadeC*1.25,ao*.62*(1.-smoothstep(1.0,1.6,lum)));
  vec3 ink=min(c*c*.34+uInk*.16,c*.46); c=mix(c,ink,e*.82);
  // air
  vec3 dir=normalize(W-uEye); float sunny=pow(clamp(dot(normalize(dir.xz),normalize(uSun.xz))*.5+.5,0.,1.),2.);
  vec3 fc=mix(uFogC,uFogSun,sunny);
  if(sky<.5){ float f=1.-exp(-pow(max(d0-40.,0.)*uFogD,1.25)); c=mix(c,fc,clamp(f,0.,.93));
    if(uMist>.001){ float nse=fbm(W.xz*.022+vec2(uT*.03,uT*.012))*1.2+fbm(W.xz*.07-vec2(uT*.05,0.))*.5; float m=uMist*(1.-smoothstep(-1.,9.+nse*5.,W.y))*smoothstep(18.,120.,d0)*(.35+.95*nse); c=mix(c,uMistC,clamp(m,0.,.94)); } }
  // grade
  float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,uSat); c*=uGrade; c=c/(1.+max(c-.86,0.)*.62);
  c=pow(max(c,0.),vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),.22);
  vec2 q=v-.5; c*=1.-dot(q,q)*.16; c+=(h21(gl_FragCoord.xy+fract(uT))-.5)/255.;
  o=vec4(c,1.);
}` });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), comp); quad.frustumCulled = false;
  const qs = new T.Scene(); qs.add(quad); const qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  return {
    U, CU, mats, smats, shadowScene, shadowCam, fitShadow, rt, srt,
    resize(w, h, dpr) { size.set(Math.max(2, Math.round(w * dpr)), Math.max(2, Math.round(h * dpr))); rt.setSize(size.x, size.y); CU.uPx.value.set(1 / size.x, 1 / size.y); CU.uDpr.value = Math.max(.8, dpr * (.55 * h / 900 + .45)); },
    drawShadow() { U.uShadow.value = null; renderer.setRenderTarget(srt); renderer.clear(); renderer.render(shadowScene, shadowCam); U.uShadow.value = srt.depthTexture; },
    draw(scene, cam) {
      CU.uNear.value = cam.near; CU.uFar.value = cam.far; CU.uInvVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert(); U.uEye.value.copy(cam.position);
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.render(qs, qc);
    },
  };
}

/** A bright morning: the colour of sun, sky and air, and where the sun stands. `eve` is how much a lit window shines. */
const MORNING = { sun: '#ffe3b0', k: 1.18, sky: '#a9cdee', gnd: '#9aa68a', fog: '#cfe7ee', fs: '#f4efd6', zen: '#6fbbe6', hor: '#d8eff2', hs: '#fbeecb', eve: .62, dir: [-.62, .66, .56] };
export function morning() {
  const o = { k: MORNING.k, eve: MORNING.eve, dir: new T.Vector3(...MORNING.dir).normalize() };
  for (const n of ['sun', 'sky', 'gnd', 'fog', 'fs', 'zen', 'hor', 'hs']) o[n] = new T.Color(MORNING[n]);
  return o;
}
