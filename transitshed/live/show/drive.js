/* The showroom of the trains, part 5: the viewer drives the train. Loaded at the first press of "Drive", together with live/drive.js (src/trains-drive.js), the driving of the map.
   The lever, the numbers beside it, the train as a mass, the target speed, the arrow of the brake, the rules of a stop and all assumed values are those of that file; nothing of them is written again here.
   What the map has and the showroom has not is a timetable and an engine that knows a line. So this file makes a small line up, in the form of the engine (line() below), and take() of live/drive.js drives on it:
   - One stop in each strip of the scene, always at the same place (stop(meta) of the scene file: the platform by the sea, before the red bridge, beside the tea garden). The strip repeats, so the line has no end.
     A fast train leaves strips out: a leg is long enough to reach the speed of the scene, hold it for a while and brake.
   - The times are those of a careful driver at the speed the train has in this scene, and some seconds more (span() of live/drive.js). Made up, and the screen says so.
   - The train is taken over where it is, at the speed it has. A train that stands (Stop, or "reduce motion") begins with a stand of a few seconds.
   - At the end nobody takes the train back to a timetable: it runs on as before.
   The stop mark looks like the one of the map (MARK in stations.js): a yellow plate between the rails that begins at the mark, and a board on a post at the right with the number of cars of this train. */
