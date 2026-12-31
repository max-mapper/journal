/*! © 2026 Max Yasuda, CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/ (parts by others: LICENSE.txt) */ // From trains a day to people at the doors (ChaseRiders.Plan). riders.json (build/japan-riders.mjs) holds the trains a day.
// All of the formula is ASSUMED. Only n, the trains a day, comes from the timetable. Pure: the same input gives the same people.
;(function (root) {
  'use strict';

  // random numbers, the same in every part
  function mix32(a, b) { let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0; h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16; return h >>> 0; }
  function rand01(seed, i) { return mix32(seed, i) / 4294967296; }

  const REF = 320; // ASSUMED: trains a weekday in one direction on a very busy platform edge
  const UNKNOWN = 40; // ASSUMED: trains a day where the data says nothing
  // ASSUMED: share of the day's mean at each hour 0 to 23, weekday and holiday
  const TOD_W = [0.15, 0.1, 0.1, 0.1, 0.2, 0.4, 0.8, 1.3, 1.5, 1.1, 0.8, 0.75, 0.8, 0.8, 0.8, 0.85, 0.95, 1.2, 1.4, 1.2, 0.95, 0.8, 0.6, 0.35];
  const TOD_H = [0.2, 0.1, 0.1, 0.1, 0.15, 0.25, 0.4, 0.55, 0.7, 0.85, 1, 1.05, 1.05, 1.05, 1.05, 1.05, 1, 0.95, 0.85, 0.75, 0.65, 0.55, 0.45, 0.3];

  let stations = new Map(); // station id -> [sec, de, weekday, holiday, ...]

  // json: the parsed riders.json. -> number of stations
  function load(json) {
    const next = new Map();
    const st = (json && json.st) || {};
    for (const id of Object.keys(st)) next.set(+id, st[id]);
    stations = next;
    return stations.size;
  }

  // trains a day for one key. dayType 1 weekday, 2 holiday
  function count(st, sec, d, e, dayType) {
    const row = stations.get(+st);
    if (row) {
      const de = d * 2 + e;
      for (let i = 0; i + 3 < row.length; i += 4) {
        if (row[i] === sec && row[i + 1] === de) return { n: row[i + (dayType === 2 ? 3 : 2)], known: true };
      }
    }
    return { n: UNKNOWN, known: false };
  }

  // factor of the time of day, hour 0 to 24, linear between the hours
  function tod(hour, dayType) {
    const T = dayType === 2 ? TOD_H : TOD_W;
    const h = ((hour % 24) + 24) % 24;
    const i = Math.floor(h);
    return T[i] + (T[(i + 1) % 24] - T[i]) * (h - i);
  }

  // o = { seed, n, hour, dayType, doors: Float32Array(5 * k) [u, w, lanes, vd, ok], open0, close0, first, last, cap }
  // -> { A, B: alighting and boarding at each door, W: seconds over which the boarders arrive, n: people in all }
  function people(o) {
    const k = o.doors.length / 5;
    const A = new Uint8Array(k), B = new Uint8Array(k);
    const W = Math.max(45, Math.min(300, (0.75 * 64800) / o.n));
    const q = Math.pow(Math.max(0.02, Math.min(1, o.n / REF)), 0.7);
    const m = (0.25 + 3.75 * q) * tod(o.hour, o.dayType); // mean for one door
    const mb = m * (o.last ? 0 : o.first ? 1.6 : 1);
    const ma = m * (o.first ? 0 : o.last ? 2 : 1);
    const T = o.close0 - o.open0 - 1.5; // door time in which people may move
    let total = 0;
    if (!(T >= 3)) return { A, B, W, n: total };

    for (let j = 0; j < k; j++) {
      if (!o.doors[5 * j + 4]) continue; // a door that is not usable
      const lanes = o.doors[5 * j + 2] || 1;
      let a = Math.min(8, Math.floor(ma + rand01(o.seed, 2 * j)));
      let b = Math.min(8, Math.floor(mb + rand01(o.seed, 2 * j + 1)));
      // only as many as get through while the doors are open
      while (a + b > 0 && (a * 1.0) / lanes + 1.5 + (b * 1.2) / lanes > T) {
        if (b > 0) b--; else a--;
      }
      A[j] = a;
      B[j] = b;
      total += a + b;
    }

    // the cap of the whole stop: one at a time from the fullest door, from the larger of its two groups, so that people still get off and on
    while (total > o.cap) {
      let best = 0;
      for (let j = 1; j < k; j++) if (A[j] + B[j] > A[best] + B[best]) best = j;
      if (B[best] >= A[best]) B[best]--; else A[best]--;
      total--;
    }
    return { A, B, W, n: total };
  }

  const Plan = { load, count, tod, people, REF, TOD_W, TOD_H };
  root.ChaseRiders = root.ChaseRiders || {};
  root.ChaseRiders.Plan = Plan;
  if (typeof module !== 'undefined' && module.exports) module.exports = Plan;
})(typeof globalThis !== 'undefined' ? globalThis : this);
/* The walk: from one platform edge (strip) and one stop (visit) to the places of
   every passenger over time. Pure: no clock, no chance but the visit seed.
   Strip frame: u along the edge, v from the train side into the platform (the train
   is at v < 0). Metres, seconds, radians. All numbers below are ASSUMED. */
