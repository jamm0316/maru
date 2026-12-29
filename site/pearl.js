/* The night sky behind the first screen: slow pearl-like light that leans toward the pointer. Half resolution, 30 frames a second. */
(function () {
  var cv = document.getElementById('pearl'), gl = cv.getContext('webgl', { antialias: false, alpha: false }), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!gl) { cv.remove(); return; } // the still glow (.aura) shows instead
  var F = 'precision highp float;uniform vec2 r,m;uniform float t;' +
    'float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}' +
    'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}' +
    'float b(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.;a*=.5;}return s;}' +
    'void main(){vec2 u=gl_FragCoord.xy/r;float as=r.x/r.y;vec2 p=vec2(u.x*as,u.y)*1.15;vec2 c=vec2(m.x*as,m.y)*1.15;float g=exp(-dot(p-c,p-c)*3.5);' +
    'p+=(p-c)*g*.35;float T=t*.05;' +
    'vec2 q=vec2(b(p+T),b(p+vec2(5.2,1.3)-T*.8));vec2 w=vec2(b(p+2.2*q+vec2(1.7,9.2)+T*.6),b(p+2.2*q+vec2(8.3,2.8)-T*.5));float f=b(p+2.4*w);' +
    'float a1=smoothstep(.22,.62,w.x),a2=smoothstep(.3,.72,q.y),a3=smoothstep(.35,.7,f);' +
    'float ir=.5+.5*sin(f*14.+w.y*9.+g*1.6);' + // the thin-film shimmer that makes it read as pearl
    'float band=smoothstep(.10,.40,u.y)*(1.-smoothstep(.55,1.02,u.y));' +
    'vec3 N=mix(vec3(.020,.020,.040),vec3(.10,.06,.20),1.-u.y);vec3 A=mix(vec3(.50,.30,.94),vec3(.56,.72,.91),a1);A=mix(A,vec3(.79,.50,.62),a2*.7);A+=(ir-.5)*.10;' +
    'N+=A*(.10+.55*a3*a1+.25*pow(ir,3.))*(band*.62+.10)*(1.+g*.7);' +
    'N+=(h(gl_FragCoord.xy+fract(t)*61.)-.5)*.02;gl_FragColor=vec4(N,1);}';
  function sh(k, s) { var x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); return x; }
  var P = gl.createProgram(); gl.bindAttribLocation(P, 0, 'a'); gl.attachShader(P, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}')); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, F)); gl.linkProgram(P);
  if (!gl.getProgramParameter(P, gl.LINK_STATUS)) { cv.remove(); return; } gl.useProgram(P);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  var U = {}; ['r', 'm', 't'].forEach(function (k) { U[k] = gl.getUniformLocation(P, k); });
  var aim = [.5, .55], at = [.5, .55], last = 0, was = 0, slow = 0, cap = 960;
  addEventListener('pointermove', function (e) { if (!cv || e.pointerType !== 'mouse') return; var b = cv.getBoundingClientRect(); aim = [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height]; });
  function draw(now) {
    var w = Math.min(cap, Math.round(cv.clientWidth * .5)), h = Math.round(w * cv.clientHeight / cv.clientWidth); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
    at[0] += (aim[0] - at[0]) * .045; at[1] += (aim[1] - at[1]) * .045;
    gl.uniform2f(U.r, w, h); gl.uniform2f(U.m, at[0], at[1]); gl.uniform1f(U.t, 40 + now / 1000); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  cv.addEventListener('webglcontextlost', function () { if (cv) cv.remove(); cv = null; }); // the still glow behind it remains
  function loop(now) {
    if (!cv) return; requestAnimationFrame(loop);
    var gap = now - was; was = now;
    if (now - last < 32 || cv.getBoundingClientRect().bottom < 0) return;
    // A slow computer gets a coarser sky, then a still one.
    slow = gap > 45 && gap < 2000 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 30) { slow = 0; if (cv.width <= 120) { cv = null; return; } cap = cv.width / 2 | 0; }
    last = now; draw(now);
  }
  if (calm) { draw(0); if (window.ResizeObserver) new ResizeObserver(function () { if (cv) draw(0); }).observe(cv); } else requestAnimationFrame(loop);
})();
