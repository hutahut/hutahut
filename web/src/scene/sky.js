// The sky: a gradient that is warm towards the sun, with long flat strokes of cloud.
export const SKY_V = `out vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`;
export const SKY_F = /* glsl */`precision highp float; layout(location=0) out vec4 oC; layout(location=1) out vec4 oN; in vec3 d; uniform vec3 uZen,uHor,uHs,uSun,uSunC; uniform float uT,uEve;
float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);} float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.07+9.1;a*=.5;}return s;}
void main(){ vec3 v=normalize(d); float e=max(v.y,0.); float s=pow(clamp(dot(normalize(v.xz),normalize(uSun.xz))*.5+.5,0.,1.),2.2);
  vec3 low=mix(uHor,uHs,s); vec3 c=mix(low,uZen,smoothstep(.01,.15,e)); c=mix(c,mix(low,vec3(1.,.93,.86),.25),exp(-e*26.)*.55);
  // painted cloud: long flat strokes, sunlit under, blue on top
  float az=atan(v.x,-v.z); vec2 p=vec2(az*3.2+uT*.0035,e*17.); float w=fbm(vec2(p.x*.55,p.y*.45)+3.); float n=fbm(vec2(p.x*1.1+w*1.2,p.y+w*2.)); float band=smoothstep(.02,.07,e)*(1.-smoothstep(.17,.34,e));
  float m=smoothstep(.53,.57,n)*band; float m2=smoothstep(.60,.63,n)*band; vec3 lit=mix(vec3(1.),uSunC/max(uSunC.r,.001),.55); vec3 cl=mix(mix(c,lit,.45),mix(c,lit,.82),m2); c=mix(c,cl,m*.85);
  float sd=dot(v,uSun); c+=uSunC*.55*smoothstep(.9991,.9994,sd)+uSunC*.12*pow(max(sd,0.),60.); oC=vec4(c,1.); oN=vec4(.5,1.,.5,.0); }`;