(function (root) {
  'use strict';

  const SIM = {
    dt: 0.1,
    edge: 0.35,         // a walker's centre stays r + edge from the platform edge
    edgeMin: 0.62,      // and never nearer than this (only a crossing may)
    back: 0.1,          // and r + back from the far side
    end: 1.0,           // a key at least this often while walking
    keyHead: 0.2, keySpeed: 0.2, keyErr: 0.012,
    lineV: 1.25,
    narrow: 2.8,        // a platform part shallower than this: the lines stand against the back
    lineAlong: 0.8, lineStep: 0.75, lineOut: 0.45, lineBack: 1.7,      // a line leaves this much free at the back, for who walks past
    backFrom: 2.2, backA: 0.8, backB: 1.55,   // walking along: from this far on, this far in from the back
    frontFrom: 1.6,     // shallow platform: from this far along, walk in front of the lines
    outV: 1.7,          // an alighter walks this far straight out
    clearV: 1.02,       // past this the doorway is free for the boarders
    insideOut: 0.5,     // state 5 from v < vd - this
    insideEnd: 1.0,     // a boarder walks on to v = vd - this
    outEvery: 1.0, inEvery: 1.2, margin: 0.3,
    arrive: 0.3,        // an exit is reached from max(arrive, r - 0.2) + arriveMore
    arriveMore: 0.1,
    look: 1.5,          // seconds of looking ahead for others
    lookFixed: 3,       // the same for people of an earlier visit (they never give way)
    brake: 1.25,        // braking is this much of acc
    stuckTime: 8, stuckGain: 0.3, stuckRetry: 2,
    lead: 330, tail: 5,
    angles: [0, 25, -25, 50, -50, 80, -80, 115, -115],
    anglesBack: [0, 30, -30, 60, -60, 90, -90, 135, -135, 180],   // out of the way of those who never give way
    speeds: [1, 0.55, 0.3],
    speedsWide: 2       // on a wide part only the first two are tried
  };

  const PI = Math.PI;
  const FACE_TRAIN = -PI / 2;

  function mix32(a, b) { let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0; h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16; return h >>> 0; }

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function turnTo(from, to) { let d = (to - from) % (2 * PI); if (d > PI) d -= 2 * PI; else if (d < -PI) d += 2 * PI; return d; }

  /* ---- the floor ---------------------------------------------------------- */

  function depthAt(strip, u) {
    const K = strip.K, d = strip.dep;
    const f = clamp(u / strip.len, 0, 1) * (K - 1);
    const i = Math.min(K - 2, Math.floor(f));
    return d[i] + (d[i + 1] - d[i]) * (f - i);
  }
  function vMin(r) { return Math.max(r + SIM.edge, SIM.edgeMin); }
  function vMax(strip, u, r) { return Math.max(vMin(r), depthAt(strip, u) - r - SIM.back); }

  function inBox(o, u, v, grow) {
    for (let i = 0; i < o.length; i += 6) {
      if (Math.abs(u - o[i]) < o[i + 2] + grow && Math.abs(v - o[i + 1]) < o[i + 3] + grow) return i;
    }
    return -1;
  }

  /* does the straight way from (u0, v0) to (u1, v1) go through box i grown by grow? Returns where (0..1) or -1 */
  function cuts(o, i, grow, u0, v0, u1, v1) {
    const g = grow - 0.01;
    let lo = 0, hi = 1;
    const du = u1 - u0, dv = v1 - v0;
    const au = o[i] - o[i + 2] - g, bu = o[i] + o[i + 2] + g, av = o[i + 1] - o[i + 3] - g, bv = o[i + 1] + o[i + 3] + g;
    if (Math.abs(du) < 1e-9) { if (u0 <= au || u0 >= bu) return -1; }
    else {
      let a = (au - u0) / du, b = (bu - u0) / du;
      if (a > b) { const t = a; a = b; b = t; }
      lo = Math.max(lo, a); hi = Math.min(hi, b);
    }
    if (Math.abs(dv) < 1e-9) { if (v0 <= av || v0 >= bv) return -1; }
    else {
      let a = (av - v0) / dv, b = (bv - v0) / dv;
      if (a > b) { const t = a; a = b; b = t; }
      lo = Math.max(lo, a); hi = Math.min(hi, b);
    }
    return lo < hi ? lo : -1;
  }

  /* ---- ways round boxes: corners of the grown boxes, and the shortest way over them ---- */

  function visible(o, grow, u0, v0, u1, v1) {
    for (let i = 0; i < o.length; i += 6) {
      // a walker nearer to a box than grow: the box counts only as far as where it stands
      const room = Math.max(Math.abs(u0 - o[i]) - o[i + 2], Math.abs(v0 - o[i + 1]) - o[i + 3]);
      if (cuts(o, i, Math.min(grow, room - 0.002), u0, v0, u1, v1) >= 0) return false;
    }
    return true;
  }

  function graph(strip, o, r) {
    const grow = r + 0.05, nodes = [];
    for (let i = 0; i < o.length; i += 6) {
      const hu = o[i + 2] + r + 0.09, hv = o[i + 3] + r + 0.09;
      for (let c = 0; c < 4; c++) {
        const u = o[i] + (c & 1 ? hu : -hu), v = o[i + 1] + (c & 2 ? hv : -hv);
        if (u < r || u > strip.len - r || v < vMin(r) - 0.01 || v > vMax(strip, u, r) + 0.01) continue;
        if (inBox(o, u, v, grow) >= 0) continue;
        nodes.push({ u, v, edges: [] });
      }
    }
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], d = Math.hypot(a.u - b.u, a.v - b.v);
      if (d > 30 || !visible(o, grow, a.u, a.v, b.u, b.v)) continue;
      a.edges.push(j, d); b.edges.push(i, d);
    }
    return { nodes, goals: new Map() };
  }

  /* how far each corner is from the goal */
  function distances(G, o, grow, gu, gv) {
    const N = G.nodes, n = N.length;
    const dist = new Float64Array(n).fill(Infinity), seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(N[i].u - gu, N[i].v - gv);
      if (d < 30 && visible(o, grow, N[i].u, N[i].v, gu, gv)) dist[i] = d;
    }
    for (;;) {
      let k = -1, least = Infinity;
      for (let i = 0; i < n; i++) if (!seen[i] && dist[i] < least) { least = dist[i]; k = i; }
      if (k < 0) return dist;
      seen[k] = 1;
      const e = N[k].edges;
      for (let j = 0; j < e.length; j += 2) if (least + e[j + 1] < dist[e[j]]) dist[e[j]] = least + e[j + 1];
    }
  }

  /* ---- the world ---------------------------------------------------------- */

  function Live(strip, visit, others, auto) {
    this.strip = strip;
    this.visit = visit;
    this.others = others || [];
    this.auto = !!auto;               // true: inside solve(), the doors follow the clock
    this.open = 0;
    this.shutting = false;
    this.done = false;
    this.rest = 0;
    this.stats = { steps: 0, crossLast: null, alightLast: [], boardFirst: [], gaveUp: 0, stuck: 0, minGap: 1 };   // minGap: the least room a walker left, at most 1 m

    const A = visit.agents;
    this.n = A.length;
    // who gets on comes when the people of the visit before have left, if there is time for it
    let clear = -Infinity;
    for (const T of this.others) clear = Math.max(clear, Math.min(T.t1 + 0.5, visit.a - 20));
    let first = visit.a - 1;
    this.agents = A.map((g, i) => {
      const born = g.role ? Math.max(g.ta, visit.notBefore, clear) : Infinity;
      if (g.role && born - 1 < first) first = born - 1;
      return {
        i, role: g.role, door: g.door, r: g.r, v0: g.v0, acc: g.acc, turn: g.turn, wide: g.wide ? 1 : 0,
        exit: g.exit, born,
        mode: g.role ? 'wait' : 'inside', u: 0, v: 0, h: g.role ? FACE_TRAIN : PI / 2, s: 0, dist: 0, state: g.role ? 0 : 5,
        lane: 0, line: 0, su: 0, sv: 0, gu: 0, gv: 0, best: 1e9, bestAt: 0, stuckUntil: -1, side: 0,
        face: FACE_TRAIN + ((mix32(visit.seed, 77 + i) % 1000) / 1000 - 0.5) * 0.5,
        via: 0, left: 0, moved: 0, cleared: false,
        view: { u: 0, v: 0, r: g.r, vu: 0, vv: 0, fixed: false, out: false }   // how others see it
      };
    });
    this.start = Math.max(first, visit.a - SIM.lead);
    this.tau = this.start;
    this.clockSteps = 0;
    this.doorList = [];
    this.setDoors(visit.doors);
    this.byDoor = this.doorList.map((d) => this.agents.filter((a) => a.door === d.j));
    // a shallow platform has room for one way only: each door uses the exit on its own side, so nobody meets head on
    let depths = 0;
    for (let i = 0; i < strip.K; i++) if (strip.dep[i] < SIM.narrow) depths++;
    this.shallow = depths > strip.K / 2;
    if (this.shallow) for (const a of this.agents) {
      const x = strip.exits, u = this.doorList[a.door].u;
      for (let k = 0; k < x.length / 2; k++) if (Math.abs(x[2 * k] - u) < Math.abs(x[2 * clamp(a.exit, 0, x.length / 2 - 1)] - u)) a.exit = k;
    }
    this.fixed = [];                  // people of earlier visits, at the end of the step
    this.wp = { u: 0, v: 0 };
    this.near = [];
    this.graphs = new Map();
  }

  Live.prototype.setDoors = function (doors) {
    const k = doors.length / 5;
    for (let j = 0; j < k; j++) {
      let d = this.doorList[j];
      if (!d) {
        d = this.doorList[j] = { j, lines: [[], []], lastIn: [-1e9, -1e9], lastOut: [-1e9, -1e9], nextLine: 0, blocked: false, busy: false };
        this.stats.alightLast[j] = null;
        this.stats.boardFirst[j] = null;
      }
      d.u = doors[5 * j]; d.w = doors[5 * j + 1]; d.lanes = doors[5 * j + 2]; d.vd = doors[5 * j + 3]; d.ok = doors[5 * j + 4];
    }
  };

  /* the train stands a little elsewhere than foreseen */
  Live.prototype.doors = function (doors) {
    this.setDoors(doors);
    for (const d of this.doorList) for (let L = 0; L < 2; L++) this.placeLine(d, L);
    for (const a of this.agents) {
      const d = this.doorList[a.door];
      if (a.mode === 'go' || a.mode === 'inside') a.lane = this.laneU(d, a, a.line);
    }
  };

  Live.prototype.laneU = function (d, a, L) {
    if (d.lanes < 2 || a.wide) return d.u;
    return d.u + (L ? 1 : -1) * d.w / 4;
  };

  /* the places of one line of a door, clear of boxes and of all other places */
  Live.prototype.placeLine = function (d, L) {
    const strip = this.strip, q = d.lines[L], sgn = L ? 1 : -1;
    const taken = [];
    for (const e of this.doorList) for (let m = 0; m < 2; m++) {
      if (e === d && m === L) continue;
      for (const b of e.lines[m]) taken.push(b);
    }
    let u = clamp(d.u + sgn * (d.w / 2 + SIM.lineOut), 0.3, strip.len - 0.3), v = null, along = false;
    let prev = null;
    for (const a of q) {
      const lo = vMin(a.r), grow = a.r + 0.05;
      if (v === null) v = depthAt(strip, u) < SIM.narrow ? vMax(strip, u, a.r) : Math.max(lo, SIM.lineV + a.r);
      let found = false;
      for (let n = 0; n < 700 && !found; n++) {
        const bend = depthAt(strip, u) < SIM.narrow ? vMax(strip, u, a.r)
          : Math.min(vMax(strip, u, a.r), Math.max(SIM.lineV + a.r, depthAt(strip, u) - SIM.lineBack));
        const pu = clamp(u, a.r, strip.len - a.r), pv = clamp(along ? bend : v, lo, bend);
        let ok = inBox(strip.obs, pu, pv, grow) < 0;
        if (ok && prev) {
          const gap = Math.max(along ? SIM.lineAlong : SIM.lineStep, a.r + prev.r + 0.1);
          if (Math.hypot(pu - prev.su, pv - prev.sv) < gap - 1e-6) ok = false;
        }
        if (ok) for (const b of taken) {
          const gap = a.r + b.r + 0.08;
          if (Math.abs(pu - b.su) < gap && Math.hypot(pu - b.su, pv - b.sv) < gap) { ok = false; break; }
        }
        if (ok) { a.su = pu; a.sv = pv; found = true; break; }
        if (!along) {
          v += 0.05;
          if (v > bend) { along = true; v = bend; }
        } else {
          u += sgn * 0.05;
          if (u < a.r || u > strip.len - a.r) break;
        }
      }
      if (!found) { a.su = clamp(u, a.r, strip.len - a.r); a.sv = Math.max(lo, v === null ? lo : v); }
      prev = a;
      a.bestAt = this.tau; a.best = 1e9;
    }
  };

  Live.prototype.leaveLine = function (a) {
    const d = this.doorList[a.door], q = d.lines[a.line], k = q.indexOf(a);
    if (k >= 0) { q.splice(k, 1); this.placeLine(d, a.line); }
  };

  Live.prototype.exitGoal = function (a) {
    const x = this.strip.exits, k = clamp(a.exit, 0, x.length / 2 - 1);
    const u = clamp(x[2 * k], a.r, this.strip.len - a.r);
    a.gu = u; a.gv = clamp(x[2 * k + 1], vMin(a.r), vMax(this.strip, u, a.r));
  };

  Live.prototype.toExit = function (a) {
    a.mode = 'exit';
    a.state = 1;
    a.stuckUntil = -1;
    this.exitGoal(a);
    a.best = 1e9; a.bestAt = this.tau;
  };

  Live.prototype.giveUp = function (a) {
    this.stats.gaveUp++;
    if (a.mode === 'wait') { a.mode = 'done'; return; }
    this.leaveLine(a);
    this.toExit(a);
  };

  Live.prototype.gone = function (a, state) {
    a.s = 0;
    // who goes away at an exit stands in the way for one more step, so that the recording has no overlap
    if (state === 0) { a.mode = 'leaving'; a.left = this.clockSteps; return; }
    a.mode = 'done';
    a.state = state;
  };

  Live.prototype.drawn = function (a) { return a.state >= 1 && a.state <= 4; };

  /* is (u, v) free of people for a circle of r? */
  Live.prototype.freeSpot = function (u, v, r, self) {
    for (const b of this.agents) {
      if (b === self || !this.drawn(b)) continue;
      const R = r + b.r + 0.04;
      if (Math.hypot(u - b.u, v - b.v) < R) return false;
    }
    for (const f of this.fixed) {
      // the nearest it comes in the next seconds
      const R = r + f.r + 0.15, w = f.vu * f.vu + f.vv * f.vv;
      const t = w > 1e-6 ? clamp(((u - f.u) * f.vu + (v - f.v) * f.vv) / w, 0, 3.5) : 0;
      if (Math.hypot(u - f.u - f.vu * t, v - f.v - f.vv * t) < R) return false;
    }
    return true;
  };

  Live.prototype.spawn = function (a) {
    this.exitGoal(a);
    const eu = a.gu, ev = a.gv;
    const tries = [0, -0.8, 0.8, -1.6, 1.6];
    for (const off of tries) {
      const u = clamp(eu + off, a.r, this.strip.len - a.r), v = clamp(ev, vMin(a.r), vMax(this.strip, u, a.r));
      if (inBox(this.strip.obs, u, v, a.r + 0.05) >= 0 || !this.freeSpot(u, v, a.r, a)) continue;
      const d = this.doorList[a.door];
      a.u = u; a.v = v; a.state = 1; a.mode = 'queue';
      a.line = d.lines[0].length <= d.lines[1].length ? 0 : 1;
      a.lane = this.laneU(d, a, a.line);
      d.lines[a.line].push(a);
      this.placeLine(d, a.line);
      a.h = Math.atan2(a.sv - v, a.su - u);
      return;
    }
  };

  /* seconds a boarder needs from where it is until it is inside */
  Live.prototype.needIn = function (a, d) {
    const mouth = vMin(a.r), lane = a.lane;
    const way = Math.hypot(a.u - lane, a.v - mouth) + Math.max(0, mouth - (d.vd - SIM.insideOut));
    return way / a.v0 + a.v0 / a.acc + 0.3 + SIM.margin;
  };

  Live.prototype.needOut = function (a, d) {
    return (vMin(a.r) - (d.vd - SIM.insideOut)) / a.v0 + a.v0 / (2 * a.acc) + SIM.margin;
  };

  /* may a start through door d on its lane, as far as the others in the same door go? */
  Live.prototype.doorRoom = function (a, d, v) {
    for (const b of this.byDoor[a.door]) {
      if (b === a || (b.mode !== 'in' && b.mode !== 'out')) continue;
      if (a.wide || b.wide) return false;
      const du = Math.abs(a.lane - b.lane), R = a.r + b.r;
      if (du >= R + 0.01) continue;
      if (du > 0.05) return false;                 // two big ones: one after the other
      if (Math.abs(v - b.v) < R + 0.12) return false;
    }
    return true;
  };

  /* nobody else stands or walks where a would cross, from the door out to the mouth */
  Live.prototype.mouthClear = function (a) {
    const top = vMin(a.r);
    for (const b of this.agents) {
      if (b === a || !this.drawn(b) || b.mode === 'in' || b.mode === 'out') continue;
      const R = a.r + b.r + 0.05;
      if (Math.abs(b.u - a.lane) < R && Math.hypot(b.u - a.lane, Math.max(0, b.v - top)) < R) return false;
    }
    for (const f of this.fixed) {
      const R = a.r + f.r + 0.1;
      for (let t = 0; t <= 1.6; t += 0.4) {
        const u = f.u + f.vu * t, v = f.v + f.vv * t;
        if (Math.hypot(u - a.lane, Math.max(0, v - top)) < R) return false;
      }
    }
    return true;
  };

  /* who may begin what at each door */
  Live.prototype.doorsStep = function () {
    const tau = this.tau, V = this.visit;
    const opened = this.auto ? tau >= V.open0 : this.open >= 0.9;
    for (const d of this.doorList) {
      let pending = 0, inside = 0, crossing = 0, wideIn = 0;
      d.blocked = !d.ok && (opened || this.shutting);
      d.busy = false;
      const own = this.byDoor[d.j];
      for (const a of own) {
        if (a.mode === 'in') { crossing++; if (a.wide) wideIn++; }
        if (a.role) continue;
        if (a.mode === 'inside') {
          inside++; pending++;
          if (this.shutting || (this.auto && tau + this.needOut(a, d) > V.close0)) d.blocked = true;
        } else if (!a.cleared && (a.mode === 'out' || a.mode === 'clear' || a.mode === 'exit')) pending++;
      }

      // alighters first
      if (inside && opened && !this.shutting && d.ok) {
        for (const a of own) {
          if (a.mode !== 'inside') continue;
          if (this.auto && tau + this.needOut(a, d) > V.close0) continue;
          const L = d.lanes < 2 || a.wide ? 0 : (d.lastOut[0] <= d.lastOut[1] ? 0 : 1);
          const lane = this.laneU(d, a, L);
          if (tau < d.lastOut[d.lanes < 2 || a.wide ? 0 : L] + SIM.outEvery - 1e-6) break;
          a.lane = lane; a.line = L;
          const v = d.vd - SIM.insideOut;
          if (!this.doorRoom(a, d, v) || !this.mouthClear(a)) break;
          a.mode = 'out'; a.state = 4; a.u = lane; a.v = v; a.s = a.v0 * 0.5; a.h = PI / 2;
          d.lastOut[L] = tau;
          if (d.lanes < 2 || a.wide) d.lastOut[1] = tau;
          a.born = tau;
          break;                                   // one a step
        }
      }

      // nobody boards before the last alighter is out
      const off = pending === 0;
      d.busy = opened && !this.shutting && (pending > 0 || crossing > 0 || d.lines[0].length > 0 || d.lines[1].length > 0);
      for (let L = 0; L < 2; L++) {
        const q = d.lines[L];
        for (let k = q.length - 1; k >= 0; k--) {
          const a = q[k];
          if (this.shutting || d.blocked || (this.auto && tau + this.needIn(a, d) > V.close0)) this.giveUp(a);
        }
      }
      if (!off || !opened || this.shutting || !d.ok) continue;
      for (let n = 0; n < 2; n++) {
        const L = (d.nextLine + n) % 2, q = d.lines[L];
        if (!q.length) continue;
        const reach = Math.hypot(q[0].su - d.u, q[0].sv - SIM.edgeMin) + 0.8;
        let a = null;
        for (const b of q) if (Math.hypot(b.u - d.u, b.v - SIM.edgeMin) <= reach) { a = b; break; }
        if (!a) continue;
        const slot = d.lanes < 2 || a.wide ? 0 : L;
        if (tau < d.lastIn[slot] + SIM.inEvery - 1e-6) continue;
        // half a beat after the other lane
        if (tau < d.lastIn[1 - slot] + SIM.inEvery / 2 - 1e-6) continue;
        let room = true;
        for (const b of own) {
          if (b.mode !== 'go' && b.mode !== 'in') continue;
          if (a.wide || b.wide || d.lanes < 2) { if (b.mode === 'go' || d.lanes >= 2) room = false; }
          else if (b.mode === 'go' && b.line === L) room = false;
        }
        if (!room) continue;
        this.leaveLine(a);
        a.mode = 'go'; a.state = 1; a.line = L; a.lane = this.laneU(d, a, L);
        a.best = 1e9; a.bestAt = tau; a.via = 0; a.stuckUntil = -1;
        d.lastIn[slot] = tau;
        if (d.lanes < 2 || a.wide) d.lastIn[1] = d.lastIn[0] = tau;
        d.nextLine = 1 - L;
        break;
      }
    }
  };

  /* ---- walking ------------------------------------------------------------ */

  /* is the place (u, v) allowed for walker a, coming from where it stands now? Returns the smallest gap or -1e9 */
  Live.prototype.gapAt = function (a, u, v) {
    let least = 1e9;
    for (const b of this.near) {
      const R = a.r + b.r;
      const dx = u - b.u, dy = v - b.v;
      if (dx > R + 0.3 || dx < -R - 0.3 || dy > R + 0.3 || dy < -R - 0.3) continue;
      const d = Math.hypot(dx, dy), gap = d - R;
      if (gap < (b.fixed ? 0.03 : 0.003) && d < Math.hypot(a.u - b.u, a.v - b.v) - 1e-7) return -1e9;
      if (gap < least) least = gap;
    }
    // the way out of a door belongs to who is coming out of it
    for (const b of this.near) {
      if (!b.out) continue;
      const R = a.r + b.r + 0.01, top = vMin(b.r);
      if (b.v >= top) continue;
      const d = Math.hypot(u - b.u, v - clamp(v, b.v, top));
      if (d < R && d < Math.hypot(a.u - b.u, a.v - clamp(a.v, b.v, top)) - 1e-7) return -1e9;
    }
    return least;
  };

  Live.prototype.gather = function (a) {
    const near = this.near;
    near.length = 0;
    for (const b of this.agents) {
      if (b === a || !this.drawn(b)) continue;
      if (Math.abs(b.u - a.u) > 3.5 || Math.abs(b.v - a.v) > 3.5) continue;
      const w = b.view;
      w.u = b.u; w.v = b.v; w.vu = b.s * Math.cos(b.h); w.vv = b.s * Math.sin(b.h); w.out = b.mode === 'out';
      near.push(w);
    }
    for (const f of this.fixed) {
      if (Math.abs(f.u - a.u) > 5 || Math.abs(f.v - a.v) > 5) continue;
      near.push(f);
    }
    return near;
  };

  /* seconds until a, going at (vu, vv), touches b; 99: never */
  function hitTime(a, b, vu, vv) {
    const px = b.u - a.u, py = b.v - a.v, wx = b.vu - vu, wy = b.vv - vv, R = a.r + b.r + 0.02;
    const c = px * px + py * py - R * R, q = px * wx + py * wy;
    if (q >= 0) return 99;
    if (c <= 0) return 0;
    const w = wx * wx + wy * wy, disc = q * q - w * c;
    if (disc <= 0) return 99;
    return (-q - Math.sqrt(disc)) / w;
  }

  Live.prototype.threatened = function (a) {
    for (const f of this.fixed) {
      if (Math.abs(f.u - a.u) > 5 || Math.abs(f.v - a.v) > 5) continue;
      if (hitTime(a, f, a.s * Math.cos(a.h), a.s * Math.sin(a.h)) < SIM.lookFixed) return true;
    }
    return false;
  };

  /* one walker moves towards (gu, gv). stop: it must come to rest there */
  Live.prototype.walk = function (a, gu, gv, stop) {
    const strip = this.strip, dt = SIM.dt;
    const togo = Math.hypot(gu - a.u, gv - a.v);
    const near = this.gather(a);
    const fixedNear = this.fixed.length > 0 && this.threatened(a);
    const slide = !fixedNear && stop && togo < 0.3;
    let wantH, wantS;

    if (stop && togo < 0.015 && !fixedNear) { a.s = 0; return togo; }
    // a long way along the platform is walked at the back, behind the lines; the two directions a little apart
    let au = gu, av = gv;
    const depth = depthAt(strip, a.u), way = gu - a.u;
    if (depth >= SIM.narrow && Math.abs(way) > SIM.backFrom) {
      const sgn = way > 0 ? 1 : -1;
      const vb = Math.min(vMax(strip, a.u, a.r), depth - (sgn > 0 ? SIM.backA : SIM.backB));
      au = a.u + sgn * (a.v < vb - 0.8 ? 0.35 : 3);
      av = vb;
      // not into the furniture: a free place a bit further on, else the goal itself
      for (let n = 0; inBox(strip.obs, au, av, a.r + 0.1) >= 0; n++) {
        au += sgn * 0.6;
        if (n > 8 || (gu - au) * sgn < 0) { au = gu; av = gv; break; }
      }
    }
    // on a shallow platform it is walked in front of the lines, which stand at the back
    if (this.shallow && Math.abs(way) > SIM.frontFrom) {
      au = a.u + (way > 0 ? 0.7 : -0.7);
      av = this.frontV(a);
      if (inBox(strip.obs, au, av, a.r + 0.1) >= 0) { au = gu; av = gv; }
    }
    const wp = this.wayPoint(a, au, av);
    const du = wp.u - a.u, dv = wp.v - a.v;
    const aim = Math.atan2(dv, du);
    let vfree = a.v0;
    if (stop && !fixedNear) vfree = Math.min(vfree, Math.sqrt(2 * a.acc * togo) * 0.9 + 0.03);

    if (slide) {
      wantH = aim; wantS = vfree;
    } else {
      // try the wished way, ways beside it, slower, and standing
      const acc = a.acc;
      let best = 1e9;
      wantH = aim; wantS = 0;
      let soonest = 99;
      for (const b of near) { const t = hitTime(a, b, 0, 0); if (b.fixed && t < soonest) soonest = t; }
      best = 1.3 + (soonest < SIM.lookFixed ? 4 * (1 - soonest / SIM.lookFixed) : 0);
      const doors = this.doorList;
      const tried = depthAt(strip, a.u) < SIM.narrow ? SIM.speeds.length : SIM.speedsWide;
      for (let m = 0; m < tried; m++) {
        const s = vfree * SIM.speeds[m];
        const angles = fixedNear ? SIM.anglesBack : SIM.angles;
        for (let k = 0; k < angles.length; k++) {
          const off = angles[k] * PI / 180;
          const h = aim + off;
          const vu = s * Math.cos(h), vv = s * Math.sin(h);
          let cost = 1 - (s * Math.cos(off)) / a.v0 + 0.16 * Math.abs(off) + 0.12 * Math.abs(turnTo(a.h, h));
          if (off < 0) cost += 0.02;                 // all pass on the same side
          if (cost >= best) continue;
          // the floor and the boxes, a little way ahead
          const ahead = Math.min(s * 0.7, Math.max(togo, 0.1));
          const lu = a.u + Math.cos(h) * ahead, lv = a.v + Math.sin(h) * ahead;
          if (lu < a.r - 0.001 && lu < a.u) continue;
          if (lu > strip.len - a.r + 0.001 && lu > a.u) continue;
          if ((lv < vMin(a.r) - 0.02 && lv < a.v) || (lv > vMax(strip, clamp(lu, 0, strip.len), a.r) + 0.02 && lv > a.v)) continue;
          if (inBox(strip.obs, lu, lv, a.r + 0.03) >= 0 && inBox(strip.obs, a.u, a.v, a.r + 0.03) < 0) continue;
          let worst = 0;
          for (const b of near) {
            const t = hitTime(a, b, vu, vv);
            const look = b.fixed ? SIM.lookFixed : SIM.look;
            if (t >= look) continue;
            if (t < s / (2 * acc) + dt && !b.fixed) { worst = 99; break; }
            const pen = (b.fixed ? 4 : 1.2) * (1 - t / look);
            if (pen > worst) worst = pen;
          }
          cost += worst;
          if (cost >= best) continue;
          // not through a door mouth where others are getting off
          for (const d of doors) {
            if (d.busy && d.j !== a.door && Math.abs(lu - d.u) < d.w / 2 + a.r && lv < vMin(a.r) + 0.5) { cost += 0.25; break; }
          }
          if (cost < best) { best = cost; wantH = h; wantS = s; }
        }
      }
    }

    // turn and speed up or brake, no faster than the body can
    const err = turnTo(a.h, wantH);
    const most = a.turn * dt;
    if (wantS > 0) a.h += clamp(err, -most, most);
    const left = Math.abs(turnTo(a.h, wantH));
    let target = wantS;
    if (!slide && left > 0.5) target = Math.min(target, a.v0 * Math.max(0.08, Math.cos(left)));
    let s = target > a.s ? Math.min(target, a.s + a.acc * dt) : Math.max(target, a.s - SIM.brake * a.acc * dt);
    const dir = slide ? aim : a.h;
    const lo = vMin(a.r);
    const tries = [s, s * 0.6, s * 0.25];
    for (let t = 0; t < tries.length; t++) {
      let step = tries[t] * dt;
      if (slide) step = Math.min(step, togo);
      if (step <= 1e-5) break;
      let u = a.u + Math.cos(dir) * step, v = a.v + Math.sin(dir) * step;
      u = clamp(u, Math.min(a.r, a.u), Math.max(strip.len - a.r, a.u));
      v = clamp(v, Math.min(lo, a.v), Math.max(vMax(strip, u, a.r), a.v));
      if (inBox(strip.obs, u, v, a.r + 0.02) >= 0 && inBox(strip.obs, a.u, a.v, a.r + 0.02) < 0) continue;
      const gap = this.gapAt(a, u, v);
      if (gap <= -1e8) continue;
      if (gap < this.stats.minGap) this.stats.minGap = gap;
      const moved = Math.hypot(u - a.u, v - a.v);
      a.u = u; a.v = v; a.dist += moved; a.s = moved / dt;
      return Math.hypot(gu - u, gv - v);
    }
    a.s = 0;
    return togo;
  };

  /* the next place to walk to on the way to (gu, gv): the goal itself, or a corner */
  Live.prototype.wayPoint = function (a, gu, gv) {
    const out = this.wp;
    out.u = gu; out.v = gv;
    const o = this.strip.obs;
    if (!o.length) return out;
    const r = Math.ceil(a.r * 20 - 1e-6) / 20, grow = r + 0.05;
    if (inBox(o, gu, gv, grow) >= 0 || visible(o, grow, a.u, a.v, gu, gv)) return out;
    let G = this.graphs.get(r);
    if (!G) this.graphs.set(r, G = graph(this.strip, o, r));
    const gk = Math.round(gu * 4) + ',' + Math.round(gv * 4);
    let dist = G.goals.get(gk);
    if (!dist) G.goals.set(gk, dist = distances(G, o, grow, gu, gv));
    const N = G.nodes;
    let best = Infinity;
    for (let i = 0; i < N.length; i++) {
      if (dist[i] >= best) continue;
      const here = Math.hypot(N[i].u - a.u, N[i].v - a.v);
      if (here < 0.12 || here + dist[i] >= best || !visible(o, grow, a.u, a.v, N[i].u, N[i].v)) continue;
      best = here + dist[i]; out.u = N[i].u; out.v = N[i].v;
    }
    return out;
  };

  /* someone who does not give way is about to walk into a: a quick step out of the way */
  Live.prototype.stepAside = function (a) {
    let f = null, least = 1.2;
    for (const g of this.fixed) {
      const du = a.u - g.u, dv = a.v - g.v, w = g.vu * g.vu + g.vv * g.vv;
      if (du * g.vu + dv * g.vv <= 0) continue;
      // where it will be nearest in the next second
      const t = clamp((du * g.vu + dv * g.vv) / w, 0, 1.1);
      if (Math.hypot(du - g.vu * t, dv - g.vv * t) - a.r - g.r > 0.08) continue;
      const gap = Math.hypot(du, dv) - a.r - g.r;
      if (gap < least) { least = gap; f = g; }
    }
    if (!f) return false;
    this.gather(a);
    const strip = this.strip, away = Math.atan2(a.v - f.v, a.u - f.u), going = Math.atan2(f.vv, f.vu);
    const side = turnTo(going, away) >= 0 ? 1 : -1, step = a.v0 * SIM.dt;
    for (const h of [going + side * PI / 2, going + side * PI / 4, away, going - side * PI / 2, going + side * 3 * PI / 4, going]) {
      const u = a.u + Math.cos(h) * step, v = a.v + Math.sin(h) * step;
      if (u < a.r || u > strip.len - a.r || v < vMin(a.r) || v > vMax(strip, u, a.r)) continue;
      if (inBox(strip.obs, u, v, a.r + 0.02) >= 0 || this.gapAt(a, u, v) <= -1e8) continue;
      a.u = u; a.v = v; a.dist += step; a.s = a.v0;
      a.h += clamp(turnTo(a.h, h), -a.turn * SIM.dt, a.turn * SIM.dt);
      a.state = 1;
      return true;
    }
    return false;
  };

  /* the way past the lines on a shallow platform */
  Live.prototype.frontV = function (a) {
    return Math.max(vMin(a.r), depthAt(this.strip, a.u) - SIM.back - 2 * a.r - 0.35);
  };

  /* standing: turn towards dir */
  Live.prototype.face = function (a, dir) {
    a.s = 0;
    const err = turnTo(a.h, dir), most = a.turn * SIM.dt * 0.6;
    if (Math.abs(err) > 0.02) a.h += clamp(err, -most, most);
  };

  /* true while the agent waits because it could not get on */
  Live.prototype.resting = function (a, togo) {
    const tau = this.tau;
    if (a.stuckUntil >= 0) {
      if (tau < a.stuckUntil && !(this.fixed.length && this.threatened(a))) return true;
      a.stuckUntil = -1; a.best = 1e9; a.bestAt = tau;
      return false;
    }
    if (togo < a.best - SIM.stuckGain) { a.best = togo; a.bestAt = tau; return false; }
    if (tau - a.bestAt > SIM.stuckTime) {
      this.stats.stuck++;
      a.stuckUntil = tau + SIM.stuckRetry;
      // try the other way out
      if (a.mode === 'exit') { a.exit = this.otherExit(a); this.exitGoal(a); }
      return true;
    }
    return false;
  };

  Live.prototype.otherExit = function (a) {
    const n = this.strip.exits.length / 2;
    return n > 1 && !this.shallow ? (a.exit + 1) % n : a.exit;
  };

  Live.prototype.move = function (a) {
    const d = this.doorList[a.door], dt = SIM.dt;
    if (a.mode === 'out' || a.mode === 'in') { this.cross(a, d); return; }
    if (this.fixed.length && this.stepAside(a)) return;
    if (a.mode === 'queue') {
      const togo = Math.hypot(a.su - a.u, a.sv - a.v);
      const threat = this.fixed.length > 0 && this.threatened(a);
      if (togo < (a.state === 3 ? 0.12 : 0.05) && !threat) { a.state = 3; a.best = 1e9; a.bestAt = this.tau; this.face(a, a.face); return; }
      if (a.stuckUntil >= 0 || togo > 0.5) { if (this.resting(a, togo)) { a.state = 2; this.face(a, a.face); return; } }
      a.state = 1;
      this.walk(a, a.su, a.sv, true);
      return;
    }
    if (a.mode === 'go') {
      const mouth = vMin(a.r), off = Math.abs(a.u - a.lane);
      const V = this.visit;
      const inTime = !this.auto || this.tau + (a.v - (d.vd - SIM.insideOut)) / a.v0 + a.v0 / (2 * a.acc) + SIM.margin <= V.close0;
      if (this.shutting || d.blocked || !inTime || (this.auto && this.tau + this.needIn(a, d) > V.close0 + SIM.margin)) {
        this.stats.gaveUp++; this.toExit(a); return;
      }
      if (off <= 0.04 && a.v <= mouth + 0.06) {
        if (this.doorRoom(a, d, a.v) ) {
          a.mode = 'in'; a.state = a.v < mouth ? 4 : 1;
          this.cross(a, d);
          return;
        }
        a.state = 2; this.face(a, FACE_TRAIN); return;
      }
      // first to a spot in front of the lane, then straight up to the door
      if (!a.via && Math.hypot(a.u - a.lane, a.v - (mouth + 0.4)) < 0.2) a.via = 1;
      if (a.via && off > 0.3) a.via = 0;
      const gv = a.via || (off < 0.08 && a.v < mouth + 0.5) ? mouth : mouth + 0.4;
      const togo = Math.hypot(a.lane - a.u, mouth - a.v);
      if (this.resting(a, togo)) { a.state = 2; this.face(a, FACE_TRAIN); return; }
      a.state = 1;
      this.walk(a, a.lane, gv, true);
      return;
    }
    if (a.mode === 'clear') {
      const gv = this.shallow ? Math.max(1.15, this.frontV(a))
        : Math.max(1.2, Math.min(SIM.outV, vMax(this.strip, a.lane, a.r)));
      if ((a.cleared && (a.v > gv - 0.15 || this.tau - a.born > 4)) || this.tau - a.born > 12) { this.toExit(a); }
      else {
        a.state = 1;
        if (this.shallow) this.exitGoal(a);
        // on a shallow platform it turns towards its exit while still coming out
        const turn = this.shallow && a.v > vMin(a.r) + 0.1 ? Math.sign(a.gu - a.u) * 0.6 : 0;
        this.walk(a, a.lane + turn, gv, false);
        return;
      }
    }
    if (a.mode === 'exit') {
      const togo = Math.hypot(a.gu - a.u, a.gv - a.v);
      if (togo < Math.max(SIM.arrive, a.r - 0.2) + SIM.arriveMore || (togo < 1.1 && a.stuckUntil >= 0)) { this.gone(a, 0); return; }
      if (this.resting(a, togo)) { a.state = 2; a.s = 0; return; }
      a.state = 1;
      this.walk(a, a.gu, a.gv, false);
    }
  };

  /* through the door, straight along the lane */
  Live.prototype.cross = function (a, d) {
    const dt = SIM.dt, out = a.mode === 'out';
    const sign = out ? 1 : -1;
    let s = Math.min(a.v0, a.s + a.acc * dt);
    s = Math.max(s, Math.min(a.v0, 0.35));
    // doors closing early (a driven train): move towards the middle
    let u = a.u;
    if (!this.auto && this.shutting && (a.state === 4)) u += clamp(d.u - a.u, -0.3 * dt, 0.3 * dt);
    else u += clamp(a.lane - a.u, -0.3 * dt, 0.3 * dt);
    let v = a.v + sign * s * dt;
    // keep clear of others in the door and at the mouth
    for (const b of this.agents) {
      if (b === a || !this.drawn(b)) continue;
      const R = a.r + b.r + 0.003;
      const du = u - b.u;
      if (du >= R || du <= -R) continue;
      const nd = Math.hypot(du, v - b.v);
      if (nd >= R || nd >= Math.hypot(a.u - b.u, a.v - b.v)) continue;
      // as far as there is room
      const need = Math.sqrt(R * R - du * du);
      const lim = b.v - sign * need;
      v = out ? Math.max(a.v, Math.min(v, lim)) : Math.min(a.v, Math.max(v, lim));
      if (Math.hypot(u - b.u, v - b.v) < Math.min(R, Math.hypot(a.u - b.u, a.v - b.v)) - 1e-7) { u = a.u; v = a.v; }
    }
    const moved = Math.hypot(u - a.u, v - a.v);
    a.s = moved / dt; a.dist += moved; a.u = u; a.v = v;
    a.moved = this.clockSteps;
    a.h += clamp(turnTo(a.h, sign * PI / 2), -a.turn * dt, a.turn * dt);
    const mouth = vMin(a.r);
    if (out) {
      if (v >= mouth) { a.mode = 'clear'; a.state = 1; a.best = 1e9; a.bestAt = this.tau; }
      else a.state = 4;
    } else {
      if (v < d.vd - SIM.insideOut) this.gone(a, 5);
      // a little early, so that no place between two keys is near the train without saying so
      else a.state = v < mouth + 0.15 ? 4 : 1;
    }
  };

  /* the people of earlier visits at time t */
  Live.prototype.seeOthers = function (t) {
    const F = this.fixed;
    F.length = 0;
    for (const T of this.others) {
      if (t < T.t0 - 2 || t > T.t1 + 0.5) continue;
      if (!T.hint) T.hint = [];
      for (let i = 0; i < T.n; i++) {
        const o = sample(T, i, t, T.hint[i] || (T.hint[i] = {}));
        if (o.state < 1 || o.state > 4) continue;
        F.push({ u: o.u, v: o.v, r: T.r ? T.r[i] : 0.35, vu: o.speed * Math.cos(o.head), vv: o.speed * Math.sin(o.head), fixed: true, out: false });
      }
    }
  };

  /* one step of SIM.dt */
  Live.prototype.tick = function () {
    this.clockSteps++;
    this.tau = this.start + this.clockSteps * SIM.dt;
    this.stats.steps++;
    const tau = this.tau, V = this.visit;
    if (this.auto) {
      this.open = tau >= V.open0 && tau < V.close0 ? 1 : 0;
      this.shutting = tau >= V.close0;
    }
    if (tau > V.end && (this.auto || this.open <= 0)) {
      for (const a of this.agents) {
        if (a.mode === 'done') continue;
        if (this.drawn(a)) { a.state = 0; a.s = 0; }
        a.mode = 'done';
      }
      this.done = true;
      return;
    }
    if (this.others.length) this.seeOthers(tau);
    this.doorsStep();
    // those in a doorway first, then those getting off, then those getting on
    for (const a of this.agents) if (a.mode === 'out' || a.mode === 'in') this.move(a);
    for (let role = 0; role < 2; role++) {
      for (const a of this.agents) {
        if (a.role !== role) continue;
        if (a.mode === 'clear' || a.mode === 'exit' || a.mode === 'queue' || a.mode === 'go') {
          // one that just left the doorway has had its move
          if (!(a.mode === 'clear' && a.state === 1 && a.moved === this.clockSteps)) this.move(a);
        }
      }
    }
    for (const a of this.agents) {
      if (a.mode === 'wait' && tau >= a.born) {
        if (this.shutting || (this.auto && tau > V.close0)) this.giveUp(a);
        else this.spawn(a);
      }
    }
    for (const a of this.agents) if (a.mode === 'leaving' && a.left < this.clockSteps) { a.mode = 'done'; a.state = 0; }
    const G = this.stats;
    for (const a of this.agents) {
      if (!this.drawn(a)) continue;
      if (a.state === 4) G.crossLast = tau;
      if (!a.role && !a.cleared && a.v > SIM.clearV) { a.cleared = true; G.alightLast[a.door] = tau; }
      if (a.role && a.v < 0.6 && !a.cleared) { a.cleared = true; if (G.boardFirst[a.door] === null) G.boardFirst[a.door] = tau; }
    }
    let live = false;
    for (const a of this.agents) if (a.mode !== 'done') { live = true; break; }
    this.done = !live;
  };

  Live.prototype.step = function (dt, open, shutting) {
    this.open = open;
    this.shutting = !!shutting;
    this.rest += dt;
    while (this.rest >= SIM.dt - 1e-9) {
      this.rest -= SIM.dt;
      this.tick();
    }
    return this;
  };

  Live.prototype.get = function (i, out) {
    out = out || {};
    const a = this.agents[i];
    out.u = a.u; out.v = a.v; out.dist = a.dist; out.head = a.h; out.speed = a.s; out.state = a.state; out.k = 0;
    return out;
  };

  /* take over from recorded tracks at tau */
  Live.from = function (strip, visit, tracks, tau) {
    const L = new Live(strip, visit);
    L.clockSteps = Math.max(0, Math.round((tau - L.start) / SIM.dt));
    L.start = tau - L.clockSteps * SIM.dt;
    L.tau = tau;
    const o = {};
    const queued = [];
    for (const a of L.agents) {
      const k0 = tracks.off[a.i], k1 = tracks.off[a.i + 1];
      if (k0 === k1 || tau < tracks.keys[6 * k0]) continue;       // not yet
      sample(tracks, a.i, tau, o);
      const d = L.doorList[a.door];
      if (o.state === 0 || o.state === 5) {
        // gone for good, unless it is an alighter still inside
        if (!a.role && o.state === 5) continue;
        a.mode = 'done'; a.state = o.state; continue;
      }
      a.u = o.u; a.v = o.v; a.h = o.head; a.s = o.speed; a.dist = o.dist; a.state = o.state;
      a.born = tau;
      let lane = 0;
      if (d.lanes >= 2 && !a.wide) lane = a.u < d.u ? 0 : 1;
      a.line = lane; a.lane = L.laneU(d, a, lane);
      if (o.state === 4) a.mode = a.role ? 'in' : 'out';
      else if (!a.role) {
        if (a.v < 1.2 && Math.abs(a.u - a.lane) < 0.1 && Math.sin(a.h) > 0.7) a.mode = 'clear';
        else L.toExit(a);
      } else {
        // where is it going? look at where the recording takes it next
        let end = tracks.keys[6 * (k1 - 1) + 5];
        if (end === 5 && Math.abs(a.u - a.lane) < 0.5 && a.v < 1.6 && a.state !== 3) a.mode = 'go';
        else if (end === 5 || tau < visit.open0) queued.push(a);
        else L.toExit(a);
        a.state = o.state;
      }
      a.best = 1e9; a.bestAt = tau;
    }
    queued.sort((a, b) => Math.abs(a.u - L.doorList[a.door].u) + a.v - Math.abs(b.u - L.doorList[b.door].u) - b.v);
    for (const a of queued) {
      const d = L.doorList[a.door];
      a.line = a.u < d.u ? 0 : 1;
      a.lane = L.laneU(d, a, a.line);
      a.mode = 'queue';
      d.lines[a.line].push(a);
    }
    for (const d of L.doorList) {
      for (let m = 0; m < 2; m++) {
        L.placeLine(d, m);
        for (const a of d.lines[m]) if (a.state === 3) { a.su = a.u; a.sv = a.v; }
      }
    }
    return L;
  };

  /* ---- recording ---------------------------------------------------------- */

  function Recorder(n) {
    this.list = [];
    for (let i = 0; i < n; i++) this.list.push({ keys: [], last: null, prev: null, held: [] });
  }

  Recorder.prototype.key = function (R, p) {
    R.keys.push(p.tau, p.u, p.v, p.dist, p.head, p.state);
    R.last = p;
    R.held.length = 0;
  };

  /* would the straight line from the last key to p miss any step in between? */
  function bends(R, p) {
    const a = R.last, span = p.tau - a.tau;
    for (const q of R.held) {
      const f = (q.tau - a.tau) / span;
      const du = a.u + (p.u - a.u) * f - q.u, dv = a.v + (p.v - a.v) * f - q.v;
      if (du * du + dv * dv > SIM.keyErr * SIM.keyErr) return true;
    }
    return false;
  }

  Recorder.prototype.add = function (i, p) {
    const R = this.list[i];
    if (!R.last) { this.key(R, p); R.prev = p; return; }
    const prev = R.prev;
    const still = p.u === prev.u && p.v === prev.v && p.head === prev.head && p.state === prev.state;
    if (still) { R.prev = p; return; }
    // the last moment before it moved again, or before a change the line cannot show
    const wasStill = prev.still;
    if (prev !== R.last && (wasStill || p.state !== R.last.state || bends(R, p))) this.key(R, prev);
    const last = R.last;
    const stopped = p.speed < 1e-6;
    const emit = p.state !== last.state ||
      Math.abs(turnTo(last.head, p.head)) >= SIM.keyHead ||
      Math.abs(p.speed - last.speed) >= SIM.keySpeed ||
      p.tau - last.tau >= SIM.end - 1e-9 ||
      (stopped && prev.speed > 1e-6);
    if (emit) this.key(R, p);
    else R.held.push(p);
    R.prev = p;
  };

  /* a standing step: note it, so that the next move starts from here */
  Recorder.prototype.stand = function (i, tau) {
    const R = this.list[i];
    const prev = R.prev;
    if (prev.still && prev !== R.last) { prev.tau = tau; return; }
    if (R.last !== prev && !prev.still) this.key(R, prev);
    R.prev = { tau, u: prev.u, v: prev.v, dist: prev.dist, head: prev.head, state: prev.state, speed: 0, still: true };
  };

  Recorder.prototype.take = function (live) {
    const tau = live.tau;
    for (let i = 0; i < live.agents.length; i++) {
      const a = live.agents[i], R = this.list[i];
      if (!R.last) {
        if (!live.drawn(a)) continue;
        this.key(R, { tau, u: a.u, v: a.v, dist: a.dist, head: a.h, state: a.state, speed: a.s });
        R.prev = R.last;
        continue;
      }
      const prev = R.prev;
      if (R.closed) continue;
      const same = a.u === prev.u && a.v === prev.v && a.h === prev.head && a.state === prev.state;
      if (same) this.stand(i, tau);
      else this.add(i, { tau, u: a.u, v: a.v, dist: a.dist, head: a.h, state: a.state, speed: a.s });
      if (a.mode === 'done') { if (R.last !== R.prev) this.key(R, R.prev); R.closed = true; }
    }
  };

  Recorder.prototype.tracks = function (live) {
    const n = live.n, off = new Uint32Array(n + 1);
    const tau = live.tau;
    let total = 0;
    for (let i = 0; i < n; i++) {
      const R = this.list[i], a = live.agents[i];
      if (R.last && R.prev !== R.last) this.key(R, R.prev);
      // an alighter that never got out: one key that says it is inside
      if (!R.keys.length && !a.role) {
        const d = live.doorList[a.door];
        R.keys.push(live.visit.open0, live.laneU(d, a, 0), d.vd - SIM.insideEnd, 0, PI / 2, 5);
      }
      off[i] = total;
      total += R.keys.length / 6;
    }
    off[n] = total;
    const keys = new Float32Array(6 * total);
    let t0 = Infinity, t1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const k = this.list[i].keys;
      keys.set(k, 6 * off[i]);
      if (k.length) { t0 = Math.min(t0, k[0]); t1 = Math.max(t1, k[k.length - 6]); }
    }
    if (!total) { t0 = tau; t1 = tau; }
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) r[i] = live.agents[i].r;
    return { n, t0, t1, off, keys, r, stats: live.stats };
  };

  /* ---- the whole stop at once --------------------------------------------- */

  function* solve(strip, visit, others) {
    const live = new Live(strip, visit, others, true);
    const rec = new Recorder(live.n);
    const last = visit.end + SIM.tail;
    let count = 0;
    while (!live.done && live.tau < last) {
      // while all stand in their lines and the doors are shut, only wait
      if (live.tau < visit.open0 - 1) {
        let idle = true, next = visit.open0 - 0.5;
        for (const a of live.agents) {
          if (a.mode === 'wait') next = Math.min(next, a.born);
          else if (a.mode === 'queue') {
            if (a.state !== 3 || Math.abs(turnTo(a.h, a.face)) > 0.02 || Math.hypot(a.su - a.u, a.sv - a.v) > 0.12) { idle = false; break; }
          } else if (a.mode !== 'inside' && a.mode !== 'done') { idle = false; break; }
        }
        if (idle) for (const T of live.others) if (live.tau > T.t0 - 3 && live.tau < T.t1 + 1) { idle = false; break; }
        const skip = Math.floor((next - live.tau) / SIM.dt) - 1;
        if (idle && skip > 1) live.clockSteps += skip;
      }
      live.tick();
      rec.take(live);
      if (++count % 10 === 0) yield;
    }
    return rec.tracks(live);
  }

  /* ---- playing it back ---------------------------------------------------- */

  function sample(T, i, tau, out) {
    out = out || {};
    const K = T.keys, a = T.off[i], b = T.off[i + 1];
    if (a === b) { out.u = 0; out.v = 0; out.dist = 0; out.head = 0; out.speed = 0; out.state = 0; out.k = a; return out; }
    let k = out.k;
    if (!(k >= a && k < b && K[6 * k] <= tau)) k = a;
    else if (k + 8 < b && K[6 * (k + 8)] <= tau) k = a;           // a long jump: search
    if (k === a && b - a > 8 && K[6 * (a + 8)] <= tau) {
      let lo = a, hi = b - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (K[6 * m] <= tau) lo = m; else hi = m - 1; }
      k = lo;
    }
    while (k + 1 < b && K[6 * (k + 1)] <= tau) k++;
    let p = 6 * k;
    out.k = k;
    if (tau < K[6 * a]) {
      const s = K[6 * a + 5];
      out.u = K[p + 1]; out.v = K[p + 2]; out.dist = K[p + 3]; out.head = K[p + 4]; out.speed = 0;
      out.state = s === 4 || s === 5 ? 5 : 0;
      return out;
    }
    out.state = K[p + 5];
    if (k + 1 >= b) {
      out.u = K[p + 1]; out.v = K[p + 2]; out.dist = K[p + 3]; out.head = K[p + 4]; out.speed = 0;
      return out;
    }
    const q = p + 6, span = K[q] - K[p], f = span > 0 ? (tau - K[p]) / span : 0;
    const du = K[q + 1] - K[p + 1], dv = K[q + 2] - K[p + 2];
    out.u = K[p + 1] + du * f;
    out.v = K[p + 2] + dv * f;
    out.dist = K[p + 3] + (K[q + 3] - K[p + 3]) * f;
    out.head = K[p + 4] + turnTo(K[p + 4], K[q + 4]) * f;
    const way = K[q + 3] - K[p + 3];
    out.speed = way > 1e-5 && span > 0 ? way / span : 0;
    return out;
  }

  const Sim = { DT: SIM.dt, SIM, solve, sample, Live };
  root.ChaseRiders = root.ChaseRiders || {};
  root.ChaseRiders.Sim = Sim;
  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
