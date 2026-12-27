/* The showroom of the trains, scene "Sea at sunset": a single track on a sea wall, a tiny platform over the water, a road and a few houses under wooded hills, a shrine gate in the shallows.
   All of it is made up, in the style of the coast lines of western Japan; no real place is copied and no map data is used. Two times: sunset, and a summer day.
   The sea lies to the left of a train (the open side); the sun stands low over it, a little ahead. */
(function (root) {
  'use strict';
  const S = root.TrainShow, { Geo, MAT, Track, Cam, BED, rng, fbm, smooth, mix, clamp, tint } = S;
  const L = 1600, ZT = 3, TOP = ZT - BED.deep, CROWN = 2.9, WALL = 3.5, FOOT = 3.7, OUT = 100, PX = 760, PLEN = 46, PBACK = 4.7, PTOP = ZT + 0.92;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const LOOK = {
    sunset: { sun: { dir: norm([-0.9, 0.42, 0.1]), col: [0.95, 0.56, 0.3], disc: [1, 0.97, 0.84], size: 0.019, shadow: 0.7 }, sky: [0.44, 0.42, 0.54], gnd: [0.38, 0.3, 0.32], zenith: [0.2, 0.29, 0.56], mid: [0.7, 0.55, 0.62], fogA: [0.86, 0.62, 0.56, 0.00012], fogB: [1, 0.74, 0.38, 0.0012], fogC: [0, 0.9, 3],
      cloud: [0.5, 0.25, 0.2, 0.0015], cloudCol: [1, 0.74, 0.5], cloudDark: [0.46, 0.37, 0.52], water: [1, 1, 0.7, 1], deep: [0.12, 0.19, 0.3], wind: [0.3, 0.9, 0.1], train: [1.05, 0.4, 0.2, 0.62], wire: [0.1, 0.09, 0.1], edge: 0.26, lamp: 1 },
    day: { sun: { dir: norm([-0.35, 0.5, 0.8]), col: [0.62, 0.6, 0.55], disc: [1, 1, 0.95], size: 0.012, shadow: 0.62 }, sky: [0.5, 0.58, 0.7], gnd: [0.42, 0.42, 0.38], zenith: [0.16, 0.4, 0.85], mid: [0.5, 0.74, 0.95], fogA: [0.76, 0.87, 0.95, 0.00007], fogB: [0.96, 0.96, 0.92, 0.0014], fogC: [0, 0.9, 6],
      cloud: [0.46, 0.16, 0.22, 0.0012], cloudCol: [1, 1, 1], cloudDark: [0.7, 0.76, 0.86], water: [1, 1, 0.8, 1], deep: [0.03, 0.3, 0.44], wind: [0.3, 0.9, 0.12], train: [1, 0.3, 0.1, 0.62], wire: [0.14, 0.15, 0.16], edge: 0.16, lamp: 0 }
  };
  // a flat place under the hills where the houses stand
  const shelf = (x) => 46 * smooth(0, 1, 1 - Math.abs(x - 1090) / 190);
  const hill = (x, a) => { const b = Math.max(0, a - shelf(x)); return (30 + 85 * fbm(x / 200, 0.3, 3, 8)) * smooth(0, 230, b) + 0.1 * b + 0.3 * smooth(0, 3, a); };
  const rock = (x, d) => 1 - (d - FOOT) * 0.33 + 0.9 * (fbm(x / 6, d / 4, 2, 0) - 0.5);
  // a wall of far land along a line of points, lower towards its last point (a cape). The eye is near 0, 0
  function cape(g, pts, high, seed, cols) { const n = 46, P = []; for (let i = 0; i <= n; i++) { const t = i / n, k = t * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(k)), u = k - j; P.push([mix(pts[j][0], pts[j + 1][0], u), mix(pts[j][1], pts[j + 1][1], u), high * (1 - 0.9 * smooth(0.25, 1, t)) * (0.45 + 0.9 * fbm(t * 7 + seed, seed, 3, 0))]); }
    for (let i = 0; i < n; i++) { const a = P[i], b = P[i + 1], q = [[a[0], a[1], -20], [b[0], b[1], -20], b, a], nx = b[1] - a[1], ny = -(b[0] - a[0]), to = nx * -a[0] + ny * -a[1]; g.face(to > 0 ? q : [q[1], q[0], q[3], q[2]], [cols[0], cols[0], cols[1], cols[1]], MAT.plain); } }
  function pole(g, wires, track, x, d, z, h) { const y = track.yAt(x) + d; g.box(x, y, z, 0.26, 0.26, h, [0.36, 0.33, 0.3], MAT.plain); g.bar([x, y - 0.9, z + h - 0.5], [x, y + 0.9, z + h - 0.5], 0.12, [0.36, 0.33, 0.3]); g.box(x + 0.3, y, z + h - 2.2, 0.36, 0.36, 0.7, [0.6, 0.6, 0.58], MAT.plain); return [[x, y - 0.8, z + h - 0.4], [x, y, z + h - 0.38], [x, y + 0.8, z + h - 0.4]]; }
  function boat(g, x, y, a) { const c = Math.cos(a), s = Math.sin(a), at = (u, v) => [x + u * c - v * s, y + u * s + v * c], w = [0.92, 0.93, 0.95]; g.box(x, y, -0.15, 7.5, 2.2, 0.95, w, MAT.plain, a, ''); let p = at(4.3, 0); g.box(p[0], p[1], 0.1, 1.4, 1.5, 0.85, w, MAT.plain, a, ''); p = at(-1.2, 0); g.box(p[0], p[1], 0.8, 2.1, 1.6, 1.5, [0.84, 0.86, 0.9], MAT.plain, a, ''); g.box(p[0], p[1], 2.3, 2.5, 1.9, 0.12, [0.25, 0.4, 0.55], MAT.plain, a, ''); p = at(-1.2, 0); g.box(p[0], p[1], 2.4, 0.08, 0.08, 1.6, [0.3, 0.3, 0.3], MAT.plain, a); return [p[0], p[1], 4.1]; }

  S.scene('coast', {
    variants: [{ id: 'sunset', en: 'Sunset', ja: '夕暮れ' }, { id: 'day', en: 'Summer day', ja: '夏の昼' }],
    speed: (m) => [30, 24, 18, 11][m.kind] || 18,
    build({ variant, small }) { const Lk = LOOK[variant] || LOOK.sunset, r = rng(771), track = new Track(L, (x) => 16 * Math.sin((x / L) * 6.2831853) + 6 * Math.sin((x / L) * 12.5663706 + 1.1), () => ZT);
      const h = (x, y, d) => { if (d >= 0) return d <= WALL ? TOP : d <= FOOT ? mix(TOP, 1, (d - WALL) / (FOOT - WALL)) : rock(x, d); const a = -d; return a <= CROWN ? TOP : a <= 4.4 ? mix(TOP, TOP - 0.35, (a - CROWN) / 1.5) : a <= 5.2 ? mix(TOP - 0.35, TOP - 0.15, (a - 4.4) / 0.8) : a <= 10.6 ? TOP - 0.15 : a <= 11.6 ? mix(TOP - 0.15, TOP + 0.3, a - 10.6) : TOP + hill(x, a - 11.6); };
      const ground = (x, y) => { x -= Math.floor(x / L) * L; return Math.max(0, h(x, y, y - track.yAt(x))); }, dark = Lk.lamp ? 0.9 : 1;
      const paint = (x, y, z, slope, d) => { if (d > 0) return d <= WALL ? [[0.5, 0.48, 0.45], MAT.grass, 0] : d <= FOOT ? [[0.66, 0.64, 0.6], MAT.plain, 0] : [mix3([0.3, 0.29, 0.3], [0.44, 0.42, 0.4], fbm(x / 3, d / 2, 2, 0)), MAT.rock, 0]; const a = -d + 0.01; if (a <= CROWN) return [[0.5, 0.48, 0.45], MAT.grass, 0]; if (a <= 5.2) return [[0.4, 0.44, 0.27], MAT.grass, 0]; if (a <= 10.6) return [[0.33, 0.33, 0.35], MAT.road, 0]; if (a <= 11.6) return [[0.36, 0.45, 0.25], MAT.grass, 0];
        const b = a - 11.6, sh = shelf(x); return b < sh ? [[0.5, 0.48, 0.38], MAT.grass, 0] : [mix3([0.15, 0.29, 0.15], [0.12, 0.24, 0.15], smooth(0, 260, b - sh) * 0.7 + 0.3 * fbm(x / 60, b / 50, 2, 0)), MAT.grass, 0]; };
      const ds = [13, 9.5, 7.2, 5.4, 4.4, FOOT, WALL, CROWN, -CROWN, -4.4, -5.2, -10.6, -11.6]; { let d = -11.6, w = 3; while (d > -760) { d -= w; ds.push(Math.max(-760, d)); w *= 1.27; } } ds.sort((a, b) => a - b);
      const g = S.land(track, { dx: 8, ds, h, paint, bend: (d) => 1 - smooth(80, 600, Math.abs(d)) });
      // the sea near the shore (with foam where it meets the rocks), and the open sea out to the horizon
      const shore = FOOT + 1 / 0.33, wd = [FOOT - 0.1, 5, 6.2, 7.6, 9.5, 12, 16, 22, 31, 44, 60, 80, OUT], w = S.land(track, { dx: 8, ds: wd, h: () => 0, paint: () => [[0, 0, 0], MAT.water, 0], uvf: (x, y, d) => [d > 30 ? 99 : d - shore, 0], bend: (d) => 1 - smooth(30, OUT, d) });
      const sea = new Geo(64), E = 88000; sea.face([[-E, OUT, 0], [E, OUT, 0], [E, 6000, 0], [-E, 6000, 0]], [0, 0, 0], MAT.water, [[99, 0], [99, 0], [99, 0], [99, 0]]); sea.face([[-E, 6000, 0], [E, 6000, 0], [E, E, 0], [-E, E, 0]], [0, 0, 0], MAT.water, [[99, 0], [99, 0], [99, 0], [99, 0]]);
      const p = new Geo(8192), glows = [], lines = [], warm = [1, 0.74, 0.42], leaf = () => tint([0.17 + 0.07 * r(), 0.36 + 0.1 * r(), 0.17], dark);
      // the platform's back half with what stands on it (its front edge is made for the width of each train: rig)
      { const at = (x, d) => [x, track.yAt(x) + d], c = [0.62, 0.61, 0.58]; for (let x = PX; x < PX + PLEN; x += 2) { const q = at(x + 1, (3.2 + PBACK) / 2); p.box(q[0], q[1], PTOP - 0.28, 2.02, PBACK - 3.2, 0.28, c, MAT.plain, Math.atan2(track.yAt(x + 2) - track.yAt(x), 2), '', [0.7, 0.69, 0.66]); if (x % 6 === 0) p.box(x + 1, track.yAt(x + 1) + PBACK - 0.4, 0.2, 0.4, 0.4, PTOP - 0.45, [0.5, 0.49, 0.47], MAT.plain); }
        let q = at(PX + 30, PBACK - 0.75); for (const [u, v] of [[-2.2, -0.6], [2.2, -0.6], [-2.2, 0.6], [2.2, 0.6]]) p.box(q[0] + u, q[1] + v, PTOP, 0.12, 0.12, 2.35, [0.3, 0.27, 0.25], MAT.plain); p.box(q[0], q[1] - 0.15, PTOP + 2.35, 5.2, 2, 0.12, [0.32, 0.36, 0.4], MAT.plain, 0, ''); p.box(q[0], q[1] + 0.62, PTOP, 4.4, 0.08, 2.1, [0.5, 0.38, 0.28], MAT.plain); p.box(q[0], q[1] + 0.2, PTOP + 0.4, 2.6, 0.45, 0.08, [0.32, 0.5, 0.62], MAT.plain, 0, '');
        q = at(PX + 14, PBACK - 0.35); for (const u of [-1, 1]) p.box(q[0] + u, q[1], PTOP, 0.09, 0.09, 1.9, [0.25, 0.25, 0.26], MAT.plain); p.box(q[0], q[1], PTOP + 1.15, 2.3, 0.07, 0.75, [0.95, 0.95, 0.93], MAT.plain, 0, ''); p.box(q[0], q[1], PTOP + 1.22, 2.3, 0.09, 0.1, [0.16, 0.4, 0.3], MAT.plain, 0, '');
        for (const x of [PX + 8, PX + 44.6]) { q = at(x, PBACK - 0.25); p.box(q[0], q[1], PTOP, 0.11, 0.11, 3.7, [0.3, 0.3, 0.31], MAT.plain); p.bar([q[0], q[1], PTOP + 3.65], [q[0], q[1] - 1.1, PTOP + 3.75], 0.09, [0.3, 0.3, 0.31]); p.box(q[0], q[1] - 1.1, PTOP + 3.58, 0.5, 0.24, 0.12, Lk.lamp ? [1, 0.93, 0.75] : [0.85, 0.85, 0.82], Lk.lamp ? MAT.lamp : MAT.plain, 0, ''); if (Lk.lamp) glows.push(q[0], q[1] - 1.1, PTOP + 3.55, 1.1, ...warm, 0); }
        q = at(PX + 21, PBACK - 1.0); S.person(p, q[0], q[1], PTOP, 1.2, [0.75, 0.3, 0.26], r); q = at(PX + 32, PBACK - 0.9); S.person(p, q[0], q[1], PTOP, 4, [0.25, 0.3, 0.45], r);
        for (const x of [PX - 1.5, PX + PLEN + 1.5]) { q = at(x, 3.9); p.face([[x - 1.5, q[1] - 0.65, x < PX + 9 ? TOP : PTOP], [x + 1.5, q[1] - 0.65, x < PX + 9 ? PTOP : TOP], [x + 1.5, q[1] + 0.65, x < PX + 9 ? PTOP : TOP], [x - 1.5, q[1] + 0.65, x < PX + 9 ? TOP : PTOP]], c); } }
      // the shrine gate in the shallows, rocks, a fishing boat
      { const x = PX + 120, y = track.yAt(x) + 46; S.gate(p, x, y, -0.6, -0.5, 1.5); p.lathe(x + 14, y + 9, -0.8, [[4.5, 0, [0.28, 0.27, 0.28]], [3.2, 1.6, [0.34, 0.32, 0.32]], [1, 2.6, [0.4, 0.38, 0.36]]], 7, MAT.rock, null, 0.7, 0.4); }
      for (let i = 0; i < (small ? 10 : 18); i++) { const x = r() * L, d = 9 + 22 * r() * r(), k = 0.8 + 2.4 * r(); p.lathe(x, track.yAt(x) + d, -0.9, [[2.2 * k, 0, [0.26, 0.25, 0.27]], [1.5 * k, 1 + 0.5 * k, [0.33, 0.31, 0.31]], [0.5 * k, 1.5 + 0.8 * k, [0.4, 0.37, 0.35]]], 6, MAT.rock, null, 0.6 + 0.4 * r(), r() * 6); }
      { const b = boat(p, 420, 190, 0.5); if (Lk.lamp) glows.push(b[0], b[1], b[2], 1.1, 1, 0.95, 0.8, 0); }
      // pines by the road and on the rocks; the wood on the hills; houses on the flat place, some with a lit window
      for (let x = 30; x < L; x += 26 + 60 * r()) { if (Math.abs(x - PX - 23) < 60) continue; const d = -13 - 5 * r(); S.tree(p, x, track.yAt(x) + d, d < 0 ? TOP + 0.2 : 0.4, 5.5 + 3.5 * r(), 'pine', r, tint([0.15, 0.3, 0.2], dark)); }
      for (let i = 0; i < (small ? 1600 : 3200); i++) { const x = r() * L, b = 9 + 290 * Math.pow(r(), 1.3) + shelf(x), a = b + 11.6, y = track.yAt(x) * (1 - smooth(80, 600, a)) - a, z = TOP + hill(x, b) - 0.4; if (i % 9 === 0 && b < 120) S.tree(p, x, y, z, 7 + 5 * r(), r() < 0.5 ? 'tall' : 'pine', r, leaf()); else S.bush(p, x, y, z, 6 + 5 * r() + b * 0.012, r, leaf()); }
      const wall = [[0.88, 0.86, 0.8], [0.8, 0.76, 0.68], [0.72, 0.64, 0.54], [0.9, 0.9, 0.88]], roofs = [[0.24, 0.26, 0.31], [0.32, 0.29, 0.29], [0.2, 0.24, 0.34], [0.42, 0.27, 0.22]];
      for (let i = 0; i < 11; i++) { const x = 940 + 28 * i + 6 * r(), sh = shelf(x); if (sh < 14) continue; const d = -(11.6 + 6 + (sh - 12) * r() * 0.8), y = track.yAt(x) + d, w0 = 7 + 4 * r(), two = r() < 0.5, a = (r() - 0.5) * 0.3; S.house(p, x, y, TOP + 0.3, w0, 6 + 2 * r(), two ? 5.3 : 3, a, wall[Math.floor(r() * 4)], roofs[Math.floor(r() * 4)], r); if (Lk.lamp && r() < 0.7) { p.box(x - 1.5 + 3 * r(), y + 3.4 + r(), TOP + 1.3, 1.2, 0.1, 1.1, [1, 0.86, 0.55], MAT.lamp, a, ''); glows.push(x, y + 3.6, TOP + 1.9, 1.3, ...warm, 0); } }
      // poles along the road with their three wires
      { let last = null; const xs = []; for (let x = 20; x <= L + 20; x += 40) xs.push(x); for (const x of xs) { const xx = x > L ? x - L : x, t = pole(x > L ? new Geo(8) : p, lines, track, xx, -11.2, TOP + 0.1, 8.4).map((q) => [q[0] + (x > L ? L : 0), q[1], q[2]]); if (last) for (let k = 0; k < 3; k++) { const pts = []; for (let j = 0; j <= 8; j++) { const u = j / 8; pts.push([mix(last[k][0], t[k][0], u), mix(last[k][1], t[k][1], u), mix(last[k][2], t[k][2], u) - 1.4 * u * (1 - u)]); } S.Kit.wire(lines, pts, 0.012); } last = t; } }
      // far away: capes at both ends of the bay, an island, the hills behind the coast
      const fa = new Geo(4096), far1 = Lk.lamp ? [[0.38, 0.3, 0.4], [0.33, 0.26, 0.37]] : [[0.34, 0.46, 0.5], [0.3, 0.45, 0.42]], far2 = Lk.lamp ? [[0.5, 0.38, 0.46], [0.46, 0.35, 0.44]] : [[0.5, 0.6, 0.68], [0.46, 0.58, 0.62]];
      cape(fa, [[7400, -5200], [6800, -600], [6100, 2600], [5000, 5200]], 520, 3, far1); cape(fa, [[-8200, -5000], [-7300, -300], [-6900, 2100], [-6400, 3800]], 460, 9, far1); cape(fa, [[15000, -2000], [14000, 6000], [11500, 13000]], 700, 5, far2);
      S.ridge(fa, -9000, 9000, -1150, 0, 430, 17, far1, { n: 120, rough: 11, flat: 1 }); fa.lathe(3600, 7400, -10, [[620, 0, far2[0]], [420, 90, far2[0]], [150, 190, far2[1]], [10, 230, far2[1]]], 14, MAT.plain, null, 0.5, 0.3);
      const P0 = PX + PLEN / 2, shots = [
        { len: 11, move: Cam.ride({ at: 0, lead: 13, off: -5.6, up: 0.1, aim: -6, look: 2.5, fov: 0.8, drift: [5, 0, 0.4], len: 11 }) },
        { len: 15, until: (e, q, t) => t > 5 && e.tail[0] > q.x + 4, move: Cam.stand({ lead: 7, off: 3.3, up: 0.9, follow: 1, aim: 0, look: 2.2, fov: 0.3 }) },
        { len: 12, move: Cam.ride({ at: 0.3, lead: 40, off: -46, up: 19, aim: -8, look: 1, fov: 0.75, drift: [-22, 8, -4], len: 12 }) },
        { len: 14, until: (e, q, t) => t > 5 && e.tail[0] > q.x + 26, move: Cam.poster({ lead: 3, snap: [P0], abs: 1, eye: [19.5, track.yAt(P0 + 19.5) + PBACK - 0.75, PTOP + 1.45], at: [-26, track.yAt(P0 - 26) + 6.5, ZT + 2.5], fov: 0.84, drift: [0.8, 0, 0.1], len: 14 }) },
        { len: 15, until: (e, q, t) => t > 6 && e.tail[0] > q.x + 90, move: Cam.poster({ lead: 3.2, snap: [P0], eye: [70, 105, 3.2], at: [4, 0, 15], fov: 0.56, drift: [-6, 0, 0.5], len: 12 }) },
        { len: 11, move: Cam.ride({ at: 1, lead: -24, off: -7.4, up: 2.2, aim: 46, look: 2.4, fov: 0.62, drift: [-6, 0, 1.4], len: 11 }) }
      ];
      return { track, lane: 0, ground, look: Lk, shots, mirror: 0, reach: 1700, side: 1, dir: 1, land: g, props: p, far: fa, water: w, sea, glows, lines }; },
    rig({ B, meta }) { const g = new Geo(16384), masts = new Geo(2048), tr = B.track; let wires = [];
      if (meta.way) S.beam(g, tr, 0, meta.way, B.ground, { side: -1 }); else { S.bed(g, tr, 0, meta.gh); S.rails(g, tr, 0, meta.gh); if (meta.electric) wires = S.catenary(masts, tr, [0], meta.wire, { span: 45, side: -1, out: 2.75 }); }
      // the front of the platform: its edge 7 cm from the side of this train; a yellow line of studs, a white edge
      const e = meta.wide + 0.07; for (let x = PX; x < PX + PLEN; x += 2) { const y = tr.yAt(x + 1), sl = Math.atan2(tr.yAt(x + 2) - tr.yAt(x), 2); g.box(x + 1, y + (e + 3.25) / 2, PTOP - 0.28, 2.02, 3.25 - e, 0.28, [0.6, 0.59, 0.56], MAT.plain, sl, '', [0.7, 0.69, 0.66]); g.box(x + 1, y + e + 0.07, PTOP, 2.02, 0.14, 0.012, [0.95, 0.95, 0.93], MAT.plain, sl, 'b'); g.box(x + 1, y + e + 0.75, PTOP, 2.02, 0.3, 0.014, [0.95, 0.78, 0.16], MAT.plain, sl, 'b'); if (x % 8 === 0) g.box(x + 1, y + 3, 0.3, 0.5, 0.5, PTOP - 0.5, [0.52, 0.51, 0.49], MAT.plain); }
      return { track: g, masts, wires: B.lines.concat(wires), lane: 0, bed: 0 }; }
  });
  const mix3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
})(typeof window !== 'undefined' ? window : globalThis);