(function (root) {
  'use strict';
  const S = root.TrainShow, doc = root.document;
  const SET = {
    acc: [0.7, 0.9], // m/s2 of a Shinkansen and of all others: the values the engine of the map moves its trains with (chain.a)
    top: 1.15, // the highest speed over the speed of the scene: something is left to make up time with
    hold: 15, // seconds at least at the speed of the scene on a leg
    ahead: 12, // seconds from the take-over to the place where braking begins, at least
    dwell: 15, wait: 8, spare: 5, // seconds: a stop, the stand before the first start, what the times have over a careful driver
    n: 400, // stops: more than anybody drives
  };
  // the stop mark, metres (as MARK in stations.js). side: the post from the middle of the track; nearer than on the map, inside the masts of the wire
  const MARK = { plate: [1.15, 0.55], lift: 0.25, tilt: 0.3, side: 2.4, up: 1.95, half: 0.45 }, YELLOW = [0.98, 0.8, 0.1], GREY = [0.5, 0.51, 0.53], BLACK = [0.07, 0.07, 0.07];
  // the engine's law of motion between two stops (pace and glide in train-live.js; the test compares them)
  const LAW = {
    pace(D, T, a, v) { if (!(T > 0) || !(D > 0)) return a; const m = 1.15 * v, q = a * a * T * T - 4 * a * D; if ((q <= 0 ? (2 * D) / T : (a * T - Math.sqrt(q)) / 2) <= m) return a; const b = m * T - D; return Math.max(a, b > 0 ? Math.min(1.6, (m * m) / b) : 1.6); },
    glide(D, T, t, a) { if (t <= 0 || T <= 0) return t <= 0 ? 0 : D; if (t >= T) return D; const q = a * a * T * T - 4 * a * D; let v, ta; if (q <= 0) { ta = T / 2; v = (2 * D) / T; a = v / ta; } else { v = (a * T - Math.sqrt(q)) / 2; ta = v / a; } return t < ta ? (a * t * t) / 2 : t > T - ta ? D - (a * (T - t) * (T - t)) / 2 : v * (t - ta / 2); },
  };
  const MORE = { en: 'The stops and their times are made up.', ja: '停車駅と時刻は架空です。' };

  /* The line from here on. A: live/drive.js; Ls: length of a strip along the track; at: the stop in a strip (metres along the track); s, v: where the head of the train is and how fast it runs (v 0: it stands);
     cruise: its speed in this scene; fast: a Shinkansen.
     -> { M: metres from the first halt to each, tm: [arrives, leaves] of each in seconds, m, now: where and when the train begins on it, first: the strip of the first stop, every: strips from stop to stop, a, top } */
  function line(A, { Ls, at, s, v, cruise, fast, cars }) { const a = SET.acc[fast ? 0 : 1], top = cruise * SET.top, b = A.DRIVE.plan.auto.b * (fast ? A.DRIVE.plan.fast : 1), model = { ...A.modelOf(a, top, cars), auto: true } /* TASC does the stop */, run = v > 0.3, u = run ? v : cruise;
    const first = Math.ceil((s + (u * u) / (2 * b) + u * SET.ahead - at) / Ls), every = Math.max(1, Math.ceil(((cruise * cruise) / (2 * a) + (cruise * cruise) / (2 * b) + cruise * SET.hold) / Ls)), D1 = first * Ls + at - s, D = every * Ls;
    const m = run ? (v * v) / (2 * a) + v * 5 : 0, now = run ? v / a + 5 : 0, need = (L, v0) => Math.ceil(A.span(model, L, v0, cruise) + SET.spare), M = [0, m + D1], tm = [0, run ? 0 : SET.wait]; let t = (run ? now : SET.wait) + need(D1, run ? v : 0); const leg = need(D, 0);
    for (let i = 1; i < SET.n; i++) { tm.push(t, t + SET.dwell); t += SET.dwell + leg; if (i > 1) M.push(M[i - 1] + D); } return { M, tm, m, now, run, first, every, a, top }; }
  // the same line as the engine of the map would hold it, with one train on it; clock(): seconds
  function engine(Q, clock, cars) { const n = Q.M.length, t = { id: 1, off: 0, t0: 0, t1: Q.tm[2 * n - 1], line: 1, p: { u: 1, tm: Q.tm, code: Q.M.map((m, i) => i), est: Q.M.map(() => 0), R: { ids: 0, ds: 0, x0: 0, sure: true } } }, place = Q.M.map((m) => [0, m]);
    const D = { trains: new Map([[1, t]]), chain: { 1: { a: Q.a, v: Q.top } }, net: { lnAt: new Map([[1, 0]]), lines: { kind: [2] }, station: (k, ja) => (ja ? '停車駅 ' : 'Stop ') + k }, stationAt: (a, b, k) => k, path: () => ({ place }), halts() {}, runs: () => true, where: () => ({ stand: !Q.run, i: 0 }), step: () => null };
    return { D, S: { speed: 1 }, time: () => ({ sec: clock() }), train: () => ({ id: 1, cars }) }; }

  /* the number on the board as flat pieces: it is drawn on a small canvas, and each row of dark points becomes a strip. -> [[x0, x1, y0, y1]], 0..1 from the lower left; [] without a canvas */
  function digits(n, px = 40) { try { const cv = doc.createElement('canvas'); cv.width = cv.height = px; const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#000'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 ' + px * (n > 9 ? 0.6 : 0.68) + 'px "Helvetica Neue", Arial, system-ui, sans-serif'; c.fillText(String(n), px / 2, px * 0.54); const d = c.getImageData(0, 0, px, px).data, out = [];
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { if (d[(y * px + x) * 4 + 3] < 128) continue; let e = x; while (e < px && d[(y * px + e) * 4 + 3] >= 128) e++; out.push([x / px, e / px, 1 - (y + 1) / px, 1 - y / px]); x = e; } return out; } catch (e) { return []; } }
  /* the mark in the first strip. track, lane; s: metres along the track; n: cars; way: 0 rails, else a beam or a guideway (no plate between the rails there); ground(x, y) */
  function mark(track, lane, s, n, way, ground) { const g = new S.Geo(1024), [x, y, z] = track.at(s, lane), [fx, fy] = track.dirAt(x), side = lane > 0 ? lane : MARK.side /* two tracks: in the middle between them */, P = (a, b, h) => [x + fy * a + fx * b, y - fx * a + fy * b, z + h]; // a: to the right, b: on along the track, h: up
    const [w, l] = MARK.plate, h0 = MARK.lift, h1 = h0 + MARK.tilt; if (!way) { g.face([P(-w, 0, h0), P(w, 0, h0), P(w, l, h1), P(-w, l, h1)], YELLOW); g.face([P(-w, l, h1), P(w, l, h1), P(w, l, h1 - 0.5), P(-w, l, h1 - 0.5)], GREY); }
    const p = P(side, 0.06, 0), foot = Math.min(z, ground(p[0], p[1])) - 0.3, q = MARK.half, up = MARK.up, r = 0.045 * 2 * q, F = (u0, u1, v0, v1, b, col) => g.face([P(side - q + u0 * 2 * q, b, up + v0 * 2 * q), P(side - q + u1 * 2 * q, b, up + v0 * 2 * q), P(side - q + u1 * 2 * q, b, up + v1 * 2 * q), P(side - q + u0 * 2 * q, b, up + v1 * 2 * q)], col);
    g.box(p[0], p[1], foot, 0.1, 0.1, z + up - foot, GREY); F(0, 1, 0, 1, 0, BLACK); const e = r / (2 * q); F(e, 1 - e, e, 1 - e, -0.012, YELLOW); for (const [a, b, c, d] of digits(n)) F(a, b, c, d, -0.024, BLACK);
    g.face([P(side + q, 0.03, up), P(side - q, 0.03, up), P(side - q, 0.03, up + 2 * q), P(side + q, 0.03, up + 2 * q)], GREY); return g; }

  /* The views of a driver. cab: from the front of the train along the track (it stands a little before the nose, so nothing of the train is in the picture).
     over: from behind and above the head, on the right, where the board stands. It is a view that turns round the train: the viewer can take it at any time */
  const VIEW = { eye: 2.7, out: 0.6, far: 60, aim: 1.3, fov: 0.75, over: { a: -172, up: 15, dist: 28, h: 2.2 } };
  const over = (dir) => ({ part: 0, m: 0, yaw: (dir > 0 ? 0 : Math.PI) + (dir * VIEW.over.a * Math.PI) / 180, pitch: (VIEW.over.up * Math.PI) / 180, dist: VIEW.over.dist, h: VIEW.over.h });

  class Drive {
    constructor(a) { const A = root.TrainDrive, W = a.W, t = a.train; this.a = a; this.was = a.view; this.ran = a.run; const v = a.run ? a.v : 0, at = W.track.sAt(W.B.stop ? W.B.stop(a.meta) : W.track.L / 2), Q = (this.Q = line(A, { Ls: W.track.Ls, at, s: a.s, v, cruise: a.speed(), fast: a.meta.kind === 0, cars: t.cars.length })); this.s0 = a.s - Q.m; this.sec = Q.now; this.due = null; this.cars = t.cars.length;
      this.part = mark(W.track, W.lane, at, this.cars, a.meta.way, W.ground).up(a.gl); const E = engine(Q, () => this.sec, this.cars), ui = a.ui;
      this.page = A.page({ lang: a.lang }, { own: true, host: ui.el, law: LAW, live: () => E, following: () => 1, clock: () => this.sec * 1000, bar: () => ui.$('.shw-bar'), more: MORE[a.lang], raf: (f) => { this.due = f; return 1; }, caf: () => { this.due = null; }, change: () => { if (!this.page.on()) this.done(); }, inset: (p) => this.inset(p), sound: () => false, cab: () => this.eye() }); }
    start() { const a = this.a, Q = this.Q; if (!this.page.start(1)) { this.part.free(); return false; } a.drv = this; if (this.was !== 'tour') this.twist(-1); const r = (this.run = this.page._run()); if (Q.run) { r.o.m = Q.m; r.s.v = a.v; } this.page._paint(); if (this.was === 'tour') this.over(); a.ui.openPick(false); a.ui.views(); a.ui.$('.dv-lever').focus({ preventScroll: true }); return true; }
    // one picture on: the clock of this line runs only with the pictures
    step(dt) { const a = this.a; this.sec += dt; const f = this.due; this.due = null; if (f) f(); if (a.drv !== this) return; a.s = this.s0 + this.run.o.m; a.v = this.run.s.v; }
    // the strip in which the stop is that the train runs to, or stands at
    strip() { const o = this.run.o, k = Math.max(1, o.phase === 'halt' ? o.at : o.k); return this.Q.first + (k - 1) * this.Q.every; }
    draw(P, k) { const a = this.a, j = this.strip() - k, gl = a.gl; if (Math.abs(j) > 1) return; gl.bindVertexArray(this.part.vao); gl.uniform4f(P.u.off, j * a.W.track.L, 0, 0, 0); gl.drawElements(gl.TRIANGLES, this.part.n, gl.UNSIGNED_INT, 0); }
    // for the driver's cab (cab.js), while the view is the driver's
    eye() { const a = this.a, cv = a.ui.canvas; if (a.view !== 'cab' || !cv.parentNode) return null; const c = this.cab(), d = [0, 1, 2].map((i) => c.at[i] - c.eye[i]); return { host: cv.parentNode, fov: c.fov, side: 0, pitch: Math.atan2(d[2], Math.hypot(d[0], d[1])), day: 1, pad: a.padTo || [0, 0] }; }
    cab() { const a = this.a, W = a.W, d = W.dir, e = W.track.at(a.s + d * VIEW.out, W.lane), p = W.track.at(a.s + d * VIEW.far, W.lane); e[2] += VIEW.eye; p[2] += VIEW.aim; return { eye: e, at: p, fov: VIEW.fov }; }
    /* while somebody drives, the views round the train turn with the track, so that the track ahead stays in the picture in a bend. bend(): the way the track points at the head, as an angle.
       twist(1 or -1): takes the bend into the view that is on, or out of it, so that nothing jumps when driving begins or ends */
    bend() { const W = this.a.W, [x, y] = W.track.dirAt(W.track.xAt(this.a.s)); return Math.atan2(y, x); }
    twist(k) { const a = this.a, b = k * this.bend(); a.orb = { ...a.orb, yaw: a.orb.yaw + b }; if (a.to) for (const q of [a.to.a, a.to.b]) q.yaw += b; }
    // to the view from behind, from wherever the eye is
    over() { const a = this.a, to = over(a.W.dir); if (a.view === 'tour') { a.take(); this.twist(-1); } const from = a.view === 'cab' ? to : a.orb; a.view = 'free'; a.fov = 0.7; a.orb = { ...from }; a.to = null; let dy = to.yaw - from.yaw; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI; if (from !== to && !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)) a.to = { a: { ...from }, b: { ...to, yaw: from.yaw + dy }, t: 0 }; else a.orb = to; a.ui.views(); }
    // px covered at each edge of a small screen -> how far the picture moves (half screens; right and up)
    inset(p) { const a = this.a, cv = a.ui.canvas, w = cv.clientWidth || 1, h = cv.clientHeight || 1; a.padTo = p ? [(p.left - p.right) / w, (p.bottom - p.top) / h] : [0, 0]; }
    end() { this.page.stop(); }
    // it is over: by the button, by Escape, or because another train or scene comes
    done() { const a = this.a; if (a.drv !== this) return; this.twist(1); a.drv = null; this.part.free(); a.run = this.ran || a.v > 0.3; a.soft = true; const ui = a.ui; if (a.dead) return; if (this.was === 'tour' || a.view === 'cab') { a.view = 'tour'; a.to = null; a.shot(Math.max(0, a.tour.i)); a.veil = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1; } ui.views(); ui.play(); ui.$('.shw-drive').focus({ preventScroll: true }); }
    state() { const s = this.page.state(); return s ? { ...s, mark: this.strip(), sec: this.sec } : null; }
  }
  S.drive = (a) => { const d = new Drive(a); if (!d.start()) a.ui.say('noDrive'); };
  S._drive = { SET, MARK, LAW, MORE, VIEW, line, engine, mark, digits, over, Drive };
})(typeof window !== 'undefined' ? window : globalThis);