// The passengers: ten animals of Inokashira Park Zoo, upright, in a plain top. Pure: no page, no WebGL.
// Every look, size, weight and colour here is ASSUMED (only the list of species is the zoo's).
// A figure is built for height 1 (without ears), average build: x forward, y left, z up, the floor at z = 0.
// meshes() makes one mesh a detail level; each species is a row of corner places and colours ("forms") with the same corners.
// The walk is written twice, side by side: place() in JS and vertexGLSL() for the shader.
(function (root) {
'use strict';

function mix32(a, b) { let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0; h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16; return h >>> 0; }
function rand01(seed, i) { return mix32(seed, i) / 4294967296; }
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ---- the species. Sizes are shares of the height h. ----
   h: usual height in m. leg: hip height. wid, dep: torso. cover: how far up (0 to 1 of the torso) the fur shows under the top. pear: width of the torso at its foot.
   head: [length, width, height]. neck: [length, radius]. snout: [length, width, height, size of the tip, height in the head, droop rad].
   ear: [length, width, round 0..1, lean out rad, place to the side (share of head width), place below the top (share of head height)].
   tail: [length, radius, start angle up from backward, curl rad, bushy 0..1]. arm: [length, front to back, side to side]. foot: [length, width].
   horn: [0 none, 1 serow, 2 antlers; length]. roll: sway when walking. knee: -1 bends the other way (birds). */
const SPECIES = [
  { id: 'squirrel', en: 'Japanese squirrel', ja: 'ニホンリス', h: 1.05, w: 1, leg: 0.40, wid: 0.26, dep: 0.20, cover: 0.3, pear: 1.05,
    head: [0.28, 0.29, 0.30], neck: [0, 0.07], snout: [0.07, 0.13, 0.10, 0.35, -0.18, 0], ear: [0.14, 0.085, 0.15, 0.25, 0.32, 0.12],
    tail: [0.78, 0.095, 0.45, 2.3, 1], arm: [0.30, 0.075, 0.065], legT: 0.095, foot: [0.13, 0.085], horn: [0, 0], roll: 0.03, knee: 1, build: 0, bird: false,
    c: { fur: 0xa8623a, face: 0xf4ead6, mask: 0xead6b4, belly: 0xf4ead6, ear: 0xa8623a, inner: 0xe0b896, eartip: 0x5e3320, snout: 0xf4ead6, nose: 0x3a2820, tail: 0xb4703f, tip: 0xf0e8da, arm: 0x9a5834, leg: 0x9a5834, foot: 0x6e3f28, horn: 0, eye: 0x17100c } },
  { id: 'tanuki', en: 'Japanese raccoon dog', ja: 'ホンドタヌキ', h: 1.25, w: 1, leg: 0.46, wid: 0.32, dep: 0.26, cover: 0.3, pear: 1.05,
    head: [0.25, 0.30, 0.25], neck: [0, 0.09], snout: [0.085, 0.13, 0.10, 0.4, -0.2, 0], ear: [0.09, 0.11, 0.85, 0.5, 0.36, 0.14],
    tail: [0.36, 0.08, -0.6, 0.5, 1], arm: [0.31, 0.095, 0.085], legT: 0.12, foot: [0.12, 0.09], horn: [0, 0], roll: 0.04, knee: 1, build: 0.15, bird: false,
    c: { fur: 0x8d7a62, face: 0xd8c8a6, mask: 0x2e231c, belly: 0xb6a284, ear: 0x3a2d24, inner: 0x9a8468, eartip: 0x2e231c, snout: 0xd8c8a6, nose: 0x1d1612, tail: 0x8d7a62, tip: 0x2e231c, arm: 0x3a2d24, leg: 0x3a2d24, foot: 0x2a201a, horn: 0, eye: 0x0b0806 } },
  { id: 'fox', en: 'Japanese red fox', ja: 'ホンドギツネ', h: 1.5, w: 1, leg: 0.46, wid: 0.23, dep: 0.17, cover: 0.3, pear: 0.95,
    head: [0.21, 0.23, 0.21], neck: [0.02, 0.06], snout: [0.135, 0.12, 0.09, 0.2, -0.2, 0.08], ear: [0.15, 0.11, 0, 0.3, 0.34, 0.12],
    tail: [0.56, 0.072, -0.5, 0.9, 1], arm: [0.34, 0.068, 0.058], legT: 0.085, foot: [0.11, 0.07], horn: [0, 0], roll: 0.02, knee: 1, build: -0.15, bird: false,
    c: { fur: 0xd9701f, face: 0xf8f1e4, mask: 0xd9701f, belly: 0xf8f1e4, ear: 0xc4621a, inner: 0xf2e0c8, eartip: 0x2c1a12, snout: 0xf8f1e4, nose: 0x1d1310, tail: 0xd9701f, tip: 0xfaf6ee, arm: 0x3b241a, leg: 0x3b241a, foot: 0x2c1a12, horn: 0, eye: 0x2a1a08 } },
  { id: 'fennec', en: 'Fennec fox', ja: 'フェネック', h: 1.0, w: 1, leg: 0.46, wid: 0.22, dep: 0.17, cover: 0.3, pear: 0.95,
    head: [0.24, 0.27, 0.25], neck: [0, 0.06], snout: [0.09, 0.11, 0.08, 0.2, -0.2, 0], ear: [0.34, 0.20, 0.1, 0.55, 0.34, 0.2],
    tail: [0.42, 0.05, -0.5, 0.8, 1], arm: [0.32, 0.062, 0.052], legT: 0.075, foot: [0.11, 0.07], horn: [0, 0], roll: 0.02, knee: 1, build: -0.05, bird: false,
    c: { fur: 0xe8c690, face: 0xfaf2e0, mask: 0xf2ddb4, belly: 0xfaf2e0, ear: 0xe0ba84, inner: 0xf0c4ae, eartip: 0xc69a66, snout: 0xfaf2e0, nose: 0x231712, tail: 0xe8c690, tip: 0x2f231a, arm: 0xe8c690, leg: 0xe0bc86, foot: 0xf2e4c8, horn: 0, eye: 0x17100c } },
  { id: 'serow', en: 'Japanese serow', ja: 'ニホンカモシカ', h: 1.6, w: 1, leg: 0.46, wid: 0.29, dep: 0.23, cover: 0.3, pear: 1.0,
    head: [0.21, 0.21, 0.23], neck: [0.02, 0.08], snout: [0.105, 0.11, 0.11, 0.6, -0.22, 0.2], ear: [0.14, 0.07, 0.25, 0.85, 0.42, 0.22],
    tail: [0.15, 0.055, -0.5, 0.3, 1], arm: [0.34, 0.085, 0.075], legT: 0.11, foot: [0.075, 0.07], horn: [1, 0.145], roll: 0.02, knee: 1, build: 0.05, bird: false,
    c: { fur: 0x6f6860, face: 0xc4bcae, mask: 0x494440, belly: 0x918980, ear: 0x6f6860, inner: 0xc4bcae, eartip: 0x494440, snout: 0x8a827a, nose: 0x26221f, tail: 0x57514b, tip: 0x494440, arm: 0x55504a, leg: 0x55504a, foot: 0x24201d, horn: 0x26221f, eye: 0x100c0a } },
  { id: 'deer', en: 'Yaku sika deer', ja: 'ヤクシカ', h: 1.7, w: 1, leg: 0.46, wid: 0.25, dep: 0.18, cover: 0.3, pear: 0.95,
    head: [0.18, 0.17, 0.19], neck: [0.055, 0.052], snout: [0.115, 0.10, 0.09, 0.55, -0.2, 0.18], ear: [0.15, 0.08, 0.35, 0.95, 0.42, 0.22],
    tail: [0.11, 0.045, -0.6, 0.1, 1], arm: [0.35, 0.068, 0.056], legT: 0.08, foot: [0.07, 0.06], horn: [2, 0.25], roll: 0.02, knee: 1, build: -0.05, bird: false,
    c: { fur: 0xa56b39, face: 0xe2cfaa, mask: 0xa56b39, belly: 0xead9ba, ear: 0x8a572e, inner: 0xeedfc2, eartip: 0x5a3b26, snout: 0xd8c29c, nose: 0x231a15, tail: 0xf6f1e4, tip: 0xf6f1e4, arm: 0x93603a, leg: 0x8c5a34, foot: 0x2a211c, horn: 0xcdb285, eye: 0x140d09 } },
  { id: 'capybara', en: 'Capybara', ja: 'カピバラ', h: 1.45, w: 1, leg: 0.38, wid: 0.31, dep: 0.27, cover: 0.3, pear: 1.1,
    head: [0.27, 0.23, 0.23], neck: [0, 0.11], snout: [0.095, 0.17, 0.15, 0.85, -0.14, 0], ear: [0.06, 0.07, 0.85, 0.45, 0.42, 0.1],
    tail: [0, 0, 0, 0, 0], arm: [0.29, 0.095, 0.085], legT: 0.12, foot: [0.12, 0.095], horn: [0, 0], roll: 0.035, knee: 1, build: 0.2, bird: false,
    c: { fur: 0xa06c3f, face: 0xb2834f, mask: 0xa06c3f, belly: 0xbc905e, ear: 0x5c3f29, inner: 0x8a6444, eartip: 0x5c3f29, snout: 0x93623a, nose: 0x6b4a36, tail: 0, tip: 0, arm: 0x8a5c36, leg: 0x7d5331, foot: 0x46301f, horn: 0, eye: 0x140d09 } },
  { id: 'macaque', en: 'Rhesus macaque', ja: 'アカゲザル', h: 1.4, w: 1, leg: 0.46, wid: 0.26, dep: 0.18, cover: 0.3, pear: 0.95,
    head: [0.20, 0.22, 0.22], neck: [0.01, 0.06], snout: [0.045, 0.12, 0.10, 0.7, -0.2, 0], ear: [0.085, 0.09, 0.95, 1.4, 0.45, 0.5],
    tail: [0.30, 0.026, 0.3, -1.3, 0], arm: [0.40, 0.075, 0.062], legT: 0.088, foot: [0.13, 0.075], horn: [0, 0], roll: 0.02, knee: 1, build: 0, bird: false,
    c: { fur: 0x92795a, face: 0xdc9a86, mask: 0xd8907c, belly: 0xc4ae8c, ear: 0xd09480, inner: 0xe4ab98, eartip: 0xc08472, snout: 0xdc9a86, nose: 0xa8685a, tail: 0x92795a, tip: 0x6d5a44, arm: 0x84694c, leg: 0x84694c, foot: 0xc48a78, horn: 0, eye: 0x2a1608 } },
  { id: 'penguin', en: 'Humboldt penguin', ja: 'フンボルトペンギン', h: 1.1, w: 0.5, leg: 0.20, wid: 0.34, dep: 0.29, cover: 0.55, pear: 1.1,
    head: [0.23, 0.22, 0.24], neck: [0, 0.11], snout: [0.12, 0.085, 0.085, 0.15, -0.14, 0.25], ear: [0, 0, 0, 0, 0, 0],
    tail: [0.12, 0.06, -0.75, 0, 0], arm: [0.36, 0.105, 0.03], legT: 0.09, foot: [0.14, 0.11], horn: [0, 0], roll: 0.11, knee: 1, build: 0.05, bird: true,
    c: { fur: 0x262a31, face: 0x262a31, mask: 0xf4f4f0, belly: 0xf4f4f0, ear: 0, inner: 0, eartip: 0, snout: 0xdd9a94, nose: 0x3b3636, tail: 0x262a31, tip: 0x262a31, arm: 0x262a31, leg: 0x4a3d3d, foot: 0x6a4f4e, horn: 0, eye: 0x7a2a14 } },
  { id: 'stork', en: 'Oriental white stork', ja: 'ニホンコウノトリ', h: 1.8, w: 0.5, leg: 0.55, wid: 0.21, dep: 0.23, cover: 0.42, pear: 0.95,
    head: [0.12, 0.11, 0.11], neck: [0.11, 0.028], snout: [0.23, 0.045, 0.048, 0.08, -0.1, 0.18], ear: [0, 0, 0, 0, 0, 0],
    tail: [0.18, 0.085, -0.55, 0, 0], arm: [0.36, 0.14, 0.03], legT: 0.042, foot: [0.11, 0.09], horn: [0, 0], roll: 0.025, knee: -1, build: -0.15, bird: true,
    c: { fur: 0xf5f4ef, face: 0xf5f4ef, mask: 0xc92f2a, belly: 0xf5f4ef, ear: 0, inner: 0, eartip: 0, snout: 0x24242a, nose: 0x24242a, tail: 0xf5f4ef, tip: 0x1f2025, arm: 0xf5f4ef, leg: 0xcb372c, foot: 0xc0322a, horn: 0, eye: 0xf0d86a } },
];
const STORK_WINGTIP = 0x1f2025;
const CLOTH = [0x5b7595, 0x7d8f6b, 0xa8665a, 0xc4a566, 0x6d6a8a, 0x4f7f7c, 0x9a7f92, 0x8c8f94, 0x3f4f6b, 0xb98a6a, 0xd8cfbd, 0x6f5f53]; // the 12 quiet colours of the tops
const GEAR = { stick: 0x6e4a2e, bag: 0x7a5638, pack: 0x35505c, frame: 0x8d949c, wheel: 0x2b2e33, pram: 0x46667a, grip: 0x9aa0a6 };
const FUR_SHADE = [0.9, 0.97, 1.03, 1.09];

/* ---- numbers that the walk needs ---- */
const HIP_STEP = 0.815;       // step = HIP_STEP * leg (old: * OLD_STEP): a hip swing of 0.42 rad
const OLD_STEP = 0.85;
const KNEE = 0.9;             // most bend of a knee, rad, in the swing half
const ARM_SWING = 0.3;
const PRAM_AHEAD = 0.55;      // m, the middle of the pram
const PRAM_REF = 0.4;         // where the middle is in the unit mesh
const WHEEL_R = 0.19;         // wheelchair wheel, share of h
const WHEEL_X = -0.03;
const PRAM_ARM = [0.55, 0.4];  // shoulder and elbow angle of a pusher
const CHILD_HEAD = 1.18;
const OLD_LEAN = 0.1;

const joints = SPECIES.map((s) => {
  const shz = 1 - s.head[2] - s.neck[0] + 0.04 - 0.055;                 // shoulder height
  return { leg: s.leg, shz, shy: s.wid * 0.45 + s.arm[2] / 2, arm: s.arm[0], knee: s.knee, roll: s.roll, headX: 0.01 };
});

/* ---- building the unit meshes ---- */
const CLOTHED = -1;
const TAU = Math.PI * 2;
const ring = (n, k, turn) => [Math.cos(TAU * k / n + turn), Math.sin(TAU * k / n + turn)]; // [forward, left]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// One species at one level: a list of corners, three a triangle. The order and number are the same for every species.
function emit(sp, level) {
  const s = SPECIES[sp], c = s.c, J = joints[sp], out = [];
  const tri = (part, tone, col, a, b, d) => { out.push([part, tone, a, col], [part, tone, b, col], [part, tone, d, col]); };
  const quad = (part, tone, col, a, b, d, e) => { tri(part, tone, col, a, b, d); tri(part, tone, col, a, d, e); };
  const hide = [0, 0, 0];
  // a tube between two rings of n corners; toneOf(face), colOf(face)
  const tube = (part, n, A, B, toneOf, colOf) => { for (let k = 0; k < n; k++) quad(part, toneOf(k), colOf(k), A[k], A[(k + 1) % n], B[(k + 1) % n], B[k]); };
  const box = (part, tone, col, x0, x1, y0, y1, z0, z1, faces) => {
    const P = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0];
    const F = { front: [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)], back: [P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)], left: [P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)], right: [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)], top: [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)], bottom: [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)] };
    for (const f of faces) quad(part, tone, col, ...F[f]);
  };

  const headH = s.head[2], zTorsoTop = 1 - headH - s.neck[0] + 0.04, zTorsoBot = s.leg - 0.02;
  const headC = [J.headX, 0, 1 - headH / 2], R = [s.head[0] / 2 * 1.1, s.head[1] / 2 * 1.1, headH / 2];
  const armR = [s.arm[1] / 2 * 1.25, s.arm[2] / 2 * 1.25];
  const handZ0 = J.shz - J.arm;

  /* torso */
  const torsoRing = (n, u, prof, turn) => { const z = zTorsoBot + (zTorsoTop - zTorsoBot) * u; return Array.from({ length: n }, (_, k) => { const [f, l] = ring(n, k, turn); return [f * s.dep / 2 * prof * 1.08, l * s.wid / 2 * prof * 1.08, z]; }); };
  if (level === 0) {
    const t = Math.PI / 6, A = torsoRing(6, 0, 0.82 * s.pear, -t), B = torsoRing(6, s.cover, 1.0, -t), C = torsoRing(6, 1, 0.8, -t);
    const front = (k) => k === 0 || k === 1 || k === 5; // faces seen from the front
    tube(0, 6, A, B, (k) => (front(k) ? 1 : 0), (k) => (front(k) ? c.belly : c.fur));
    tube(0, 6, B, C, () => 3, () => CLOTHED);
    for (let k = 1; k < 5; k++) tri(0, 3, CLOTHED, C[0], C[k], C[k + 1]);
  } else {
    const A = torsoRing(4, 0, 1.0 * s.pear, 0), C = torsoRing(4, 1, 0.9, 0);
    tube(0, 4, A, C, () => 3, () => CLOTHED);
    if (level === 1) quad(0, 3, CLOTHED, C[0], C[1], C[2], C[3]);
  }

  /* head: a squat ball. Face tones: 1 lower face, 2 patch round the eyes */
  const H = (f, l, u) => [headC[0] + f * R[0], l * R[1], headC[2] + u * R[2]];
  if (level === 0) {
    const t = -Math.PI / 6, A = [], B = [];
    for (let k = 0; k < 6; k++) { const [f, l] = ring(6, k, t); A.push(H(f * 0.92, l * 0.92, -0.5)); B.push(H(f * 0.9, l * 0.9, 0.5)); }
    for (let k = 0; k < 6; k++) { const j = (k + 1) % 6, fr = k === 0, side = k === 1 || k === 5;
      tri(1, fr || side ? 1 : 0, fr || side ? c.face : c.fur, H(0, 0, -1), A[j], A[k]);
      quad(1, fr ? 1 : side ? 2 : 0, fr ? c.face : side ? c.mask : c.fur, A[k], A[j], B[j], B[k]);
      tri(1, 0, c.fur, B[k], B[j], H(0, 0, 1)); }
    for (const sd of [-1, 1]) { const E = (a, u, r) => H(Math.cos(a) * r, Math.sin(a) * r * sd, u);
      tri(1, 6, c.eye, E(0.56, 0.02, 0.9), E(0.88, 0.04, 0.9), E(0.72, 0.34, 0.9)); }
    const nz0 = zTorsoTop - 0.04, A2 = [], B2 = [], nr = s.neck[1] * 1.2;
    for (let k = 0; k < 4; k++) { const [f, l] = ring(4, k, Math.PI / 4); A2.push([f * nr, l * nr, nz0]); B2.push([headC[0] + f * nr * 0.9, l * nr * 0.9, headC[2]]); }
    tube(1, 4, A2, B2, () => 0, () => c.fur);
  } else {
    const n = 4, E = []; for (let k = 0; k < n; k++) { const [f, l] = ring(n, k, 0); E.push(H(f, l, 0)); }
    for (let k = 0; k < n; k++) { const j = (k + 1) % n, fr = k === 0 || k === 3;
      tri(1, fr ? 1 : 0, fr ? c.face : c.fur, H(0, 0, -1), E[j], E[k]); tri(1, 0, c.fur, E[k], E[j], H(0, 0, 1)); }
    if (level === 1) { const nz0 = zTorsoTop - 0.04, nr = s.neck[1] * 1.3, A2 = [], B2 = [];
      for (let k = 0; k < 3; k++) { const [f, l] = ring(3, k, 0); A2.push([f * nr, l * nr, nz0]); B2.push([headC[0] + f * nr, l * nr, headC[2]]); }
      tube(1, 3, A2, B2, () => 0, () => c.fur); }
  }

  /* snout or beak */
  if (level < 2) {
    const [L, W, Hh, tip, zz, droop] = s.snout;
    const o = [J.headX + s.head[0] * 0.33, 0, headC[2] + zz * headH], dir = [Math.cos(droop), 0, -Math.sin(droop)], up = [Math.sin(droop), 0, Math.cos(droop)];
    const len = L + s.head[0] * 0.12;
    const sq = (u, k) => { const m = add(o, mul(dir, u * len)); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(add(m, mul(up, b * Hh / 2 * k)), [0, a * W / 2 * k, 0])); };
    if (level === 0) {
      const A = sq(0, 1), B = sq(0.76, 0.24 + 0.76 * tip), C = sq(1, tip);
      tube(13, 4, A, B, () => 1, () => c.snout);
      tube(13, 4, B, C, () => 2, () => c.nose);
      quad(13, 2, c.nose, ...C);
    } else { const A = sq(0, 1), P = add(o, mul(dir, len)); for (let k = 0; k < 4; k++) tri(13, 1, s.bird ? c.nose : c.snout, A[k], A[(k + 1) % 4], P); }
  }

  /* ears: two rings and a point. Round ears are broad high up, pointed ones are not */
  if (level < 2) {
    const [L, W, round, lean, side, down] = s.ear;
    for (const sd of [1, -1]) {
      const part = sd > 0 ? 11 : 12, base = [J.headX - 0.1 * s.head[0], sd * s.head[1] * side, 1 - headH * down - 0.012];
      const up = [0, sd * Math.sin(lean), Math.cos(lean)], across = [0, Math.cos(lean), -sd * Math.sin(lean)];
      const P = (a, f, u, w) => (L === 0 ? hide : add(add(add(base, mul(across, a * W / 2 * w)), mul(up, u * L)), [f * W * 0.18 * w, 0, 0]));
      const mu = 0.45 + 0.33 * round, mw = 0.62 + 0.45 * round;
      if (level === 0) {
        const A = [P(-1, -1, 0, 0.9), P(1, -1, 0, 0.9), P(1, 1, 0, 0.9), P(-1, 1, 0, 0.9)], B = [P(-1, -1, mu, mw), P(1, -1, mu, mw), P(1, 1, mu, mw), P(-1, 1, mu, mw)], T = P(0, 0, 1, 1);
        tube(part, 4, A, B, (k) => (k === 1 ? 1 : 0), (k) => (k === 1 ? c.inner : c.ear)); // face 1 looks forward
        for (let k = 0; k < 4; k++) tri(part, 2, c.eartip, B[k], B[(k + 1) % 4], T);
      } else {
        const bl = P(-1, 0, 0, 0.9), br = P(1, 0, 0, 0.9), ml = P(-1, 0, mu, mw), mr = P(1, 0, mu, mw), T = P(0, 0, 1, 1);
        tri(part, 0, c.ear, bl, br, mr); tri(part, 0, c.ear, bl, mr, ml); tri(part, 2, c.eartip, ml, mr, T);
      }
    }
  }

  /* tail: a bent tube with constant curl */
  if (level < 2) {
    const [L, Rt, a0, curl0, bushy] = s.tail, curl = Math.abs(curl0) < 0.001 ? 0.001 : curl0;
    const root_ = [-s.dep * 0.42, 0, s.leg + 0.05];
    const centre = (u) => add(root_, [-L * (Math.sin(a0 + curl * u) - Math.sin(a0)) / curl, 0, L * (Math.cos(a0) - Math.cos(a0 + curl * u)) / curl]);
    const prof = (u) => (bushy ? 0.4 + 0.85 * Math.sin(Math.PI * (0.08 + 0.8 * u)) : 1 - 0.4 * u);
    const sect = (n, u) => { const m = centre(u), a = a0 + curl * u, nu = [Math.sin(a), 0, Math.cos(a)], r = Rt * prof(u);
      return Array.from({ length: n }, (_, k) => { const [p, q] = ring(n, k, n === 4 ? Math.PI / 4 : 0); return L === 0 ? hide : add(add(m, mul(nu, p * r)), [0, q * r, 0]); }); };
    const n = level === 0 ? 4 : 3, seg = level === 0 ? 3 : 2;
    let A = sect(n, 0);
    for (let i = 1; i <= seg; i++) { const B = sect(n, i / seg), last = i === seg;
      tube(10, n, A, B, () => (last ? 2 : 0), () => (last ? c.tip : c.tail)); A = B; }
    if (level === 0) quad(10, 2, c.tip, ...A);
  }

  /* arms: flippers and wings are flat; birds have no sleeve */
  for (const sd of [1, -1]) {
    if (level === 2) break;
    const y = sd * J.shy;
    const sect = (z, k) => Array.from({ length: 3 }, (_, i) => { const [f, l] = ring(3, i, Math.PI / 3 * (sd > 0 ? 1 : 3)); return [f * armR[0] * k, y + l * armR[1] * k, z]; });
    const sleeve = s.bird ? c.arm : CLOTHED, low = s.id === 'stork' ? STORK_WINGTIP : c.arm;
    const up = sd > 0 ? 2 : 4;
    if (level === 0) {
      const S = sect(J.shz + 0.02, 1.1), E = sect(J.shz - J.arm / 2, 0.92), Hn = sect(J.shz - J.arm, 0.75);
      tube(up, 3, S, E, () => 3, () => sleeve);
      tube(up + 1, 3, E, Hn, () => 0, () => low);
    } else tube(up, 3, sect(J.shz + 0.02, 1.1), sect(J.shz - J.arm, 0.75), () => 3, () => sleeve);
  }

  /* legs */
  if (level === 2) {
    const A = [], B = []; for (let k = 0; k < 4; k++) { const [f, l] = ring(4, k, Math.PI / 4); A.push([f * s.legT * 0.8, l * s.wid * 0.42, s.leg + 0.02]); B.push([f * s.legT * 0.6, l * s.wid * 0.34, 0]); }
    tube(6, 4, A, B, () => 0, () => c.leg);
  } else for (const sd of [1, -1]) {
    const up = sd > 0 ? 6 : 8, y = sd * s.wid * 0.23, r = s.legT / 2 * 1.3, fl = s.foot[0], fw = s.foot[1] / 2, fh = 0.036;
    const sect = (z, k) => Array.from({ length: 3 }, (_, i) => { const [f, l] = ring(3, i, Math.PI / 3); return [f * r * k, y + l * r * k, z]; });
    if (level === 0) {
      tube(up, 3, sect(s.leg + 0.02, 1.15), sect(s.leg / 2, 0.85), () => 0, () => c.leg);
      tube(up + 1, 3, sect(s.leg / 2, 0.85), sect(0.012, 0.62), () => 0, () => c.leg);
      const x0 = -fl * 0.3, x1 = fl * 0.78, A = [x0, y - fw, 0], B = [x0, y + fw, 0], C = [x0, y - fw * 0.8, fh], D = [x0, y + fw * 0.8, fh], E = [x1, y - fw * 1.1, 0], F = [x1, y + fw * 1.1, 0];
      quad(up + 1, 2, c.foot, C, D, F, E); quad(up + 1, 2, c.foot, A, B, D, C); tri(up + 1, 2, c.foot, A, C, E); tri(up + 1, 2, c.foot, B, F, D);
    } else {
      tube(up, 3, sect(s.leg + 0.02, 1.15), sect(0.01, 0.7), () => 0, () => c.leg);
      tri(up, 2, c.foot, [-fl * 0.2, y - fw, 0.008], [-fl * 0.2, y + fw, 0.008], [fl * 0.8, y, 0.008]);
    }
  }

  /* horns of the serow and the deer. Tone 5 is the beam, tone 4 the tines (antlers only) */
  if (level < 2) {
    const [kind, L] = s.horn;
    for (const sd of [1, -1]) {
      const base = [J.headX - 0.02, sd * s.head[1] * 0.2, 1 - headH * 0.1];
      const cl = (u) => (kind === 0 ? hide : kind === 1 ? add(base, [-L * 0.9 * u * u, sd * L * 0.22 * u, L * (0.95 * u - 0.32 * u * u)]) : add(base, [-L * 0.45 * u, sd * L * (0.6 * u - 0.15 * u * u), L * (u - 0.08 * u * u)]));
      if (level === 0) {
        const r = kind === 1 ? 0.027 : 0.016;
        const sect = (u) => { const m = cl(u), rr = r * (1 - 0.72 * u); return Array.from({ length: 3 }, (_, i) => { const [f, l] = ring(3, i, 0); return kind === 0 ? hide : add(m, [f * rr, l * rr, 0]); }); };
        const A = sect(0), B = sect(0.5), C = sect(1);
        tube(14, 3, A, B, () => 5, () => c.horn); tube(14, 3, B, C, () => 5, () => c.horn);
        for (const [u, d] of [[0.28, [0.42, 0.08, 0.22]], [0.66, [0.24, -0.1, 0.34]]]) {
          if (kind === 2) tri(14, 4, c.horn, cl(u - 0.1), cl(u + 0.1), add(cl(u), [d[0] * L, sd * d[1] * L, d[2] * L])); else tri(14, 4, c.horn, hide, hide, hide);
        }
      } else {
        const a = cl(0), b = cl(1), w = [0.012, 0, 0];
        if (kind === 0) { tri(14, 5, c.horn, hide, hide, hide); tri(14, 4, c.horn, hide, hide, hide); tri(14, 5, c.horn, hide, hide, hide); }
        else { quad(14, 5, c.horn, add(a, mul(w, -1)), add(a, w), add(b, mul(w, 0.3)), add(b, mul(w, -0.3)));
          if (kind === 2) tri(14, 4, c.horn, cl(0.2), cl(0.45), add(cl(0.3), [0.42 * L, 0, 0.25 * L])); else tri(14, 4, c.horn, hide, hide, hide); }
      }
    }
  }

  /* gear: every figure carries all of it, the shader hides what it has not */
  if (level < 2) {
    const zs = s.leg * 0.5 + 0.03, shy = J.shy, cw = s.wid / 2 + 0.08;
    // stick in the right hand, stored upright under the hand
    { const y = -shy, r = 0.011;
      if (level === 0) { const A = [], B = []; for (let i = 0; i < 3; i++) { const [f, l] = ring(3, i, 0); A.push([f * r, y + l * r, handZ0]); B.push([f * r, y + l * r, 0]); } tube(15, 3, A, B, () => 5, () => GEAR.stick); }
      else quad(15, 5, GEAR.stick, [-r, y, handZ0], [r, y, handZ0], [r, y, 0], [-r, y, 0]); }
    // bag in the left hand
    if (level === 0) box(20, 5, GEAR.bag, -0.075, 0.075, shy, shy + 0.065, handZ0 - 0.14, handZ0 - 0.01, ['front', 'back', 'left', 'right', 'bottom']);
    else { quad(20, 5, GEAR.bag, [-0.075, shy + 0.03, handZ0 - 0.14], [0.075, shy + 0.03, handZ0 - 0.14], [0.075, shy + 0.03, handZ0], [-0.075, shy + 0.03, handZ0]); quad(20, 5, GEAR.bag, [0, shy, handZ0 - 0.14], [0, shy + 0.07, handZ0 - 0.14], [0, shy + 0.07, handZ0], [0, shy, handZ0]); }
    // backpack on the back of the top
    { const xb = -s.dep * 0.5, z0 = zTorsoBot + (zTorsoTop - zTorsoBot) * 0.35, z1 = zTorsoTop - 0.03, w = s.wid * 0.3;
      box(21, 5, GEAR.pack, xb - 0.1, xb + 0.01, -w, w, z0, z1, level === 0 ? ['back', 'left', 'right', 'top', 'bottom'] : ['back', 'left', 'right']); }
    // wheelchair: seat, back, foot plate, two big wheels with a spoke
    const xf = s.leg * 0.5;
    if (level === 0) {
      quad(16, 4, GEAR.frame, [-0.11, -cw, zs - 0.035], [xf, -cw, zs - 0.035], [xf, cw, zs - 0.035], [-0.11, cw, zs - 0.035]);
      quad(16, 5, GEAR.wheel, [-0.11, -cw, zs - 0.035], [-0.11, cw, zs - 0.035], [-0.14, cw, zs + 0.25], [-0.14, -cw, zs + 0.25]);
      quad(16, 4, GEAR.frame, [xf - 0.02, -cw * 0.7, 0.028], [xf + 0.1, -cw * 0.7, 0.028], [xf + 0.1, cw * 0.7, 0.028], [xf - 0.02, cw * 0.7, 0.028]);
      quad(16, 4, GEAR.frame, [xf, -cw * 0.6, zs - 0.035], [xf, cw * 0.6, zs - 0.035], [xf + 0.02, cw * 0.6, 0.03], [xf + 0.02, -cw * 0.6, 0.03]);
    } else box(16, 4, GEAR.frame, -0.11, xf, -cw, cw, zs - 0.09, zs - 0.035, ['front', 'left', 'right', 'back']);
    for (const sd of [1, -1]) {
      const part = sd > 0 ? 17 : 18, y = sd * (cw + 0.012), P = (a, r) => [WHEEL_X + Math.cos(a) * r, y, WHEEL_R + Math.sin(a) * r];
      if (level === 0) {
        for (let k = 0; k < 8; k++) { const a = TAU * k / 8, b = TAU * (k + 1) / 8; quad(part, 5, GEAR.wheel, P(a, WHEEL_R), P(b, WHEEL_R), P(b, WHEEL_R * 0.76), P(a, WHEEL_R * 0.76)); }
        quad(part, 4, GEAR.frame, P(0.07, WHEEL_R * 0.8), P(Math.PI - 0.07, WHEEL_R * 0.8), P(Math.PI + 0.07, WHEEL_R * 0.8), P(-0.07, WHEEL_R * 0.8));
      } else quad(part, 5, GEAR.wheel, P(0.4, WHEEL_R), P(2.0, WHEEL_R), P(3.54, WHEEL_R), P(5.14, WHEEL_R));
    }
    // pram: tone 5 rides PRAM_AHEAD in front, tone 4 stays at the hands (the arm pose of a pusher)
    { const h = handAt(J, PRAM_ARM[0], PRAM_ARM[1]), a = PRAM_REF - 0.14, b = PRAM_REF + 0.17, w = 0.15, zt = Math.max(h[1] - 0.02, 0.18), zb = zt * 0.42;
      if (level === 0) {
        box(19, 5, GEAR.pram, a, b, -w, w, zb, zt, ['front', 'back', 'left', 'right', 'bottom']);
        quad(19, 5, GEAR.pram, [b, -w, zt], [b, w, zt], [b - 0.03, w, zt + 0.13], [b - 0.03, -w, zt + 0.13]);
        quad(19, 5, GEAR.pram, [b - 0.03, -w, zt + 0.13], [b - 0.03, w, zt + 0.13], [b - 0.14, w, zt + 0.15], [b - 0.14, -w, zt + 0.15]);
        for (const sd of [1, -1]) {
          const near = (dz) => [h[0], sd * shy, h[1] + dz], far = (dz) => [a, sd * w, zt - 0.05 + dz];
          out.push([19, 4, near(-0.012), GEAR.grip], [19, 5, far(-0.012), GEAR.grip], [19, 5, far(0.012), GEAR.grip], [19, 4, near(-0.012), GEAR.grip], [19, 5, far(0.012), GEAR.grip], [19, 4, near(0.012), GEAR.grip]);
        }
      } else box(19, 5, GEAR.pram, a, b, -w, w, zb, zt, ['front', 'back', 'left', 'right']);
      if (level === 0) for (const x of [a + 0.05, b - 0.05]) for (const sd of [1, -1]) { const y = sd * w, r = zt * 0.21; quad(19, 5, GEAR.wheel, [x - r, y, r], [x, y, 0], [x + r, y, r], [x, y, 2 * r]); }
    }
  }
  return out;
}
// where the hand is, [x, z] in the unit figure, for a shoulder angle and an elbow angle (both forward)
function handAt(J, alpha, beta) {
  const dx = J.arm / 2 * Math.sin(beta), dz = -J.arm / 2 * (1 + Math.cos(beta));
  return [dx * Math.cos(alpha) - dz * Math.sin(alpha), J.shz + dx * Math.sin(alpha) + dz * Math.cos(alpha)];
}

