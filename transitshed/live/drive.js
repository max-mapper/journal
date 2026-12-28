/* The viewer drives the followed train. src/trains-drive.js -> live/drive.js, loaded when "Drive" is tapped (3D view of the map).

   One control for all trains: a left-hand one-handle master controller. Pull (towards the bottom of the screen) = power P1..P5,
   N = coasting, push (towards the top) = brake B1..B8, then EB. No cab is drawn: speed, target speed, distance to the stop mark,
   time against the timetable and the next station stand beside the lever, so every view of the camera can be used.
   No TASC and no ATO: the train stops where the driver stops it. The brake guide on the lever (a small arrow) only shows the notch
   that would just stop the train at the mark; who brakes harder first and then follows the arrow down, notch by notch, stops softly
   (stair-step braking). The notch at the moment the train comes to a stand is what the passengers feel: it is shown after each stop.

   How one train leaves the timetable (the engine, train-live.js, is not changed):
   - The engine places every train by time: D.where(t, sec) for the cars, D.step(t, sec) for the dot. While a train is driven,
     these two are answered for this one train with the time at which the timetable has the train at the place where the driver
     has it. So the train stays on its own track, in its own lane, with its own cars. All other trains are passed through untouched.
   - t.t0 and t.t1 of this train are moved by its delay, so that all else the engine says about it (halt(), train(), is it running)
     is true for the driven train: a stop made by the driver is a stop for the melodies and for the card.
   - Leaving: the train goes back to its timetable without a jump. Its own time runs up to 60 % faster or 50 % slower than the
     clock until both agree; the first seconds are blended from the speed it had.
   - Driving begins at 1x. The speed of the clock can be changed on the way: the train, its timetable and all others run so much faster. A jump in time ends it at once.

   ASSUMED (not data of the trains; the data hold no figures of power, brakes or speed limits): everything in DRIVE below.
   Gradients, curves, signals and speed limits of the track are not modelled. The speed limit used for the target speed is the
   top speed the engine assumes for the line (chain.v); it is never shown as a limit. The times between two stations are the map's:
   the timetables give minutes, so some legs are tighter than any train can run; there the screen says that it cannot be on time.
   Real: the track and the place of every stop (the engine's), the timetable, the names.

   The stop mark in 3D: `TrainDrive.now.mark(id)` tells chase.js at which stop the driven train has to stand; chase.js works out where the
   front of the train is then, and stations.js draws a sign there (a plate between the rails, and a board on a post at the right of the track
   with the number of cars, if that number is known). The place is real for the train as it is drawn; the look of the sign is ASSUMED. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DRIVE = {
    P: 5, B: 8, EB: -9, // notches n: 5..1 power, 0 N, -1..-8 brake, -9 emergency brake
    /* ASSUMED, and the same for the driver as for the map's own trains: the engine moves every train of a line with one acceleration (chain.a, 0.9 m/s2 for most
       lines, 0.7 for the Shinkansen) up to one top speed (chain.v), and brakes it at the same rate. P5 gives `power` times that acceleration up to that speed (above
       it the pull falls as 1/v), so that the timetable as the map runs it can be driven. A real train pulls less at speed: its figures are not in the data */
    power: 1.1,
    brake: 1.25, // ASSUMED: m/s2 at B8 (4.5 km/h/s), the notches below in equal steps
    eb: 1.4, // ASSUMED: emergency brake (5 km/h/s)
    lag: [0.6, 0.4], // ASSUMED: seconds a notch takes to build up, and to let go
    res: [0.015, 0.00012, 0.000018], // ASSUMED: running resistance, m/s2 = a + b v + c v2 (v in m/s)
    plan: { b: 0.8, p: 0.95, lag: 1, tail: 6, slack: 3 }, // the target speed reckons with this braking (about B5), this share of P5, a second until the brake holds, `tail` seconds that a careful driver loses on the last metres, and calls up to `slack` seconds early on time
    zone: [20, 10], // a stand within so many metres before / after the mark is the stop at the station
    dwell: 15, // ASSUMED: seconds a late train stands at least (or the dwell of the timetable, if shorter)
    feel: [0.35, 0.7], // m/s2 at the moment of the stand: up to the first soft, up to the second firm, above a jolt
    kinds: [0, 1, 2, 3, 4, 5], // not the cable cars: they have no driver on board
    least: 4, // m/s: the target speed never asks for less on the open line
    px: 16, // of the lever for one notch
    narrow: 700, // px: on a screen up to this width the camera aims beside the lever and the numbers (the same width as in the styles below)
  };
  const name = (n) => (n > 0 ? 'P' + n : n === 0 ? 'N' : n <= DRIVE.EB ? 'EB' : 'B' + -n);
  // a: the acceleration and v: the top speed the engine assumes for the line (m/s2, m/s)
  const modelOf = (a, v) => { const top = v > 0 ? v : 25; return { acc: DRIVE.power * (a > 0 ? a : 0.9), knee: top, limit: top }; };

  /* ---------------- the train as a mass: notch -> force -> speed ---------------- */
  // what a notch asks for at a speed, m/s2 (+ power, - brake)
  const effort = (M, n, v) => (n > 0 ? M.acc * (n / DRIVE.P) * Math.min(1, M.knee / Math.max(v, 0.1)) : n < 0 ? -(n <= DRIVE.EB ? DRIVE.eb : (DRIVE.brake * -n) / DRIVE.B) : 0);
  const resist = (v) => (v > 0 ? DRIVE.res[0] + DRIVE.res[1] * v + DRIVE.res[2] * v * v : 0);
  /* one step. s: { v m/s, n notch, f what acts now m/s2 }. Returns the metres run. When the train comes to a stand, s.jolt is the
     braking it had at that moment (m/s2) and s.stood is true for this step */
  function tick(s, dt, M) { s.stood = false; const want = effort(M, s.n, s.v), build = Math.abs(want) > Math.abs(s.f) || want * s.f < 0; s.f += (want - s.f) * (1 - Math.exp(-dt / DRIVE.lag[build ? 0 : 1])); if (Math.abs(want - s.f) < 0.002) s.f = want;
    const a = s.f - resist(s.v); if (s.v <= 0 && a <= 0) { s.v = 0; s.a = 0; return 0; } const v1 = s.v + a * dt; if (v1 <= 0) { const m = (s.v * s.v) / (2 * -a); s.v = 0; s.a = 0; s.jolt = -a; s.stood = true; return m; } const m = ((s.v + v1) / 2) * dt; s.v = v1; s.a = a; return m; }
  const feel = (j) => (j <= DRIVE.feel[0] ? 0 : j <= DRIVE.feel[1] ? 1 : 2);

  /* ---------------- the target speed ---------------- */
  // the speed from which the planned braking still stops the train within L metres
  const curve = (L) => { const b = DRIVE.plan.b, l = DRIVE.plan.lag; return L <= 0 ? 0 : -b * l + Math.sqrt(b * b * l * l + 2 * b * L); };
  /* seconds to the stop, L metres ahead, from speed v, when the train is taken to the speed vc and held there until the braking curve.
     Speeding up: the planned share of P5 against the resistance, in steps of speed. Slowing down to vc: the planned braking.
     On the curve from a speed u: u * lag + u * u / 2b metres in lag * ln(u / 0.3) + (u - 0.3) / b seconds (to 0.3 m/s; the rest is `tail`) */
  function span(M, L, v, vc) { const b = DRIVE.plan.b, l = DRIVE.plan.lag, tail = DRIVE.plan.tail, down = (u) => (u > 0.3 ? l * Math.log(u / 0.3) + (u - 0.3) / b : 0), room = (u) => u * l + (u * u) / (2 * b);
    if (vc <= v) { const s1 = (v * v - vc * vc) / (2 * b); if (s1 + room(vc) >= L) return down(Math.min(v, curve(L))) + tail; return (v - vc) / b + (L - s1 - room(vc)) / Math.max(vc, 0.3) + down(vc) + tail; }
    let t = 0, s = 0, u = v; const dv = Math.max(0.25, (vc - v) / 60); while (u < vc) { const u1 = Math.min(vc, u + dv), um = (u + u1) / 2, a = Math.max(0.02, effort(M, DRIVE.P, um) * DRIVE.plan.p - resist(um)), dt = (u1 - u) / a; if (s + um * dt + room(u1) >= L) return t + (room(u) < L - s ? (L - s - room(u)) / Math.max(u, 0.3) : 0) + down(Math.min(u1, curve(Math.max(0, L - s)))) + tail; /* the braking curve comes before vc is reached */ t += dt; s += um * dt; u = u1; }
    return t + (L - s - room(vc)) / vc + down(vc) + tail; }
  /* L metres to the mark, tau seconds until the timetable has the train there, v its speed now.
     -> v: the speed to hold now; cruise: the speed that brings it in on time; late: not even the top speed does.
     A train that is on time at the speed it has (up to `slack` seconds early) is told to hold that speed: the number stands still
     instead of asking for half a km/h more or less. A train that is late is told the speed that makes up the time; one that is
     early, the speed that brings it in `slack` seconds early. Near the stop the braking curve takes over, and the number does not
     ask for a sprint or a crawl that would change the arrival by a second */
  function plan(M, L, tau, v) { if (L <= 0.5) return { v: 0, cruise: 0, late: !(tau >= 0) }; const hi = M.limit, lo = Math.min(DRIVE.least, hi), at = clamp(v, lo, hi), slack = DRIVE.plan.slack;
    const solve = (a, b, goal) => { for (let i = 0; i < 9; i++) { const c = (a + b) / 2; if (span(M, L, v, c) > goal) a = c; else b = c; } return b; }; let vc, late = false; const th = span(M, L, v, at);
    /* near the stop another speed changes the time of arrival by a second or two at most: there the number stays with the speed the train has (mix) */ const mix = (gain, to) => at + (to - at) * clamp((gain - 1.5) / 3, 0, 1);
    if (th > tau) { const tf = span(M, L, v, hi); late = !(tau > 0) || tf >= tau; vc = mix(th - tf, late ? hi : solve(at, hi, tau)); } else if (th >= tau - slack) vc = at; else { const tl = span(M, L, v, lo); vc = mix(tl - th, tl <= tau - slack ? lo : solve(lo, at, tau - slack)); }
    return { v: Math.min(vc, curve(L)), cruise: vc, late }; }
  /* The arrow on the lever: the brake notch that just stops the train at the mark (0: none needed yet; EB: no service notch does it).
     x: the braking needed, in notches. The arrow comes at B1 a little early (the brake needs a moment), goes to a stronger notch when the
     one shown does not suffice any more, and to a weaker one when that one suffices: between the two it stays, so it does not flicker.
     Who only ever holds the notch shown stands a few metres before the mark (the arrow rounds up, to the safe side). Stair-step braking
     is the driver's: brake as the arrow says or a little more, and let go notch by notch on the last metres, so that the train comes
     to a stand on B1 */
  function need(v, L, was = 0) { if (v < 0.3) return 0; if (L <= 0.2) return DRIVE.EB; const x = (v * v) / (2 * L) / (DRIVE.brake / DRIVE.B), p = was <= DRIVE.EB ? DRIVE.B + 1 : -was; let k = p; if (!p) k = x > 0.85 ? Math.max(1, Math.ceil(x - 0.05)) : 0; else if (x > p + 0.05) k = Math.ceil(x - 0.05); else if (x < p - 1.05) k = Math.max(1, Math.ceil(x + 0.05)); return k > DRIVE.B ? DRIVE.EB : -k; }

  /* ---------------- the run of a train as the engine has it ---------------- */
  /* halts 0..n-1; leg i runs from halt i to halt i + 1: D metres in T seconds by the engine's own law (glide), from the time dep to arr
     (seconds after t.t0). M[i]: metres from the first halt to halt i. hard(j): the train cannot run on past halt j (it turns there,
     changes its track, or the run ends) */
  function trip(D, t, TL) { if (!t.p.u) D.halts(t.p); const P = D.path(t, false), tm = t.p.tm, n = P.place.length, C = D.chain[t.line] || { a: 0.9, v: 25 }, legs = [], M = [0];
    for (let i = 0; i < n - 1; i++) { const a = P.place[i], b = P.place[i + 1], s0 = a.length > 2 ? a[3] : a[1], len = Math.abs(b[1] - s0), T = tm[2 * i + 2] - tm[2 * i + 1], ap = TL.pace(len, T, C.a, t.p.R.sure ? C.v : 1e9); let ac = ap, v, ta; const q = ac * ac * T * T - 4 * ac * len; if (q <= 0) { ta = T / 2; v = T > 0 ? (2 * len) / T : 0; ac = ta > 0 ? v / ta : 0; } else { v = (ac * T - Math.sqrt(q)) / 2; ta = v / ac; }
      legs.push({ D: len, T, ap, a: ac, v, ta, dep: tm[2 * i + 1], arr: tm[2 * i + 2], sg: b[1] < s0 ? -1 : 1, r: a.length > 2 ? a[2] : a[0] }); M.push(M[i] + len); }
    const hard = (j) => j <= 0 || j >= n - 1 || P.place[j].length > 2 || legs[j].r !== legs[j - 1].r || legs[j].sg !== legs[j - 1].sg;
    return { P, n, tm, legs, M, hard, limit: C.v, acc: C.a }; }
  // seconds after leaving -> metres (the engine's glide), its speed, and metres -> seconds
  const fwd = (TL, g, q) => TL.glide(g.D, g.T, q, g.ap);
  const speedAt = (g, q) => (q <= 0 || q >= g.T ? 0 : q < g.ta ? g.a * q : q > g.T - g.ta ? g.a * (g.T - q) : g.v);
  function inv(g, d) { if (!(d > 0) || !(g.T > 0)) return 0; if (d >= g.D) return g.T; const da = (g.a * g.ta * g.ta) / 2; return d < da ? Math.sqrt((2 * d) / g.a) : d > g.D - da ? g.T - Math.sqrt((2 * (g.D - d)) / g.a) : d / g.v + g.ta / 2; }

  /* Where the engine draws the middle of a train that is at s metres of its run: its own law (fitTo in train-live.js, which does not hand it out; the test
     compares the two). A train is drawn longer than it is and never hangs over the end of its track, so near the ends of its run it is drawn up to 30 m
     (in the 3D view) from where the metres have it: at the last stop the picture stood still while the driver still had 30 m to go */
  function seat(P, r, s, H, long) { const R = P.runs[r]; if (R.len < 2 * H) return R.len / 2; if (H < long) return clamp(s, H, R.len - H); const q = []; for (const p of P.place) { if (p[0] === r) q.push(p[1]); if (p.length > 2 && p[2] === r) q.push(p[3]); } q.sort((a, b) => a - b); const n = q.length, q0 = n ? q[0] : 0, q1 = n ? q[n - 1] : R.len, a = Math.max(0, H - q0), b = Math.max(0, q1 - (R.len - H)); if (!a && !b) return clamp(s, H, R.len - H);
    let g0 = R.len, g1 = R.len; for (let i = 1; i < n; i++) if (q[i] - q[0] > 50) { g0 = q[i] - q[0]; break; } for (let i = n - 2; i >= 0; i--) if (q[n - 1] - q[i] > 50) { g1 = q[n - 1] - q[i]; break; } const F0 = Math.min(6000, g0), F1 = Math.min(6000, g1); return clamp(1.5 * (a / F0 + b / F1) > 0.9 && q1 > q0 ? q0 + a + clamp((s - q0) / (q1 - q0), 0, 1) * (q1 - b - q0 - a) : s + a * (1 - soft((s - q0) / F0)) - b * (1 - soft((q1 - s) / F1)), H, R.len - H); }
  const soft = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const EVEN = 300; // metres after a stop and before one on which the driven train is drawn metre for metre as it is driven

  /* ---------------- one driven train ----------------
     live: the engine (TrainLive.attach). id: the piece of the train that runs now. Returns null when it cannot be driven.
     State: m metres from the first halt, v, k the halt it runs to, at the halt it stands at (or -1), phase run | halt | back | off */
  function take(live, TL, id) {
    const D = live.D, t = D.trains.get(id); if (!t || !D.where || !D.step) return null; const now0 = live.time().sec; if (!D.runs(t, now0)) return null; let R; try { R = trip(D, t, TL); } catch (e) { return null; } if (R.n < 2) return null;
    const N = D.net, li = N.lnAt.get(t.L ? t.L.l : t.line), kind = li == null ? 1 : N.lines.kind[li]; if (!DRIVE.kinds.includes(kind)) return null; const M = modelOf(R.acc, R.limit);
    const T0 = t.t0, T1 = t.t1, tm = R.tm, n = R.n, e0 = D.where(t, now0 + t.off, {}), x0 = now0 + t.off - T0; if (e0.stand && e0.i >= n - 1) return null;
    const s = { v: 0, n: 0, f: 0, a: 0, jolt: 0, stood: false }; const o = { t, id: t.id, R, M, s, kind, phase: 'run', k: 0, at: -1, m: 0, S: now0 + t.off, Xs: x0, Xp: x0, leave: 0, came: 0, last: null, passed: null, since: 0, cut: 0, powered: false, arrow: 0 };
    if (e0.stand) { o.phase = 'halt'; o.at = e0.i; o.k = e0.i + 1; o.m = R.M[e0.i]; o.leave = T0 + tm[2 * e0.i + 1]; o.came = o.S; s.n = -4; s.f = effort(M, -4, 0); } else { const g = R.legs[e0.i], q = x0 - g.dep; o.k = e0.i + 1; o.m = R.M[e0.i] + fwd(TL, g, q); s.v = speedAt(g, q); o.since = q; o.powered = q < g.ta; o.cut = Math.min(q, g.ta); }
    // the leg the place m lies on, near the halt k the train runs to
    const legAt = (m) => { let i = clamp(o.k - 1, 0, n - 2); while (i > 0 && m < R.M[i]) i--; while (i < n - 2 && m > R.M[i + 1] && !R.hard(i + 1)) i++; return i; };
    const timeAt = (m, any) => { let i = 0; if (any) while (i < n - 2 && m > R.M[i + 1]) i++; else i = legAt(m); return R.legs[i].dep + inv(R.legs[i], m - R.M[i]); }; // any: also past a halt where the train turns (on the way back to the timetable)
    // the next halt the train cannot run past
    const wall = () => { let j = clamp(o.k, 1, n - 1) /* at its last stop k is one more than there are */; while (j < n - 1 && !R.hard(j)) j++; return R.M[j]; };
    // the timetable's own place at a time of the train (metres from the first halt)
    const metres = (X) => { let i = 0; while (i < n - 2 && X >= tm[2 * i + 2]) i++; const g = R.legs[i]; return R.M[i] + (X <= g.dep ? 0 : fwd(TL, g, X - g.dep)); };
    const rateAt = (X) => { let i = 0; while (i < n - 2 && X >= tm[2 * i + 2]) i++; return speedAt(R.legs[i], X - R.legs[i].dep); };

    /* the two times of the train: Xs for what the engine says about it, Xp for where it is drawn. They differ only while it stands
       at a station a little off the mark */
    let nx = null, N0 = 0, N1 = 0; // the next piece of this train and its own times (see hold)
    function times() { const S = o.S; if (o.phase === 'back') { o.Xs = o.b.X; o.Xp = o.b.w < 1 ? timeAt(o.m, true) : o.b.X; }
      else if (o.phase === 'halt') { const j = o.at, last = j >= n - 1, wait = Math.max(0, o.leave - S); o.Xs = last ? Math.min(tm[2 * j] + (S - o.came), T1 - T0 - 1) : Math.max(tm[2 * j], tm[2 * j + 1] - Math.max(wait, 0.05)); /* it has not left before the driver leaves */ o.Xp = Math.abs(o.m - R.M[j]) < 0.005 ? o.Xs : timeAt(o.m); }
      else { const i = clamp(o.k - 1, 0, n - 2), g = R.legs[i]; o.Xs = clamp(g.dep + inv(g, o.m - R.M[i]), g.dep + 0.02, Math.max(g.dep + 0.02, g.arr - 0.02)); o.Xp = timeAt(o.m); }
      t.t0 = S - o.Xs; t.t1 = t.t0 + (T1 - T0); hold(); }
    function hold() { const q = t.next != null ? D.trains.get(t.next) || null : null; if (q !== nx) { nx = q; if (q) { N0 = q.t0; N1 = q.t1; } } /* it has come into the engine just now, with its own times */ if (!nx) return; const d = Math.max(0, t.t0 - T0); if (nx.t0 !== N0 + d) { nx.t0 = N0 + d; nx.t1 = N1 + d; } }
    // the time to answer the engine with: now, or (for the gates of a crossing and the camera, which look ahead) where the train will be at this speed
    let asStatus = 0; const answer = (sec) => { if (asStatus) return o.Xs; const dt = sec - o.S; if (Math.abs(dt) <= 0.25) return o.Xp; if (o.phase === 'run' && s.v > 0) return timeAt(clamp(o.m + s.v * dt, R.M[0], wall())); if (o.phase === 'back') return o.Xp + dt; return o.Xp; };
    const w0 = D.where, p0 = D.step, tr0 = live.train, own = [Object.prototype.hasOwnProperty.call(D, 'where'), Object.prototype.hasOwnProperty.call(D, 'step')];
    let raw = 0; /* > 0: the engine itself is asked, for the stop mark */
    /* The driven train is drawn so that it moves as its speed says and its front is as far from the stop mark as the number says: metre for metre near both stops
       of a leg (EVEN), what is left over goes into the middle of the leg. The way it is off where the driver takes over goes away on the next 200 m (more if it is more than 20 m), and
       it comes back as the train goes back to the timetable: no jump. Changed is only s0, the metre of the run, so that the engine's own law then gives that place */
    const first = { i: -1, g: 0, off: 0 };
    function even(e) { const form = D.comp && D.comp(t.form), i = e.i, a = e.P.place[i], b = e.P.place[i + 1]; if (!form || !(form.H > 0) || !b || !TL.LEVEL) return e; const r = e.r, H = form.H, long = TL.LEVEL.long, W = e.P.runs[r], sA = a.length > 2 ? a[3] : a[1], len = Math.abs(b[1] - sA); if (W.len < 2 * H || !(len > 1)) return e; const sg = b[1] < sA ? -1 : 1, zA = seat(e.P, r, sA, H, long), zB = seat(e.P, r, b[1], H, long), g = Math.abs(e.s0 - sA), c = Math.min(EVEN, len / 3), more = sg * (zB - zA) - len; if ((1.5 * Math.abs(more)) / (len - 2 * c) > 0.6) return e; /* drawn far too long for this leg (the flat map at a very large size) */
      const own = seat(e.P, r, e.s0, H, long); let z = zA + sg * (g + more * soft((g - c) / (len - 2 * c))); if (first.i === -1) { first.i = i; first.g = g; first.off = own - z; } if (first.i === i && first.off) z += first.off * (1 - soft((g - first.g) / clamp(len - first.g, 1, Math.max(200, 10 * Math.abs(first.off))))); if (o.phase === 'back') z += (own - z) * o.b.w; if (Math.abs(z - own) < 0.001) return e;
      z = clamp(z, H, W.len - H); if (H < long) { e.s0 = z; return e; } let lo = Math.max(0, z - 2 * H), hi = Math.min(W.len, z + 2 * H); for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (seat(e.P, r, m, H, long) < z) lo = m; else hi = m; } e.s0 = (lo + hi) / 2; return e; }
    D.where = function (u, sec, e) { if (u !== t || o.phase === 'off' || raw) return w0.call(this, u, sec, e); const q = w0.call(this, u, t.t0 + answer(sec), e); if (q.stand) first.i = -2; return q.stand || asStatus ? q : even(q); };
    D.step = function (u, sec) { return u === t && o.phase !== 'off' ? p0.call(this, u, t.t0 + (asStatus ? o.Xs : o.Xp)) : p0.call(this, u, sec); };
    live.train = function (x) { asStatus++; try { return tr0.call(this, x); } finally { asStatus--; } };
    /* The same train under its next number (t.next: the piece that goes on from where this one ends) does not begin while this one is late: it is held back by the
       delay of the driven train, and catches up together with it. So the train is never drawn twice. No other train is touched */
    const free = () => { if (o.phase === 'off') return; o.phase = 'off'; t.t0 = T0; t.t1 = T1; if (nx && D.trains.get(t.next) === nx && nx.t0 !== N0) { nx.t0 = N0; nx.t1 = N1; nx.leg = null; } nx = null; if (own[0]) D.where = w0; else delete D.where; if (own[1]) D.step = p0; else delete D.step; live.train = tr0; t.leg = null; /* the engine reads the leg anew */ };

    const sched = (j) => T0 + tm[2 * j]; // when the timetable has the train at halt j, on the engine's clock
    const arrive = (j, forced) => { o.phase = 'halt'; o.at = j; o.k = j + 1; o.came = o.S; o.last = { j, miss: o.m - R.M[j], late: o.S - sched(j), jolt: s.jolt, feel: forced ? 2 : feel(s.jolt), forced: !!forced, end: j >= n - 1 }; o.leave = j >= n - 1 ? Infinity : Math.max(T0 + tm[2 * j + 1], o.S + Math.min(DRIVE.dwell, Math.max(0, tm[2 * j + 1] - tm[2 * j]))); s.v = 0; s.a = 0; };
    /* a step of the clock. S: the engine's seconds (with the train's day), dt: seconds since the last step */
    function step(S, dt) { o.S = S; if (o.phase === 'off') return;
      if (o.phase === 'back') { const b = o.b, g = S - T0 - b.X, was = b.g; if (b.w >= 1 && (Math.abs(g) < 0.004 || (was != null && was * g < 0))) { free(); return; } b.g = g; b.X += Math.min(Math.abs(g) + dt, (1 + clamp(g / 20 + Math.sign(g) * 0.02, -0.5, 0.6)) * dt); b.t += dt; const u = clamp(b.t / b.len, 0, 1); b.w = u * u * (3 - 2 * u); if (b.w < 1) o.m = (1 - b.w) * Math.min(b.m0 + b.v0 * b.t, b.wall) + b.w * metres(b.X); times(); return; }
      if (o.phase === 'halt') { s.v = 0; const want = effort(M, Math.min(s.n, 0), 0); s.f += (want - s.f) * (1 - Math.exp(-dt / DRIVE.lag[0])); if (o.at < n - 1 && S >= o.leave && s.n > 0) { const j = o.at; if (R.hard(j)) o.m = R.M[j]; /* a train that turns here leaves from the mark */ o.phase = 'run'; o.at = -1; o.k = j + 1; o.since = 0; o.cut = 0; o.powered = true; o.passed = null; } }
      if (o.phase === 'run') { let left = dt; while (left > 1e-6 && o.phase === 'run') { const h = Math.min(left, 0.05), still = s.v <= 0; left -= h; const moved = tick(s, h, M); o.m += moved; if (still && s.v > 0) { o.since = 0; o.cut = 0; /* it pulls away anew, also from a stand on the open line */ } if (s.v > 0) o.since += h; if (s.n > 0 && s.v > 0) { o.powered = true; o.cut = o.since; } else o.powered = false;
          const end = wall(); if (o.m >= end) { o.m = end; let j = o.k; while (j < n - 1 && R.M[j] < end) j++; if (s.v > 0) { s.jolt = DRIVE.eb; s.v = 0; arrive(j, true); } else if (s.stood) arrive(j, false); break; }
          if (s.stood) { const miss = o.m - R.M[o.k]; if (miss >= -DRIVE.zone[0]) arrive(o.k, false); break; }
          if (o.m > R.M[o.k] + DRIVE.zone[1] && o.k < n - 1) { o.passed = o.k; o.k++; o.arrow = 0; } } }
      o.arrow = o.phase === 'run' ? need(s.v, R.M[Math.min(o.k, n - 1)] - o.m, o.arrow) : 0; times(); }
    // back to the timetable: from the place and speed it has, to the timetable's place, without a jump
    function back() { if (o.phase === 'off' || o.phase === 'back') return; const X = o.Xs, vr = rateAt(X); o.b = { X, t: 0, w: 0, g: null, m0: o.m, v0: o.phase === 'run' ? s.v : 0, wall: wall(), len: clamp(Math.abs((o.phase === 'run' ? s.v : 0) - vr) / 1.5, 2, 10) }; o.phase = 'back'; }
    // for the screen and the sounds
    function view() { const k = Math.min(o.k, n - 1), L = R.M[k] - o.m, tau = sched(k) - o.S, run = o.phase === 'run'; const p = run ? plan(M, L, tau, s.v) : null; return { phase: o.phase, v: s.v, n: s.n, a: s.a, k, at: o.at, left: L, due: tau, target: p ? p.v : 0, cruise: p ? p.cruise : 0, late: p ? p.late : false, need: run ? o.arrow : 0, wait: o.phase === 'halt' && o.at < n - 1 ? Math.max(0, o.leave - o.S) : 0, last: o.last, passed: o.passed, delay: o.S - T0 - o.Xs }; }
    const station = (j) => { const p = t.p, c = p.code[j]; if (c == null || c < 0 || +p.est[j] & 4) return null; try { const st = D.stationAt(p.R.ids, p.R.ds, c + p.R.x0); return [N.station(st, true), N.station(st, false)]; } catch (e) { return null; } };
    times();
    /* The stop mark, for the 3D view (chase.js asks; stations.js draws the sign): the halt the train runs to, or stands at. sec: a time at which the
       timetable has the train standing there; raw(fn): fn asks the engine itself, so it gets the place of the stop and not the place of the driven train */
    const mark = () => { if (o.phase !== 'run' && o.phase !== 'halt') return null; const k = o.phase === 'halt' ? o.at : Math.min(o.k, n - 1); return { k, sec: t.t0 + tm[2 * k] + 0.01, raw: (fn) => { raw++; try { return fn(); } finally { raw--; } } }; };
    return { o, s, R, M, step, back, free, view, station, timeAt, metres, kind, T0, T1, mark, gone: () => D.trains.get(t.id) !== t, notch(nv) { s.n = clamp(Math.round(nv), DRIVE.EB, DRIVE.P); return s.n; } };
  }

  /* ---------------- the screen ---------------- */
  const TEXT = {
    en: { title: 'Driving', lever: 'Master controller', keys: 'Keys: ↓ power, ↑ brake, N coasting, E emergency brake', P: (n) => 'Power ' + n, N: 'Coasting', B: (n) => 'Brake ' + n, EB: 'Emergency brake', target: 'Target', next: 'Next', halt: 'Stop not in the timetable', due: (s) => 'Due in ' + s, lateBy: (s) => 'Late by ' + s, cant: 'cannot be on time', wait: (s) => 'Leaves in ' + s, go: 'Clear to leave: pull for power', short: (m) => m + ' short of the mark', over: (m) => m + ' past the mark', on: 'On the mark', early: (s) => s + ' s early', late: (s) => s + ' s late', onTime: 'on time', feel: ['soft stop', 'firm stop', 'hard stop: a jolt'], forced: 'Stopped at the end of the track', passed: (n) => 'Passed ' + n + ' without stopping', ended: 'This train ends here. The timetable has it again.', back: 'The timetable has the train again.', end: 'End driving', up: 'One notch towards brake', down: 'One notch towards power', no: 'This train cannot be driven here.', assumed: 'Power, brakes and top speed are assumed values.', mark: 'stop mark', kmh: 'km/h', scale: 'Distance to the stop mark' },
    ja: { title: '運転中', lever: 'マスコン', keys: 'キー：↓ 力行、↑ ブレーキ、N 惰行、E 非常ブレーキ', P: (n) => '力行 ' + n, N: '惰行', B: (n) => 'ブレーキ ' + n, EB: '非常ブレーキ', target: '目標', next: '次は', halt: '時刻表にない停止位置', due: (s) => '到着まで ' + s, lateBy: (s) => '遅れ ' + s, cant: '定時に間に合いません', wait: (s) => '発車まで ' + s, go: '発車できます：手前に引くと力行', short: (m) => '停止位置の ' + m + ' 手前', over: (m) => '停止位置を ' + m + ' 行き過ぎ', on: '停止位置ぴったり', early: (s) => s + '秒 早着', late: (s) => s + '秒 延着', onTime: '定刻', feel: ['やわらかい停止', 'やや強い停止', '強い停止：衝動あり'], forced: '線路の終わりで止められました', passed: (n) => n + ' を通過しました', ended: 'この列車はここまでです。時刻表どおりの運転に戻りました。', back: '時刻表どおりの運転に戻りました。', end: '運転をやめる', up: 'ブレーキ側へ1段', down: '力行側へ1段', no: 'この列車はここでは運転できません。', assumed: '加速・ブレーキ・最高速度は仮定の値です。', mark: '停止位置', kmh: 'km/h', scale: '停止位置までの距離' },
  };
  const CSS = '#dv{position:fixed;z-index:9;left:calc(var(--sal,0px) + 8px);bottom:calc(var(--sab,0px) + 152px);display:flex;align-items:flex-end;gap:6px;font-size:13px;color:var(--ink);pointer-events:none}#dv>*{pointer-events:auto}@media (min-width:701px){#dv{bottom:calc(var(--sab,0px) + 124px)}}' + /* above the slim bar, whose line name it would cover */
    '.dv-lever{position:relative;flex:none;width:56px;height:' + 15 * DRIVE.px + 'px;border-radius:12px;background:var(--bg);box-shadow:var(--shadow);touch-action:none;-webkit-user-select:none;user-select:none;cursor:ns-resize;overflow:hidden}.dv-lever span{display:block;height:' + DRIVE.px + 'px;line-height:' + DRIVE.px + 'px;font-size:10.5px;text-align:right;padding-right:8px;color:var(--ink2)}.dv-lever span.b{background:rgba(200,60,40,.1)}.dv-lever span.e{background:rgba(200,60,40,.3);color:var(--ink);font-weight:700}.dv-lever span.p{background:rgba(40,110,200,.1)}.dv-lever span.on{color:var(--ink);font-weight:700}.dv-lever span+span{box-shadow:inset 0 1px var(--line)}.dv-lever span.b.in{background:rgba(200,60,40,.34)}.dv-lever span.e.in{background:rgba(200,60,40,.62)}.dv-lever span.p.in{background:rgba(40,110,200,.34)}' + /* the level: every step from N to the one in use is filled */
    '.dv-read .dv-v{display:flex;align-items:baseline}.dv-v .dv-n{margin-left:auto;padding:1px 7px;border-radius:6px;font-size:13px;line-height:18px;font-weight:700;font-style:normal;color:var(--ink);background:var(--bg2)}.dv-v .dv-n.p{background:rgba(40,110,200,.24)}.dv-v .dv-n.b{background:rgba(200,60,40,.24)}' + /* the step in use beside the speed: a finger on the lever hides the lever */
    '.dv-knob{position:absolute;left:4px;top:1px;width:28px;height:' + (DRIVE.px - 2) + 'px;border-radius:7px;background:var(--ink);transition:transform .08s;pointer-events:none}.dv-need{position:absolute;left:33px;top:' + (DRIVE.px / 2 - 5) + 'px;width:0;height:0;border:5px solid transparent;border-right-color:var(--accent);pointer-events:none}@media (prefers-reduced-motion:reduce){.dv-knob{transition:none}}' +
    '.dv-read{min-width:150px;max-width:210px;padding:8px 10px;border-radius:12px;background:var(--bg);box-shadow:var(--shadow)}.dv-read p{margin:0;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dv-v b{font-size:30px;line-height:32px}.dv-v b,.dv-t b,.dv-s b{font-variant-numeric:tabular-nums}.dv-v span,.dv-t span{color:var(--ink2);margin-left:4px}.dv-read p.dv-res,.dv-read p.dv-as{white-space:normal;color:var(--ink2);font-size:12px;line-height:16px}.dv-read p.dv-res{color:var(--ink);margin-top:2px}' +
    '.dv-fine{position:relative;height:16px;margin:4px 0 2px;border-bottom:1px solid var(--line)}.dv-fine i{position:absolute;left:66%;top:0;bottom:0;width:2px;background:var(--accent)}.dv-fine b{position:absolute;left:66%;top:5px;width:12px;height:8px;margin-left:-12px;border-radius:0 4px 4px 0;background:var(--ink)}' +
    '.dv-btn{display:flex;gap:6px;margin-top:6px}.dv-btn button{min-width:44px;min-height:44px;border:0;border-radius:10px;background:var(--bg2);color:var(--ink);font:inherit;font-weight:600;cursor:pointer}.dv-btn [data-dv="end"]{flex:1;padding:0 10px}#dv :focus-visible{outline:2px solid var(--accent);outline-offset:2px}#dv [hidden]{display:none}' +
    // a phone: the numbers stand at the top, only the lever and its buttons below, so the driven train is not behind the box
    '@media (max-width:1000px){body.bare.ride3 #dv{bottom:calc(var(--sab,0px) + 196px)}}@media (max-width:700px){body.bare.ride3 .dv-btn{bottom:calc(var(--sab,0px) + 196px)}}' + // the slim bar is one row higher there: it has the speed of the clock
    '@media (max-width:700px){.dv-read{position:fixed;left:calc(var(--sal,0px) + 8px);top:calc(var(--sat,env(safe-area-inset-top,0px)) + 8px);min-width:170px}.dv-btn{position:fixed;left:calc(var(--sal,0px) + 70px);bottom:calc(var(--sab,0px) + 152px);margin:0}.dv-btn button{background:var(--bg);box-shadow:var(--shadow)}}';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const mmss = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const dist = (m) => { m = Math.abs(m); return m >= 995 ? (m / 1000).toFixed(1) + ' km' : m >= 100 ? Math.round(m / 10) * 10 + ' m' : m >= 10 ? Math.round(m) + ' m' : m.toFixed(1) + ' m'; };
  const row = (n) => 9 + Math.max(n, DRIVE.EB); // of the lever, from the top: EB, B8..B1, N, P1..P5

  /* T: the page (T.lang). H: { live(), following(), in3(), pace(v), change(), raf, caf, doc }. -> { start(id), stop(), on(), motion(id), state() }
     The showroom (engine/show/drive.js) uses the same screen and the same take() on a made-up line, and gives more: host: the element that holds the screen (else the body);
     law: { pace, glide }, the engine's law of motion (else TrainLive); clock(): milliseconds that stand while its picture stands; bar(): what covers the lower edge;
     more: a sentence after the one on assumed values; own: it is not the driven train of the map (TrainDrive.now stays), and there is no timetable to go back to: the end is the end */
  /* The free area of the screen while the lever is there, for the camera (the 3D view aims at its middle, so that the driven train is not behind the controls).
     W, Hh: the screen; rects: what covers it, each { left, top, right, bottom } in px. A box at the left edge that is higher than wide (the lever) takes the left up to its
     right edge; a box in the upper half takes the top down to its lower edge; every other one takes the bottom up to its upper edge. -> px covered at each edge */
  function freeOf(W, Hh, rects) { const p = { top: 0, right: 0, bottom: 0, left: 0 }, m = 8; for (const r of rects) { const w = r.right - r.left, h = r.bottom - r.top; if (!(w > 0 && h > 0)) continue; if (r.left < W * 0.1 && h > w && r.right < W * 0.5) p.left = Math.max(p.left, r.right + m); else if ((r.top + r.bottom) / 2 < Hh / 2) p.top = Math.max(p.top, r.bottom + m); else p.bottom = Math.max(p.bottom, Hh - r.top + m); } return p; }
  function page(T, H) {
    const doc = H.doc || root.document, raf = H.raf || ((f) => root.requestAnimationFrame(f)), caf = H.caf || ((h) => root.cancelAnimationFrame(h)), x = (k) => TEXT[T.lang === 'ja' ? 'ja' : 'en'][k], ja = () => T.lang === 'ja';
    const clock = H.clock || (() => (root.performance ? root.performance.now() : Date.now())), host = () => H.host || doc.body; let run = null, box = null, el = null, timer = 0, last = 0, lastWall = 0, cars = 0, shown = 0, said = '', note = '', lang = null, drag = null, areaWas = '', areaAt = 0;
    const live = () => H.live(), TL = () => H.law || root.TrainLive;
    // the free area is told to the page when it changes (H.inset: trains-view.js gives it to the 3D view); null: all of the screen, also on a wide screen, where the lever stands in a corner
    function area() { if (!H.inset) return; let p = null; const W = root.innerWidth || 0; if (box && el && run && W > 0 && W <= DRIVE.narrow) { const rs = [el.lever, el.read, el.btn, H.bar ? H.bar() : doc.getElementById('vw-bar')].filter((e) => e && !e.hidden).map((e) => e.getBoundingClientRect()); p = freeOf(W, root.innerHeight || 0, rs); if (!(p.top || p.left || p.bottom)) p = null; } const k = p ? [p.top, p.right, p.bottom, p.left].map(Math.round).join() : ''; if (k !== areaWas) { areaWas = k; H.inset(p); } }
    const say = (s) => { if (el && s !== said) { said = s; el.res.textContent = s; el.res.hidden = !s; } };
    function build() { if (!doc.getElementById('dv-css')) { const st = doc.createElement('style'); st.id = 'dv-css'; st.textContent = CSS; doc.head.append(st); } box = doc.createElement('section'); box.id = 'dv'; box.setAttribute('aria-label', x('title')); lang = T.lang; let rows = ''; for (let n = DRIVE.EB; n <= DRIVE.P; n++) rows += '<span class="' + (n === DRIVE.EB ? 'e' : n < 0 ? 'b' : n > 0 ? 'p' : 'n') + '" data-n="' + n + '">' + name(n) + '</span>';
      box.innerHTML = '<div class="dv-lever" role="slider" tabindex="0" aria-orientation="vertical" aria-label="' + esc(x('lever')) + '" title="' + esc(x('keys')) + '" aria-valuemin="' + DRIVE.EB + '" aria-valuemax="' + DRIVE.P + '">' + rows + '<i class="dv-need" hidden></i><b class="dv-knob"></b></div><div class="dv-read"><p class="dv-v"><b>0</b><span>' + x('kmh') + '</span><em class="dv-n" aria-hidden="true"></em></p><p class="dv-t">' + esc(x('target')) + ' <b></b><span></span></p><p class="dv-s"></p><p class="dv-d"></p><div class="dv-fine" role="img" hidden><i></i><b></b></div><p class="dv-res" role="status" hidden></p><p class="dv-as">' + esc(x('assumed') + (H.more ? (ja() ? '' : ' ') + H.more : '')) + '</p><div class="dv-btn"><button type="button" data-dv="up" aria-label="' + esc(x('up')) + '" title="' + esc(x('up')) + '">▲</button><button type="button" data-dv="down" aria-label="' + esc(x('down')) + '" title="' + esc(x('down')) + '">▼</button><button type="button" data-dv="end">' + esc(x('end')) + '</button></div></div>';
      const q = (s) => box.querySelector(s); el = { lever: q('.dv-lever'), knob: q('.dv-knob'), need: q('.dv-need'), v: q('.dv-v b'), n: q('.dv-n'), t: q('.dv-t'), tv: q('.dv-t b'), tn: q('.dv-t span'), s: q('.dv-s'), d: q('.dv-d'), fine: q('.dv-fine'), fb: q('.dv-fine b'), res: q('.dv-res'), read: q('.dv-read'), btn: q('.dv-btn'), rows: [...box.querySelectorAll('.dv-lever span')] }; said = '';
      box.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-dv]'); if (!b || !run) return; const k = b.dataset.dv; if (k === 'end') stop(); else move(k === 'up' ? -1 : 1); });
      const L = el.lever; L.addEventListener('pointerdown', (e) => { if (!run) return; drag = { y: e.clientY, n: run.s.n, id: e.pointerId, moved: false, mouse: e.pointerType === 'mouse', row: e.target.dataset ? e.target.dataset.n : null }; try { L.setPointerCapture(e.pointerId); } catch (er) { /* an old browser: the drag still works inside the lever */ } e.preventDefault(); L.focus({ preventScroll: true }); });
      L.addEventListener('pointermove', (e) => { if (!drag || !run || e.pointerId !== drag.id) return; const d = Math.round((e.clientY - drag.y) / DRIVE.px); if (d) drag.moved = true; set(drag.n + d); });
      const up = (e) => { if (!drag || e.pointerId !== drag.id) return; const g = drag; drag = null; if (run && !g.moved && g.mouse && g.row != null && e.type === 'pointerup') set(+g.row); /* a click with the mouse on a notch goes there; a finger only drags, so that no touch by mistake is an emergency brake */ }; L.addEventListener('pointerup', up); L.addEventListener('pointercancel', up);
      host().append(box); host().classList.add('driving'); }
    const lever = () => { if (!el || !run) return; const n = run.s.n; el.knob.style.transform = 'translateY(' + row(n) * DRIVE.px + 'px)'; el.lever.setAttribute('aria-valuenow', n); el.lever.setAttribute('aria-valuetext', name(n) + (ja() ? '：' : ': ') + (n > 0 ? x('P')(n) : n === 0 ? x('N') : n <= DRIVE.EB ? x('EB') : x('B')(-n))); for (const r of el.rows) { const m = +r.dataset.n; r.classList.toggle('on', m === n); r.classList.toggle('in', m !== 0 && m * n > 0 && Math.abs(m) <= Math.abs(n)); } el.n.textContent = name(n); el.n.className = 'dv-n' + (n > 0 ? ' p' : n < 0 ? ' b' : ''); };
    const set = (n) => { if (!run) return; const was = run.s.n; if (run.notch(n) !== was) lever(); };
    const move = (d) => { if (run) set(run.s.n === DRIVE.EB && d > 0 ? -DRIVE.B : run.s.n + d); };
    // the words. A stop: how far off the mark, how early or late, how it felt. Quiet: no points, no colours
    const result = (r) => { const a = Math.abs(r.miss), m = a < 0.25 ? x('on') : (r.miss < 0 ? x('short') : x('over'))(dist(a)), l = Math.round(r.late), w = Math.abs(l) < 3 ? x('onTime') : l > 0 ? x('late')(l) : x('early')(-l); return (r.forced ? x('forced') + (ja() ? '。' : '. ') : '') + m + (ja() ? '、' : ', ') + w + (ja() ? '、' : ', ') + x('feel')[r.feel] + (r.end ? (ja() ? '。' : '. ') + x('ended') : ''); };
    function paint(now) { if (!el || !run) return; if (lang !== T.lang) { const n = run.s.n; box.remove(); build(); run.notch(n); lever(); } const w = run.view(), kmh = (v) => Math.round(v * 3.6); el.v.textContent = kmh(w.v);
      const nm = run.station(w.k), st = nm ? nm[ja() ? 0 : 1] || nm[0] : x('halt'); const going = w.phase === 'run';
      el.t.hidden = !going; if (going) { el.tv.textContent = kmh(w.target); el.tn.textContent = w.late && w.due > 0 ? x('cant') : ''; }
      el.s.innerHTML = going || w.phase === 'halt' && w.at < run.R.n - 1 ? esc(x('next')) + ' <b>' + esc(st) + '</b>' + (going ? ' · ' + esc(dist(w.left)) : '') : ''; el.s.title = going ? x('scale') : '';
      el.d.textContent = going ? (w.due >= 0 ? x('due')(mmss(w.due)) : x('lateBy')(mmss(-w.due))) : w.phase === 'halt' && w.at < run.R.n - 1 ? (w.wait > 0 ? x('wait')(mmss(w.wait)) : x('go')) : '';
      const near = going && w.left < 50 && w.left > -DRIVE.zone[1] - 15 || w.phase === 'halt' && w.last && Math.abs(w.last.miss) < 50; el.fine.hidden = !near; if (near) { const miss = going ? -w.left : w.last.miss, big = Math.abs(miss) > 5, px = big ? 2 : 12; el.fb.style.transform = 'translateX(' + clamp(miss * px, -100, 50).toFixed(1) + 'px)'; el.fine.setAttribute('aria-label', x('mark') + (ja() ? '：' : ': ') + dist(miss)); }
      el.need.hidden = !(going && w.need < 0); if (going && w.need < 0) el.need.style.transform = 'translateY(' + row(w.need) * DRIVE.px + 'px)';
      say(w.phase === 'halt' && w.last ? result(w.last) : going && w.passed != null ? x('passed')((run.station(w.passed) || [x('halt'), x('halt')])[ja() ? 0 : 1]) : note); shown = now; if (!now || now - areaAt > 700) { areaAt = now; area(); } }
    function frame() { timer = 0; if (!run) return; const L = live(); let ok = !!L && !run.gone() && L.D.runs(run.o.t, L.time().sec); const now = ok ? L.time().sec : 0, S = now + (ok ? run.o.t.off : 0); let dt = S - last; last = S; const wall = clock(), gap = (wall - lastWall) / 1000; lastWall = wall;
      if (!ok || dt < -1 || Math.abs(dt - gap * (ok ? L.S.speed : 1)) > 5) { quit(); return; } /* the clock was set: a jump in time */ const pace = ok ? Math.max(1, L.S.speed) : 1; if (dt < 0 || dt > pace) dt = 0; /* the tab was away: the train stood meanwhile for the driver, the timetable went on */
      if (run.o.phase !== 'back' && (H.following() == null || (H.in3 && !H.in3()))) leave('');
      run.step(S, run.o.phase === 'back' ? dt : Math.min(dt, 0.25 * pace)); if (run.o.phase === 'off') { quit(); return; }
      if (run.o.phase === 'halt' && run.o.last && run.o.last.end && S - run.o.came > 6) leave('');
      if (el) { const t = clock(); if (t - shown > 90) paint(t); } timer = raf(frame); }
    // the screen goes; the train goes back to its timetable by itself (frame() runs on until it is there)
    function leave(why) { if (!run || run.o.phase === 'back' || run.o.phase === 'off') return; if (H.own) { quit(); return; } run.back(); unscreen(); if (H.change) H.change(why || ''); }
    function unscreen() { if (box) { box.remove(); box = el = null; } drag = null; host().classList.remove('driving'); doc.removeEventListener('keydown', key, true); area(); }
    function quit() { if (timer) caf(timer); timer = 0; const had = !!box; if (run) run.free(); run = null; unscreen(); if (had && H.change) H.change(''); }
    function key(e) { if (!run || !el || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return; const tg = e.target, inField = tg && tg.closest && tg.closest('input, textarea, select, [contenteditable]'); if (inField) return; const k = e.key; let d = 0; if (k === 'ArrowDown') d = 1; else if (k === 'ArrowUp') d = -1; else if (k === 'n' || k === 'N') { if (!e.repeat) set(0); } else if (k === 'e' || k === 'E') { if (!e.repeat) set(DRIVE.EB); } else return; e.preventDefault(); e.stopPropagation(); if (d) move(d); }
    function start(id) { if (run) { if (run.o.phase !== 'back') return true; quit(); } const L = live(); if (!L || id == null || !TL()) return false; const q = L.train(id); if (!q) return false; if (H.pace && L.S.speed !== 1) H.pace(1); const r = take(L, TL(), q.id); if (!r) return false; run = r; cars = q.cars > 0 && !(q.assumed && q.assumed.cars) ? q.cars : 0; /* the number on the stop mark: only a number of cars that is known */ last = L.time().sec + r.o.t.off; lastWall = clock(); note = ''; build(); lever(); paint(0); doc.addEventListener('keydown', key, true); if (!timer) timer = raf(frame); if (H.change) H.change(''); return true; }
    const stop = () => leave(x('back'));
    /* for the sounds of the ride (trains-ride.js): the motion of the driven train in that file's words. q seconds since it left,
       T - q until it stands (reckoned from the braking now), tg / ts: how long the recording of speeding up / of braking fits */
    function motion(id) { if (!run || run.o.id !== id || run.o.phase === 'back' || run.o.phase === 'off') return null; const o = run.o, s = run.s; if (o.phase !== 'run' || s.v < 0.2) return { run: false, k: 1, drive: true }; const dec = -s.a, left = s.n < 0 && dec > 0.05 ? s.v / dec : 1e3; return { run: true, k: 1, drive: true, q: o.since, T: o.since + left, ta: 1e3, tg: o.powered ? 1e3 : o.cut + 1.5, ts: 1e3, v: s.v, vm: Math.max(s.v, run.M.limit * 0.5), tol: 4 }; }
    const me = { start, stop, quit, on: () => !!run && run.o.phase !== 'back' && run.o.phase !== 'off', busy: () => !!run, motion, frame, state: () => (run ? { ...run.view(), id: run.o.id, notch: name(run.s.n) } : null), _run: () => run, _paint: () => paint(0), move, set,
      /* for chase.js: the stop mark of the driven train -> { k, sec, raw, n: number of cars or 0 } or null */ mark: (id) => { if (!run || run.o.id !== id) return null; const m = run.mark(); if (m) m.n = cars; return m; } }; if (!H.own) api.now = me; return me;
  }

  const api = { DRIVE, TEXT, CSS, freeOf, name, modelOf, effort, resist, tick, feel, curve, span, plan, need, trip, fwd, speedAt, inv, seat, take, page, row, dist, mmss, motion: (id) => (api.now && api.now.motion ? api.now.motion(id) : null), now: null };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TrainDrive = api;
})(typeof window !== 'undefined' ? window : globalThis);
