'use strict';
// @MX:NOTE 폰 화면 위 가운데의 3D 강아지. 라이브러리 없이 거리장(SDF) 셰이더 하나로 그린다. 시안: 사용자 승인 2026-12-23(mobile-app/v4-messenger)
// @MX:SPEC docs/specs/mobile.md
/* global module */
(function () {
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
// map() 의 둘째 값: 1 털, 2 귀, 3 코, 4 눈, 5 혀
const FS = `precision highp float;
uniform vec2 R;uniform float blink,lie,smile,perk,hop,br,wag,pawL,pawR,off;uniform vec3 hr;const float zoom=1.08,cy=.3;uniform vec2 look;uniform float D,spin,sq,wink;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float ell(vec3 p,vec3 r){float k0=length(p/r),k1=length(p/(r*r));return k0*(k0-1.)/k1;}
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 hs(vec3 p){vec3 q=p-vec3(0.,mix(-.02,-.62,lie)+br*.6,mix(.05,.28,lie));q.xy*=rot(hr.z);q.yz*=rot(hr.x);q.xz*=rot(hr.y);return q;}
vec3 bd(vec3 p){p.y-=hop;p.y=(p.y+1.1)/sq-1.1;p.xz*=sqrt(sq);p.xz*=rot(spin);return p;}
float bk(float x){return x>0.?max(blink,wink):blink;}
vec2 un(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){
  p=bd(p);vec3 s=vec3(abs(p.x),p.yz);
  float b=ell(p-vec3(0.,mix(-.56,-.82,lie),mix(0.,-.1,lie)),mix(vec3(.5,.56,.44)*(1.+vec3(br,0.,br)),vec3(.74,.33+br*.4,.5),lie));
  b=smin(b,ell(s-vec3(mix(.4,.56,lie),-.86,.1),vec3(.27,.25,.32)),.14);
  vec3 L=p-vec3(-.19,0.,0.),Q=p-vec3(.19,0.,0.);float lx=mix(0.,.16,lie);
  float l1=cap(L,vec3(0.,-.5,.26),vec3(-lx,-.94+pawL,.36+pawL*.5),.125),l2=cap(Q,vec3(0.,-.5,.26),vec3(lx,-.94+pawR,.36+pawR*.5),.125);
  l1=smin(l1,ell(L-vec3(-lx,-.99+pawL,mix(.43,.62,lie)+pawL*.5),vec3(.165,.125,.2)),.08);l2=smin(l2,ell(Q-vec3(lx,-.99+pawR,mix(.43,.62,lie)+pawR*.5),vec3(.165,.125,.2)),.08);
  b=smin(b,min(l1,l2),.07);
  vec3 t=p-vec3(.34,-.84,-.22);t.xy*=rot(-wag);
  b=smin(b,cap(t,vec3(0.),vec3(.34,.16,-.02),.11),.12);b=smin(b,ell(t-vec3(.46,.33,-.02),vec3(.15,.2,.14)),.12);
  vec3 q=hs(p);vec3 e=vec3(sqrt(q.x*q.x+.006),q.yz);
  float h=ell(q-vec3(0.,.44,0.),vec3(.62,.55,.54));
  h=smin(h,ell(e-vec3(.27,.24,.26),vec3(.27,.24,.26)),.2);
  h=smin(h,ell(q-vec3(0.,.25,.46),vec3(.25,.18,.2)),.12);
  h=smin(h,ell(q-vec3(.02,.97,.1),vec3(.1,.07,.1)),.1);
  vec2 r=vec2(smin(b,h,.06),1.);
  vec3 a=e-vec3(.44,.8,-.02);a.xy*=rot(mix(-.2,-.72,perk));
  float er=ell(a-vec3(.09,-.32,.03),vec3(.19,.42,.24));r=un(r,vec2(er,2.));
  float n=ell(q-vec3(0.,.345,.655),vec3(.085,.06,.055));r=un(r,vec2(smin(n,ell(q-vec3(0.,.31,.655),vec3(.04,.05,.04)),.03),3.));
  vec3 ey=e-vec3(.245,.485,.47);ey.x-=look.x*sign(q.x)*.02;ey.y-=look.y*.02;
  float B=bk(q.x);if(B<.9)r=un(r,vec2(ell(ey,vec3(.098,.12*(1.-B)+.01,.075)),4.));
  if(smile>.02)r=un(r,vec2(ell(q-vec3(0.,.158-.01*smile,.57),vec3(.062,.07*smile,.05)),5.));
  r.x*=min(1.,sq)*.95;return r;}
vec3 nor(vec3 p){vec2 e=vec2(.0015,-.0015);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
float h31(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(abs(p.x*p.y*p.z*(p.x+p.y+p.z)));}
float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){
  vec2 u=(gl_FragCoord.xy*2.-R)/R.y;vec3 ro=vec3(0.,.02+(5.4-D)*.125,D),rd=normalize(vec3(u*zoom+vec2(0.,cy),-5.4)+vec3(0.,-.12,0.));
  float t=D-1.7,md=9.,mt=t;vec2 h=vec2(1.,0.);bool hit=false;
  for(int i=0;i<72;i++){h=map(ro+rd*t);if(h.x<md){md=h.x;mt=t;}if(h.x<.0012){hit=true;break;}t+=h.x*.85;if(t>D+1.8)break;}
  float px=2.*zoom/R.y*D/5.4;float al=hit?1.:1.-smoothstep(0.,px*1.6,md);if(al<=.01){gl_FragColor=vec4(0.);return;}
  vec3 p=ro+rd*(hit?t:mt);h=map(p);vec3 n=nor(p);vec3 q=bd(p);vec3 hq=hs(q);
  float m=h.y;vec3 c;vec3 G=vec3(.96,.70,.38),W=vec3(1.,.93,.81),E=vec3(.74,.46,.21);
  float inHead=step(-.12,hq.y)*step(hq.y,1.2);
  if(m<1.5){c=G;
    float w=1.-smoothstep(.25,.33,length((hq-vec3(0.,.21,.5))*vec3(.85,1.2,.8)));
    w=max(w,(1.-smoothstep(.0,.04,abs(hq.x)-.02-.16*(hq.y-.56)))*smoothstep(.5,.6,hq.y)*step(0.,hq.z)*(1.-smoothstep(.86,1.,hq.y)));
    w*=inHead*step(-.02,hq.y+.06);
    float ch=1.-smoothstep(.2,.36,length((q-vec3(0.,mix(-.5,-.75,lie),.42))*vec3(1.1,.75,.6)));
    float pw=smoothstep(-.88,-.97,q.y-max(pawL*step(q.x,0.),pawR*step(0.,q.x)))*step(.25,q.z);
    float tl=smoothstep(.62,.76,q.x-lie*.2)*step(q.z,.0)*step(q.y,0.);
    c=mix(c,W,clamp(max(max(w,ch*(1.-inHead*step(.1,hq.y))),max(pw,tl)),0.,1.));
    float bl=1.-smoothstep(.05,.14,length(vec2(abs(hq.x)-.36,hq.y-.3)));c=mix(c,vec3(1.,.5,.36),bl*.4*step(.2,hq.z));
    if(hq.z>.3){vec2 v=vec2(abs(hq.x),hq.y);float d=1.;if(smile>.3){d=abs(length(v-vec2(0.,.3))-.125);d=max(d,v.y-.255);}if(bk(hq.x)>=.9){vec2 z=v-vec2(.245,.485);float up=mix(1.,-1.,max(smile,step(.5,wink)));d=min(d,max(abs(length(z-vec2(0.,.06*up))-.088),(z.y-.02*up)*up));}c=mix(vec3(.2,.09,.04),c,smoothstep(.01,.022,d));}
  }else if(m<2.5)c=E;else if(m<3.5)c=vec3(.09,.05,.04);else if(m<4.5)c=vec3(.05,.03,.03);else c=vec3(.95,.4,.38);
  if(m<2.5){vec3 g=vec3(ns(q*42.),ns(q*42.+9.),ns(q*42.+21.))-.5;n=normalize(n+g*.1);c*=.97+.05*ns(q*30.);}
  vec3 l=normalize(vec3(-.55,.85,.75));float d=dot(n,l),w=clamp(d*.6+.4,0.,1.);
  float ao=1.;{float s=1.;for(int i=1;i<4;i++){float k=.07*float(i);ao-=s*(k-map(p+n*k).x)*1.5;s*=.6;}ao=clamp(ao,.35,1.);}
  float f=pow(1.-max(dot(n,-rd),0.),2.4);
  vec3 o=c*(w*vec3(1.12,1.04,.95)+vec3(.2,.19,.24)*(.6+.4*n.y))*mix(vec3(.75,.5,.38),vec3(1.),ao);
  if(m<2.5)o+=c*f*.45;
  if(m>2.5){vec3 r=reflect(rd,n);o+=pow(max(dot(r,l),0.),m>3.5&&m<4.5?60.:18.)*(m<3.5?.35:.5);}
  if(m>3.5&&m<4.5&&bk(hq.x)<.6){vec3 e=vec3(abs(hq.x)-.245,hq.y-.485,0.);vec2 k=vec2(hq.x-sign(hq.x)*.245+.03-look.x*.01,e.y-.035-look.y*.012);o=mix(o,vec3(1.),1.-smoothstep(.026,.034,length(k)));o=mix(o,vec3(.8),1.-smoothstep(.009,.015,length(k-vec2(.045,-.065))));}
  o=mix(o,vec3(dot(o,vec3(.3,.55,.15)))*vec3(.82,.82,.88),off*.9);
  o=pow(clamp(o,0.,1.),vec3(.86));
  gl_FragColor=vec4(o*al,al);}`;
const UN = ['blink', 'lie', 'smile', 'perk', 'hop', 'br', 'wag', 'pawL', 'pawR', 'off', 'hr', 'look', 'R', 'D', 'spin', 'sq', 'wink'];
// 동작: [길이 ms, t(ms) 에서의 몸짓]. 준비 동작 → 본 동작 → 살짝 지나쳤다 돌아옴 순서다. seg 는 a~b 사이에 0→1, bump 는 0→1→0
const cl = (x) => Math.min(1, Math.max(0, x)); const ez = (x) => { const y = cl(x); return y * y * (3 - 2 * y); };
const seg = (t, a, b) => ez((t - a) / (b - a)); const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((t - a) / (b - a) * Math.PI));
const inside = (t, a, b) => t > a && t < b;
const S = Math.sin;
const ACTS = {
  lean: [2900, (t) => { const i = seg(t, 140, 560) * (1 - seg(t, 2300, 2750)); return { lean: i * (1 + 0.1 * bump(t, 480, 820)) - 0.12 * bump(t, 0, 240), rx: 0.08 * i, ry: 0.28 * S((t - 700) / 330) * seg(t, 700, 850) * (1 - seg(t, 1700, 1900)), bk: inside(t, 1850, 1970) || inside(t, 2080, 2200), perk: 0.6 * i, sq: 1 - 0.05 * bump(t, 0, 260) }; }],
  spin: [1500, (t) => ({ spin: -0.45 * bump(t, 0, 420) + Math.PI * 2 * seg(t, 230, 1050) + 0.2 * bump(t, 1010, 1300), hop: 0.16 * bump(t, 300, 860), sq: 1 - 0.1 * bump(t, 60, 330) + 0.07 * bump(t, 340, 700) - 0.1 * bump(t, 840, 1080), smile: t > 800 ? 1 : 0, perk: 0.5, wag: t > 950 ? S(t / 60) * 0.35 : 0 })],
  hop: [1500, (t) => ({ hop: 0.2 * bump(t, 170, 560) + 0.13 * bump(t, 720, 1040), sq: 1 - 0.13 * bump(t, 0, 220) + 0.09 * bump(t, 200, 440) - 0.13 * bump(t, 540, 740) + 0.06 * bump(t, 740, 920) - 0.09 * bump(t, 1020, 1240), smile: 1, perk: 0.5 * bump(t, 100, 1100), wag: S(t / 60) * 0.35 })],
  tilt: [2200, (t) => ({ rz: t < 1100 ? 0.34 : -0.3, ry: t < 1100 ? -0.12 : 0.12, ly: 0.6, perk: 0.45, bk: inside(t, 1040, 1170) })],
  look: [2600, (t) => { const d = t < 850 ? -1 : t < 1750 ? 1 : 0; return { ry: 0.6 * d, lx: d * 1.4, rx: -0.04, perk: 0.35, bk: inside(t, 830, 940) || inside(t, 1730, 1840) }; }],
  shake: [1150, (t) => { const k = bump(t, 120, 950); return { rz: 0.5 * k * S(t / 38), ry: 0.3 * k * S(t / 38 + 1), direct: true, perk: 0.5 + 0.5 * S(t / 38), bk: inside(t, 120, 880), sq: 1 - 0.05 * k }; }],
  wink: [1500, (t) => ({ wink: inside(t, 330, 950) ? 1 : 0, rz: -0.16 * seg(t, 150, 350) * (1 - seg(t, 1000, 1300)), smile: inside(t, 250, 1250) ? 1 : 0, lean: 0.25 * bump(t, 150, 1250) })],
  nod: [900, (t) => ({ rx: 0.3 * bump(t, 60, 330) + 0.22 * bump(t, 420, 690), direct: true })],
};
class Dog3D {
  constructor(cv, px) {
    this.cv = cv; this.px = px; cv.width = cv.height = px; this.at = 0; this.act = null; this.lean = 0;
    this.v = { blink: 0, wink: 0, lie: 0, smile: 0, perk: 0, off: 0, rx: 0, ry: 0, rz: 0, lx: 0, ly: 0 };
    // iOS 는 앱이 뒤로 가면 그림 문맥을 버릴 수 있다: 돌려받으면 다시 만든다
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; });
    cv.addEventListener('webglcontextrestored', () => this.init());
    this.init();
  }
  init() {
    this.ok = false;
    const g = this.g = this.cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power', preserveDrawingBuffer: true }); if (!g) return;
    const p = g.createProgram();
    for (const [t, src] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const o = g.createShader(t); g.shaderSource(o, src); g.compileShader(o); g.attachShader(p, o); }
    g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) return;
    g.useProgram(p); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const a = g.getAttribLocation(p, 'a'); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
    this.u = {}; for (const n of UN) this.u[n] = g.getUniformLocation(p, n);
    g.uniform2f(this.u.R, this.px, this.px); g.viewport(0, 0, this.px, this.px); this.ok = true;
  }
  play(n, now) { if (ACTS[n]) { this.act = n; this.actAt = now; } }
  // 상태마다 목표값을 두고 부드럽게 따라가고, 동작이 있으면 그 위에 얹는다. t: 상태가 시작된 뒤 ms, shut: 눈을 감는 순간, aim: 바라볼 곳(-1~1), calm: 움직임 줄이기(한 장으로)
  draw(s, t, now, shut, aim, calm) {
    if (!this.ok) return false;
    const v = this.v; const dt = Math.min(0.1, Math.max(0, now - this.at) / 1000); this.at = now; const k = calm ? 1 : 1 - Math.exp(-dt * 9); const kb = calm ? 1 : Math.min(1, dt * 26);
    const g = { lie: 0, smile: 0, perk: 0, off: 0, rx: aim.y * -0.18, ry: aim.x * 0.35, rz: 0, lx: aim.x, ly: aim.y };
    let hop = 0; let wag = S(now / 900) * 0.06; let pl = 0; let pr = 0; let br = S(now / 620) * 0.012; let bk = shut && !calm;
    if (s === 'off') { Object.assign(g, { lie: 1, off: 1, ry: 0.15, rx: 0.05, rz: 0.1, lx: 0, ly: 0 }); bk = true; br *= 1.6; }
    else if (s === 'listen') Object.assign(g, { rx: 0.2, ry: 0, ly: -1, perk: 0.35 });
    else if (s === 'think') { const d = !calm && Math.floor(t / 2400) % 2 ? -1 : 1; Object.assign(g, { rz: 0.24 * d, rx: -0.12, ry: -0.12 * d, ly: 1.2, lx: -d }); }
    else if (s === 'work') { Object.assign(g, { rx: 0.22 + S(t / 125) * 0.02, ry: S(t / 800) * 0.12, ly: -1 }); pl = Math.max(0, S(t / 125)) * 0.16; pr = Math.max(0, -S(t / 125)) * 0.16; wag = S(t / 250) * 0.14; }
    else if (s === 'need') { Object.assign(g, { perk: 0.8, rx: -0.06, rz: 0.06 }); wag = S(t / 90) * 0.22; }
    else if (s === 'done') { Object.assign(g, { smile: 1, perk: 0.4 }); wag = S(t / 62) * 0.4; }
    if (calm) { wag = pl = pr = br = 0; if (s === 'work') { g.rx = 0.22; g.ry = 0; } }
    let lean = 0; let spin = 0; let sq = 1; let wink = 0;
    if (calm || s === 'off') this.act = null;
    if (this.act) {
      const [T, f] = ACTS[this.act]; const x = now - this.actAt;
      if (x >= T) this.act = null;
      else {
        const a = f(Math.max(0, x));
        for (const n of ['smile', 'perk']) if (a[n] !== undefined) g[n] = Math.max(g[n], a[n]);
        for (const n of ['rx', 'ry', 'rz', 'lx', 'ly']) if (a[n] !== undefined) { g[n] = a[n]; if (a.direct) v[n] += (a[n] - v[n]) * 0.7; }
        lean = a.lean || 0; spin = a.spin || 0; sq = a.sq || 1; wink = a.wink || 0; hop = a.hop || 0; if (a.wag) wag = a.wag; if (a.bk) bk = true;
      }
    }
    this.lean = lean;
    for (const n in g) v[n] += (g[n] - v[n]) * k;
    v.wink += (wink - v.wink) * kb; v.blink += ((bk ? 1 : 0) - v.blink) * kb;
    const G = this.g; const u = this.u;
    for (const n of ['blink', 'wink', 'lie', 'smile', 'perk', 'off']) G.uniform1f(u[n], v[n]);
    for (const [n, x] of [['hop', hop], ['br', br], ['wag', wag], ['pawL', pl], ['pawR', pr], ['D', 5.4 - 1.75 * lean], ['spin', spin], ['sq', sq]]) G.uniform1f(u[n], x);
    G.uniform3f(u.hr, v.rx, v.ry, v.rz); G.uniform2f(u.look, v.lx, v.ly);
    G.clear(G.COLOR_BUFFER_BIT); G.drawArrays(G.TRIANGLES, 0, 3); return true;
  }
}
const api = { ACTS, Dog3D };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.MaruDog3D = api;
})();