const WHOLE = 16777216; // colours are whole numbers under this, so a float holds them exactly
function makeMesh(level) {
  const all = SPECIES.map((s, sp) => emit(sp, level)), n = all[0].length;
  const seen = new Map(), keep = [], idx = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    let key = all[0][i][0] + ':' + all[0][i][1];
    for (let sp = 0; sp < SPECIES.length; sp++) { const v = all[sp][i]; key += '|' + v[2][0].toFixed(5) + ',' + v[2][1].toFixed(5) + ',' + v[2][2].toFixed(5) + ',' + v[3]; }
    let j = seen.get(key); if (j === undefined) { j = keep.length; seen.set(key, j); keep.push(i); }
    idx[i] = j;
  }
  const m = keep.length, pos = new Float32Array(3 * m), nrm = new Int8Array(3 * m), part = new Uint8Array(m), tone = new Uint8Array(m), forms = new Float32Array(4 * m * SPECIES.length);
  for (let j = 0; j < m; j++) {
    const i = keep[j]; part[j] = all[0][i][0]; tone[j] = all[0][i][1];
    for (let sp = 0; sp < SPECIES.length; sp++) { const v = all[sp][i], o = 4 * (sp * m + j); forms[o] = v[2][0]; forms[o + 1] = v[2][1]; forms[o + 2] = v[2][2]; forms[o + 3] = v[3] < 0 ? CLOTHED : v[3] % WHOLE; }
    pos.set(all[2][i][2], 3 * j); // the reference shape: the fox
  }
  // normals of the reference shape (the shader takes its own from the turned triangles)
  const sum = new Float32Array(3 * m);
  for (let i = 0; i < n; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2], P = (k, d) => pos[3 * k + d];
    const u = [P(b, 0) - P(a, 0), P(b, 1) - P(a, 1), P(b, 2) - P(a, 2)], v = [P(c, 0) - P(a, 0), P(c, 1) - P(a, 1), P(c, 2) - P(a, 2)];
    const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0];
    for (const k of [a, b, c]) { sum[3 * k] += x; sum[3 * k + 1] += y; sum[3 * k + 2] += z; }
  }
  for (let j = 0; j < m; j++) { const x = sum[3 * j], y = sum[3 * j + 1], z = sum[3 * j + 2], l = Math.hypot(x, y, z); if (l > 0) { nrm[3 * j] = Math.round(x / l * 127); nrm[3 * j + 1] = Math.round(y / l * 127); nrm[3 * j + 2] = Math.round(z / l * 127); } else nrm[3 * j + 2] = 127; }
  return { pos, nrm, part, tone, idx, tris: n / 3, forms, nv: m };
}
let cache = null;
function meshes() { return cache || (cache = [makeMesh(0), makeMesh(1), makeMesh(2)]); }

