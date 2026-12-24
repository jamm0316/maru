'use strict';
// @MX:NOTE PC 화면의 마루: 두 발로 서고 걷는 3D 강아지(사용자 결정 2026-12-24). 폰의 앉은 강아지(mobile/dog3d.js)와 얼굴·털은 같고 몸만 다르다. 라이브러리 없이 거리장(SDF) 셰이더 하나로 그린다
// @MX:SPEC docs/specs/app-shell.md
// 몸짓(MaruRig)은 화면 없이 값만 계산한다. 그리기(engine)는 WebGL 문맥 하나로 하고 자리(put)마다 2D 캔버스에 옮긴다. 보이지 않는 자리와 숨은 창에서는 그리지 않는다
(function () {
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
// map() 의 둘째 값: 1 털, 2 귀, 3 코, 4 눈
const FS = `precision highp float;
uniform vec2 R;uniform float blink,smile,perk,hop,br,wag,off,by,roll,bow,fpL,fpR;uniform vec3 hr,HL,HR,FL,FR;const float zoom=1.4,cy=-.07;uniform vec2 look;uniform float D,spin,sq,wink;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float ell(vec3 p,vec3 r){float k0=length(p/r),k1=length(p/(r*r));return k0*(k0-1.)/k1;}
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 hs(vec3 p){vec3 q=p-vec3(0.,-.02+br*.6,.05);q.xy*=rot(hr.z);q.yz*=rot(hr.x);q.xz*=rot(hr.y);return q;}
vec3 bd(vec3 p){p.y-=hop;p.y=(p.y+1.38)/sq-1.38;p.xz*=sqrt(sq);p.xz*=rot(spin);return p;}
vec3 up(vec3 p){p.y-=by;p.y+=.9;p.xy*=rot(roll);p.yz*=rot(bow);p.y-=.9;return p;}
float leg(vec3 p,float x,vec3 F,float a){float d=cap(p,vec3(x,-.9+by,0.),F+vec3(0.,.09,-.04),.15);vec3 f=p-F;f.yz*=rot(a);return smin(d,ell(f-vec3(0.,.01,.07),vec3(.175,.115,.235)),.08);}
float arm(vec3 p,float x,vec3 H){return smin(cap(p,vec3(x,-.36,.05),H,.112),length(p-H)-.142,.06);}
float bk(float x){return x>0.?max(blink,wink):blink;}
vec2 un(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){
  p=bd(p);float lg=min(leg(p,-.19,FL,fpL),leg(p,.19,FR,fpR));p=up(p);
  float b=ell(p-vec3(0.,-.56,0.),vec3(.45,.48,.4)*(1.+vec3(br,0.,br)));
  b=smin(b,lg,.1);
  b=smin(b,min(arm(p,-.36,HL),arm(p,.36,HR)),.05);
  vec3 t=p-vec3(.24,-.82,-.26);t.xy*=rot(-wag);
  b=smin(b,cap(t,vec3(0.),vec3(.34,.16,-.02),.11),.12);b=smin(b,ell(t-vec3(.46,.33,-.02),vec3(.15,.2,.14)),.12);
  vec3 q=hs(p);vec3 e=vec3(sqrt(q.x*q.x+.006),q.yz);
  float h=ell(q-vec3(0.,.44,0.),vec3(.68,.6,.56));
  h=smin(h,ell(e-vec3(.27,.24,.26),vec3(.27,.24,.26)),.2);
  h=smin(h,ell(q-vec3(0.,.25,.46),vec3(.25,.18,.2)),.12);
  h=smin(h,ell(q-vec3(.02,.97,.1),vec3(.1,.07,.1)),.1);
  vec2 r=vec2(smin(b,h,.06),1.);
  vec3 a=e-vec3(.44,.8,-.02);a.xy*=rot(mix(-.2,-.72,perk));
  float er=ell(a-vec3(.09,-.32,.03),vec3(.19,.42,.24));r=un(r,vec2(er,2.));
  float n=ell(q-vec3(0.,.345,.655),vec3(.081,.057,.052));r=un(r,vec2(smin(n,ell(q-vec3(0.,.31,.655),vec3(.04,.05,.04)),.03),3.));
  vec3 ey=e-vec3(.245,.485,.47);ey.x-=look.x*sign(q.x)*.02;ey.y-=look.y*.02;
  float B=bk(q.x);if(B<.9)r=un(r,vec2(ell(ey+vec3(.02,-.01,0.),vec3(.078,.155*(1.-B)+.01,.07)),4.));
  r.x*=min(1.,sq)*.95;return r;}
vec3 nor(vec3 p){vec2 e=vec2(.0015,-.0015);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
float h31(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(abs(p.x*p.y*p.z*(p.x+p.y+p.z)));}
float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){
  vec2 u=(gl_FragCoord.xy*2.-R)/R.y;vec3 ro=vec3(0.,.02+(5.4-D)*.29,D),rd=normalize(vec3(u*zoom+vec2(0.,cy),-5.4)+vec3(0.,-.12,0.));
  float t=D-1.7,md=9.,mt=t;vec2 h=vec2(1.,0.);bool hit=false;
  for(int i=0;i<72;i++){h=map(ro+rd*t);if(h.x<md){md=h.x;mt=t;}if(h.x<.0012){hit=true;break;}t+=h.x*.85;if(t>D+1.8)break;}
  float px=2.*zoom/R.y*D/5.4;float al=hit?1.:1.-smoothstep(0.,px*1.6,md);if(al<=.01){gl_FragColor=vec4(0.);return;}
  vec3 p=ro+rd*(hit?t:mt);h=map(p);vec3 n=nor(p);vec3 lq=bd(p);vec3 q=up(lq);vec3 hq=hs(q);
  float m=h.y;vec3 c;vec3 G=vec3(.96,.70,.38),W=vec3(1.,.93,.81),E=vec3(.74,.46,.21);
  float inHead=step(-.12,hq.y)*step(hq.y,1.2);
  if(m<1.5){c=G;
    float w=1.-smoothstep(.25,.33,length((hq-vec3(0.,.21,.5))*vec3(.85,1.2,.8)));
    w*=inHead*step(-.02,hq.y+.06);
    float ch=1.-smoothstep(.2,.36,length((q-vec3(0.,-.52,.42))*vec3(1.1,.72,.6)));
    float pw=1.-smoothstep(.15,.19,min(length(q-HL),length(q-HR)));
    pw=max(pw,1.-smoothstep(.2,.25,min(length((lq-FL-vec3(0.,-.03,.1))*vec3(1.,1.4,.8)),length((lq-FR-vec3(0.,-.03,.1))*vec3(1.,1.4,.8)))));
    float tl=smoothstep(.52,.64,q.x)*step(q.z,-.12)*step(q.y,0.);
    c=mix(c,W,clamp(max(max(w,ch*(1.-inHead*step(.1,hq.y))),max(pw,tl)),0.,1.));
    float bl=1.-smoothstep(.05,.14,length(vec2(abs(hq.x)-.36,hq.y-.3)));c=mix(c,vec3(1.,.5,.36),bl*.4*step(.2,hq.z)*.5);
    if(hq.z>.3){vec2 v=vec2(abs(hq.x),hq.y);float d=1.;if(smile>.3){d=abs(length(v-vec2(0.,.3))-.125);d=max(d,v.y-.255);}if(bk(hq.x)>=.9){vec2 z=v-vec2(.245,.485);float up=mix(1.,-1.,max(smile,step(.5,wink)));d=min(d,max(abs(length(z-vec2(0.,.06*up))-.088),(z.y-.02*up)*up));}c=mix(vec3(.2,.09,.04),c,smoothstep(.01,.022,d));}
  }else if(m<2.5)c=E;else if(m<3.5)c=vec3(.09,.05,.04);else c=vec3(.05,.03,.03);
  if(m<2.5){vec3 g=vec3(ns(q*42.),ns(q*42.+9.),ns(q*42.+21.))-.5;n=normalize(n+g*.1);}
  vec3 l=normalize(vec3(-.55,.85,.75));float d=dot(n,l),w=clamp(d*.6+.4,0.,1.);
  float ao=1.;{float s=1.;for(int i=1;i<4;i++){float k=.07*float(i);ao-=s*(k-map(p+n*k).x)*1.5;s*=.6;}ao=clamp(ao,.35,1.);}
  float f=pow(1.-max(dot(n,-rd),0.),2.4);
  vec3 o=c*(w*vec3(1.12,1.04,.95)+vec3(.2,.19,.24)*(.6+.4*n.y))*mix(vec3(.75,.5,.38),vec3(1.),ao);
  if(m<2.5)o+=c*f*.45;
  if(m>2.5){vec3 r=reflect(rd,n),g=l;if(m>3.5&&hq.x>0.)g.x=-g.x;o+=pow(max(dot(r,g),0.),m>3.5&&m<4.5?60.:18.)*(m<3.5?.35:.5);}
  if(m>3.5&&m<4.5&&bk(hq.x)<.6){vec3 e=vec3(abs(hq.x)-.245,hq.y-.485,0.);vec2 k=vec2(hq.x-(hq.x<0.?-.275:.191)-look.x*.01,e.y-.035-look.y*.012);o=mix(o,vec3(1.),1.-smoothstep(.026,.034,length(k)));o=mix(o,vec3(.8),1.-smoothstep(.009,.015,length(k-vec2(.045,-.065))));}
  o=mix(o,vec3(dot(o,vec3(.3,.55,.15)))*vec3(.82,.82,.88),off*.9);
  o=pow(clamp(o,0.,1.),vec3(.86));
  gl_FragColor=vec4(o*al,al);}`;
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
const HANDS = { HL: [-0.55, -0.7, 0.12], HR: [0.55, -0.7, 0.12] };
class MaruRig {
  constructor() {
    this.v = { blink: 0, wink: 0, smile: 0, perk: 0, off: 0, rx: 0, ry: 0, rz: 0, lx: 0, ly: 0, near: 0, sit: 0, yaw: 0, bow: 0, gait: 0 };
    this.p = { HL: [...HANDS.HL], HR: [...HANDS.HR] }; this.dir = 1; this.ph = 0; this.at = 0; this.act = ''; this.actAt = 0;
  }
  play(n, now) { if (ACTS[n]) { this.act = n; this.actAt = now; } }
  // 상태마다 목표값을 두고 부드럽게 따라가고, 동작이 있으면 그 위에 얹는다. 셰이더에 넣을 값을 돌려준다.
  // t: 상태가 시작된 뒤 ms, shut: 눈을 감는 순간, calm: 움직임 줄이기(바로 목표 자세로), far: 다가오지 않고 늘 온몸을 보인다
  step(s, t, now, shut, calm, far) {
    const v = this.v; const dt = Math.min(0.1, Math.max(0, now - this.at) / 1000); this.at = now; const k = calm ? 1 : 1 - Math.exp(-dt * 9); const kb = calm ? 1 : Math.min(1, dt * 26);
    const g = { smile: 0, perk: 0, off: 0, rx: 0, ry: 0, rz: 0, lx: 0, ly: 0, near: 0, sit: 0, yaw: 0, bow: 0, gait: 0 };
    let hop = 0; let wag = S(now / 900) * 0.06; let br = S(now / 620) * 0.012; let bk = shut && !calm;
    // 손은 어깨에서 내린 자리가 기본이고 상태가 자리를 바꾼다. 빠르게 흔드는 동작(걷기·손 흔들기)은 따라가기 없이 바로 얹는다
    const H = { HL: [-0.55, -0.7 + br, 0.12], HR: [0.55, -0.7 + br, 0.12] }; let period = 640; let dL = [0, 0, 0]; let dR = [0, 0, 0];
    if (s === 'off') { Object.assign(g, { sit: 1, near: -0.14, off: 1, ry: 0.12, rx: 0.24, rz: 0.18, lx: 0, ly: 0 }); H.HL = [-0.36, -0.86, 0.36]; H.HR = [0.36, -0.86, 0.36]; bk = true; br *= 1.6; }
    else if (s === 'nap') { Object.assign(g, { sit: 1, near: -0.14, ry: 0.12, rx: 0.24, rz: 0.18, lx: 0, ly: 0 }); H.HL = [-0.36, -0.86, 0.36]; H.HR = [0.36, -0.86, 0.36]; bk = true; br *= 1.6; }
    else if (s === 'listen') { Object.assign(g, { rx: 0.2, ry: 0, ly: -1, perk: 0.35, near: 0.62 }); H.HL = [-0.15, -0.58, 0.48]; H.HR = [0.15, -0.58, 0.48]; }
    else if (s === 'think') { Object.assign(g, { rz: 0.2, rx: -0.1, ry: 0.12, ly: 1.2, lx: 1, near: 0.62 }); H.HR = [0.2, -0.17, 0.56]; H.HL = [-0.1, -0.6, 0.46]; }
    else if (s === 'work') Object.assign(g, { yaw: 0.44, ry: -0.14, rx: 0.04, perk: 0.2, gait: 1 });
    else if (s === 'walk') { Object.assign(g, { yaw: 0.87 * this.dir, ry: -0.35 * this.dir, perk: 0.2, gait: 1 }); period = 760; }
    else if (s === 'sniff') { Object.assign(g, { yaw: 0.7 * this.dir, bow: -0.4, rx: 0.2 + (calm ? 0 : 0.07 * Math.max(0, S(t / 64))), ly: -1 }); H.HL = [-0.4, -0.72, -0.3]; H.HR = [0.4, -0.72, -0.3]; wag = S(t / 80) * 0.3; }
    else if (s === 'eat') { Object.assign(g, { sit: 1, near: -0.14, rx: 0.2 + (calm ? 0 : 0.12 * S(t / 110)), ly: -1 }); H.HL = [-0.26, -0.72, 0.52]; H.HR = [0.26, -0.72, 0.52]; wag = S(t / 80) * 0.3; }
    else if (s === 'alert') { Object.assign(g, { perk: 0.8 }); wag = S(now / 160) * 0.16; }
    else if (s === 'need') {
      Object.assign(g, { perk: 0.6, rx: -0.04, rz: 0.06, near: 0.45 }); H.HR = [0.86, -0.06, 0.24];
      const w = t % 4000; if (!calm && w < 1500) dR = [0.1 * S(w / 500 * 2 * Math.PI), 0.03 * S(w / 250 * 2 * Math.PI), 0]; wag = S(t / 90) * 0.22;
    } else if (s === 'done') {
      Object.assign(g, { smile: 1, perk: 0.4, near: t > 750 || calm ? 0.45 : 0 }); wag = S(t / 62) * 0.4; H.HL = [-0.82, -0.12, 0.16]; H.HR = [0.82, -0.12, 0.16];
      if (!calm) hop = 0.24 * bump(t, 140, 620);
    }
    else if (s === 'kick') { Object.assign(g, { yaw: 0.87 * this.dir, ry: -0.35 * this.dir, ly: -1 }); }
    if (far) g.near = Math.min(0, g.near);
    if (calm) { wag = br = 0; g.gait = 0; if (s === 'work' || s === 'walk') { dL = [0, 0, 0.12]; dR = [0, 0, -0.12]; } }
    let lean = 0; let spin = 0; let sq = 1; let wink = 0;
    if (calm || s === 'off') this.act = '';
    if (this.act) {
      const [T, f] = ACTS[this.act]; const x = now - this.actAt;
      if (x >= T) this.act = '';
      else {
        const a = f(Math.max(0, x));
        for (const n of ['smile', 'perk']) if (a[n] !== undefined) g[n] = Math.max(g[n], a[n]);
        for (const n of ['rx', 'ry', 'rz', 'lx', 'ly']) if (a[n] !== undefined) { g[n] = a[n]; if (a.direct) v[n] += (a[n] - v[n]) * 0.7; }
        lean = a.lean || 0; spin = a.spin || 0; sq = a.sq || 1; wink = a.wink || 0; hop = a.hop || 0; if (a.wag) wag = a.wag; if (a.bk) bk = true;
      }
    }
    for (const n in g) v[n] += (g[n] - v[n]) * k;
    for (const n of ['HL', 'HR']) for (let i = 0; i < 3; i++) this.p[n][i] += (H[n][i] - this.p[n][i]) * k;
    v.wink += (wink - v.wink) * kb; v.blink += ((bk ? 1 : 0) - v.blink) * kb;
    // 걷기 한 바퀴 = 두 걸음. 디딤(발이 가장 벌어짐) → 눌림 → 지나감 → 가장 높음. 팔은 다리와 반대로, 몸은 딛는 쪽으로 기운다
    this.ph = (this.ph + dt * 1000 / period * 2 * Math.PI) % (2 * Math.PI); const ph = this.ph; const w = v.gait; const C = Math.cos(ph); const Z = S(ph);
    const A = 0.23; const st = v.sit; const fL = [-0.2 - 0.07 * st, -1.27 + 0.03 * st + w * 0.15 * Math.max(0, -Z), 0.02 + 0.52 * st + w * A * C]; const fR = [0.2 + 0.07 * st, -1.27 + 0.03 * st + w * 0.15 * Math.max(0, Z), 0.02 + 0.52 * st - w * A * C];
    if (calm && (s === 'work' || s === 'walk')) { fL[2] += 0.14; fR[2] -= 0.14; }
    if (s === 'kick') { const q = bump(t, 120, 520) - 0.5 * bump(t, 0, 160); fR[1] += 0.2 * Math.abs(q); fR[2] += 0.42 * q; }
    const by = -0.33 * st - w * 0.035 * Math.cos(2 * ph - 1.2); const roll = w * 0.09 * S(ph + 0.3); sq *= 1 - w * 0.025 * Math.max(0, Math.cos(2 * ph - 1.2));
    const hl = [this.p.HL[0] + dL[0], this.p.HL[1] + dL[1] + w * 0.05 * Math.abs(C), this.p.HL[2] + dL[2] - w * 0.27 * C]; const hr = [this.p.HR[0] + dR[0], this.p.HR[1] + dR[1] + w * 0.05 * Math.abs(C), this.p.HR[2] + dR[2] + w * 0.27 * C];
    if (w > 0.05) wag += w * 0.17 * S(ph);
    const fp = -0.95 * st; const tilt = 0.4 * w; const cam = v.near + lean * (1 - v.near);
    return {
      blink: v.blink, wink: v.wink, smile: v.smile, perk: v.perk, off: v.off, bow: v.bow, hop: hop * 0.3, br, wag, by, roll, D: 5.4 - 1.75 * (far ? Math.min(0, cam) : cam), spin: spin + v.yaw, sq,
      fpL: fp - tilt * Math.max(0, C) * Math.max(0, -Z), fpR: fp - tilt * Math.max(0, -C) * Math.max(0, Z), HL: hl, HR: hr, FL: fL, FR: fR, hr: [v.rx, v.ry, v.rz - roll * 0.6], look: [v.lx, v.ly],
    };
  }
}
// ---- 그리기 ----
const PX = 256; const FALLBACK = 'maru-stand.png'; // 가장 큰 자리(환영 120px)의 두 배 남짓. WebGL 을 못 쓰면 서 있는 그림 한 장으로 대신한다
const UN = ['blink', 'wink', 'smile', 'perk', 'off', 'bow', 'hop', 'br', 'wag', 'by', 'roll', 'D', 'spin', 'sq', 'fpL', 'fpR', 'HL', 'HR', 'FL', 'FR', 'hr', 'look', 'R'];
const engine = {
  cv: null, g: null, u: null, ok: false, img: null,
  start() {
    if (this.cv) return; const cv = this.cv = document.createElement('canvas'); cv.width = cv.height = PX;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; this.fallback(); });
    cv.addEventListener('webglcontextrestored', () => { this.init(); if (!this.ok) this.fallback(); wakeAll(); });
    this.init(); if (!this.ok) this.fallback();
  },
  fallback() { // 문맥을 못 만들거나 도중에 잃으면 그림 한 장
    if (this.img) { wakeAll(); return; }
    const im = new Image(); im.onload = () => { this.img = im; wakeAll(); }; im.src = FALLBACK;
  },
  init() {
    this.ok = false; const g = this.g = this.cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power', preserveDrawingBuffer: true }); if (!g) return;
    const p = g.createProgram();
    for (const [t, src] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const o = g.createShader(t); g.shaderSource(o, src); g.compileShader(o); g.attachShader(p, o); }
    g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) return;
    g.useProgram(p); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const a = g.getAttribLocation(p, 'a'); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
    this.u = {}; for (const n of UN) this.u[n] = g.getUniformLocation(p, n);
    this.ok = true;
  },
  // 2D 문맥 c 의 (x, y) 에 size 크기로 그린다. px 는 셰이더로 그리는 한 변의 화소 수
  draw(c, pose, px, x, y, size) {
    if (!this.ok) { if (this.img) c.drawImage(this.img, x, y, size, size); return; }
    const g = this.g; g.viewport(0, 0, px, px); g.uniform2f(this.u.R, px, px);
    for (const n in pose) { const q = pose[n]; if (!Array.isArray(q)) g.uniform1f(this.u[n], q); else if (q.length === 3) g.uniform3f(this.u[n], q[0], q[1], q[2]); else g.uniform2f(this.u[n], q[0], q[1]); }
    g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3);
    c.drawImage(this.cv, 0, PX - px, px, px, x, y, size, size);
  },
};
// ---- 자리: 캔버스마다 하나. 타이머 하나가 보이는 자리만 돌린다 ----
const SLOW = { idle: 66, alert: 66, listen: 66, nap: 66 }; const FAST_MS = 33; const SETTLE_MS = 1500; // 가만히 있는 상태는 약 15장/초, 꺼짐은 자세가 가라앉으면 멈춘다
const spots = new Map(); let timer = 0; let calmQ = null; let io = null;
const calm = () => !!(calmQ && calmQ.matches);
function setup() {
  if (io) return; engine.start();
  calmQ = matchMedia('(prefers-reduced-motion: reduce)'); calmQ.addEventListener('change', wakeAll);
  io = new IntersectionObserver((es) => { for (const e of es) { const o = spots.get(e.target); if (!o) continue; if (!e.isIntersecting && o.seen && !e.target.isConnected) { drop(o); continue; } if (e.isIntersecting) o.seen = true; if (o.vis !== e.isIntersecting) { o.vis = e.isIntersecting; if (o.vis) wake(o); } } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); timer = 0; } else wakeAll(); });
}
function drop(o) { spots.delete(o.cv); io.unobserve(o.cv); }
function wake(o) { o.due = 0; clearTimeout(timer); timer = setTimeout(run, 0); }
function wakeAll() { for (const o of spots.values()) o.due = 0; clearTimeout(timer); timer = setTimeout(run, 0); }
function run() {
  timer = 0; if (document.hidden) return; const now = performance.now(); let next = Infinity;
  for (const o of spots.values()) {
    if (!o.vis) continue;
    if (now >= o.due - 2) { try { paint(o, now); } catch (e) { o.due = Infinity; } } // 그림이 실패해도 다른 자리는 이어 돈다
    next = Math.min(next, o.due);
  }
  if (next < Infinity) timer = setTimeout(run, Math.max(4, next - performance.now()));
}
function paint(o, now) {
  const still = calm(); const dt = Math.min(100, Math.max(0, now - o.last)); o.last = now;
  if (o.tick && !still) o.tick(dt, now); // 무대가 상태·방향·자리를 정한다
  const want = still && o.tick ? 'idle' : o.want; // 동작 줄이기면 무대는 선 한 장
  if (want !== o.state) { o.state = want; o.at = now; o.age = 0; } else o.age += dt; // age: 실제로 그린 시간만 센다(숨었다 돌아와도 자세가 끝까지 잡힌다)
  if (now > o.blink + 130) o.blink = now + 2000 + Math.random() * 2000;
  const s = o.state; const pose = o.rig.step(s, now - o.at, now, now >= o.blink, still, o.far); const c = o.cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, o.cv.width, o.cv.height);
  const px = Math.min(PX, o.px); if (o.scene) o.scene(c, (x, y, size) => engine.draw(c, pose, px, x, y, size), still); else engine.draw(c, pose, px, 0, 0, o.cv.width);
  o.due = still || !engine.ok && !o.tick || s === 'off' && o.age > SETTLE_MS ? Infinity : now + (o.rig.act ? FAST_MS : SLOW[s] || FAST_MS);
}
// 캔버스 cv 에 마루를 둔다. px: 그리는 화소 수(정사각형), far: 늘 온몸, tick·scene: 무대 전용(칸마다 상태를 정하고 소품과 함께 그린다)
function put(cv, opt) {
  setup(); const p = opt || {}; const old = spots.get(cv); if (old) drop(old);
  const t0 = performance.now(); for (const q of spots.values()) if (!q.cv.isConnected && t0 - q.born > 1000) drop(q); // 보이기 전에 떼어 낸 자리 정리
  const o = { cv, rig: new MaruRig(), px: p.px || cv.width, far: !!p.far, tick: p.tick || null, scene: p.scene || null, want: p.state || 'idle', state: '', at: 0, age: 0, born: t0, last: t0, blink: 0, due: 0, vis: false, seen: false };
  spots.set(cv, o); io.observe(cv);
  return {
    set(s, dir) { if (dir) o.rig.dir = dir; if (o.want !== s) { o.want = s; wake(o); } },
    pose(s, dir) { o.want = s; if (dir) o.rig.dir = dir; }, // tick 안에서 부른다(다시 깨우지 않는다)
    play(n) { if (!calm()) { o.rig.play(n, performance.now()); } },
    stop() { if (spots.get(cv) === o) drop(o); const c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); },
  };
}
const api = { ACTS, MaruRig, put };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.MaruBody = api;
})();
