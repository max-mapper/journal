/*! © 2026 Max Yasuda, CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/ (parts by others: LICENSE.txt) */ /* The showroom of the trains, scene "Mt Fuji": a double track on a low bank across rice fields, a tea garden on a rise, a village, and a great mountain behind.
   All of it is made up, in the style of the fields south of Mt Fuji; no real place is copied and no map data is used. Two times: a spring morning with water on the fields, an autumn afternoon with ripe rice.
   The mountain lies 21 km away at the side and behind, so that a train coming towards the eye has it over its roof. */
(function (root) {
  'use strict';
  const S = root.TrainShow, { Geo, MAT, Track, Cam, BED, rng, fbm, smooth, mix, clamp, tint } = S;
  const L = 2400, ZT = 3.5, TOP = ZT - BED.deep, CROWN = 6.4, SLOPE = 8.7, TOE = 11, ROAD = 14.4, FIELD = 15.4, EDGE = 12.2, FAR = 1500, MID = 9600;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const LOOK = {
    spring: { sun: { dir: norm([0.5, 0.62, 0.55]), col: [0.6, 0.57, 0.5], disc: [1, 0.97, 0.88], size: 0.012, shadow: 0.6 }, sky: [0.5, 0.57, 0.68], gnd: [0.4, 0.39, 0.35], zenith: [0.24, 0.46, 0.82], mid: [0.57, 0.76, 0.93], fogA: [0.8, 0.87, 0.93, 0.00009], fogB: [0.97, 0.93, 0.86, 0.0016], fogC: [0, 0.93, 6],
      cloud: [0.4, 0.2, 0.32, 0.0012], cloudCol: [1, 0.99, 0.97], cloudDark: [0.74, 0.8, 0.9], season: [1, 0.25, 0, 0], field: [40, 100, 0.5, 0.375], wind: [0.7, 0.4, 0.1], train: [1, 0.28, 0.1, 0.62], edge: 0.18, snow: 2250, leaf: 0, bloom: [0.96, 0.84, 0.16, 1] },
    autumn: { sun: { dir: norm([0.72, 0.56, 0.3]), col: [0.74, 0.58, 0.4], disc: [1, 0.9, 0.7], size: 0.013, shadow: 0.62 }, sky: [0.5, 0.52, 0.62], gnd: [0.43, 0.37, 0.3], zenith: [0.27, 0.42, 0.74], mid: [0.7, 0.75, 0.86], fogA: [0.9, 0.85, 0.82, 0.0001], fogB: [1, 0.87, 0.68, 0.0016], fogC: [0, 0.93, 5],
      cloud: [0.36, 0.18, 0.3, 0.001], cloudCol: [1, 0.93, 0.82], cloudDark: [0.72, 0.7, 0.8], season: [0, 1, 1, 0], field: [40, 100, 0.5, 0.375], wind: [0.7, 0.4, 0.16], train: [1, 0.3, 0.12, 0.6], edge: 0.2, snow: 3050, leaf: 1, bloom: [0.84, 0.13, 0.1, 0.85] }
  };
  // the rise with the tea garden: on the side of the eye, 44 m and more from the track
  const rise = (x, y) => 17 * smooth(0, 1, 1 - Math.abs(x - 1500) / 380) * smooth(44, 112, y) * (1 - 0.5 * smooth(150, 420, y));
  // the village and the shrine wood on the far side: dry ground among the fields
  const DRY = [[300, 640, -215, -62], [1740, 2160, -340, -110], [1040, 1150, -200, -110]];
  const dry = (x, y) => DRY.some((q) => x >= q[0] && x <= q[1] && y >= q[2] && y <= q[3]);

  // the mountain: a cone that gets steeper to the top, with ribs, snow above a ragged line, a crater. Its colours are those seen through 20 km of air
  function mountain(g, cx, cy, H, snow) { const n = 176, R = [13500, 12000, 10500, 9000, 7400, 6200, 5300, 4600, 4000, 3500, 3100, 2750, 2450, 2180, 1930, 1700, 1490, 1300, 1120, 950, 800, 660, 530, 420, 340, 300], m = R.length, P = new Float64Array(m * n * 3), base = g.n;
    const f = (r) => 0.74 * Math.exp(-r / 9000) + 0.26 * Math.exp(-r / 2300), f0 = f(13500), f1 = f(300);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const t = (i / n) * 6.2831853, rib = fbm((i / n) * 28, 1.7, 3, 28) - 0.5, r = R[j] * (1 + 0.1 * rib * smooth(300, 5000, R[j])), k = (j * n + i) * 3; P[k] = cx + Math.cos(t) * r; P[k + 1] = cy + Math.sin(t) * r; P[k + 2] = (H * (f(R[j]) - f0)) / (f1 - f0) + (j === m - 1 ? 70 * (fbm((i / n) * 9, 5.1, 2, 9) - 0.4) : 0); }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 3, a = (j * n + ((i + n - 1) % n)) * 3, b = (j * n + ((i + 1) % n)) * 3, c = (Math.max(0, j - 1) * n + i) * 3, d = (Math.min(m - 1, j + 1) * n + i) * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[c], vy = P[d + 1] - P[c + 1], vz = P[d + 2] - P[c + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; } const z = P[k + 2], line = snow + 420 * (fbm((i / n) * 11, 3.3, 3, 11) - 0.5) + 620 * (fbm((i / n) * 70, 8.2, 2, 70) - 0.5), w = smooth(line - 90, line + 90, z);
      const rock = mix3([0.2, 0.33, 0.4], [0.38, 0.4, 0.56], smooth(700, 2100, z)); g.v(P[k], P[k + 1], z, nx / l, ny / l, nz / l, mix3(rock, [0.88, 0.9, 0.96], w), MAT.plain); }
    for (let j = 0; j + 1 < m; j++) for (let i = 0; i < n; i++) { const a = base + j * n + i, b = base + j * n + ((i + 1) % n), c = a + n, d = b + n; g.tri(a, b, d); g.tri(a, d, c); }
    const top = g.v(cx, cy, H - 150, 0, 0, 1, snow < 2800 ? [0.9, 0.92, 0.97] : [0.4, 0.4, 0.52], MAT.plain); for (let i = 0; i < n; i++) g.tri(base + (m - 1) * n + i, base + (m - 1) * n + ((i + 1) % n), top); return g; }
  const mix3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  // a small truck: a thing of the fields
  function truck(g, x, y, z, a, col) { const c = Math.cos(a), s = Math.sin(a), at = (u, v) => [x + u * c - v * s, y + u * s + v * c]; let p = at(1.05, 0); g.box(p[0], p[1], z + 0.32, 1.1, 1.4, 1.42, col, MAT.plain, a, ''); p = at(1.3, 0); g.box(p[0], p[1], z + 1.05, 0.65, 1.42, 0.55, [0.2, 0.25, 0.3], MAT.glass, a, 'tb'); p = at(-0.55, 0); g.box(p[0], p[1], z + 0.32, 2.1, 1.4, 0.55, col, MAT.plain, a, ''); for (const [u, v] of [[1.0, 0.62], [1.0, -0.62], [-1.0, 0.62], [-1.0, -0.62]]) { p = at(u, v); g.box(p[0], p[1], z, 0.56, 0.2, 0.56, [0.1, 0.1, 0.11], MAT.plain, a, ''); } }

  S.scene('fuji', {
    variants: [{ id: 'spring', en: 'Spring morning', ja: '春の朝' }, { id: 'autumn', en: 'Autumn afternoon', ja: '秋の午後' }],
    // metres a second: 285 km/h for a Shinkansen, else what suits the kind of train
    speed: (m) => [79, 33, 26, 11][m.kind] || 26,
    build({ variant, small }) { const Lk = LOOK[variant] || LOOK.spring, r = rng(20261), track = new Track(L, (x) => 30 * Math.sin((x / L) * 6.2831853), () => ZT);
      const bank = (d) => { const a = Math.abs(d); if (a <= CROWN) return TOP; if (d > 0) return a <= TOE ? mix(TOP, 0.3, (a - CROWN) / (TOE - CROWN)) : a <= ROAD ? 0.3 : a <= FIELD ? mix(0.3, 0, (a - ROAD) / (FIELD - ROAD)) : 0; return a <= TOE ? mix(TOP, 0.05, (a - CROWN) / (TOE - CROWN)) : a <= EDGE ? mix(0.05, 0, (a - TOE) / (EDGE - TOE)) : 0; };
      const far = (x, y) => { const a = Math.abs(y); return a < 520 ? 0 : 26 * smooth(520, 1500, a) * (0.35 + fbm(x / 300, y / 260, 3, 8)); };
      const h = (x, y, d) => (Math.abs(d) < FIELD + 0.01 ? bank(d) : Math.max(rise(x, y), far(x, y), dry(x, y) ? 0.25 : 0)), ground = (x, y) => { x -= Math.floor(x / L) * L; return h(x, y, y - track.yAt(x)); };
      const gold = Lk.leaf, grassC = gold ? [0.5, 0.52, 0.27] : [0.36, 0.53, 0.24]; /* flowers on the bank (look.bloom): rape in spring, red spider lilies in autumn */
      const paint = (x, y, z, slope, d) => { const a = Math.abs(d) + (d < 0 ? 0.01 : 0); if (a <= CROWN) return [[0.5, 0.48, 0.45], MAT.grass, 0]; if (a <= SLOPE) return [grassC, MAT.flower, 0]; if (a <= TOE) return [grassC, MAT.grass, 0]; if (d > 0 && a <= ROAD) return [[0.66, 0.65, 0.6], MAT.road, 0]; if (a <= FIELD) return [grassC, MAT.grass, 0];
        const rs = rise(x, y); if (rs > 0.9) return [[0.2, 0.42, 0.16], MAT.rows, 0]; if (rs > 0.02) return [grassC, MAT.grass, 0]; if (dry(x, y)) return [mix3(gold ? [0.6, 0.56, 0.36] : [0.48, 0.56, 0.32], [0.68, 0.64, 0.5], fbm(Math.floor(x / 16) * 1.3, Math.floor(y / 14) * 1.7, 1)), MAT.grass, 0]; /* gardens and yards */
        if (Math.abs(y) >= 520) { const q = fbm(Math.floor(x / 80) * 1.7, Math.floor(y / 120) * 2.3, 1), c = gold ? mix3([0.62, 0.56, 0.26], [0.4, 0.5, 0.25], q) : mix3([0.3, 0.5, 0.22], [0.46, 0.6, 0.3], q); return [c, MAT.grass, 0]; } return [[0.4, 0.5, 0.3], MAT.paddy, 0]; };
      const ds = S.rows([-EDGE, -TOE, -SLOPE, -CROWN, CROWN, SLOPE, TOE, ROAD, FIELD], FAR, 1.3, 3), g = S.land(track, { dx: 8, ds, h, paint, uvf: (x, y, d) => [y, d * 1.19 /* along the surface of the bank, for the flowers */] });
      // what stands in the fields
      const p = new Geo(8192), wall = [[0.9, 0.88, 0.82], [0.82, 0.78, 0.7], [0.74, 0.66, 0.55], [0.93, 0.92, 0.9]], roofs = [[0.25, 0.27, 0.32], [0.33, 0.3, 0.3], [0.2, 0.25, 0.36], [0.45, 0.28, 0.22]], leaf = () => (gold && r() < 0.45 ? (r() < 0.5 ? [0.78, 0.3, 0.14] : [0.86, 0.6, 0.16]) : [0.19 + 0.06 * r(), 0.4 + 0.08 * r(), 0.17]);
      for (const q of DRY.slice(0, 2)) { const n = Math.round(((q[1] - q[0]) * (q[3] - q[2])) / 2100); for (let i = 0; i < n; i++) { const x = mix(q[0] + 12, q[1] - 12, r()), y = mix(q[2] + 10, q[3] - 10, r()), w = 8 + 5 * r(), two = r() < 0.6; house(p, x, y, 0.25, w, 6 + 2.5 * r(), two ? 5.4 : 3, (r() - 0.5) * 0.5 + (r() < 0.3 ? 1.57 : 0), wall[Math.floor(r() * 4)], roofs[Math.floor(r() * 4)], r); if (r() < 0.75) S.tree(p, x + 7 + 3 * r(), y + (r() - 0.5) * 12, 0.25, 5 + 5 * r(), r() < 0.25 ? 'tall' : 'round', r, leaf()); } }
      { const q = DRY[2], cx = (q[0] + q[1]) / 2, cy = (q[2] + q[3]) / 2; for (let i = 0; i < (small ? 26 : 40); i++) { const t = r() * 6.28, d = 8 + 34 * Math.sqrt(r()); S.tree(p, cx + Math.cos(t) * d * 1.1, cy + Math.sin(t) * d, 0.25, 13 + 9 * r(), 'tall', r); } S.gate(p, cx, q[3] + 3, 0.25, 0); p.box(cx, cy + 10, 0.25, 5, 4, 3.2, [0.5, 0.36, 0.26], MAT.plain); p.face([[cx - 3.6, cy + 7.2, 3.3], [cx + 3.6, cy + 7.2, 3.3], [cx + 3.6, cy + 10, 5.2], [cx - 3.6, cy + 10, 5.2]], [0.3, 0.42, 0.4]); p.face([[cx + 3.6, cy + 12.8, 3.3], [cx - 3.6, cy + 12.8, 3.3], [cx - 3.6, cy + 10, 5.2], [cx + 3.6, cy + 10, 5.2]], [0.3, 0.42, 0.4]); }
      // trees: a line along a brook on the far side, a few among the fields, a wood on the rise
      for (let x = 20; x < L; x += 22 + 30 * r()) { const y = -430 - 40 * Math.sin(x / 190) + 14 * (r() - 0.5); if (!dry(x, y)) S.tree(p, x, y, 0, 6 + 6 * r(), r() < 0.2 ? 'tall' : 'round', r, leaf()); }
      for (let i = 0; i < (small ? 24 : 44); i++) { const x = 1500 + (r() - 0.5) * 560, y = 190 + 150 * r(), z = rise(x, y); if (z > 4) S.tree(p, x, y, z - 0.2, 9 + 8 * r(), r() < 0.6 ? 'tall' : 'round', r, leaf()); }
      for (let i = 0; i < (small ? 160 : 300); i++) { const x = r() * L, y = (r() < 0.6 ? -1 : 1) * (560 + 900 * r() * r()); S.tree(p, x, y, ground(x, y) - 0.2, 7 + 8 * r(), r() < 0.3 ? 'tall' : 'round', r, leaf()); }
      // people at work and a small truck on the field road: to measure the train by
      truck(p, 1330, track.yAt(1330) + 12.6, 0.3, 0.02, [0.93, 0.94, 0.95]); S.person(p, 1326, track.yAt(1326) + 13.9, 0.3, 0.5, [0.25, 0.4, 0.62], r); S.person(p, 1412, track.yAt(1412) + 30, 0, 2, [0.85, 0.85, 0.8], r); S.person(p, 610, track.yAt(610) + 13.4, 0.3, 1, [0.7, 0.3, 0.25], r); truck(p, 2010, track.yAt(2010) + 12.7, 0.3, 3.16, [0.75, 0.85, 0.9]); S.person(p, 1555, 122, rise(1555, 122), 4, [0.9, 0.9, 0.86], r); S.person(p, 1563, 131, rise(1563, 131), 1, [0.3, 0.45, 0.5], r);
      p.box(1470, 150, rise(1470, 150) - 0.1, 5, 3.4, 2.6, [0.52, 0.42, 0.33], MAT.plain, 0.2, 'b', [0.36, 0.38, 0.42]);
      // far away: the mountain (it stays where it is), lines of hills (they pass by slowly), and the plain under it all
      const fa = new Geo(8192); mountain(fa, -10500, -18190, 3776 * 1.08, Lk.snow); const hill = gold ? [[0.34, 0.37, 0.27], [0.4, 0.4, 0.27]] : [[0.22, 0.37, 0.25], [0.26, 0.43, 0.26]];
      const mid = new Geo(4096); S.ridge(mid, 0, MID, -1900, 0, 120, 3, hill, { flat: 1, n: 220, rough: 12, loop: 1 }); S.ridge(mid, 0, MID, -3600, 0, 250, 11, [[0.3, 0.43, 0.38], [0.33, 0.46, 0.4]], { flat: 1, n: 200, rough: 9, loop: 1 }); S.ridge(mid, 0, MID, -6400, 0, 430, 23, [[0.4, 0.5, 0.53], [0.42, 0.52, 0.56]], { flat: 1, n: 160, rough: 6, loop: 1 });
      S.ridge(mid, 0, MID, 2100, 0, 170, 31, hill, { flat: 1, n: 200, rough: 10, loop: 1 }); S.ridge(mid, 0, MID, 4300, 0, 340, 41, [[0.3, 0.43, 0.38], [0.33, 0.46, 0.4]], { flat: 1, n: 160, rough: 7, loop: 1 });
      const ap = new Geo(64), E = 85000, ac = gold ? [0.5, 0.5, 0.27] : [0.35, 0.52, 0.25]; ap.face([[-E, -E, -0.4], [E, -E, -0.4], [E, E, -0.4], [-E, E, -0.4]], ac, MAT.grass);
      const shots = [
        { len: 16, until: (e, q, t) => t > 5 && e.tail[0] > q.x + 40, move: Cam.poster({ lead: 2.6, snap: [840] /* the middle of a field beside the track: no ridge crosses the mirror */, eye: [34, 74, 1.5], at: [-6, 0, 7.2], fov: 0.5, drift: [0, 0, 0.5], len: 12 }) },
        { len: 11, move: Cam.ride({ at: 0, lead: 13, off: 40, up: -3.3, aim: -10, look: 2.4, fov: 0.5, drift: [7, 0, 0.6], len: 11 }) },
        { len: 16, until: (e, q, t) => t > 5 && e.tail[0] > q.x + 60, move: Cam.poster({ lead: 2.8, snap: [1560], eye: [0, 124, 2.4], at: [-70, 0, 4], fov: 0.52, drift: [-3, 0, 0.3], len: 12 }) },
        { len: 12, move: Cam.ride({ at: 0.1, lead: 80, off: 95, up: 44, aim: -25, look: 0, fov: 0.62, drift: [-70, -20, -10], len: 12 }) },
        { len: 14, until: (e, q, t) => t > 4.5 && e.tail[0] > q.x + 90, move: Cam.stand({ lead: 2.4, off: 7.6, up: 3.5, follow: 0.85, aim: 4, look: 2.3, fov: 0.95 }) },
        { len: 10, move: Cam.ride({ at: 1, lead: -34, off: 8.5, up: 3.6, aim: 70, look: 2.5, fov: 0.7, drift: [8, 2, 2], len: 10 }) }
      ];
      return { track, lane: 2.15, ground, look: Lk, shots, mirror: Lk.season[0] > 0 ? 0 : null, reach: 2000, side: 1, dir: 1, stop: () => 1640 /* beside the tea garden */, land: g, props: p, far: fa, mid, midL: MID, apron: ap }; },
    rig({ B, meta }) { const g = new Geo(16384), masts = new Geo(2048), sp = meta.kind === 0 ? 2.15 : 1.9, tr = [sp, -sp]; let wires = [];
      if (meta.way) for (const d of tr) S.beam(g, B.track, d, meta.way, B.ground, { side: d > 0 ? -1 : 1 });
      else { for (const d of tr) { S.bed(g, B.track, d, meta.gh); S.rails(g, B.track, d, meta.gh); } if (meta.electric) wires = S.catenary(masts, B.track, tr, meta.wire, { portal: meta.kind === 0, span: 50 }); }
      return { track: g, masts, wires, lane: sp, bed: 0 }; }
  });
  function house(g, x, y, z, w, d, h, a, wall, roof, r) { S.house(g, x, y, z, w, d, h, a, wall, roof, r); }
})(typeof window !== 'undefined' ? window : globalThis);