/* ---- the walk. The leg that stands moves back at an even pace, so its foot does not slide: x goes from +1 to -1 in the half cycle 0.25 to 0.75.
   The other leg swings forward with a bent knee. The body is as high as the standing leg reaches. ---- */
function legPhase(p) {
  p -= Math.floor(p);
  if (p >= 0.25 && p < 0.75) return { x: 1 - 4 * (p - 0.25), bend: 0 };
  const w = ((p + 0.25) % 1) * 2;
  return { x: -Math.cos(Math.PI * w), bend: Math.sin(Math.PI * w) };
}
// hip angle (forward) and knee bend of the leg at phase p (the left leg: p = phase, the right: phase + 0.5)
function legPose(p, gait, old) {
  const l = legPhase(p), reach = HIP_STEP * (old ? OLD_STEP : 1) / 2;
  return { th: Math.asin(l.x * reach * gait), kn: l.bend * KNEE * gait, x: l.x, bend: l.bend };
}

function rotXZ(v, px, pz, a) { const c = Math.cos(a), s = Math.sin(a), dx = v[0] - px, dz = v[2] - pz; v[0] = px + dx * c - dz * s; v[2] = pz + dx * s + dz * c; }

// The twin of vertexGLSL(): corner i of mesh m for one figure. o: { sp, age, gear, fur, h, build, phase, gait, show, dist }.
// -> [forward, left, up] in m from the point on the floor, or null if the figure has not this part. lod: 0, 1, 2
function place(m, lod, i, o) {
  const part = m.part[i], tone = m.tone[i], sp = o.sp, J = joints[sp], k = 4 * (sp * m.nv + i);
  const q = [m.forms[k], m.forms[k + 1], m.forms[k + 2]];
  const gear = o.gear, age = o.age, fur = o.fur;
  if ((part === 14 && sp === 5 && (age !== 1 || fur >= 2)) || (part === 15 && gear !== 1) || (part >= 16 && part <= 18 && gear !== 2) || (part === 19 && gear !== 3) || (part === 20 && gear !== 4) || (part === 21 && gear !== 5)) return null;
  const seat = gear === 2, g = seat ? 0 : o.gait, ph = o.phase, old = age === 2;
  // build 0 to 1: thin to round; over 1: obese (fat 0 to 1): belly, thick legs, arms held off the body
  const b1 = Math.min(o.build, 1), fat = Math.max(o.build - 1, 0), wf = 0.82 + 0.5 * b1 + 0.28 * fat, df = 0.85 + 0.55 * b1 + 0.35 * fat;
  const ab = seat || gear === 3 ? 0 : 0.28 * fat, away = (v, side) => { v[1] += side * ab * Math.max(J.shz - v[2], 0); };
  const torso = (v) => { const t = clamp((v[2] - J.leg) / (J.shz - J.leg), 0, 1), w = fat * (t < 0.3 ? 0.7 + t : (1 - t) / 0.7); v[0] *= df * (v[0] > 0 ? 1 + 0.55 * w : 1); v[1] *= wf * (1 + 0.2 * w); };
  const L = legPose(ph, g, old), R = legPose(ph + 0.5, g, old);
  const inStance = ph - Math.floor(ph), ths = inStance >= 0.25 && inStance < 0.75 ? L.th : R.th;
  const S = seat ? J.leg * 0.5 + 0.03 - J.leg : -J.leg * (1 - Math.cos(ths));
  const upper = (v) => {
    if (old && !seat) rotXZ(v, 0, J.leg, -OLD_LEAN);
    if (!seat) { const a = J.roll * g * Math.cos(TAU * ph), c = Math.cos(a), s = Math.sin(a), y = v[1], z = v[2] - J.leg; v[1] = y * c - z * s; v[2] = J.leg + y * s + z * c; }
    v[2] += S;
  };
  const armPose = (side) => { // side: 1 left, -1 right -> [shoulder, elbow]
    if (gear === 3) return PRAM_ARM;
    if (seat) return [-0.1 + 0.25 * o.gait * Math.sin(TAU * o.dist / 0.9), 0.5];
    if (gear === 1 && side < 0) return [0.45, 0.35];
    const swing = -ARM_SWING * g * (side > 0 ? L.x : R.x);
    if (gear === 4 && side > 0) return [swing * 0.3, 0];
    return [swing, 0.15];
  };
  const arm = (v, side, lower) => { const a = armPose(side); if (lower) rotXZ(v, 0, J.shz - J.arm / 2, a[1]); rotXZ(v, 0, J.shz, a[0]); };
  const hand = (side) => { const v = [0, side * (J.shy * wf + ab * J.arm), J.shz - J.arm]; arm(v, side, true); upper(v); return v; };

  if (lod === 2) { if (part === 0) torso(q); else q[1] *= wf; q[2] += S; }
  else if (part >= 6 && part <= 9) {
    const left = part < 8, lower = part === 7 || part === 9, W = left ? L : R;
    let th = W.th, kn = lod === 0 ? W.kn : 0, ks = J.knee;
    if (seat) { th = lod === 0 ? Math.PI / 2 : 1.1; kn = lod === 0 ? Math.PI / 2 : 0; ks = 1; }
    if (tone !== 2) q[0] *= 1 + 0.5 * fat;
    if (tone === 2 && (lod === 1 || lower)) { // the foot stays level
      if (lod === 0) { const a = th - ks * kn; q[0] += J.leg / 2 * (Math.sin(th) + Math.sin(a)); q[2] += J.leg - J.leg / 2 * (Math.cos(th) + Math.cos(a)); }
      else { q[0] += J.leg * Math.sin(th); q[2] += J.leg * (1 - Math.cos(th)); }
    } else { if (lower) rotXZ(q, 0, J.leg / 2, -ks * kn); rotXZ(q, 0, J.leg, th); }
    q[1] *= wf; q[2] += S;
  }
  else if (part >= 2 && part <= 5) { q[1] *= wf; away(q, part < 4 ? 1 : -1); arm(q, part < 4 ? 1 : -1, lod === 0 && (part === 3 || part === 5)); upper(q); }
  else if (part === 0) { torso(q); upper(q); }
  else if (part === 1 || (part >= 11 && part <= 14)) {
    if (age === 0) { q[0] = J.headX + (q[0] - J.headX) * CHILD_HEAD; q[1] *= CHILD_HEAD; q[2] = 1 + (q[2] - 1) * CHILD_HEAD; }
    q[1] *= 1 + (wf - 1) * 0.3; upper(q);
  }
  else if (part === 10) { q[1] *= wf; upper(q); }
  else if (part === 21) { q[0] *= df; q[1] *= wf; upper(q); }
  else if (part === 15) { // the stick goes from the hand to the floor, the tip forward once a cycle
    const H0 = J.shz - J.arm, t = clamp(1 - q[2] / H0, 0, 1), a = hand(-1);
    const tip = [a[0] + 0.07 + 0.1 * L.x * g, -J.shy * wf - ab * J.arm, 0.05 * L.bend * g];
    q[0] += a[0] + (tip[0] - a[0]) * t; q[1] += J.shy + a[1] + (tip[1] - a[1]) * t; q[2] = a[2] + (tip[2] - a[2]) * t;
  }
  else if (part === 20) { const a = hand(1); q[0] += a[0]; q[1] += a[1] - J.shy; q[2] += a[2] - (J.shz - J.arm); }
  else if (part === 16) q[1] *= wf;
  else if (part === 17 || part === 18) { rotXZ(q, WHEEL_X, WHEEL_R, -o.dist / (WHEEL_R * o.h)); q[1] *= wf; }
  else if (part === 19) { q[1] *= 0.82 + 0.5 * b1; if (tone === 5) q[0] += PRAM_AHEAD / o.h - PRAM_REF; }
  const size = o.h * clamp(o.show === undefined ? 1 : o.show, 0, 1);
  return [q[0] * size, q[1] * size, q[2] * size];
}

