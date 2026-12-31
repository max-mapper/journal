/*! © 2026 Max Yasuda, CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/ (parts by others: LICENSE.txt) */ /* The showroom of the trains, scene "Red bridge in a gorge": a single track on a ledge high above a river, a side valley with a waterfall, and over it a red steel arch bridge.
   All of it is made up, in the style of the mountain lines of central Japan; no real place and no real bridge is copied and no map data is used. Two times: an autumn afternoon, and a day of snow and mist.
   The river lies to the left of a train (the open side), the mountain to its right. The bridge is in the middle of the strip, where the track is straight. */
(function (root) {
  'use strict';
  const S = root.TrainShow, { Geo, MAT, Track, Cam, BED, rng, fbm, smooth, mix, clamp, tint } = S;
  const L = 1600, ZT = 58, TOP = ZT - BED.deep, XB = 800, HALF = 90, GW = 94, SPR = 54, PAN = 9, FLOOR = 7, FORM = 3.7, RW = 105, FAR = 900, MID = 6400;
  const RD = 2.5 /* the two arch ribs: metres from the middle */, GB = TOP - 2.5 /* under side of the deck girders */, ZC = GB - 0.85 /* middle line of a rib at the crown */;
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, mix3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  const LOOK = {
    autumn: { sun: { dir: norm([-0.52, 0.6, 0.52]), col: [0.74, 0.63, 0.5], disc: [1, 0.98, 0.9], size: 0.013, shadow: 0.66 }, sky: [0.5, 0.56, 0.68], gnd: [0.42, 0.4, 0.36], zenith: [0.14, 0.36, 0.8], mid: [0.5, 0.72, 0.94], fogA: [0.8, 0.86, 0.93, 0.0006], fogB: [1, 0.94, 0.8, 0.026], fogC: [0, 0.8, 5],
      cloud: [0.4, 0.18, 0.22, 0.001], cloudCol: [1, 1, 1], cloudDark: [0.72, 0.76, 0.86], water: [1.5, 1.3, 0.5, 0.7], deep: [0.04, 0.27, 0.24], wind: [0.3, 0.9, 0.1], train: [1, 0.3, 0.1, 0.62], wire: [0.12, 0.12, 0.13], edge: 0.2, season: [0, 1, 1, 0],
      air: { box: 46, fall: 0.8, size: 0.045, drift: [0.7, 0.3, 0.5, 1], col: [0.8, 0.2, 0.08, 0.95], col2: [0.9, 0.65, 0.12, 0.95], round: 0 } },
    snow: { sun: { dir: norm([-0.4, 0.5, 0.75]), col: [0.3, 0.3, 0.32], disc: [0.9, 0.9, 0.92], size: 0.0005, shadow: 0.25 }, sky: [0.76, 0.78, 0.82], gnd: [0.62, 0.64, 0.68], zenith: [0.64, 0.67, 0.72], mid: [0.78, 0.8, 0.84], fogA: [0.84, 0.86, 0.89, 0.0017], fogB: [0.88, 0.89, 0.9, 0.006], fogC: [0, 0.95, 3],
      cloud: [1, 0.5, 0.2, 0.0006], cloudCol: [0.86, 0.87, 0.9], cloudDark: [0.72, 0.74, 0.79], water: [1.5, 1.2, 0.5, 0.7], deep: [0.07, 0.15, 0.17], wind: [0.3, 0.9, 0.06], train: [1, 0.3, 0.1, 0.62], wire: [0.2, 0.2, 0.22], edge: 0.16, season: [0, 0, 0, 1], snow: 1,
      air: { box: 60, fall: 1.5, size: 0.034, drift: [0.7, 0.35, 0.3, 1], col: [1, 1, 1, 0.9], col2: [0.92, 0.94, 1, 0.8], round: 1 } }
  };
  /* ---------- the land. x: along the strip; d: metres to the left of the track ---------- */
  const bank = (x) => 125 + 22 * fbm(x / 200, 1.7, 2, 8); // where the river begins
  function base(x, d) { if (Math.abs(d) <= FORM) return TOP;
    if (d > 0) { const b = bank(x); if (d < b) { const s = (d - FORM) / (b - FORM); return 0.4 + (TOP - 0.4) * Math.pow(1 - s, 1.3) + 28 * (fbm(x / 50, d / 40, 3, 32) - 0.5) * s * (1 - s); } /* down to the river: steep under the track, a gravel bar at the water */
      if (d < b + RW) { const t = (d - b) / RW; return 0.4 - 3 * smooth(0, 0.1, t) * (1 - smooth(0.9, 1, t)); } const e = d - b - RW; return 0.4 + 0.1 * e + 300 * smooth(0, 640, e) * (0.5 + 0.9 * fbm(x / 200, d / 260, 3, 8)); }
    const a = -d - FORM; if (a < 7) return TOP + a * 1.25; const m = a - 7; return TOP + 8.75 + 0.5 * m + 230 * smooth(0, 540, m) * (0.5 + 0.9 * fbm(x / 200, d / 240, 3, 8)) + 9 * (fbm(x / 50, d / 45, 2, 32) - 0.5) * smooth(0, 60, m); }
  const wide = (d) => (d >= 0 ? GW + 0.4 * d : GW * (1 - 0.3 * smooth(0, 420, -d))); // the side valley: half as wide as this
  const FALLS = [[38, 44], [120, 130], [250, 264]]; // where the stream falls: metres up the side valley
  const bottom = (x, d) => (d >= 0 ? mix(FLOOR, 0.3, clamp(d / bank(x), 0, 1)) : FLOOR + 0.4 * -d + 13 * smooth(38, 44, -d) + 10 * smooth(120, 130, -d) + 14 * smooth(250, 264, -d));
  const wig = (d) => 8 * Math.sin(d / 31) * smooth(12, 50, Math.abs(d)); // the stream winds (not under the bridge)
  function h(x, y, d) { const b = base(x, d), u = Math.abs(x - XB - wig(d)), w = wide(d); if (u >= w) return b; const f = bottom(x, d), t = u / w; return Math.min(b, f + (b - f) * Math.pow(t, 1.6) + 9 * (fbm(x / 22, d / 26, 2, 0) - 0.42) * smooth(0.05, 0.3, t) * (1 - smooth(0.75, 1, t)) * (Math.abs(d) < 9 ? 0 : 1)); }
  const bend = (d) => 1 - smooth(60, 500, Math.abs(d));
  const RED = [0.74, 0.17, 0.12], CONC = [0.62, 0.61, 0.58];
  // far mountains: a wall along a line of points round the eye (which is near 0, 0)
  function range(g, pts, high, seed, cols, low = -20) { const n = 110, P = []; for (let i = 0; i <= n; i++) { const t = i / n, k = t * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(k)), u = k - j; P.push([mix(pts[j][0], pts[j + 1][0], u), mix(pts[j][1], pts[j + 1][1], u), high * (0.3 + 0.7 * Math.sin(Math.PI * t)) * (0.45 + 0.9 * fbm(t * 6 + seed, seed, 4, 0))]); }
    for (let i = 0; i < n; i++) { const a = P[i], b = P[i + 1], q = [[a[0], a[1], low], [b[0], b[1], low], b, a], nx = b[1] - a[1], ny = -(b[0] - a[0]), to = nx * -a[0] + ny * -a[1]; g.face(to > 0 ? q : [q[1], q[0], q[3], q[2]], [cols[0], cols[0], cols[1], cols[1]], MAT.plain); } }

  /* ---------- the bridge: a deck arch of steel. Two ribs, posts on them every 9 m, two girders, a deck with ballast (so every gauge fits), walkways and railings ---------- */
  function span(g, track, ground, snowy) { const P = (u, d, z) => [XB + u, track.yAt(XB + u) + d, z], zs = ground(XB + SPR, track.yAt(XB + SPR)) + 3.4, rise = ZC - zs, zr = (u) => ZC - rise * (u / SPR) * (u / SPR), dark = tint(RED, 0.8), rail = [0.74, 0.76, 0.75];
    const brace = (u, z0, z1) => { g.bar(P(u, -RD, z1 - 0.2), P(u, RD, z1 - 0.2), 0.4, RED, MAT.plain, 0.45); if (z1 - z0 > 7) { const n = Math.max(1, Math.round((z1 - z0) / 9)); for (let i = 0; i < n; i++) { const a = mix(z0, z1 - 0.4, i / n), b = mix(z0, z1 - 0.4, (i + 1) / n); g.bar(P(u, -RD, a), P(u, RD, b), 0.2, dark); g.bar(P(u, RD, a), P(u, -RD, b), 0.2, dark); if (i) g.bar(P(u, -RD, a), P(u, RD, a), 0.26, RED); } } };
    // the ribs, in pieces of 4.5 m, and what ties them together
    for (let u = -SPR; u < SPR - 0.01; u += PAN / 2) { const v = u + PAN / 2; for (const d of [-RD, RD]) g.bar(P(u, d, zr(u)), P(v, d, zr(v)), 0.9, RED, MAT.plain, 1.3); }
    for (let u = -SPR; u <= SPR + 0.01; u += PAN) { if (Math.abs(u) < SPR - 0.01) g.bar(P(u, -RD, zr(u)), P(u, RD, zr(u)), 0.36, dark); if (u < SPR - 0.01) { const k = Math.round(u / PAN) % 2 ? 1 : -1; g.bar(P(u, -RD * k, zr(u)), P(u + PAN, RD * k, zr(u + PAN)), 0.24, dark); } }
    // posts: on the ribs, then on the ground up the sides of the valley
    for (let u = -HALF + PAN; u <= HALF - PAN + 0.01; u += PAN) { const on = Math.abs(u) <= SPR + 0.01, lo = on ? zr(u) + 0.55 : ground(XB + u, track.yAt(XB + u)) - 1; if (GB - lo < 0.9) continue; for (const d of [-RD, RD]) g.bar(P(u, d, lo), P(u, d, GB), on ? 0.45 : 0.6, RED); brace(u, lo, GB); if (!on) g.box(XB + u, track.yAt(XB + u), lo - 0.6, 2, 2 * RD + 2.2, 1.6, CONC, MAT.plain, 0, 'b', snowy ? [0.92, 0.94, 0.96] : null); }
    // where the arch stands, and where the deck ends
    for (const sd of [-1, 1]) { g.box(XB + sd * (SPR + 1.3), track.yAt(XB + sd * SPR), zs - 7, 5.2, 2 * RD + 3, 7.9, CONC, MAT.plain, 0, 'b', snowy ? [0.92, 0.94, 0.96] : null); g.box(XB + sd * (HALF + 2.6), track.yAt(XB + sd * (HALF + 2.6)), TOP - 12, 5.2, 8.6, 11.98, CONC, MAT.plain); }
    // girders, deck, kerbs, railings
    for (let u = -HALF; u < HALF - 0.01; u += PAN) { const v = u + PAN, sl = Math.atan2(track.yAt(XB + v) - track.yAt(XB + u), PAN), m = (u + v) / 2; for (const d of [-1.9, 1.9]) g.bar(P(u, d, GB + 1), P(v, d, GB + 1), 0.5, RED, MAT.plain, 2); g.bar(P(u, -1.9, GB + 0.6), P(u, 1.9, GB + 0.6), 0.25, dark);
      g.box(XB + m, track.yAt(XB + m), TOP - 0.5, PAN + 0.04, 7.2, 0.5, CONC, MAT.plain, sl, '', snowy ? [0.92, 0.94, 0.96] : [0.56, 0.55, 0.52]);
      for (const d of [-3.5, 3.5]) { g.bar(P(u, d, TOP + 0.12), P(v, d, TOP + 0.12), 0.2, CONC, MAT.plain, 0.24); for (const z of [0.6, 1.1]) g.bar(P(u, d, TOP + z), P(v, d, TOP + z), 0.06, rail); for (let k = 0; k < 3; k++) g.bar(P(u + k * 3, d, TOP), P(u + k * 3, d, TOP + 1.1), 0.07, rail); } } }

  S.scene('bridge', {
    variants: [{ id: 'autumn', en: 'Autumn afternoon', ja: '秋の午後' }, { id: 'snow', en: 'Snow and mist', ja: '雪と霧' }],
    pick: (m) => (m.snow ? 'snow' : 'autumn'), // a train of the snow country comes in the snow first
    speed: (m) => [30, 24, 19, 11][m.kind] || 19,
    build({ variant, small }) { const Lk = LOOK[variant] || LOOK.autumn, snowy = !!Lk.snow, r = rng(4127), track = new Track(L, (x) => 50 * Math.sin((x / L) * 6.2831853) + 12 * Math.sin((x / L) * 12.5663706), () => ZT);
      const dOf = (x, y) => { const ty = track.yAt(x); let d = y - ty; for (let i = 0; i < 3; i++) d = y - ty * bend(d); return d; }, ground = (x, y) => { x -= Math.floor(x / L) * L; return Math.max(0, h(x, y, dOf(x, y))); };
      const gh = (x, d) => h(x, 0, d), steep = (x, d) => { const e = 3; return Math.hypot((gh(x + e, d) - gh(x - e, d)) / (2 * e), (gh(x, d + e) - gh(x, d - e)) / (2 * e)); };
      // colours of the leaves, from maple red to the last green. In snow: twigs white with rime
      const AUT = [[0.5, 0.12, 0.08], [0.62, 0.17, 0.09], [0.7, 0.28, 0.1], [0.74, 0.4, 0.12], [0.76, 0.53, 0.15], [0.74, 0.62, 0.19], [0.58, 0.5, 0.19], [0.42, 0.31, 0.16], [0.38, 0.42, 0.17], [0.3, 0.38, 0.16]], CEDAR = snowy ? [0.12, 0.2, 0.17] : [0.1, 0.24, 0.16], BARE = [[0.7, 0.7, 0.74], [0.62, 0.62, 0.66], [0.76, 0.76, 0.8], [0.56, 0.54, 0.56]], WHITE = [0.92, 0.94, 0.96];
      const stand = (x, d) => fbm(x / 100 + 3.1, d / 80, 2, 16), leafAt = (x, d, even) => { if (snowy) return BARE[Math.floor(r() * 4)]; const q = (fbm(x / 70 + 7.7, d / 60, 2, 0) - 0.5) * 2.1 + 0.46 + (even ? 0 : (r() - 0.5) * 0.5); return AUT[Math.floor(clamp(q, 0, 0.999) * AUT.length)]; };
      const EX = 52, eb = bank(XB + EX) + RW, seat = (x, d) => Math.hypot(x - XB - EX, (d - eb) * 0.7) < 46; // where the first view looks from, on the far bank: nothing stands in its way
      const stream = (x, d) => Math.abs(x - XB - wig(d)), open = (x, d) => seat(x, d) || (stream(x, d) < (d > 14 ? 0.34 * wide(d) : 16) && d < bank(x)); // the bed of the stream and its gravel fan at the river: no trees
      const paint = (x, y, z, slope, d) => { const b = bank(x), u = stream(x, d), inG = u < wide(d) && z < base(x, d) - 0.3;
        if (inG && u < 4.5 + 0.03 * Math.max(d, 0) && d < b) return [snowy ? [0.56, 0.6, 0.64] : [0.4, 0.4, 0.39], MAT.rock, 0]; // the wet stones of the stream (its water: brook)
        if (Math.abs(d) <= FORM + 0.01 && !inG) return snowy ? [WHITE, MAT.snow, 0] : [[0.5, 0.48, 0.45], MAT.grass, 0];
        if (d >= b && d <= b + RW) return [[0.2, 0.25, 0.22], MAT.plain, 0];
        if (d > 0 && (z < 1.7 || (open(x, d) && d > 14 && z < 5))) return snowy ? [WHITE, MAT.snow, 0] : [mix3([0.5, 0.5, 0.48], [0.66, 0.64, 0.6], fbm(x / 9, d / 7, 2, 0)), MAT.rock, 0]; // gravel at the river
        if (open(x, d) && slope >= 0.53) return snowy ? [WHITE, MAT.snow, 0] : [mix3([0.5, 0.45, 0.26], [0.38, 0.38, 0.2], fbm(x / 17, d / 13, 2, 0)), MAT.grass, 0.3]; // dry grass beside the stream
        if (slope < 0.53) return [snowy ? [0.4, 0.4, 0.42] : mix3([0.36, 0.33, 0.3], [0.5, 0.44, 0.37], fbm(x / 14, z / 9, 2, 0)), MAT.rock, 0]; // rock
        const far = smooth(150, 330, Math.abs(d) - (d > 0 ? b + RW - 60 : 0)), k = 0.7 + 0.5 * fbm(x / 23, d / 19, 2, 0);
        if (snowy) return far > 0.5 ? [mix3(WHITE, stand(x, d) > 0.56 ? [0.3, 0.37, 0.35] : [0.62, 0.62, 0.65], 0.2 + 0.5 * r()), MAT.snow, 0] : [WHITE, MAT.snow, 0];
        return far > 0.5 ? [tint(stand(x, d) > 0.6 ? [0.1, 0.2, 0.14] : leafAt(x, d, true), 0.62 * k), MAT.grass, 0] : [tint(mix3([0.24, 0.17, 0.09], [0.3, 0.15, 0.08], fbm(x / 30, d / 26, 2, 0)), k), MAT.grass, 0]; /* under the trees: the wood itself, darker (what is seen between the crowns is more leaves) */ };
      const inner = [-FORM, FORM, 9]; { let d = -FORM - 7, w0 = 4; while (d > -275) { inner.push(d); d -= w0; w0 *= 1.2; } d = 16; w0 = 4; while (d < 275) { inner.push(d); d += w0; w0 *= 1.2; } for (const [a, b] of FALLS) for (const q of [a - 3, a - 1, a + 1.5, (a + b) / 2, b - 1.5, b + 1, b + 3]) inner.push(-q); }
      const ds = S.rows(inner, FAR, 1.2, 50), g = S.land(track, { dx: 8, ds, h, paint, bend });
      // the river
      const wd = []; for (let d = 96; d <= 290; d += 14) wd.push(d); const w = S.land(track, { dx: 16, ds: wd, h: () => 0, paint: () => [[0, 0, 0], MAT.water, 0], uvf: () => [99, 0], bend });
      const p = new Geo(16384), at = (x, d) => { const y = track.yAt(x) * bend(d) + d; return [x, y, gh(x, d)]; };
      span(p, track, ground, snowy);
      // the water of the stream: a band laid on its bed, from high in the side valley down to the river; white where it falls
      { const pool = snowy ? [0.24, 0.33, 0.37] : [0.36, 0.58, 0.6], white = snowy ? [0.86, 0.92, 0.96] : [0.9, 0.95, 0.97], st = (d) => { const x = XB + wig(d); return [x, track.yAt(x) * bend(d) + d, bottom(x, d) + 0.22, Math.abs(bottom(x, d + 0.7) - bottom(x, d - 0.7)) / 1.4]; }; let a = st(-300);
        for (let d = -298.5; d < bank(XB) + 3; d += 1.5) { const b = st(d), hw = 1.2 + 0.014 * Math.max(d, 0) + 0.5 * Math.sin(d / 9), fast = Math.max(a[3], b[3]); for (let j = 0; j < 3; j++) { const u0 = (j / 3) * 2 - 1, u1 = ((j + 1) / 3) * 2 - 1, c = fast > 0.6 ? tint(white, 0.86 + 0.14 * r()) : mix3(pool, white, clamp(fast * 1.4 - 0.3, 0, 1) * 0.5 + 0.25 * r() * r()); p.face([[a[0] + u0 * hw, a[1], a[2]], [a[0] + u1 * hw, a[1], a[2]], [b[0] + u1 * hw, b[1], b[2]], [b[0] + u0 * hw, b[1], b[2]]], c, MAT.plain); } a = b; } }
      /* the woods: the trees stand as close as their crowns are wide, so that the mountain is covered. Beside the track every tree with its trunk; higher up and across the river bigger, simpler ones.
         s: metres between two trees; kind 0: beside the track, 1: far */
      const plant = (x, d, s, kind) => { if (open(x, d) || (Math.abs(d) < 7.5 && Math.abs(x - XB) < HALF + 6) || steep(x, d) > 1.55) return; const q = at(x, d), st = stand(x, d), k = 0.8 + 0.4 * r(); if (q[2] < 1.4) return;
        const free = Math.abs(d) - (d > 0 ? 9.5 : 4.8); /* so far the nearest leaf stays from the track: clear of the train, of the masts, and on the open side of the eye that rides beside it */
        if (st > 0.6) { const hh = kind ? s * (1.25 + 0.5 * r()) : Math.min(11 + 9 * r(), free / 0.2); if (hh > 5) S.tree(p, q[0], q[1], q[2] - 0.4, hh, 'tall', r, tint(CEDAR, k), kind || Math.abs(d) > 40 ? 0 : undefined); return; }
        if (kind) { const hh = s * (1.05 + 0.4 * r()); S.lump(p, q[0], q[1], q[2] + hh * 0.22, hh * 0.56, hh * 0.5, tint(leafAt(x, d), k), Math.hypot(x - XB - EX, d - eb) < 130, r() * 50, 0.2); return; }
        const wd = 0.44 + 0.1 * r(), hh = Math.min(7.5 + 7 * r(), free / (wd * 1.9)); if (hh > 4) S.crown(p, q[0], q[1], q[2] - 0.3, hh, r, tint(leafAt(x, d), k), { fine: Math.abs(d) < 16, n: 2, trunk: true, wide: wd }); };
      const rowsOf = (d0, d1, s0, grow, kind) => { for (let d = d0, s = s0; (d1 - d) * (d1 - d0) > 0; d += Math.sign(d1 - d0) * s, s *= grow) { const n = Math.round(L / s); for (let i = 0; i < n; i++) plant((i + r()) * (L / n), d + (r() - 0.5) * s * 0.9, s, kind); } };
      const sp = small ? 1.2 : 1; rowsOf(-(FORM + 5), -72, 8.6 * sp, 1, 0); rowsOf(FORM + 6, 66, 9 * sp, 1, 0); rowsOf(68, 150, 10.5 * sp, 1, 1); rowsOf(-72, -620, 11.5 * sp, 1.032, 1); rowsOf(236, 640, 12 * sp, 1.04, 1);
      // rocks in the river and at the stream, two walkers on the far bank to measure the bridge by
      for (let i = 0; i < (small ? 12 : 22); i++) { const x = r() * L, d = bank(x) + (r() < 0.5 ? 4 + 14 * r() * r() : RW - 4 - 12 * r() * r()), k = 0.8 + 2.2 * r(), q = at(x, d); if (!seat(x, d)) S.lump(p, q[0], q[1], -0.2, 2.2 * k, 1.1 * k, snowy && r() < 0.8 ? WHITE : [0.4, 0.39, 0.38], false, r() * 30, 0, MAT.rock, 0.22); }
      for (let i = 0; i < 18; i++) { const d = 112 - 13 * i + 6 * r(), x = XB + wig(d) + (r() - 0.5) * 12, q = at(x, d); S.lump(p, q[0], q[1], q[2] - 0.3, 1.3 + 1.8 * r(), 0.9 + 0.9 * r(), snowy && r() < 0.6 ? WHITE : [0.42, 0.4, 0.38], false, r() * 30, 0, MAT.rock, 0.22); }
      { const q = at(XB + EX - 9, eb + 2.5); S.person(p, q[0], q[1], q[2], 4.4, [0.8, 0.3, 0.2], r); S.person(p, q[0] + 0.8, q[1] + 0.7, q[2], 4.1, [0.25, 0.35, 0.55], r); }
      // far away: ridges along both sides of the valley (they pass slowly), the mountains that close it, snow peaks behind. Paler and bluer with distance
      const c1 = snowy ? [[0.8, 0.82, 0.85], [0.74, 0.76, 0.8]] : [[0.66, 0.66, 0.71], [0.52, 0.45, 0.46]], c1b = snowy ? [[0.82, 0.84, 0.87], [0.79, 0.81, 0.84]] : [[0.68, 0.7, 0.75], [0.52, 0.5, 0.54]], c2 = snowy ? [[0.84, 0.86, 0.89], [0.82, 0.84, 0.87]] : [[0.74, 0.79, 0.87], [0.55, 0.6, 0.7]], c3 = snowy ? [[0.86, 0.88, 0.9], [0.88, 0.9, 0.92]] : [[0.7, 0.77, 0.88], [0.95, 0.96, 0.98]];
      const haze = (q) => { for (let i = 0; i < q.n; i++) q.c[i * 28 + 19] = MAT.lamp; return q; };
      const mid = new Geo(4096); S.ridge(mid, 0, MID, -1250, 150, 620, 3, c1, { flat: 1, n: 180, rough: 14, loop: 1, foot: -20 }); S.ridge(mid, 0, MID, -2300, 200, 900, 11, c1b, { flat: 1, n: 140, rough: 9, loop: 1, foot: -20 }); S.ridge(mid, 0, MID, 1350, 120, 560, 31, c1, { flat: 1, n: 180, rough: 13, loop: 1, foot: -20 }); S.ridge(mid, 0, MID, 2500, 200, 820, 41, c1b, { flat: 1, n: 140, rough: 8, loop: 1, foot: -20 }); haze(mid);
      const fa = new Geo(2048); range(fa, [[5200, -3200], [5600, -600], [5400, 1100], [5000, 3200]], 1500, 3, c2); range(fa, [[-5000, -3200], [-5500, -700], [-5300, 900], [-5000, 3200]], 1400, 9, c2); range(fa, [[9500, -9000], [11000, -2000], [10500, 4000], [9000, 9000]], 2900, 5, c3); range(fa, [[-9000, -9000], [-10800, -1500], [-10200, 3000], [-9000, 9000]], 2700, 14, c3); range(fa, [[-9000, -8000], [-2000, -8600], [4000, -8200], [9500, -8000]], 2500, 21, c3); haze(fa);
      const y0 = track.yAt(XB), shots = [
        { len: 15, until: (e, q, t) => t > 6 && e.tail[0] > q.x + 110, move: Cam.poster({ lead: 3.2, snap: [XB], eye: [EX, at(XB + EX, eb + 3.5)[1], 1.65], at: [-4, y0, 31], fov: 0.56, drift: [-6, 0, 0.3], len: 13 }) },
        { len: 11, move: Cam.ride({ at: 0.15, lead: 26, off: 30, up: 5, aim: -4, look: 1.5, fov: 0.66, drift: [-12, 5, 3], len: 11 }) },
        { len: 15, until: (e, q, t) => t > 6 && e.head[0] > q.x + 170, move: Cam.poster({ lead: 3.4, snap: [XB], abs: 1, eye: [250, track.yAt(XB + 250) + 92, ZT + 32], at: [20, y0 - 2, ZT - 7], fov: 0.3, drift: [0, 2, 1.5], len: 13 }) },
        { len: 15, until: (e, q, t) => t > 6 && e.tail[0] > q.x + 130, move: Cam.poster({ lead: 3.4, snap: [XB], abs: 1, eye: [-80, y0 + 215, 118], at: [6, y0 - 30, 46], fov: 0.72, drift: [26, -12, -5], len: 13 }) },
        { len: 14, until: (e, q, t) => t > 6 && e.tail[0] > q.x + 70, move: Cam.poster({ lead: 3, snap: [XB], eye: [wig(-62) + 3, at(XB + wig(-62) + 3, -62)[1], 3], at: [-2, y0, ZT - 7], fov: 0.95, drift: [-2, 0, 0.5], len: 12 }) },
        { len: 11, move: Cam.ride({ at: 1, lead: -24, off: 6.5, up: 3, aim: 44, look: 2.3, fov: 0.62, drift: [-6, 1, 1.6], len: 11 }) }
      ];
      return { track, lane: 0, ground, look: Lk, shots, mirror: 0, reach: 1700, side: 1, dir: 1, stop: () => XB - HALF - 14 /* before the bridge */, land: g, props: p, far: fa, mid, midL: MID, water: w, air: { n: snowy ? 9000 : 420 } }; },
    rig({ B, meta, variant }) { const g = new Geo(16384), masts = new Geo(2048), tr = B.track; let wires = [];
      if (meta.way) S.beam(g, tr, 0, meta.way, B.ground, { side: -1 }); else { S.bed(g, tr, 0, meta.gh, variant === 'snow' ? { col: [0.78, 0.8, 0.84] } : {}); S.rails(g, tr, 0, meta.gh); if (meta.electric) wires = S.catenary(masts, tr, [0], meta.wire, { span: 50, side: -1, out: 2.75 }); }
      return { track: g, masts, wires, lane: 0, bed: 0 }; }
  });
})(typeof window !== 'undefined' ? window : globalThis);
