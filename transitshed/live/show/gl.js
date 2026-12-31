/*! © 2026 Max Yasuda, CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/ (parts by others: LICENSE.txt) */ /* The showroom of the trains (show.js), part 1: the drawing kit. Plain WebGL2, no library, one global TrainShow.
   Here: numbers (matrices), programs, a builder for meshes, and the shaders that all scenes share (sky, land, wires, glow, shadow, veil).
   World: metres, z up, the track runs along +x. Colours are worked out as the screen shows them (no linear light), so a train keeps the colours of its drawing.
   How it is put together: SHOW.md. */
(function (root) {
  'use strict';
  const S = (root.TrainShow = root.TrainShow || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  /* ---------- numbers ---------- */
  const M4 = {
    mul(a, b, o = new Float32Array(16)) { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let w = 0; w < 4; w++) r[c * 4 + w] = a[w] * b[c * 4] + a[4 + w] * b[c * 4 + 1] + a[8 + w] * b[c * 4 + 2] + a[12 + w] * b[c * 4 + 3]; o.set(r); return o; },
    persp(fov, asp, near, far) { const f = 1 / Math.tan(fov / 2), o = new Float32Array(16); o[0] = f / asp; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = (2 * far * near) / (near - far); return o; },
    ortho(l, r, b, t, n, f) { const o = new Float32Array(16); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1; return o; },
    // the eye looks at a point; up is z
    look(e, t, up = [0, 0, 1]) { let fx = t[0] - e[0], fy = t[1] - e[1], fz = t[2] - e[2]; const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl; let sx = fy * up[2] - fz * up[1], sy = fz * up[0] - fx * up[2], sz = fx * up[1] - fy * up[0]; const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl; const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
      const o = new Float32Array(16); o[0] = sx; o[4] = sy; o[8] = sz; o[1] = ux; o[5] = uy; o[9] = uz; o[2] = -fx; o[6] = -fy; o[10] = -fz; o[12] = -(sx * e[0] + sy * e[1] + sz * e[2]); o[13] = -(ux * e[0] + uy * e[1] + uz * e[2]); o[14] = fx * e[0] + fy * e[1] + fz * e[2]; o[15] = 1; return o; },
    inv(m) { const o = new Float32Array(16), a = m; const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
      let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!d) return null; d = 1 / d;
      o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d; o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
      o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d; o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d; return o; },
    // the same picture seen in a mirror that lies flat at the height h
    mirror(h) { const o = new Float32Array(16); o[0] = o[5] = o[15] = 1; o[10] = -1; o[14] = 2 * h; return o; },
    point(m, x, y, z) { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w]; }
  };
  // numbers that are the same on every visit: a seed gives the same scene to everyone
  function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hash2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  // soft noise, 0..1; per: it repeats after so many steps along x (0: never)
  function noise2(x, y, per = 0) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = (i) => (per ? ((i % per) + per) % per : i); return mix(mix(hash2(w(xi), yi), hash2(w(xi + 1), yi), u), mix(hash2(w(xi), yi + 1), hash2(w(xi + 1), yi + 1), u), v); }
  function fbm(x, y, oct = 4, per = 0) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += a * noise2(x, y, per); n += a; x *= 2; y *= 2; per *= 2; a *= 0.5; } return s / n; }
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

  /* ---------- programs, buffers, pictures ---------- */
  function program(gl, vs, fs, name) { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('show ' + name + ': ' + gl.getShaderInfoLog(x)); gl.attachShader(p, x); gl.deleteShader(x); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('show ' + name + ': ' + gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); if (a) u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); } return { p, u, name }; }
  // sets the uniforms of a program from a plain object: numbers, lists of 2, 3, 4, 9, 16 numbers, { tex, unit }
  function set(gl, P, o) { for (const k in o) { const l = P.u[k], v = o[k]; if (l == null || v == null) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.int != null) gl.uniform1i(l, v.int); else if (v.length === 2) gl.uniform2fv(l, v); else if (v.length === 3) gl.uniform3fv(l, v); else if (v.length === 4) gl.uniform4fv(l, v); else if (v.length === 16) gl.uniformMatrix4fv(l, false, v); else if (v.length) gl.uniform4fv(l, v); } }

  /* A mesh that is built once: corners of 28 bytes: place (3 floats), direction it faces (3 signed bytes) + how much the wind moves it, colour (3 bytes) + kind of surface, two more floats (uv).
     kinds of surface (MAT): what the land shader draws there */
  const MAT = { plain: 0, paddy: 1, rows: 2, bed: 3, water: 4, road: 5, snow: 6, rail: 7, grass: 8, glass: 9, lamp: 10, slab: 11, rock: 12, flower: 13, leaf: 14 };
  class Geo {
    constructor(n = 2048) { this.b = new ArrayBuffer(n * 28); this.f = new Float32Array(this.b); this.c = new Uint8Array(this.b); this.s = new Int8Array(this.b); this.n = 0; this.i = new Uint32Array(n * 3); this.ni = 0; }
    grow(nv, ni) { if ((this.n + nv) * 28 > this.b.byteLength) { const b = new ArrayBuffer(Math.max(this.b.byteLength * 2, (this.n + nv) * 28)); new Uint8Array(b).set(this.c); this.b = b; this.f = new Float32Array(b); this.c = new Uint8Array(b); this.s = new Int8Array(b); } if (this.ni + ni > this.i.length) { const i = new Uint32Array(Math.max(this.i.length * 2, this.ni + ni)); i.set(this.i); this.i = i; } }
    // one corner -> its number. col: [r, g, b] 0..1
    v(x, y, z, nx, ny, nz, col, mat = 0, u = 0, w = 0, sway = 0) { this.grow(1, 0); const k = this.n * 7, q = this.n * 28; this.f[k] = x; this.f[k + 1] = y; this.f[k + 2] = z; this.s[q + 12] = Math.round(clamp(nx, -1, 1) * 127); this.s[q + 13] = Math.round(clamp(ny, -1, 1) * 127); this.s[q + 14] = Math.round(clamp(nz, -1, 1) * 127); this.s[q + 15] = Math.round(clamp(sway, 0, 1) * 127);
      this.c[q + 16] = Math.round(clamp(col[0], 0, 1) * 255); this.c[q + 17] = Math.round(clamp(col[1], 0, 1) * 255); this.c[q + 18] = Math.round(clamp(col[2], 0, 1) * 255); this.c[q + 19] = mat; this.f[k + 5] = u; this.f[k + 6] = w; return this.n++; }
    tri(a, b, c) { this.grow(0, 3); this.i[this.ni++] = a; this.i[this.ni++] = b; this.i[this.ni++] = c; }
    // a flat face of three or four points (given counter-clockwise as seen from outside)
    face(P, col, mat = 0, uv = null, sway = null) { const [a, b, c] = P, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const i = P.map((p, j) => this.v(p[0], p[1], p[2], nx, ny, nz, Array.isArray(col[0]) ? col[j] : col, mat, uv ? uv[j][0] : 0, uv ? uv[j][1] : 0, sway ? sway[j] : 0)); this.tri(i[0], i[1], i[2]); if (i.length > 3) this.tri(i[0], i[2], i[3]); return this; }
    // a box: middle of its base, sizes, turned by a (radians) round z. skip: faces to leave out ('b' bottom, 't' top)
    box(x, y, z, sx, sy, sz, col, mat = 0, a = 0, skip = 'b', top = null) { const c = Math.cos(a), s = Math.sin(a), q = (u, v, w) => [x + u * sx / 2 * c - v * sy / 2 * s, y + u * sx / 2 * s + v * sy / 2 * c, z + w * sz];
      this.face([q(-1, -1, 0), q(1, -1, 0), q(1, -1, 1), q(-1, -1, 1)], col, mat); this.face([q(1, -1, 0), q(1, 1, 0), q(1, 1, 1), q(1, -1, 1)], col, mat); this.face([q(1, 1, 0), q(-1, 1, 0), q(-1, 1, 1), q(1, 1, 1)], col, mat); this.face([q(-1, 1, 0), q(-1, -1, 0), q(-1, -1, 1), q(-1, 1, 1)], col, mat);
      if (!skip.includes('t')) this.face([q(-1, -1, 1), q(1, -1, 1), q(1, 1, 1), q(-1, 1, 1)], top || col, mat); if (!skip.includes('b')) this.face([q(-1, 1, 0), q(1, 1, 0), q(1, -1, 0), q(-1, -1, 0)], col, mat); return this; }
    // a bar from a to b with a square section of the width w (posts, beams, arms)
    bar(a, b, w, col, mat = 0, h = w) { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1, d = [dx / l, dy / l, dz / l]; let u = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]; let s = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]; const sl = Math.hypot(...s); s = s.map((v) => (v / sl) * w / 2); u = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]].map((v) => (v / (w / 2)) * (h / 2));
      const c = (p, i, j) => [p[0] + s[0] * i + u[0] * j, p[1] + s[1] * i + u[1] * j, p[2] + s[2] * i + u[2] * j]; for (const [i, j, k, m] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) this.face([c(a, i, j), c(b, i, j), c(b, k, m), c(a, k, m)], col, mat); this.face([c(a, -1, -1), c(a, -1, 1), c(a, 1, 1), c(a, 1, -1)], col, mat); this.face([c(b, -1, -1), c(b, 1, -1), c(b, 1, 1), c(b, -1, 1)], col, mat); return this; }
    // a round thing turned on a lathe: rings [radius, height, colour] from the bottom up, n sides, middle at x, y, z0. smoothly shaded; sway: [per ring]
    lathe(x, y, z0, rings, n, mat = 0, sway = null, squash = 1, turn = 0) { const base = this.n; rings.forEach(([r, h, col], j) => { const a = rings[Math.max(0, j - 1)], b = rings[Math.min(rings.length - 1, j + 1)]; let dr = b[0] - a[0], dh = b[1] - a[1]; const l = Math.hypot(dr, dh) || 1; dr /= l; dh /= l; for (let i = 0; i < n; i++) { const t = turn + (i / n) * 6.2831853, cx = Math.cos(t), cy = Math.sin(t); this.v(x + cx * r, y + cy * r * squash, z0 + h, cx * dh, cy * dh, -dr, col, mat, 0, 0, sway ? sway[j] : 0); } });
      for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < n; i++) { const a = base + j * n + i, b = base + j * n + ((i + 1) % n), c = a + n, d = b + n; this.tri(a, b, d); this.tri(a, d, c); } return this; }
    add(g, dx = 0, dy = 0, dz = 0) { this.grow(g.n, g.ni); new Uint8Array(this.b, this.n * 28, g.n * 28).set(new Uint8Array(g.b, 0, g.n * 28)); for (let i = 0; i < g.n; i++) { const k = (this.n + i) * 7; this.f[k] += dx; this.f[k + 1] += dy; this.f[k + 2] += dz; } for (let i = 0; i < g.ni; i++) this.i[this.ni + i] = g.i[i] + this.n; this.n += g.n; this.ni += g.ni; return this; }
    // to the graphics card. -> { vao, n, free() }
    up(gl) { const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(this.b, 0, this.n * 28), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.i.subarray(0, this.ni), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 28, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 28, 16); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 28, 20); gl.bindVertexArray(null);
      return { vao, n: this.ni, tris: this.ni / 3, free() { gl.deleteVertexArray(vao); gl.deleteBuffer(vb); gl.deleteBuffer(ib); } }; }
  }

  /* ---------- the light and the mist: the same text in every shader ---------- */
  const LIGHT = `
uniform vec3 eye; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 skyCol; uniform vec3 gndCol;
uniform vec4 fogA; /* colour of the mist, how thick */ uniform vec4 fogB; /* its colour towards the sun, how fast it thins with height */ uniform vec4 fogC; /* height where it is thickest, the most it hides, how narrow the glow round the sun is, time */
uniform highp sampler2DShadow shadowMap; uniform mat4 shadowM; uniform vec4 shadowP; /* one point of the map, how dark, how far a face is moved out, on */
float shade(vec3 wp, vec3 n){ if (shadowP.w < .5) return 1.; vec4 q = shadowM * vec4(wp + n * shadowP.z, 1.); vec3 s = q.xyz * .5 + .5; vec2 e = min(s.xy, 1. - s.xy); if (min(e.x, e.y) < 0. || s.z > 1.) return 1.;
  float t = shadowP.x * .75, a = texture(shadowMap, vec3(s.xy + vec2(-t, -t * .4), s.z)) + texture(shadowMap, vec3(s.xy + vec2(t, t * .4), s.z)) + texture(shadowMap, vec3(s.xy + vec2(-t * .4, t), s.z)) + texture(shadowMap, vec3(s.xy + vec2(t * .4, -t), s.z));
  return mix(1., a * .25, shadowP.y * smoothstep(0., .04, min(e.x, e.y))); }
vec3 lightOn(vec3 n, float sh){ return sunCol * (max(dot(n, sunDir), 0.) * sh) + mix(gndCol, skyCol, n.z * .5 + .5); }
vec3 mistCol(vec3 dir){ return mix(fogA.rgb, fogB.rgb, pow(max(dot(normalize(vec3(dir.xy, dir.z * .5)), normalize(vec3(sunDir.xy, sunDir.z * .5))), 0.), fogC.z)); }
vec3 mist(vec3 c, vec3 wp){ vec3 v = wp - eye; float d = length(v), k = fogB.w, dz = v.z * k, f = abs(dz) > .001 ? (1. - exp(-dz)) / dz : 1.; float t = min(1. - exp(-fogA.w * d * exp(-(eye.z - fogC.x) * k) * f), fogC.y); return mix(c, mistCol(v / d), t); }
float hash(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
`;

  /* ---------- the sky: one triangle over the whole picture ---------- */
  const SKY_V = `#version 300 es
precision highp float; uniform mat4 IVP; out vec3 dir; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vec4 a = IVP * vec4(p, -1., 1.), b = IVP * vec4(p, 1., 1.); dir = b.xyz / b.w - a.xyz / a.w; gl_Position = vec4(p, .9999, 1.); }`;
  const SKY_F = `#version 300 es
precision highp float; in vec3 dir; out vec4 o; uniform sampler2D noise;
uniform vec3 zenith; uniform vec3 mid; uniform vec4 sun; /* colour of the disc, its size */ uniform vec4 cloud; /* how much sky they cover, how soft, height of the layer in the picture, speed */ uniform vec3 cloudCol; uniform vec3 cloudDark; uniform vec4 stars;
${LIGHT}
void main(){ vec3 d = normalize(dir); float up = max(d.z, 0.); vec3 hz = mistCol(d);
  vec3 c = mix(hz, mid, smoothstep(0., .22, up)); c = mix(c, zenith, smoothstep(.12, .75, up));
  float sd = max(dot(d, sunDir), 0.); c += sun.rgb * (pow(sd, 6.) * .12 + pow(sd, 64.) * .22 + pow(sd, 900.) * .5);
  if (stars.x > 0. && d.z > 0.) { vec2 g = d.xy / (d.z + .35) * 90.; vec2 id = floor(g); float h = hash(id); vec2 f = fract(g) - .5 - (vec2(hash(id + 7.), hash(id + 13.)) - .5) * .7; c += stars.x * smoothstep(.985, 1., h) * smoothstep(.09, .0, length(f)) * smoothstep(.02, .3, up) * (.6 + .4 * sin(fogC.w * (1. + h * 3.) + h * 40.)); }
  if (cloud.x > 0. && d.z > .015) { vec2 q = d.xy / (d.z + cloud.z) * .11 + vec2(fogC.w * cloud.w, fogC.w * cloud.w * .3); float n = texture(noise, q).r * .55 + texture(noise, q * 2.7 + .31).g * .3 + texture(noise, q * 7.1).b * .15;
    float n2 = texture(noise, q + sunDir.xy * .02).r * .55 + texture(noise, (q + sunDir.xy * .02) * 2.7 + .31).g * .3 + .075; float a = smoothstep(1. - cloud.x, 1. - cloud.x + cloud.y, n) * smoothstep(.015, .16, d.z);
    vec3 cc = mix(cloudDark, cloudCol, clamp(.5 + (n - n2) * 7., 0., 1.)); cc += sun.rgb * pow(sd, 10.) * .35; c = mix(c, mix(cc, hz, smoothstep(.3, .02, d.z) * .8), a); }
  float disc = smoothstep(sun.w, sun.w * .82, acos(clamp(dot(d, sunDir), -1., 1.))); c = mix(c, sun.rgb, disc * step(0., d.z + .02));
  if (d.z < 0.) c = mix(hz, fogA.rgb * .8, smoothstep(0., -.3, d.z));
  o = vec4(c, 1.); }`;

  /* ---------- the land: everything that stands still ---------- */
  const LAND_V = `#version 300 es
precision highp float; layout(location=0) in vec3 p; layout(location=1) in vec4 n; layout(location=2) in vec4 c; layout(location=3) in vec2 uv;
uniform mat4 VP; uniform vec4 off; /* the copy of the strip; w: 1 = drawn in the mirror */ uniform vec4 wind; uniform vec3 eye; uniform vec4 lod; /* rails stand up nearer than x and lie flat beyond y; z: half the width of a wire in metres; w: metres a pixel at 1 m */
out vec3 wp; out vec3 nr; out vec3 col; flat out int mat; out vec2 tuv; out float thin;
void main(){ vec3 q = p + off.xyz; int m = int(c.a * 255. + .5); thin = 1.;
  if (n.w > 0.) { float ph = dot(p.xy, vec2(.13, .09)) + wind.w; q.xy += wind.xy * (n.w * wind.z * (sin(ph) + .5 * sin(ph * 2.3 + 1.7))); q.z += n.w * wind.z * .25 * sin(ph * 1.7); }
  if (m == ${MAT.rail}) { float d = distance(q, eye); q.z -= (uv.y + .03) * smoothstep(lod.x, lod.y, d); } /* far rails sink into the bed, which draws them itself from there on */
  wp = q; nr = n.xyz; col = c.rgb; mat = m; tuv = uv; gl_Position = VP * vec4(q, 1.); }`;
  const LAND_F = `#version 300 es
precision highp float; in vec3 wp; in vec3 nr; in vec3 col; flat in int mat; in vec2 tuv; in float thin; out vec4 o;
uniform sampler2D noise; uniform sampler2D refl; uniform vec4 view; /* 1 / size of the picture, metres a point at 1 m, in the mirror nothing below this height */ uniform vec2 mir; /* 1: the picture of the mirror is there */ uniform vec4 track; /* half the gauge, from sleeper to sleeper, how far the sleepers have melted, kind of bed */ uniform vec4 season; /* water on the fields, how far the rice has grown, gold, snow */ uniform vec4 bloom; /* colour of the flowers in the grass, how many */ uniform vec4 field; /* a field: metres along, across, width of its ridge, shift of every other row */ uniform vec4 wet; uniform vec4 off; uniform vec4 lod;
${LIGHT}
vec3 sky(vec3 r){ float up = max(r.z, 0.); return mix(mistCol(r), skyCol * 1.5, smoothstep(0., .6, up)); }
/* the picture in the mirror, a little soft (more so up and down, as on water) */ vec3 mirrorAt(vec2 p){ vec2 t = view.xy * 2.; p = clamp(p, .004, .996); return (texture(refl, p).rgb * 2. + texture(refl, p + vec2(t.x * .5, t.y)).rgb + texture(refl, p - vec2(t.x * .5, t.y)).rgb + texture(refl, p + vec2(-t.x * .5, t.y * 2.1)).rgb + texture(refl, p + vec2(t.x * .5, -t.y * 2.1)).rgb) / 6.; }
/* young rice: plants 16 cm apart in rows 30 cm apart, each a little off its place and of its own size. The same plants again after 200 m, so nothing jumps when the strip repeats */
float tufts(vec2 p){ vec2 cell = p * vec2(6.25, 3.3333), id = floor(cell), w = vec2(mod(id.x, 1250.), id.y); vec2 o2 = (vec2(hash(w), hash(w + 17.3)) - .5) * vec2(.5, .26); vec2 q = (fract(cell) - .5 + o2) * vec2(1., 1.875); float leaves = .5 + .5 * pow(abs(cos(atan(q.y, q.x) * 2.5 + hash(w + 2.9) * 6.28)), 1.5); /* a plant is a few leaves round a middle, not a disc */ return smoothstep(.4, .16, length(q) / (mix(.75, 1.25, hash(w + 5.1)) * leaves)) * (.55 + .6 * texture(noise, p * 7.).r); }
/* flowers: s dots a metre, each a little off its place; much: how many of the places have one */
float blooms(vec2 p, float s, float much, float fw){ vec2 cell = p * s, id = floor(cell), w = vec2(mod(id.x, 200. * s), id.y); float rad = mix(.2, .34, hash(w + 4.4)); vec2 o2 = (vec2(hash(w + 1.7), hash(w + 9.2)) - .5) * (.9 - 2. * rad); return smoothstep(rad, rad - max(fw, .08), length(fract(cell) - .5 + o2)) * step(hash(w), much); }
void main(){ if (off.w > .5 && wp.z < view.w + .03) discard; vec3 n = normalize(nr), c = col, v = normalize(eye - wp); float dist = distance(eye, wp), sh = shade(wp, n), gloss = 0., px = dist * view.z; vec3 add = vec3(0.);
  if (mat == ${MAT.bed}) { /* ballast with sleepers and, far away, the rails: tuv = metres from the middle of the track, metres along it */
    float x = abs(tuv.x), fx = max(fwidth(tuv.x), 1e-4), s = tuv.y / track.y, fs = max(fwidth(s), 1e-4), gh = track.x;
    float g = texture(noise, wp.xy * .9).r * .6 + texture(noise, wp.xy * .23).g * .4; c *= mix(1., .78 + .44 * g, clamp(.12 / px, 0., 1.));
    if (track.w < .5) { float sl = 1. - smoothstep(.2 - fs, .2 + fs, abs(fract(s) - .5)); sl = mix(sl, .4, clamp(max((fs - .3) / .5, track.z), 0., 1.)) * (1. - smoothstep(gh + .47 - fx, gh + .47 + fx, x)); c = mix(c, vec3(.60, .59, .56) * (.93 + .14 * g), sl); }
    else { c = mix(vec3(.62, .615, .6), vec3(.56, .555, .54), smoothstep(gh + .55, gh + .62, x)); }
    float rw = max(.035, fx * .8), dr = abs(x - gh), rl = (1. - smoothstep(rw - fx * .5, rw + fx * .5, dr)) * smoothstep(lod.x, lod.y, dist); c = mix(c, mix(vec3(.26, .22, .2), vec3(.7, .71, .73), .55), rl * clamp(.035 / rw, .35, 1.)); }
  else if (mat == ${MAT.rail}) { if (tuv.x > .5) { gloss = .5; c = mix(c, sky(reflect(-v, n)) * .8 + .1, .5); } }
  else if (mat == ${MAT.paddy}) { /* rice fields, laid out on the map: ridges of earth between them, water in spring */
    vec2 g = wp.xy / field.xy; float row = floor(g.y), lx = field.x * (row == 0. ? 6. : 1.); /* the row beside the track, where the eye is: fields six times as long, so that few ridges cross the foreground */ g.x = wp.x / lx + row * field.w; vec2 f = (.5 - abs(fract(g) - .5)) * vec2(lx, field.y); float e = min(f.x, f.y), fe = max(fwidth(e), 1e-4), ridge = 1. - smoothstep(field.z - fe, field.z + fe, e), nz = texture(noise, wp.xy * .05).r, near = clamp(.1 / px, 0., 1.);
    vec3 soil = mix(vec3(.36, .37, .22), vec3(.45, .43, .28), nz); float rw = max(fwidth(wp.x), fwidth(wp.y)) * 20.9, rows = mix(.15, tufts(wp.xy), 1. - smoothstep(.5, 1.8, rw));
    if (season.x > 0.) { vec2 rp = gl_FragCoord.xy * view.xy + (texture(noise, wp.xy * .02 + fogC.w * .004).rg - .5) * .012 * clamp(30. / dist, .1, 1.); vec3 r = mir.x > .5 ? mirrorAt(rp) : sky(reflect(-v, vec3(0., 0., 1.)));
      float fr = .32 + .68 * pow(1. - max(v.z, 0.), 3.); vec3 w = mix(vec3(.23, .25, .2), r, fr); w = mix(w, vec3(.3, .5, .18) * (.6 + .5 * sh), rows * .7);
      c = mix(w * (.72 + .28 * sh), soil * lightOn(n, sh), ridge); o = vec4(mist(c, wp), 1.); return; }
    float lines = mix(.5, smoothstep(.25, .6, abs(fract(wp.y * 3.3333) - .5) * 2.), 1. - smoothstep(.5, 1.8, fwidth(wp.y) * 20.9)), fine = texture(noise, wp.xy * vec2(.9, .3)).g; vec3 crop = mix(mix(vec3(.3, .5, .17), vec3(.42, .6, .2), nz), mix(vec3(.93, .74, .3), vec3(1., .86, .42), nz), season.z); crop *= (.78 + .3 * lines) * mix(1., .85 + .3 * fine, near); c = mix(crop, soil, ridge); }
  else if (mat == ${MAT.rows}) { /* tea: rounded hedges in rows. tuv.x = metres across the rows */
    float r = tuv.x / 1.8, fr = max(fwidth(r), 1e-4), k = abs(fract(r) - .5) * 2., gap = smoothstep(.72 - fr * 2., .72 + fr * 2., k), far = clamp((fr - .25) / .5, 0., 1.); float g = texture(noise, wp.xy * .11).r;
    vec3 leaf = mix(vec3(.16, .36, .13), vec3(.3, .52, .18), g * .6 + .4 * (1. - k * k)); c = mix(mix(leaf, vec3(.12, .2, .09), gap), mix(leaf, vec3(.12, .2, .09), .28), far); n = normalize(n + vec3(0., (fract(r) - .5) * 1.2 * (1. - far), 0.)); }
  else if (mat == ${MAT.grass}) { float g = texture(noise, wp.xy * .07).r, h = texture(noise, wp.xy * .6).g, k = texture(noise, wp.xy * 2.3).b; c *= .82 + .36 * g; c *= mix(1., (.8 + .4 * h) * (.84 + .32 * k), clamp(.25 / px, 0., 1.)); if (px < .03) { /* from very near: blades */ float b1 = texture(noise, wp.xy * vec2(9., 2.3) + wp.z * 3.).r, b2 = texture(noise, wp.xy * vec2(3.1, 11.) - wp.z * 2.).g; c *= mix(1., .7 + .62 * b1 * (.6 + .8 * b2), clamp((.03 - px) / .02, 0., 1.)); } c = mix(c, vec3(.93, .95, .98), season.w * smoothstep(.2, .9, n.z)); }
  else if (mat == ${MAT.flower}) { /* grass with flowers in patches: each flower a dot near by, a wash of their colour far away */ float g = texture(noise, wp.xy * .07).r, h = texture(noise, wp.xy * .6).g, k = texture(noise, wp.xy * 2.3).b; c *= .82 + .36 * g; c *= mix(1., (.8 + .4 * h) * (.84 + .32 * k), clamp(.25 / px, 0., 1.));
      float much = smoothstep(.3, .52, texture(noise, wp.xy * vec2(.017, .06)).g) * bloom.a; vec2 fp = vec2(wp.x, tuv.y); /* tuv.y: metres across the slope, along its surface */ float fw = max(fwidth(fp.x), fwidth(fp.y)) * 5., near = 1. - smoothstep(.45, 1.5, fw);
      float dotf = max(blooms(fp, 5., much * 1.05, fw), blooms(fp + vec2(0., 3.7), 3.5, much * .8, fw)); c = mix(c, bloom.rgb * (.85 + .3 * h), mix(much * .55, dotf, near)); }
    else if (mat == ${MAT.rock}) { /* the fine grain only from near: from afar the small picture of the noise would show as rows of dots on a big rock face. From afar: broad patches and layers */ float g0 = texture(noise, vec2(wp.x + wp.y, wp.z * 2.) * .0071).b, g = texture(noise, vec2(wp.x + wp.y, wp.z * 2.) * .05).r, h = texture(noise, vec2(wp.x - wp.y, wp.z * 3.) * .4).g, lay = texture(noise, vec2(.37, wp.z * .021 + g0 * .08)).g;
      c *= (.84 + .32 * g0) * (.88 + .24 * lay) * mix(1., .72 + .5 * g, clamp(.5 / px, 0., 1.)) * mix(1., .78 + .44 * h, clamp(.06 / px, 0., 1.)); c = mix(c, vec3(.93, .95, .98), season.w * smoothstep(.45, .8, n.z + (g - .5) * .3)); }
  else if (mat == ${MAT.road}) { float g = texture(noise, wp.xy * .35).r; c *= .9 + .2 * g; if (wet.x > 0.) { vec2 rp = gl_FragCoord.xy * view.xy + (texture(noise, wp.xy * .09).rg - .5) * .02; vec3 r = mir.x > .5 ? mirrorAt(rp) : sky(reflect(-v, vec3(0., 0., 1.))); float pud = smoothstep(.42, .6, texture(noise, wp.xy * .0125).b); c = mix(c * .55, r, wet.x * mix(.18, .7, pud) * (.4 + .6 * pow(1. - max(v.z, 0.), 2.))); } }
  else if (mat == ${MAT.snow}) { float g = texture(noise, wp.xy * .03).r; c *= .94 + .1 * g; float sp = step(.992, hash(floor(wp.xy * 14.) + floor(v.xy * 9.))); add += sunCol * sp * .5 * sh * clamp(.03 / px, 0., 1.); }
  else if (mat == ${MAT.leaf}) { /* leaves: the crown of a tree is a few uneven lumps (world.js, crown); here the light breaks on the leaves and the edge of a lump is ragged, as far as single leaves can be told apart */
      /* the noise is laid on from three sides and mixed by the way the surface faces, so that no side of a crown is streaked */ vec3 tw = n * n; float l1 = texture(noise, (wp.xy + wp.z * vec2(.37, .61)) * .19).r, l2 = dot(tw, vec3(texture(noise, wp.yz * .77).g, texture(noise, wp.xz * .77).g, texture(noise, wp.xy * .77).g)), l3 = dot(tw, vec3(texture(noise, wp.yz * 2.7).b, texture(noise, wp.xz * 2.7).b, texture(noise, wp.xy * 2.7).b)), mid = clamp((.5 - px) / .3, 0., 1.), near = clamp((.12 - px) / .08, 0., 1.);
      float rim = 1. - abs(dot(n, v)), cut = (rim - .56) * 2.3 * mid; if (cut > 0. && mix(l2, l3, .5 * near) < cut) discard;
      c *= (.74 + .52 * l1) * mix(1., .76 + .48 * l2, mid) * mix(1., .82 + .36 * l3, near); n = normalize(n + (vec3(l1, l2, l3) - .5) * (.5 + .7 * mid));
      c = mix(c, vec3(.93, .95, .98), season.w * smoothstep(.1, .5, n.z + (l2 - .5) * .5)); /* snow lies on top */ add += c * sunCol * (pow(max(dot(-v, sunDir), 0.), 3.) * .4 * sh); /* light through the leaves, towards the sun */ }
    else if (mat == ${MAT.lamp}) { o = vec4(mist(c, wp), 1.); return; }
  else if (mat == ${MAT.glass}) { c = mix(c, sky(reflect(-v, n)), .45); gloss = .6; }
  vec3 l = lightOn(n, sh); c = c * l + add; if (gloss > 0.) c += sunCol * (pow(max(dot(reflect(-sunDir, n), v), 0.), 40.) * gloss * sh);
  o = vec4(mist(c, wp), 1.); }`;

  /* ---------- water: sea, river, lake. Its own mesh (flat), drawn after the land ---------- */
  const WATER_F = `#version 300 es
precision highp float; in vec3 wp; in vec3 nr; in vec3 col; flat in int mat; in vec2 tuv; out vec4 o;
uniform sampler2D noise; uniform sampler2D refl; uniform vec4 view; uniform vec2 mir; uniform vec4 water; /* size of the waves, how fast, how rough, how still (the mirror picture from above) */ uniform vec3 deep;
${LIGHT}
vec3 mirrorAt(vec2 p){ vec2 t = view.xy * 2.; p = clamp(p, .004, .996); return (texture(refl, p).rgb * 2. + texture(refl, p + vec2(t.x * .5, t.y)).rgb + texture(refl, p - vec2(t.x * .5, t.y)).rgb + texture(refl, p + vec2(-t.x * .5, t.y * 2.1)).rgb + texture(refl, p + vec2(t.x * .5, -t.y * 2.1)).rgb) / 6.; }
void main(){ vec3 v = normalize(eye - wp); float dist = distance(eye, wp), t = fogC.w * water.y; vec2 p = wp.xy * water.x;
  /* two sizes for each kind of wave, the second turned by a quarter, so that the pattern of the noise does not show as a grid; all sizes fit the strip */ vec2 a = texture(noise, p * .03 + vec2(t * .011, t * .004)).rg + texture(noise, p.yx * vec2(.01875, -.01875) + vec2(-t * .006, t * .009)).gb - 1., b = texture(noise, p * .08 - vec2(t * .017, -t * .009)).gb + texture(noise, p.yx * vec2(-.0575, .0575) + vec2(t * .013, t * .01)).br - 1., c2 = texture(noise, p * .27 + vec2(-t * .02, t * .03)).br - .5; float swell = .55 + .9 * texture(noise, p * .005 + vec2(t * .002, 0.)).b; a *= .75 * swell; b *= .72 * swell;
  /* far away single waves are not seen, only the swell: else the noise would show as a grid towards the horizon */ vec2 g = (a * .55 * clamp(420. / dist, .25, 1.) + b * .75 * clamp(150. / dist, 0., 1.) + c2 * .5 * clamp(60. / dist, 0., 1.)) * water.z; vec3 n = normalize(vec3(g * .42, 1.)); /* a quiet sea: slopes of a few degrees */
  vec3 nf = normalize(vec3(g * .16, 1.)); /* how much of the sky the sea mirrors hardly follows the single wave: else it shows pale patches from above */ float fr = .1 + .9 * pow(1. - max(dot(v, nf), 0.), 4.); fr = mix(fr, 1., smoothstep(600., 5000., dist) * .5);
  /* the mirror picture is pulled up and down by the waves, hardly sideways; seen from above the sea shows the plain sky, not each cloud */ float st = texture(noise, vec2(p.x * .31 + p.y * .05, p.y * .045) + vec2(t * .006, -t * .012)).g - .5; vec2 rp = gl_FragCoord.xy * view.xy + vec2(g.x * .008, g.y * .05 + st * .07) * clamp(60. / dist, .15, 1.); vec3 rn = reflect(-v, normalize(mix(n, vec3(0., 0., 1.), .85 * smoothstep(.1, .42, v.z)))); /* from above the waves hardly change which part of the sky is seen in the sea: else pale patches */ vec3 rs = mix(mistCol(rn), skyCol * 1.5, smoothstep(0., .6, rn.z)); vec3 r = mir.x > .5 ? mix(mirrorAt(rp), rs, smoothstep(mix(.04, .3, water.w), mix(.16, .62, water.w), v.z)) : rs; /* water.w: 1 = still water that shows the mirror picture from above too (a paddy); 0 = open sea, where from above each cloud in it would be a pale patch */
  vec3 c = mix(deep * (lightOn(vec3(0., 0., 1.), 1.) * .9 + .1), r, fr);
  vec3 h = normalize(sunDir + v); float nh = max(dot(n, h), 0.), hi = smoothstep(.15, .6, sunDir.z); /* a low sun lays a road of light on the sea. A high sun does not: seen from above its light on the smooth waves here would be pale patches, so it is small sparks that come and go */ float sp = (pow(nh, 260.) * 2.4 + pow(nh, 30.) * .2) * mix(1., .16, hi) + hi * pow(nh, 120.) * 2.6 * smoothstep(.74, .9, texture(noise, p * 1.9 + vec2(t * .04, -t * .03)).r) * clamp(140. / dist, 0., 1.); c += sunCol * sp * step(0., sunDir.z);
  float foam = smoothstep(1.6, 0., tuv.x + (a.x + b.y) * 1.6) * (.55 + .45 * sin(tuv.x * 1.3 - t * 1.4 + a.y * 9.)); c = mix(c, vec3(.95, .96, .94) * (lightOn(vec3(0., 0., 1.), 1.)), clamp(foam, 0., 1.) * .8);
  o = vec4(mist(c, wp), 1.); }`;

  /* ---------- wires: lines that never get thinner than a pixel. Corners: a = place, b = the next place along the wire, side */
  const WIRE_V = `#version 300 es
precision highp float; layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec2 k; /* side, half width in metres */
uniform mat4 VP; uniform vec4 off; uniform vec3 eye; uniform vec4 lod; out vec3 wp; out float al;
void main(){ vec3 p = a + off.xyz, d = normalize(b - a), e = normalize(p - eye), s = normalize(cross(d, e)); float dist = distance(p, eye), w = max(k.y, dist * lod.w * .6); al = k.y / w; wp = p + s * (k.x * w); gl_Position = VP * vec4(wp, 1.); }`;
  const WIRE_F = `#version 300 es
precision highp float; in vec3 wp; in float al; out vec4 o; uniform vec3 wireCol; uniform vec4 off; uniform vec4 view;
${LIGHT}
void main(){ if (off.w > .5 && wp.z < view.w) discard; float a = clamp(al, 0., 1.); o = vec4(mist(wireCol, wp) * a, a); }`;

  /* ---------- lights that glow: lamps, signals, the sun on the water. A square that faces the eye; added to the picture */
  const GLOW_V = `#version 300 es
precision highp float; layout(location=0) in vec4 p; /* place, size in metres */ layout(location=1) in vec4 c; /* colour, how it blinks: 0 steady, 1 first lamp, 2 second lamp */
uniform mat4 VP; uniform vec4 off; uniform vec3 eye; uniform vec4 blink; uniform vec4 lod; uniform vec2 proj; out vec2 q; out vec4 col;
void main(){ vec2 e = vec2(gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4 ? 1. : -1., gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5 ? 1. : -1.); vec3 w = p.xyz + off.xyz; vec4 h = VP * vec4(w, 1.); float d = distance(w, eye), s = max(p.w, d * lod.w * 2.5);
  int kind = int(c.a * 255. + .5); float on = kind == 0 ? 1. : kind == 1 ? blink.x : kind == 2 ? blink.y : blink.z; col = vec4(c.rgb * on * min(1., p.w / s * 1.6 + .25), 1.); q = e; h.xy += e * s * proj * .5; gl_Position = h; if (on <= 0.) gl_Position = vec4(2., 2., 2., 1.); }`;
  const GLOW_F = `#version 300 es
precision highp float; in vec2 q; in vec4 col; out vec4 o; void main(){ float r = length(q), a = smoothstep(1., 0., r); a = a * a * .55 + smoothstep(.34, .0, r) * .9; o = vec4(col.rgb * a, 0.); }`;

  /* ---------- things in the air: snow, rain, petals. No memory: where a piece is follows from its number and the time, in a box round the eye */
  const AIR_V = `#version 300 es
precision highp float; layout(location=0) in vec4 a; /* three chances and a fourth */
uniform mat4 VP; uniform vec3 eye; uniform vec3 eyeU; /* the eye without the jumps of the strip */ uniform vec4 box; /* size of the box, fall speed, time, size of a piece */ uniform vec4 drift; /* wind x, y, flutter, stretch */ uniform vec4 lod; out vec2 q; out float fade; out float tint;
void main(){ int id = gl_VertexID % 6; vec2 e = vec2(id == 1 || id == 2 || id == 4 ? 1. : -1., id == 2 || id == 4 || id == 5 ? 1. : -1.);
  vec3 p = a.xyz * box.x; p.z -= box.y * box.z * (.75 + .5 * a.w); p.xy += drift.xy * box.z * (.8 + .4 * a.w); p.xy += drift.z * vec2(sin(box.z * (1. + a.w) + a.x * 40.), cos(box.z * (1.3 - a.w) + a.y * 40.));
  p = mod(p - eyeU + box.x * .5, box.x) - box.x * .5; float d = length(p); fade = smoothstep(box.x * .5, box.x * .32, d) * smoothstep(.6, 2.5, d); tint = a.w; vec3 w = eye + p;
  vec3 fall = normalize(vec3(drift.xy, -box.y) + vec3(0., 0., -.001)), side = normalize(cross(fall, p)); float s = max(box.w, d * lod.w * .9); fade *= min(1., box.w / s + .3); w += side * (e.x * s) + fall * (e.y * s * drift.w); q = e; gl_Position = VP * vec4(w, 1.); }`;
  const AIR_F = `#version 300 es
precision highp float; in vec2 q; in float fade; in float tint; out vec4 o; uniform vec4 airCol; uniform vec4 airCol2; uniform float round;
void main(){ float r = round > .5 ? length(q) : max(abs(q.x), abs(q.y) * .98); float a = smoothstep(1., round > .5 ? .35 : .2, r) * fade; vec4 c = mix(airCol, airCol2, tint); o = vec4(c.rgb * c.a * a, c.a * a); }`;

  /* ---------- only how far away things are: for the shadows ---------- */
  const DEPTH_F = `#version 300 es
precision highp float; in vec3 wp; in vec3 nr; in vec3 col; flat in int mat; in vec2 tuv; in float thin; out vec4 o; void main(){ o = vec4(1.); }`;
  /* ---------- a veil over the picture: darker corners, and the fade between two views ---------- */
  const VEIL_V = `#version 300 es
precision highp float; out vec2 q; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); q = p; gl_Position = vec4(p, 0., 1.); }`;
  const VEIL_F = `#version 300 es
precision highp float; in vec2 q; out vec4 o; uniform vec4 veil; /* colour of the fade, how much */ uniform vec2 edge; /* how dark the corners get, how wide */ void main(){ float v = edge.x * smoothstep(edge.y, 1.5, length(q * vec2(1., .85))); float a = max(veil.a, 0.); o = vec4(mix(vec3(0.), veil.rgb, a / max(a + v, 1e-4)) * (a + v - a * v), a + v - a * v); }`;

  /* ---------- the kit of one graphics context ---------- */
  class Kit {
    constructor(gl) { this.gl = gl; this.P = {}; this.noise = null; }
    prog(name, vs, fs) { return this.P[name] || (this.P[name] = program(this.gl, vs, fs, name)); }
    get sky() { return this.prog('sky', SKY_V, SKY_F); } get land() { return this.prog('land', LAND_V, LAND_F); } get water() { return this.prog('water', LAND_V, WATER_F); } get depth() { return this.prog('depth', LAND_V, DEPTH_F); }
    get wire() { return this.prog('wire', WIRE_V, WIRE_F); } get glow() { return this.prog('glow', GLOW_V, GLOW_F); } get air() { return this.prog('air', AIR_V, AIR_F); } get veil() { return this.prog('veil', VEIL_V, VEIL_F); }
    // a picture of soft noise that repeats: three sizes in red, green, blue
    noiseTex() { if (this.noise) return this.noise; const gl = this.gl, n = 256, px = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = (y * n + x) * 4, f = (s, o) => { const per = s, u = (x / n) * s, v = (y / n) * s; let t = 0, a = 0.5, q = 0, pu = u, pv = v, pp = per; for (let i = 0; i < 4; i++) { const xi = Math.floor(pu), yi = Math.floor(pv), fx = pu - xi, fy = pv - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), w = (i2) => ((i2 % pp) + pp) % pp, h = (i2, j2) => hash2(w(i2) + o, w(j2) + o * 1.7); t += a * mix(mix(h(xi, yi), h(xi + 1, yi), ux), mix(h(xi, yi + 1), h(xi + 1, yi + 1), ux), uy); q += a; a *= 0.5; pu *= 2; pv *= 2; pp *= 2; } return t / q; };
        px[k] = clamp((f(4, 11) - 0.18) * 1.56, 0, 1) * 255; px[k + 1] = clamp((f(8, 23) - 0.18) * 1.56, 0, 1) * 255; px[k + 2] = clamp((f(16, 37) - 0.18) * 1.56, 0, 1) * 255; px[k + 3] = 255; }
      const t = (this.noise = gl.createTexture()); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1)); return t; }
    // a picture to draw into. depth: only distances (shadows); else colours with distances
    target(w, h, depth) { const gl = this.gl, fb = gl.createFramebuffer(), tex = gl.createTexture(); let rb = null; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.bindTexture(gl.TEXTURE_2D, tex);
      if (depth) { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
      else { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { fb, tex, w, h, free() { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); if (rb) gl.deleteRenderbuffer(rb); } }; }
    // wires: list of [x, y, z] points of one wire -> into the lists
    static wire(out, pts, half) { for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1]; for (const [p, q, s] of [[a, b, -1], [a, b, 1], [b, a, 1], [a, b, -1], [b, a, 1], [b, a, -1]]) out.push(p[0], p[1], p[2], q[0], q[1], q[2], p === a ? s : -s, half); } }
    wires(list) { const gl = this.gl, a = new Float32Array(list), vao = gl.createVertexArray(), vb = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24); gl.bindVertexArray(null); return { vao, n: a.length / 8, free() { gl.deleteVertexArray(vao); gl.deleteBuffer(vb); } }; }
    // glowing lights: list of [x, y, z, size, r, g, b, blink]
    glows(list) { const gl = this.gl, n = list.length / 8, b = new ArrayBuffer(n * 20), f = new Float32Array(b), c = new Uint8Array(b); for (let i = 0; i < n; i++) { for (let j = 0; j < 4; j++) f[i * 5 + j] = list[i * 8 + j]; for (let j = 0; j < 3; j++) c[i * 20 + 16 + j] = clamp(list[i * 8 + 4 + j], 0, 1) * 255; c[i * 20 + 19] = list[i * 8 + 7]; }
      const vao = gl.createVertexArray(), vb = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, b, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(0, 1); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 20, 16); gl.vertexAttribDivisor(1, 1); gl.bindVertexArray(null); return { vao, n, free() { gl.deleteVertexArray(vao); gl.deleteBuffer(vb); } }; }
    // pieces in the air: n of them, each with four chances
    airs(n, seed = 7) { const gl = this.gl, r = rng(seed), a = new Float32Array(n * 6 * 4); for (let i = 0; i < n; i++) { const v = [r(), r(), r(), r()]; for (let j = 0; j < 6; j++) a.set(v, (i * 6 + j) * 4); } const vao = gl.createVertexArray(), vb = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.bindVertexArray(null); return { vao, n: n * 6, free() { gl.deleteVertexArray(vao); gl.deleteBuffer(vb); } }; }
    free() { const gl = this.gl; for (const k in this.P) gl.deleteProgram(this.P[k].p); this.P = {}; if (this.noise) gl.deleteTexture(this.noise); this.noise = null; }
  }

  Object.assign(S, { M4, Geo, Kit, MAT, LIGHT, rng, hash2, noise2, fbm, hex, clamp, mix, smooth, program, set });
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