const f = (v) => { const s = String(Math.round(v * 1e6) / 1e6); return /[.e]/.test(s) ? s : s + '.0'; };
const v3 = (c) => 'vec3(' + [c >> 16 & 255, c >> 8 & 255, c & 255].map((x) => f(x / 255)).join(', ') + ')';

/* The vertex shader. F: one row a species, one texel a corner (xyz, packed colour; -1: the colour of the top).
   pt: (part, tone). ia, ib, ic: the 12 floats of one figure. M: matrix of the platform frame, eye in that frame. */
function vertexGLSL() {
  const table = (name, rows) => 'const vec4 ' + name + '[' + rows.length + '] = vec4[' + rows.length + '](' + rows.map((r) => 'vec4(' + r.map(f).join(', ') + ')').join(', ') + ');';
  return `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
layout(location=0) in vec2 pt; layout(location=1) in vec4 ia; layout(location=2) in vec4 ib; layout(location=3) in vec4 ic;
uniform sampler2D F; uniform mat4 M; uniform vec3 eye; uniform int lod;
out vec3 col; out vec3 rel;
${table('JA', joints.map((j) => [j.leg, j.shz, j.shy, j.arm]))}
${table('JB', joints.map((j) => [j.knee, j.roll, j.headX, 0]))}
const vec3 CLOTH[12] = vec3[12](${CLOTH.map(v3).join(', ')});
int sp, age, gear, fur; float leg, shz, shy, armL, knee, roll, headX, g, ph, wf, df, fat, ab, S, xL, xR, bendL, dist, gait; bool seat, old;
void legPhase(float p, out float x, out float bend) { p = fract(p);
  if (p >= 0.25 && p < 0.75) { x = 1.0 - 4.0 * (p - 0.25); bend = 0.0; } else { float w = fract(p + 0.25) * 2.0; x = -cos(3.14159265 * w); bend = sin(3.14159265 * w); } }
float hip(float x) { return asin(x * (old ? ${f(HIP_STEP * OLD_STEP / 2)} : ${f(HIP_STEP / 2)}) * g); }
void rotXZ(inout vec3 v, float px, float pz, float a) { float c = cos(a), s = sin(a), dx = v.x - px, dz = v.z - pz; v.x = px + dx * c - dz * s; v.z = pz + dx * s + dz * c; }
void upper(inout vec3 v) { if (old && !seat) rotXZ(v, 0.0, leg, ${f(-OLD_LEAN)});
  if (!seat) { float a = roll * g * cos(6.2831853 * ph), c = cos(a), s = sin(a), y = v.y, z = v.z - leg; v.y = y * c - z * s; v.z = leg + y * s + z * c; }
  v.z += S; }
vec2 armPose(float side) {
  if (gear == 3) return vec2(${f(PRAM_ARM[0])}, ${f(PRAM_ARM[1])});
  if (seat) return vec2(-0.1 + 0.25 * gait * sin(6.2831853 * dist / 0.9), 0.5);
  if (gear == 1 && side < 0.0) return vec2(0.45, 0.35);
  float swing = ${f(-ARM_SWING)} * g * (side > 0.0 ? xL : xR);
  if (gear == 4 && side > 0.0) return vec2(swing * 0.3, 0.0);
  return vec2(swing, 0.15); }
void arm(inout vec3 v, float side, bool lower) { vec2 a = armPose(side); if (lower) rotXZ(v, 0.0, shz - armL * 0.5, a.y); rotXZ(v, 0.0, shz, a.x); }
void torso(inout vec3 v) { float t = clamp((v.z - leg) / (shz - leg), 0.0, 1.0), w = fat * (t < 0.3 ? 0.7 + t : (1.0 - t) / 0.7);
  v.x *= df * (v.x > 0.0 ? 1.0 + 0.55 * w : 1.0); v.y *= wf * (1.0 + 0.2 * w); }
vec3 hand(float side) { vec3 v = vec3(0.0, side * (shy * wf + ab * armL), shz - armL); arm(v, side, true); upper(v); return v; }
void main() {
  int part = int(pt.x + 0.5), tone = int(pt.y + 0.5), k8 = int(ic.x + 0.5), k9 = int(ic.y + 0.5);
  sp = k8 % 16; age = (k8 / 16) % 4; gear = k8 / 64; fur = k9 % 4; int cloth = (k9 / 4) % 12;
  if ((part == 14 && sp == 5 && (age != 1 || fur >= 2)) || (part == 15 && gear != 1) || (part >= 16 && part <= 18 && gear != 2) || (part == 19 && gear != 3) || (part == 20 && gear != 4) || (part == 21 && gear != 5)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); col = vec3(0.0); rel = vec3(0.0); return; }
  vec4 t = texelFetch(F, ivec2(gl_VertexID, sp), 0); vec3 q = t.xyz;
  leg = JA[sp].x; shz = JA[sp].y; shy = JA[sp].z; armL = JA[sp].w; knee = JB[sp].x; roll = JB[sp].y; headX = JB[sp].z;
  float h = ib.z, build = ib.w, show = clamp(ic.z, 0.0, 1.0); ph = ib.x; gait = ib.y; dist = ic.w;
  seat = gear == 2; old = age == 2; g = seat ? 0.0 : gait;
  float b1 = min(build, 1.0); fat = max(build - 1.0, 0.0); wf = 0.82 + 0.5 * b1 + 0.28 * fat; df = 0.85 + 0.55 * b1 + 0.35 * fat; ab = seat || gear == 3 ? 0.0 : 0.28 * fat;
  float bendR; legPhase(ph, xL, bendL); legPhase(ph + 0.5, xR, bendR);
  float thL = hip(xL), thR = hip(xR), p0 = fract(ph), ths = (p0 >= 0.25 && p0 < 0.75) ? thL : thR;
  S = seat ? leg * 0.5 + 0.03 - leg : -leg * (1.0 - cos(ths));
  if (lod == 2) { if (part == 0) torso(q); else q.y *= wf; q.z += S; }
  else if (part >= 6 && part <= 9) {
    bool left = part < 8, lower = part == 7 || part == 9;
    float th = left ? thL : thR, kn = lod == 0 ? (left ? bendL : bendR) * ${f(KNEE)} * g : 0.0, ks = knee;
    if (seat) { th = lod == 0 ? 1.5707963 : 1.1; kn = lod == 0 ? 1.5707963 : 0.0; ks = 1.0; }
    if (tone != 2) q.x *= 1.0 + 0.5 * fat;
    if (tone == 2 && (lod == 1 || lower)) {
      if (lod == 0) { float a = th - ks * kn; q.x += leg * 0.5 * (sin(th) + sin(a)); q.z += leg - leg * 0.5 * (cos(th) + cos(a)); }
      else { q.x += leg * sin(th); q.z += leg * (1.0 - cos(th)); } }
    else { if (lower) rotXZ(q, 0.0, leg * 0.5, -ks * kn); rotXZ(q, 0.0, leg, th); }
    q.y *= wf; q.z += S; }
  else if (part >= 2 && part <= 5) { float side = part < 4 ? 1.0 : -1.0; q.y *= wf; q.y += side * ab * max(shz - q.z, 0.0); arm(q, side, lod == 0 && (part == 3 || part == 5)); upper(q); }
  else if (part == 0) { torso(q); upper(q); }
  else if (part == 1 || (part >= 11 && part <= 14)) {
    if (age == 0) { q.x = headX + (q.x - headX) * ${f(CHILD_HEAD)}; q.y *= ${f(CHILD_HEAD)}; q.z = 1.0 + (q.z - 1.0) * ${f(CHILD_HEAD)}; }
    q.y *= 1.0 + (wf - 1.0) * 0.3; upper(q); }
  else if (part == 10) { q.y *= wf; upper(q); }
  else if (part == 21) { q.x *= df; q.y *= wf; upper(q); }
  else if (part == 15) { float H0 = shz - armL, u = clamp(1.0 - q.z / H0, 0.0, 1.0); vec3 a = hand(-1.0), tip = vec3(a.x + 0.07 + 0.1 * xL * g, -shy * wf - ab * armL, 0.05 * bendL * g);
    q = vec3(q.x, q.y + shy, 0.0) + mix(a, tip, u); }
  else if (part == 20) { q += hand(1.0) - vec3(0.0, shy, shz - armL); }
  else if (part == 16) q.y *= wf;
  else if (part == 17 || part == 18) { rotXZ(q, ${f(WHEEL_X)}, ${f(WHEEL_R)}, -dist / (${f(WHEEL_R)} * h)); q.y *= wf; }
  else if (part == 19) { q.y *= 0.82 + 0.5 * b1; if (tone == 5) q.x += ${f(PRAM_AHEAD)} / h - ${f(PRAM_REF)}; }
  q *= h * show;
  vec2 fwd = vec2(cos(ia.w), sin(ia.w)); /* y of the platform frame points south, so left of forward is (sin, -cos) */
  vec3 p = ia.xyz + vec3(fwd * q.x + vec2(fwd.y, -fwd.x) * q.y, q.z);
  if (t.w < -0.5) col = CLOTH[cloth];
  else { int c = int(t.w + 0.5); col = vec3(float(c >> 16), float((c >> 8) & 255), float(c & 255)) / 255.0;
    if (tone < 3) col = min(col * (fur == 0 ? ${f(FUR_SHADE[0])} : fur == 1 ? ${f(FUR_SHADE[1])} : fur == 2 ? ${f(FUR_SHADE[2])} : ${f(FUR_SHADE[3])}), 1.0); }
  rel = p - eye; gl_Position = M * vec4(p, 1.0); }`;
}

/* ---- one passenger ---- */
const GEAR_NAMES = ['none', 'stick', 'wheelchair', 'pram', 'bag', 'backpack'];
// seed -> fig. o.gear === 0 forces no gear. All shares are ASSUMED.
function make(seed, o) {
  const r = (i) => rand01(seed >>> 0, i);
  const total = SPECIES.reduce((a, s) => a + s.w, 0);
  let sp = 0, x = r(0) * total; while (sp < SPECIES.length - 1 && x >= SPECIES[sp].w) { x -= SPECIES[sp].w; sp++; }
  const s = SPECIES[sp];
  const a = r(1), age = a < 0.12 ? 0 : a < 0.82 ? 1 : 2;
  const h = clamp(s.h * (0.9 + 0.22 * r(2)) * (age === 0 ? 0.6 + 0.18 * r(3) : age === 2 ? 0.96 : 1), 0.55, 2.1);
  // about one in seven is obese (one child in twelve), from clearly heavy to very heavy; the rest thin to round
  const build = r(14) < (age === 0 ? 0.08 : 0.15) ? 1.35 + 0.65 * r(15) : clamp(0.45 + ((r(4) + r(5) + r(6)) / 3 - 0.5) * 1.6 + s.build, 0, 1);
  let gear = 0;
  if (age === 2 && r(7) < 0.22) gear = 1;
  else if (r(8) < 0.02) gear = 2;
  else if (age === 1 && r(9) < 0.03) gear = 3;
  else if (r(10) < 0.22) gear = 4;
  else if (r(11) < (age === 0 ? 0.45 : 0.14)) gear = 5;
  if (o && o.gear === 0) gear = 0;
  const fur = mix32(seed >>> 0, 12) % 4, cloth = mix32(seed >>> 0, 13) % 12;
  const fig = { sp, age, gear, h, build, fur, cloth };
  const b1 = Math.min(build, 1), fat = Math.max(build - 1, 0);
  const wide = (s.wid + 2 * s.arm[2]) * h * (0.82 + 0.5 * b1 + 0.28 * fat), deep = s.dep * h * (0.85 + 0.55 * b1 + 0.35 * fat) * (1 + 0.27 * fat);
  fig.r = gear === 2 ? 0.45 + 0.05 * fat : gear === 3 ? 0.5 : clamp(Math.max(wide, deep) / 2 + 0.03, 0.17, fat ? 0.6 : 0.5);
  fig.leg = h * s.leg;
  let v0 = 1.25 * Math.sqrt(fig.leg / 0.85);
  if (gear === 2) v0 = 0.9;
  else v0 *= (age === 0 ? 0.95 : age === 2 ? 0.78 : 1) * (gear === 1 ? 0.7 : gear === 3 ? 0.85 : 1) * (1 - 0.18 * fat);
  fig.v0 = clamp(v0, 0.4, 1.6);
  fig.acc = gear === 1 || gear === 2 ? 0.8 : gear === 3 ? 0.9 : 1.2;
  fig.turn = gear === 2 || gear === 3 ? 1.5 : 3.5;
  fig.wide = gear === 2 || gear === 3 || (fat && fig.r > 0.45) ? 1 : 0; // goes through a door alone
  fig.cycle = 2 * HIP_STEP * fig.leg * (age === 2 ? OLD_STEP : 1);
  fig.k8 = sp + 16 * age + 64 * gear;
  fig.k9 = fur + 4 * cloth;
  return fig;
}

const Figures = { SPECIES, CLOTH, GEAR_NAMES, INST: 12, HIP_STEP, OLD_STEP, joints, make, meshes, legPose, place, vertexGLSL };
root.ChaseRiders = root.ChaseRiders || {};
root.ChaseRiders.Figures = Figures;
if (typeof module !== 'undefined' && module.exports) module.exports = Figures;
})(typeof window !== 'undefined' ? window : globalThis);
// Drawing of the passengers: three meshes (near, middle, far), one instanced draw each. The walk is in the vertex shader (figures.js).
// Nothing here touches the page at load.
(function (root) {
'use strict';
const R = (root.ChaseRiders = root.ChaseRiders || {});
if (!R.Figures && typeof require === 'function') require('./figures.js');
const Figures = R.Figures;

const INST = 12;
const UNIT = 7;                     // texture unit of the figure table
const FAR = [45, 110, 440];          // m from the eye: up to here level 0, 1, 2 (times q)
const MOST = [[50, 150, 440], [80, 260, 700]]; // most drawn a level: phone, larger screens (times q)

const VS = () => Figures.vertexGLSL();
// mist: MIST.glsl of chase.js (haze, glow, mist()). The light is the fixed sun of stations.js, on the turned triangle.
const FS = (mist) => `#version 300 es
precision highp float; in vec3 col; in vec3 rel; out vec4 o; ${mist}
void main(){
  vec3 n = normalize(cross(dFdx(rel), dFdy(rel))); if (dot(n, rel) > 0.0) n = -n; /* towards the eye */
  float side = 0.8 + 0.13 * (n.x * -0.55 + n.y * 0.75);
  vec3 c = clamp(col * mix(side, 1.0, clamp(n.z, 0.0, 1.0)), 0.0, 1.0);
  if (haze[2].w > 0.) glow = pow(c, vec3(2.2)) * vec3(1., .97, .90) * .30;
  o = vec4(mist(c), 1.); }`;

function build(gl, vs, fs) {
  const p = gl.createProgram(), made = [];
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); made.push(s);
  }
  gl.linkProgram(p);
  const good = gl.getProgramParameter(p, gl.LINK_STATUS);
  const said = good ? '' : [gl.getProgramInfoLog(p), ...made.map((s) => gl.getShaderInfoLog(s))].join(' ').slice(0, 400);
  for (const s of made) gl.deleteShader(s);
  if (!good) { gl.deleteProgram(p); throw new Error('riders shader: ' + said); }
  return p;
}

class Draw {
  constructor(mist) {
    this.mist = mist; this.broken = null; this.q = null;
    this.count = [0, 0, 0]; this.tris = 0; this.bytes = 0;
    this.data = null; this.order = new Uint32Array(1024); this.far = new Float32Array(1024);
  }

  make(gl) {
    const meshes = Figures.meshes(), p = build(gl, VS(), FS(this.mist));
    const q = { p, levels: [] };
    for (const name of ['M', 'eye', 'lod', 'F', 'haze']) q['u_' + name] = gl.getUniformLocation(p, name);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    meshes.forEach((m, lod) => {
      const L = { n: m.idx.length, tris: m.tris, vao: gl.createVertexArray(), pt: gl.createBuffer(), idx: gl.createBuffer(), inst: gl.createBuffer(), tex: gl.createTexture(), most: MOST[1][lod] };
      const pt = new Uint8Array(2 * m.nv); for (let i = 0; i < m.nv; i++) { pt[2 * i] = m.part[i]; pt[2 * i + 1] = m.tone[i]; }
      gl.bindVertexArray(L.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, L.pt); gl.bufferData(gl.ARRAY_BUFFER, pt, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.UNSIGNED_BYTE, false, 2, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, L.inst); gl.bufferData(gl.ARRAY_BUFFER, L.most * INST * 4, gl.DYNAMIC_DRAW);
      for (let a = 0; a < 3; a++) { gl.enableVertexAttribArray(1 + a); gl.vertexAttribPointer(1 + a, 4, gl.FLOAT, false, INST * 4, a * 16); gl.vertexAttribDivisor(1 + a, 1); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, L.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, L.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, m.nv, Figures.SPECIES.length, 0, gl.RGBA, gl.FLOAT, m.forms);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      q.levels.push(L);
    });
    gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.data = MOST[1].map((n) => new Float32Array(n * INST));
    this.q = q;
  }

  // which figure goes to which level: the nearest first; who does not fit a level falls to the next
  sort(eye, buf, n, q) {
    if (this.order.length < n) { let c = this.order.length; while (c < n) c *= 2; this.order = new Uint32Array(c); this.far = new Float32Array(c); }
    const far = this.far, reach = FAR[2] * Math.max(q, 0.6);
    let m = 0;
    for (let i = 0; i < n; i++) {
      const o = i * INST, x = buf[o] - eye[0], y = buf[o + 1] - eye[1], z = buf[o + 2] - eye[2], d = Math.sqrt(x * x + y * y + z * z);
      if (d < reach && buf[o + 10] > 0) { far[i] = d; this.order[m++] = i; }
    }
    const order = this.order.subarray(0, m);
    order.sort((a, b) => far[a] - far[b] || a - b);
    const w = root.innerWidth, h = root.innerHeight, most = MOST[w > 700 && h > 700 ? 1 : 0];
    const count = this.count; count[0] = count[1] = count[2] = 0;
    for (let j = 0; j < m; j++) {
      const i = order[j], d = far[i];
      let l = d < FAR[0] * q ? 0 : d < FAR[1] * q ? 1 : 2;
      while (l < 3 && count[l] >= Math.floor(most[l] * q)) l++;
      if (l > 2) continue;
      const to = this.data[l], at = count[l]++ * INST, from = i * INST;
      for (let k = 0; k < INST; k++) to[at + k] = buf[from + k];
    }
  }

  // M: matrix of the platform frame; haze: of MIST; eye: [X, Y, Z] in that frame; buf: n * 12 floats; q: 0.2 to 1
  draw(gl, M, haze, eye, buf, n, q) {
    this.count[0] = this.count[1] = this.count[2] = 0; this.tris = 0; this.bytes = 0;
    if (this.broken || !(n > 0)) return { n: [0, 0, 0], tris: 0, bytes: 0 };
    if (!this.q) {
      try { this.make(gl); } catch (e) { this.broken = e; gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0); throw e; }
    }
    const Q = this.q;
    this.sort(eye, buf, n, Math.min(1, Math.max(0.2, q === undefined ? 1 : q)));
    const count = this.count;
    if (count[0] + count[1] + count[2]) {
      gl.useProgram(Q.p);
      gl.uniformMatrix4fv(Q.u_M, false, M); gl.uniform4fv(Q.u_haze, haze); gl.uniform3f(Q.u_eye, eye[0], eye[1], eye[2]); gl.uniform1i(Q.u_F, UNIT);
      gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.colorMask(true, true, true, true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.activeTexture(gl.TEXTURE0 + UNIT); gl.bindSampler(UNIT, null);
      for (let l = 0; l < 3; l++) {
        const c = count[l]; if (!c) continue;
        const L = Q.levels[l];
        gl.bindTexture(gl.TEXTURE_2D, L.tex); gl.uniform1i(Q.u_lod, l);
        gl.bindBuffer(gl.ARRAY_BUFFER, L.inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data[l], 0, c * INST);
        gl.bindVertexArray(L.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, L.n, gl.UNSIGNED_SHORT, 0, c);
        this.tris += L.tris * c; this.bytes += c * INST * 4;
      }
      gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      gl.enable(gl.BLEND);
    }
    return { n: count.slice(), tris: this.tris, bytes: this.bytes };
  }

  lost(gl) {
    const Q = this.q;
    if (gl && Q) {
      gl.deleteProgram(Q.p);
      for (const L of Q.levels) { gl.deleteVertexArray(L.vao); gl.deleteBuffer(L.pt); gl.deleteBuffer(L.idx); gl.deleteBuffer(L.inst); gl.deleteTexture(L.tex); }
    }
    this.q = null; this.data = null; this.count[0] = this.count[1] = this.count[2] = 0; this.tris = this.bytes = 0;
  }

  state() { return { ok: !this.broken, broken: this.broken ? String(this.broken.message || this.broken) : null, n: this.count.slice(), tris: this.tris, bytes: this.bytes }; }
}
Draw.VS = VS; Draw.FS = FS; Draw.FAR = FAR; Draw.MOST = MOST;

R.Draw = Draw;
if (typeof module !== 'undefined' && module.exports) module.exports = Draw;
})(typeof window !== 'undefined' ? window : globalThis);
/* Passengers: putting it together. Finds the stops near the eye, gets the numbers (plan.js), has the walks solved (sim.js) and draws the figures (figures.js, gl.js).
   Loaded by chase.js in 3D only, when the switch is on. No timer and no listener of its own: all work is done inside step() and draw().
   Times are in tau = D.ck.sec, seconds of the day in Japan. Everything made up is marked ASSUMED. Any fault: `broken`, and nothing more is drawn. */
(function (root) {
  'use strict';
  const P = (root.ChaseRiders = root.ChaseRiders || {});

  const AHEAD = 330; // s: a platform has people only for a train that arrives within this
  const SCAN = 500; // ms between two looks for new stops
  const NEW_A_SCAN = 4; // new visits made in one look (the rest in the next)
  const POSES = 12; // trains placed at their stop in one look
  const AGAIN = 1200; // ms until a stop that could not be made yet is tried again
  const SHOWN = [20, 24]; // visits in work or shown: phone, strong. One that is shown stays: see choose()
  const CAP = [110, 220]; // people of one stop at most: phone, strong (Max, 2026-12-31: rather fewer than some that disappear)
  const FEW = 0.65; // times that for a stop planned while the device is slow
  const LOTS = [440, 700]; // figures drawn: only those beyond NEARBY metres are thinned out for it, slowly
  const NEARBY = 70;
  const KEPT = 32; // solved visits kept
  const BYTES = 12 * 1024 * 1024; // of recorded walks
  const REACH = 460; // m: figures farther from the eye are not filled in
  const AWAY = 300; // m: a driven train this far off ends its live visit
  const Q = [1, 0.8, 0.6];
  const HANDS = 2; // workers that solve the walks
  const LONG = 75; // s of a stop in which people get on and off
  const WARM = 30; // s of a new live visit that are run ahead, 1 s a picture (ASSUMED)

  function mix32(a, b) { let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0; h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16; return h >>> 0; }
  function rand01(seed, i) { return mix32(seed, i) / 4294967296; }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const clock = () => (root.performance ? root.performance.now() : 0);

  // the width of the platform at u, from the sections of a stage [u, x, y, vx, vy, w, za, zb, ea, eb]
  function widthAt(stage, u) {
    const S = stage.sec;
    let i = 0;
    while (i < stage.n - 2 && S[(i + 1) * 10] < u) i++;
    const a = i * 10, b = Math.min(i + 1, stage.n - 1) * 10;
    const t = S[b] > S[a] ? clamp((u - S[a]) / (S[b] - S[a]), 0, 1) : 0;
    return S[a + 5] + (S[b + 5] - S[a + 5]) * t;
  }
  // where a stage lies in the world: its two ends and its middle
  function placeOf(stage) {
    const S = stage.sec, at = (i) => [stage.ox + S[i * 10 + 1] / stage.k, stage.oy + S[i * 10 + 2] / stage.k];
    return { a: at(0), b: at(stage.n - 1), mid: at(stage.n >> 1), k: stage.k };
  }
  // the cars of the drawn train (a Vis of the engine), with their places in the world
  function drawn(e, V) {
    return e.cars.map((q) => (q ? { c: q.c, a: q.a, tn: q.tn, x: V.cx + q.x / V.world, y: V.cy + q.y / V.world, dx: q.dx, dy: q.dy } : null));
  }
  // the first state 4 (going through a door) of any agent
  function firstThrough(tracks) {
    const K = tracks.keys;
    let at = Infinity;
    for (let i = 0; i < K.length; i += 6) if (K[i + 5] === 4 && K[i] < at) at = K[i];
    return at;
  }

  class Riders {
    constructor(f, file, mist, hooks) {
      this.f = f; this.file = file; this.mist = mist; this.hooks = hooks;
      this.visits = new Map(); // key -> visit
      this.empties = new Map(); // key -> stops.ver at which there was nothing to show
      this.active = []; // the visits in work or shown, nearest first
      this.note = ''; this.notes = new Map(); // why the last stop could not be made; key -> that, for tests
      this.later = new Map(); // key -> when to try again
      this.plain = new Map(); // stop -> length of the assumed platform under the ground, where the one of the data does not fit
      this.fars = new Map(); // station, section and way -> where its platform is, for those too far off to matter
      this.buf = new Float32Array(96 * 12);
      this.n = 0; this.shown = 0; this.m = null; this.ver = null;
      this.data = 'wait'; this.asked = false; this.why = null; this.broken = null;
      this.level = 0; this.pictures = 0; this.good = null; this.share = 1; this.close = this.wide = 0;
      this.pool = undefined; this.solving = 0; this.queue = []; // workers: undefined: not asked, null: none, else a list of { w, v, job }
      this.ms = 0; this.spent = 0; this.lastSec = null; this.lastScan = -Infinity;
      this.draw3 = null; this.gl = null; this.drawn = null; this.eye = [0, 0, 0];
      this.o = { x: 0, y: 0, z: 0, tx: 1, ty: 0, vx: 0, vy: 1 };
    }

    get q() { return Q[this.level]; }

    fail(e, gl) {
      this.broken = this.broken || e || new Error('riders');
      this.n = 0;
      try { if (gl) { gl.bindVertexArray(null); gl.enable(gl.BLEND); } this.free(gl || this.gl); } catch (e2) { /* gone */ }
    }

    step(now) {
      if (this.broken) return;
      try {
        const start = clock();
        if (this.pictures) this.ms += (this.spent - this.ms) * 0.05;
        this.spent = 0; this.solving = 0;
        this.picture(now);
        this.spent += clock() - start - this.solving; // the solving has its own limit, and ends
      } catch (e) { this.fail(e); }
    }

    // why nothing is to be done now, or null
    gate() {
      const f = this.f;
      if (this.hooks.on && !this.hooks.on()) return 'off';
      const k = f.T.LEVEL.k;
      if (k < 0.8 || k > 1.25) return 'size'; // figures are life size: they would not fit the doors (ASSUMED limits)
      if (f.map.getZoom() < 14.6) return 'zoom';
      if (f.flatOnly || !f.stops || !f.stops.now || !f.eye) return 'platforms';
      if (f.dots) return 'dots';
      if (!f.bodies || !f.bodies.doorsOf || !(root.ChaseBodies && root.ChaseBodies._ && root.ChaseBodies._.doorWindow)) return 'bodies';
      return null;
    }

    load() {
      this.asked = true;
      const none = () => { this.data = 'none'; };
      try {
        root.fetch(this.file('riders.json'))
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then((j) => { P.Plan.load(j); this.data = 'ok'; })
          .catch(none);
      } catch (e) { none(); }
    }

    // when pictures take too long (load: smoothed ms of a picture, chase.js): fewer figures far away, fewer people for the next trains. Nobody who stands near is ever taken away, and never all of them
    // (until copy 170 all were gone for 10 s after 5 slow seconds; the figures cost under 1 ms, so that helped nothing)
    govern(now) {
      const load = this.f.load || 0;
      this.pictures++;
      if (this.pictures % 90 === 0 && load > 24) { this.level = Math.min(Q.length - 1, this.level + 1); this.good = null; }
      if (load < 17) { if (this.good == null) this.good = now; else if (now - this.good > 4000) { this.level = Math.max(0, this.level - 1); this.good = now; } } else this.good = null;
    }

    picture(now) {
      this.n = 0; this.shown = 0;
      this.why = this.gate();
      if (this.why) return;
      if (!this.asked) this.load();
      this.govern(now);
      const f = this.f, D = f.live.D, sec = D.ck.sec, m = f.stops.now;
      const ver = f.stops.ver + '/' + (f.stops.caveV || 0);
      if (ver !== this.ver || m !== this.m) { this.m = m; this.ver = ver; this.rebind(); }
      const jumped = this.lastSec != null && Math.abs(sec - this.lastSec) > Math.max(2, 2 * (f.speed || 1) * (f.dt || 0.016));
      this.lastSec = sec;
      if (this.data === 'wait') { this.why = 'data'; return; }
      if (jumped || now - this.lastScan >= SCAN) { this.lastScan = now; this.scan(sec); }
      this.drive(sec);
      this.choose(sec);
      this.solve(sec);
      this.fill(sec);
    }

    /* ---------- finding the stops ---------- */
    scan(sec) {
      const f = this.f, D = f.live.D;
      for (const [key, v] of this.visits) {
        // another day, or never solved and long past
        if (v.ckDay !== D.ck.day || (!v.live && !v.play && sec > v.b + 90)) this.visits.delete(key);
      }
      const fresh = [], E = f.eye;
      for (const t of f.live._near()) {
        const e = t.v;
        if (!e || !e.f) continue;
        const whole = e.in && e.cars.some((q) => q && q.a >= 0.99); // a car that the map leaves out is null: only the doors of whole drawn cars are used
        const h = D.stopOf(t, sec + t.off);
        if (!h || h.a - t.off > sec + AHEAD) continue;
        const driven = !!t.doorsHand;
        if (driven && !whole) continue;
        if (!driven && sec > h.a - t.off + LONG + 60 && sec > h.a - t.off + 1) { const had = this.visits.get(h.key + ':' + (D.ck.day - (t.off ? 1 : 0))); if (had) had.t = t; continue; } // it has stood for long, all are off and on
        const day = D.ck.day - (t.off ? 1 : 0);
        // a driven train's times move with it: its stops are named by train and stop
        const key = driven ? 'drive:' + t.id + ':' + h.i + ':' + day : h.key + ':' + day;
        let v = this.visits.get(key);
        if (!v && driven) v = this.takeOver(t, h, key);
        // a drive that has just ended: its live visit plays on at this stop, no second one is made
        if (!v && !driven && this.wasDriven(t, h)) continue;
        if (v) {
          v.t = t; v.i = h.i;
          if (driven) { if (!v.live) this.goLive(v, sec); } else if (whole) this.arrive(v, t, sec);
          continue;
        }
        if (this.empties.get(key) === this.ver || this.later.get(key) > this.lastScan) continue;
        const q = this.fars.get(h.st + '/' + h.sec + '/' + h.d + h.e);
        if (q && Math.hypot(q[0] - E.x, q[1] - E.y) * q[2] > REACH + 90) continue;
        fresh.push([driven ? -1 : Math.abs(h.a - t.off - sec), key, t, h]);
      }
      // people wait on a platform before their train is in the picture: the next trains first
      fresh.sort((x, y) => x[0] - y[0]);
      let made = 0, posed = 0;
      for (const [, key, t, h] of fresh) {
        if (made >= NEW_A_SCAN || posed++ >= POSES) break;
        if (this.make(key, t, h, sec)) made++; else { if (this.later.size > 2000) { this.later.clear(); this.notes.clear(); } this.notes.set(key, this.note); this.later.set(key, this.lastScan + (this.note === 'cave' || this.note === 'height' ? 400 : AGAIN)); }
      }
      this.trim();
    }

    // the visit that was made from the timetable before the drive began
    takeOver(t, h, key) {
      for (const [old, v] of this.visits) {
        if (v.tid === t.id && v.i === h.i) {
          this.visits.delete(old); v.key = key; this.visits.set(key, v);
          return v;
        }
      }
      return null;
    }

    wasDriven(t, h) {
      for (const v of this.visits.values()) if (v.tid === t.id && v.i === h.i && v.live) return true;
      return false;
    }

    // the platform beside the middle car, or the next one out
    faceOf(cars, z, name) {
      const stops = this.f.stops, n = cars.length;
      for (let i = 0; i < n; i++) {
        const j = (n >> 1) + (i & 1 ? (i + 1) >> 1 : -(i >> 1)), c = cars[j];
        if (!c) continue;
        const F = stops.faceAt(c.x, c.y, z ? z(j) : null, c.dx, c.dy, name);
        if (F && F.side) return F;
      }
      return null;
    }

    // the doors of the cars on this platform side: Float32Array [u, w, lanes, vd, ok], and for each what the sill height needs. null: not known (yet)
    doorsFor(cars, F, stage, len) {
      const f = this.f, m = stage /* its own frame */, km = f.T.LEVEL.k, C = root.ChaseStops, list = [], found = { u: 0, t: 0 };
      for (let ci = 0; ci < cars.length; ci++) {
        const q = cars[ci];
        if (!q || !(q.a >= 0.99) || !q.c.rec) continue;
        const c = q.c, Dd = f.bodies.doorsOf(c.rec.m, c.rec.row);
        if (!Dd || Math.abs(Dd.l - c.len) > 0.6) continue;
        const fl = c.flip ? -1 : 1, Cx = (q.x - m.ox) * m.k, Cy = (q.y - m.oy) * m.k, half = (c.len / 2) * km;
        for (let j = 0; j + 4 < Dd.d.length; j += 5) {
          const ff = (2 * Dd.d[j]) / Dd.l - 1;
          const Px = Cx + q.dx * fl * half * ff - q.dy * F.side * Dd.hw * km;
          const Py = Cy + q.dy * fl * half * ff + q.dx * F.side * Dd.hw * km;
          const at = C.stageFind(stage, Px, Py, found), w = Dd.d[j + 1] * km;
          let u, v, ok = 0;
          if (at) {
            u = at.u;
            v = F.face ? widthAt(stage, u) - at.t : at.t;
            // where the edge of the data lies a little off the track, people step over the gap (ASSUMED)
            ok = u >= 0.6 && u <= len - 0.6 && v >= -2.4 && v <= 1.1 ? 1 : 0;
            v = clamp(v, -0.9, 0.15);
          } else {
            // past an end of the platform (a train longer than it): nobody uses this door. It is kept, at the nearer end, so the doors stay in order
            const S = stage.sec, b = (stage.n - 1) * 10;
            u = Math.hypot(Px - S[1], Py - S[2]) <= Math.hypot(Px - S[b + 1], Py - S[b + 2]) ? 0 : len;
            v = 0;
          }
          list.push({ u, w, lanes: w >= 1.1 ? 2 : 1, v, ok, ci, along: fl * half * ff, z0: Dd.d[j + 2] * km, sill: null });
        }
      }
      this.misfit = list.length > 0; // doors are known, but none is at the platform
      if (!list.some((d) => d.ok)) return null;
      list.sort((a, b) => a.u - b.u);
      const doors = new Float32Array(5 * list.length);
      list.forEach((d, j) => doors.set([d.u, d.w, d.lanes, d.v, d.ok], 5 * j));
      return { doors, meta: list };
    }

    // one visit: who gets off and on at which door
    plan(v, doors, live) {
      const h = v.h, f = this.f, strip = v.strip, a = v.a, b = v.b;
      const win = root.ChaseBodies._.doorWindow(a, b);
      // a train that stands for long: people get on and off in the first part of it (ASSUMED), the rest is quiet
      const shut = Math.min(win.close0, win.open0 + LONG);
      const dayType = v.dayType, seed = v.seed;
      const c = P.Plan.count(h.st, h.sec, h.d, h.e, dayType);
      const nd = doors.length / 5;
      const cap = Math.round(CAP[f.strong ? 1 : 0] * (this.level > 1 ? FEW : 1));
      const N = P.Plan.people({ seed, n: c.n, hour: (((a / 3600) % 24) + 24) % 24, dayType, doors, open0: win.open0, close0: live ? win.open0 + 600 : shut, first: h.first, last: h.e, cap });
      const agents = [], figs = [], E = strip.exits, ne = E.length / 2;
      let m = 0;
      const add = (role, door) => {
        const figSeed = mix32(seed, 1000 + m);
        let fig = P.Figures.make(figSeed);
        if (fig.wide && doors[5 * door + 1] < 0.8) fig = P.Figures.make(figSeed, { gear: 0 });
        // the nearest exit 7 times in 10, else the next one (ASSUMED)
        const u = doors[5 * door];
        const near = [];
        for (let i = 0; i < ne; i++) near.push(i);
        near.sort((x, y) => Math.abs(E[2 * x] - u) - Math.abs(E[2 * y] - u));
        const exit = near.length > 1 && rand01(seed, 5000 + m) >= 0.7 ? near[1] : near[0];
        // a live visit: all come within the next few seconds (ASSUMED)
        const ta = role ? a - 15 - (live ? 15 : N.W) * rand01(seed, 3000 + m) : 0;
        agents.push({ role, door, r: fig.r, v0: fig.v0, acc: fig.acc, turn: fig.turn, wide: fig.wide, exit, ta });
        figs.push(fig);
        m++;
      };
      for (let j = 0; j < nd; j++) for (let i = 0; i < N.A[j]; i++) add(0, j);
      for (let j = 0; j < nd; j++) for (let i = 0; i < N.B[j]; i++) add(1, j);
      const visit = { seed, a, b, open0: win.open0, close0: live ? Infinity : shut, notBefore: live ? -Infinity : v.notBefore, doors, agents, end: live ? Infinity : Math.min(b, shut) + 90 };
      return { visit, figs };
    }

    make(key, t, h, sec) {
      const f = this.f, D = f.live.D, driven = !!t.doorsHand, a = h.a - t.off, b = h.b - t.off;
      const dwell = driven ? null : D.dwell(t, sec + t.off);
      const stands = !!dwell && Math.abs(dwell[0] - h.a) < 1.5 && t.v.in && t.v.cars.some((q) => q && q.a >= 0.99);
      const cars = stands ? drawn(t.v, f.live.V) : this.hooks.pose(t, a + 0.5);
      this.note = 'pose';
      if (!cars) return false; // not placed yet: asked again
      const mid = cars[cars.length >> 1] || cars.find(Boolean), E = f.eye;
      if (!mid) return false;
      if (!driven) {
        const k = f.T.kAt(mid.y), far = Math.hypot(mid.x - E.x, mid.y - E.y) * k;
        if (far > REACH + 90) { if (this.fars.size > 3000) this.fars.clear(); this.fars.set(h.st + '/' + h.sec + '/' + h.d + h.e, [mid.x, mid.y, k]); return false; }
      }
      const rz = stands ? t.v.rz : null;
      this.note = 'height';
      const empty = () => { this.empties.set(key, this.ver); return false; };
      // in a tunnel, or only under a house: then the height tells whether the platform there is its own. Under the ground the platforms are made when a train is to stop at them
      const under = !!this.hooks.cave && cars.some((c) => c && c.tn > 0.5);
      let zs = null, name = null;
      const at = h.st + '/' + h.sec + '/' + h.d;
      if (under && !rz) { zs = this.hooks.cave(t, h, a + 0.5, true); if (zs === null || zs === false) return false; }
      let F = this.faceOf(cars, rz ? (j) => (rz[j] ? rz[j][2] : null) : under ? () => zs : null);
      if (!F && under) {
        this.note = 'cave';
        name = this.hooks.cave(t, h, a + 0.5, false, this.plain.get(at) || 0);
        if (name === null) return empty();
        if (name === false) return false;
        F = this.faceOf(cars, null, name);
      }
      // the outline of the data does not fit this track: an assumed platform instead, once
      const other = () => {
        if (!name || this.plain.has(at)) return empty();
        this.plain.set(at, Math.round((t.v.f.m && t.v.f.m.L) || 200) + 12);
        return false;
      };
      this.note = 'face';
      if (!F) return other();
      const stage = f.stops.stage(F.p);
      const strip = stage && root.ChaseStops.strip(stage, F.face, true);
      this.note = 'strip';
      if (!strip) return other();
      this.note = 'gates';
      if (strip.gated) return empty(); // the gates do not move: nobody there
      const got = this.doorsFor(cars, F, stage, strip.len);
      this.note = this.misfit ? 'doors' : 'body';
      if (!got && this.misfit) return other();
      if (!got) return false; // the bodies or the door data may still be on the way
      const day = D.ck.day - (t.off ? 1 : 0);
      const v = {
        key, t, tid: t.id, i: h.i, h, ckDay: D.ck.day, a: driven ? sec + 15 : a, b: driven ? sec + 3600 : b,
        dayType: (t.off ? t.C.before : t.C.day) === 2 ? 2 : 1, seed: mix32(hashStr(h.key), day),
        stage, strip, face: F.face, cave: name, at: placeOf(stage), prev: null, notBefore: -Infinity,
        job: null, play: null, live: null, over: false, stood: stands, meta: got.meta, dist: 0, born: [], outs: [],
      };
      let prev = null;
      for (const q of this.visits.values()) if (q.strip.key === strip.key && !q.live && q.a < v.a && (!prev || q.a > prev.a)) prev = q;
      if (prev) { v.prev = prev.key; const pv = prev.play || prev.job; if (pv) v.notBefore = pv.visit.close0; }
      if (driven) {
        const p = this.plan(v, got.doors, true);
        v.job = { visit: p.visit, figs: p.figs, meta: got.meta, gen: null };
        this.goLive(v, sec);
      } else {
        const p = this.plan(v, got.doors, false);
        v.job = { visit: p.visit, figs: p.figs, meta: got.meta, gen: null };
      }
      this.sills(v);
      this.visits.set(key, v);
      return true;
    }

    // a train that stands: the height of its door sills, and the places of its doors as they really are
    arrive(v, t, sec) {
      const D = this.f.live.D, d = D.dwell(t, sec + t.off);
      if (!d || Math.abs(d[0] - t.off - v.a) >= 1.5) return;
      if (!v.stood) {
        const cars = drawn(t.v, this.f.live.V), rz = t.v.rz;
        const F = this.faceOf(cars, rz && !v.cave ? (j) => (rz[j] ? rz[j][2] : null) : null, v.cave);
        const got = F && F.face === v.face && this.doorsFor(cars, F, v.stage, v.strip.len);
        if (got) {
          v.stood = true;
          const now = v.job || v.play, old = now.visit.doors;
          let moved = old.length !== got.doors.length;
          for (let j = 0; !moved && j < old.length; j += 5) moved = Math.abs(old[j] - got.doors[j]) > 0.5 || Math.abs(old[j + 3] - got.doors[j + 3]) > 0.5;
          // solve again with the real doors, if nobody has gone through a door yet; what is shown stays until that is done
          if (moved && !(v.play && sec >= v.play.first4)) {
            const p = this.plan(v, got.doors, false);
            v.job = { visit: p.visit, figs: p.figs, meta: got.meta, gen: null };
          }
          v.meta = got.meta;
        }
      }
      this.sills(v);
    }

    sills(v) {
      const e = v.t.v, rz = e && e.rz;
      if (!v.stood || !rz) return;
      const z0 = (meta) => {
        for (const d of meta) {
          const c = rz[d.ci];
          if (c) d.sill = c[2] + c[5] * d.along + d.z0;
        }
      };
      if (v.job) z0(v.job.meta);
      if (v.play) z0(v.play.meta);
    }

    /* ---------- a driven train: the walk is stepped with its real doors ---------- */
    goLive(v, sec) {
      const Sim = P.Sim, has = v.play;
      const from = has || v.job;
      if (!from) return;
      const visit = Object.assign({}, from.visit, { close0: Infinity, end: Infinity });
      const live = has ? Sim.Live.from(v.strip, visit, has.tracks, sec) : new Sim.Live(v.strip, visit);
      v.live = { sim: live, figs: from.figs, meta: from.meta, visit, sec, warm: has ? 0 : WARM, open: 0, had: false, placed: false, been: false };
      v.job = null; v.play = null; v.born = []; v.outs = []; v.stood = false;
    }

    drive(sec) {
      const f = this.f, D = f.live.D;
      for (const v of this.visits.values()) {
        const L = v.live;
        if (!L) continue;
        const t = v.t;
        const far = Math.hypot(t.x - v.at.mid[0], t.y - v.at.mid[1]) * v.at.k > AWAY;
        if (!far) L.been = true; // it may be made while the train is still on its way
        // over: kept, so that the same stop is not filled a second time
        if (L.sim.done || (far && L.been)) { v.live = null; v.over = true; continue; }
        let open = 0, here = false;
        if (t.doorsHand) {
          const h = D.stopOf(t, sec + t.off);
          here = !!h && h.i === v.i;
          if (here) open = t.doorsHand() || 0;
        }
        if (open > 0 && !L.placed) {
          L.placed = true;
          const e = t.v;
          if (e) {
            const cars = drawn(e, f.live.V), rz = e.rz;
            const F = this.faceOf(cars, rz && !v.cave ? (j) => (rz[j] ? rz[j][2] : null) : null, v.cave);
            const got = F && F.face === v.face && this.doorsFor(cars, F, v.stage, v.strip.len);
            if (got) {
              if (got.doors.length === L.visit.doors.length) L.sim.doors(got.doors);
              L.meta = got.meta; v.stood = true;
            }
          }
        }
        if (v.stood && t.v && t.v.rz) {
          const rz = t.v.rz;
          for (const d of L.meta) if (rz[d.ci]) d.sill = rz[d.ci][2] + rz[d.ci][5] * d.along + d.z0;
          if (open === 0 && L.had) v.stood = false; // the train may move now: the heights stay as they were
        }
        const shutting = open < L.open || (open === 0 && (L.had || !here && L.placed));
        let dt = clamp(sec - L.sec, 0, 5); // the clock of the map: paused is paused
        if (L.warm > 0) { const w = Math.min(1, L.warm); L.warm -= w; dt += w; }
        L.sec = sec;
        if (dt > 0 || open !== L.open) L.sim.step(dt, open, shutting);
        L.open = open;
        if (open > 0) L.had = true;
      }
    }

    /* ---------- the platforms were made again ---------- */
    rebind() {
      this.empties.clear();
      if (!this.visits.size) return;
      const f = this.f, byKey = new Map();
      const all = f.stops.now.made.slice();
      if (f.stops.caves) for (const c of f.stops.caves.values()) if (c.m) all.push(...c.m.made);
      for (const p of all) {
        const stage = f.stops.stage(p);
        if (stage) byKey.set(stage.key, stage);
      }
      for (const [key, v] of this.visits) {
        const stage = byKey.get(v.stage.key);
        let keep = false;
        if (stage) {
          const at = placeOf(stage);
          const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * v.at.k <= 2;
          if (near(at.a, v.at.a) && near(at.b, v.at.b)) {
            const strip = root.ChaseStops.strip(stage, v.face, true);
            if (strip && !strip.gated) { v.stage = stage; v.strip = strip; v.at = at; keep = true; }
          }
        }
        if (!keep) this.visits.delete(key);
      }
    }

    // at most KEPT solved visits and BYTES of walks
    trim() {
      const sec = this.lastSec, E = this.f.eye, m = new Map();
      for (const v of this.visits.values()) if (v.play) m.set(v, (sec > v.play.tracks.t1 + 1 ? 1e6 : 0) + Math.hypot(E.x - v.at.mid[0], E.y - v.at.mid[1]) * v.at.k + 0.2 * Math.max(0, v.a - sec)); // those of the past go first, then the farthest and the latest
      const solved = [...m.keys()].sort((a, b) => m.get(b) - m.get(a));
      const size = (v) => v.play.tracks.keys.byteLength + v.play.tracks.off.byteLength;
      let bytes = 0, n = solved.length; const seen = new Set(this.active);
      for (const v of solved) bytes += size(v);
      for (const v of solved) {
        if (n <= KEPT && bytes <= BYTES) break;
        if (seen.has(v)) continue; // not from under the eyes of the viewer
        this.visits.delete(v.key); n--; bytes -= size(v);
      }
    }

    // the visits in work or shown: those of this time, the nearest to the eye
    choose(sec) {
      const E = this.f.eye, list = [];
      for (const v of this.visits.values()) {
        const t = v.play && v.play.tracks;
        const now = v.live || (v.job && sec >= v.a - AHEAD && sec <= v.b + 90) || (t && sec >= t.t0 - 1 && sec <= t.t1 + 1);
        if (!now) continue;
        v.dist = Math.max(0, Math.hypot(E.x - v.at.mid[0], E.y - v.at.mid[1]) * v.at.k - v.stage.len / 2);
        list.push(v);
      }
      // near ones first, by 40 m; of those at the same distance the ones with a train, then the next to have one
      const when = (v) => (v.live || (sec >= v.a - 20 && sec <= Math.min(v.b + 15, v.a + 90)) ? 0 : Math.min(Math.abs(sec - v.a), Math.abs(sec - v.b)));
      // who is shown already counts as 60 m nearer: crowds do not take turns while the viewer moves
      const was = new Set(this.active), rank = (v) => Math.floor(Math.max(0, v.dist - (was.has(v) && v.play ? 60 : 0)) / 40);
      list.sort((a, b) => rank(a) - rank(b) || (was.has(b) ? 1 : 0) - (was.has(a) ? 1 : 0) || when(a) - when(b));
      const most = SHOWN[this.f.strong ? 1 : 0];
      this.queue = list.slice(0, 2 * most); // solved before they are shown
      // one that must go fades out first, one that comes fades in
      const dt = clamp(this.f.dt || 0.016, 0, 0.1), on = new Set(list.slice(0, most)), out = [];
      for (const v of list) { const goal = on.has(v) ? 1 : 0; if (v.fade === undefined) v.fade = goal && v.dist < 150 && !was.size ? 1 : 0; v.fade += clamp(goal - v.fade, -dt / 0.8, dt / 0.8); if (goal || (was.has(v) && v.fade > 0)) out.push(v); }
      this.active = out;
    }

    /* places on the platforms shown, near the eye, for the buildings that stand before them (look2 of chase.js makes those see-through): [[x, y of the world, z], ...] */
    seats(most) {
      const out = [], E = this.f.eye, o = {};
      const seen = new Set();
      for (const v of this.active) {
        if (v.dist > 260 || seen.has(v.stage.key) || (v.cave && !this.f.caveOn) || !(v.play || v.live || v.job)) continue;
        seen.add(v.stage.key);
        const S = v.stage, step = 18;
        for (let u = Math.min(9, S.len / 2); u < S.len; u += step) {
          root.ChaseStops.stageAt(S, u, widthAt(S, u) / 2, o);
          const x = S.ox + o.x / S.k, y = S.oy + o.y / S.k, d = Math.hypot(x - E.x, y - E.y) * S.k;
          if (d < 300) out.push([x, y, o.z + 1.2, d]);
        }
      }
      out.sort((a, b) => a[3] - b[3]);
      if (out.length > most) out.length = most;
      return out;
    }

    /* ---------- solving, a slice a picture ---------- */
    /* The walks are solved in workers (this same file, see worker.js of this folder): one stop takes up to a second. Without workers here, a slice a picture */
    hands() {
      if (this.pool !== undefined) return this.pool;
      this.pool = null;
      if (!root.Worker || !this.hooks.worker) return null;
      try {
        const L = [];
        for (let i = 0; i < HANDS; i++) {
          const h = { w: this.hooks.worker(), v: null, job: null };
          h.w.onmessage = (e) => {
            const v = h.v, job = h.job; h.v = h.job = null;
            if (!v || !job) return;
            job.sent = false; this.took = [Math.round(clock() - h.at), Math.round((e.data && e.data.ms) || 0)]; // ms: asked for, worked on
            if (e.data && e.data.tracks) { if (v.job === job && !v.live) this.solved(v, job, e.data.tracks); } else this.noHands();
          };
          h.w.onerror = () => this.noHands();
          L.push(h);
        }
        this.pool = L;
      } catch (e) { this.noHands(); }
      return this.pool;
    }

    noHands() {
      const L = this.pool; this.pool = null;
      if (L) for (const h of L) { if (h.job) h.job.sent = false; h.job = h.v = null; try { h.w.terminate(); } catch (e) { /* gone */ } }
    }

    // what is to be known of the visit before, for a job that begins. -> the walks of others still on the platform
    before(v, job) {
      const p = v.prev && this.visits.get(v.prev);
      let from = job.visit.a - 1;
      for (const g of job.visit.agents) if (g.role && g.ta - 1 < from) from = g.ta - 1;
      if (p && (p.play || p.job)) job.visit.notBefore = (p.play || p.job).visit.close0;
      return p && p.play && p.play.tracks.t1 > from ? [p.play.tracks] : [];
    }

    solved(v, job, tracks) {
      v.play = { tracks, visit: job.visit, figs: job.figs, meta: job.meta, first4: firstThrough(tracks) };
      v.job = null; v.outs = [];
      this.sills(v);
    }

    give(L) {
      for (const h of L) {
        if (h.job) continue;
        for (let v of this.queue) {
          if (!v.job || v.live || v.job.sent) continue;
          let held = false;
          for (;;) {
            const p = v.prev && this.visits.get(v.prev);
            if (!p || !p.job || p.live || p.b + 90 <= v.a - AHEAD) break;
            if (p.job.sent) { held = true; break; }
            v = p;
          }
          if (held) continue;
          const job = v.job, s = v.strip, others = this.before(v, job);
          h.v = v; h.job = job; job.sent = true; job.gen = null; h.at = clock();
          h.w.postMessage({ strip: { key: s.key, face: s.face, len: s.len, K: s.K, dep: s.dep, obs: s.obs, exits: s.exits, low: s.low }, visit: job.visit, others });
          break;
        }
      }
    }

    solve() {
      const L = this.hands();
      if (L) { this.give(L); return; }
      const load = this.f.load || 0;
      const budget = load > 20 ? 0 : load > 11 ? 1 : 2; // ms
      if (!budget) return;
      const start = clock();
      do {
        let v = this.active.find((q) => q.job && !q.live);
        if (!v) return;
        // the visit before on the same strip comes first
        for (;;) {
          const p = v.prev && this.visits.get(v.prev);
          if (!p || !p.job || p.live || p.b + 90 <= v.a - AHEAD) break;
          v = p;
        }
        const job = v.job;
        if (!job.gen) {
          job.gen = P.Sim.solve(v.strip, job.visit, this.before(v, job));
        }
        const r = job.gen.next();
        if (r.done) this.solved(v, job, r.value);
      } while (clock() - start < budget);
      this.solving += clock() - start;
    }

    /* ---------- playing back into the instance buffer ---------- */
    fill(sec) {
      const E = this.f.eye, m = this.m;
      this.eye[0] = (E.x - m.ox) * m.k;
      this.eye[1] = (E.y - m.oy) * m.k;
      this.eye[2] = E.z1 != null ? E.z1 : (E.z || 0) + 30;
      this.close = this.wide = 0;
      for (const v of this.active) {
        if (v.dist > REACH || (v.cave && !this.f.caveOn)) continue;
        const before = this.n;
        if (v.live) this.fillLive(v, sec); else if (v.play) this.fillPlay(v, sec);
        if (this.n > before) this.shown++;
      }
      // room for those far away: a share of them that changes slowly, always the same ones first
      const most = LOTS[this.f.strong ? 1 : 0] * Q[this.level], goal = clamp((most - this.close) / Math.max(1, this.wide), 0.12, 1), K = (this.share += (goal - this.share) * (goal < this.share ? 0.06 : 0.02)), B = this.buf, E3 = this.eye;
      for (let i = 0; i < this.n; i++) { const o = i * 12, d = Math.hypot(B[o] - E3[0], B[o + 1] - E3[1], B[o + 2] - E3[2]); if (d <= NEARBY) continue; const k = 1 + (K - 1) * clamp((d - NEARBY) / 40, 0, 1), rank = (B[o + 6] * 977.13 + B[o + 7] * 31.7) % 1; B[o + 10] *= clamp((k * 1.1 - rank) / 0.1, 0, 1) * clamp((436 - d) / 25, 0, 1); }
    }

    fillPlay(v, sec) {
      const Sim = P.Sim, { tracks, figs, meta, visit } = v.play;
      if (sec < tracks.t0 || sec > tracks.t1) return;
      const K = tracks.keys, off = tracks.off;
      for (let i = 0; i < tracks.n; i++) {
        if (off[i + 1] <= off[i]) continue;
        const first = off[i] * 6, last = (off[i + 1] - 1) * 6, agent = visit.agents[i];
        const s = (v.outs[i] = Sim.sample(tracks, i, sec, v.outs[i] || {}));
        if (s.state === 0 || s.state === 5) continue;
        let show = 1;
        if (agent.role) show = clamp((sec - K[first]) / 0.6, 0, 1); // it comes at an exit
        if (K[last + 5] === 0) show = Math.min(show, clamp((K[last] - sec) / 0.6, 0, 1)); // and goes at one
        if (show > 0) this.put(v, s, figs[i], meta[agent.door], show);
      }
    }

    fillLive(v, sec) {
      const L = v.live, sim = L.sim, figs = L.figs;
      for (let i = 0; i < sim.n; i++) {
        const s = (v.outs[i] = v.outs[i] || {});
        sim.get(i, s);
        if (s.state === 0 || s.state === 5) continue;
        const agent = L.visit.agents[i];
        if (v.born[i] === undefined) v.born[i] = L.warm > 0 ? -Infinity : sec;
        const show = agent.role ? clamp((sec - v.born[i]) / 0.6, 0, 1) : 1;
        if (show > 0) this.put(v, s, figs[i], L.meta[agent.door], show);
      }
    }

    // one figure: from the strip of its platform (u, v) to the platform frame
    put(v, s, fig, door, show) {
      const face = v.face, stage = v.stage, o = this.o;
      const w = widthAt(stage, s.u), inside = Math.max(s.v, 0);
      root.ChaseStops.stageAt(stage, s.u, face ? w - inside : inside, o);
      let X = o.x, Y = o.y, Z = o.z;
      const inward = face ? -1 : 1; // +v along the across vector of the stage
      if (s.v < 0) { X += o.vx * inward * s.v; Y += o.vy * inward * s.v; }
      if (door && door.sill != null && s.v < 0.25 && Math.abs(s.u - door.u) < door.w / 2 + 0.3) {
        const k = clamp((0.25 - s.v) / 0.4, 0, 1);
        Z += (door.sill - Z) * k * k * (3 - 2 * k);
      }
      // the stage may be in an older frame than the platforms of now
      const m = this.m;
      if (stage.ox !== m.ox || stage.oy !== m.oy) { X = (stage.ox + X / stage.k - m.ox) * m.k; Y = (stage.oy + Y / stage.k - m.oy) * m.k; }
      const E = this.eye;
      if ((X - E[0]) * (X - E[0]) + (Y - E[1]) * (Y - E[1]) + (Z - E[2]) * (Z - E[2]) > REACH * REACH) return;
      const c = Math.cos(s.head), n = Math.sin(s.head) * inward;
      if ((this.n + 1) * 12 > this.buf.length) { const more = new Float32Array(this.buf.length * 2); more.set(this.buf); this.buf = more; }
      const B = this.buf, at = this.n * 12, turns = s.dist / fig.cycle;
      B[at] = X; B[at + 1] = Y; B[at + 2] = Z;
      B[at + 3] = Math.atan2(o.ty * c + o.vy * n, o.tx * c + o.vx * n);
      B[at + 4] = turns - Math.floor(turns);
      B[at + 5] = clamp(s.speed / 0.25, 0, 1);
      B[at + 6] = fig.h; B[at + 7] = fig.build; B[at + 8] = fig.k8; B[at + 9] = fig.k9;
      B[at + 10] = show * (v.fade === undefined ? 1 : v.fade);
      if ((X - E[0]) * (X - E[0]) + (Y - E[1]) * (Y - E[1]) + (Z - E[2]) * (Z - E[2]) > NEARBY * NEARBY) this.wide++; else this.close++;
      B[at + 11] = s.dist % 64;
      this.n++;
    }

    draw(gl, local, MVP, world, zoom, haze) {
      if (this.broken) return;
      try {
        if (!this.n || zoom < 14.6 || !this.f.stops || this.f.stops.now !== this.m) return;
        const start = clock(), m = this.m;
        if (!this.draw3) this.draw3 = new P.Draw(this.mist);
        this.gl = gl;
        this.drawn = this.draw3.draw(gl, Float32Array.from(local(MVP, world, m.ox, m.oy, m.k)), haze, this.eye, this.buf, this.n, 1);
        this.spent += clock() - start;
      } catch (e) { this.fail(e, gl); }
    }

    free(gl) {
      this.noHands(); this.pool = this.broken ? null : undefined; this.queue = [];
      const d = this.draw3;
      this.draw3 = null; this.drawn = null; this.gl = null;
      this.visits.clear(); this.empties.clear(); this.fars.clear(); this.later.clear(); this.active = [];
      this.n = 0; this.shown = 0; this.m = null; this.ver = null;
      this.buf = new Float32Array(96 * 12);
      if (d) d.lost(gl);
    }

    lost(gl) {
      try { this.free(gl); } catch (e) { this.broken = this.broken || e; }
    }

    state() {
      let solved = 0, queue = 0;
      for (const v of this.visits.values()) { if (v.play) solved++; if (v.job && !v.live) queue++; }
      const d = this.drawn, on = this.hooks.on ? this.hooks.on() : true, showing = this.n > 0 && d;
      return { on, ok: !this.broken, broken: this.broken ? String(this.broken.message || this.broken) : null, q: this.q, visits: this.visits.size, solved, queue, shown: this.shown, n: showing ? d.n.slice() : [0, 0, 0], tris: showing ? d.tris : 0, ms: Math.round(this.ms * 100) / 100, data: this.data, why: this.why };
    }
  }

  P.Riders = Riders;
  if (typeof module !== 'undefined' && module.exports) module.exports = Riders;
})(typeof window !== 'undefined' ? window : globalThis);

/* In a worker this same file only solves walks (ChaseRiders.Sim): { strip, visit, others } -> { tracks } or { error } */
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (e) => {
    const at = performance.now();
    try {
      const g = self.ChaseRiders.Sim.solve(e.data.strip, e.data.visit, e.data.others); let r;
      do r = g.next(); while (!r.done);
      const t = r.value;
      self.postMessage({ tracks: t, ms: performance.now() - at }, [t.keys.buffer, t.off.buffer].filter((b, i, a) => a.indexOf(b) === i));
    } catch (err) { self.postMessage({ error: String((err && err.message) || err) }); }
  };
}
