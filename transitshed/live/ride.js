/*! © 2026 Max Yasuda, CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/ (parts by others: LICENSE.txt) */ /* The sounds of the ride of a followed train (live/ride.js, loaded after live/sound.js when the build has the part `ride`).

   Real recordings only, nothing is made by the machine: live/ride/list.json names the pieces (build/japan-ride.py cuts them out of recordings with a free licence; their authors and licences are
   in the list and on the page under "About"). What this file does with them: it plays a piece from a place in it, repeats a loop, fades pieces into each other and sets how loud they are.
   No filter, no change of pitch or speed, no tone of its own.

   Three sets. `emu` (a commuter train of JR East): the train speeding up from a stand, the cruise as a loop, the train braking to a stand. `shinkansen` and `diesel`: the cruise only, louder
   with the speed. They are recordings of the trains named in the credits, NOT of the train that is followed: a Hankyu train sounds like the JR train of the recording. Which set:
   Shinkansen lines the Shinkansen; a model whose name says KiHa, or a line whose tracks have no wires in OpenStreetMap: the diesel; other trains of railways and subways: the commuter train.
   Silent: trams, monorails, guideways, cable cars, steam, battery and hybrid trains (no free recording), and lines where the data do not say whether a train is electric.
   Not there, because no free recording of Japan was found or the data do not say where: level crossing bells, tunnels, rail joints as a layer of their own, a standing train's hum.

   The motion is the engine's own (train-live.js, `step`): a train speeds up at one rate, runs at one speed and brakes at the same rate. The piece of speeding up begins when the train leaves;
   the piece of braking is begun at the place in it from which it ends as the train stands. Between them the loop. At 1x the three are in step with the picture; from 3x on the ride fades
   and from 5x it is silent, since a recording cannot be played faster. While a melody plays the ride is turned down.

   It joins the one sound switch and the one volume: TrainSound.join(), TrainSound.context(), TrainSound.output(). Nothing is loaded before the sound is on and a train with a set is followed. */
(function (root) {
  'use strict';
  /* level: the ride against the melodies' volume (its files have -23 LUFS, the melodies -17: 0.4 puts the cruise 14 dB under a melody). duck: while a melody plays. x: seconds of a fade between
     two pieces. fade: clock speeds between which the ride fades out. beat: ms between two looks at the train. off: seconds a one-shot piece may be away from where it should be before it is
     begun again (a jump of the clock). pre: seconds of the piece heard before the train moves. most: the loudest the cruise gets when the train is faster than the recording.
     pow: the cruise gets louder with speed ^ pow (rolling noise: about 30 log v; assumed). */
  const RIDE = { base: 'live/ride/', level: 0.4, duck: 0.35, x: 1.5, fade: [3, 5], beat: 100, off: 0.6, pre: 0.3, most: 1.4, pow: 1.5, kinds: [0, 1, 2, 3] };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const KIHA = /ki\s?ha|キハ/i, NONE = /steam|蒸気|機関車|locomotive|\bSL\b|\bBEC|\bEV-E|\bHB-E|\bGV-E|\bH100\b|\bYC1\b|\bDEC\d|\bDE10\b|\bDD51\b|hybrid|battery|ハイブリッド|蓄電池/i;

  // which set a train gets: null = silent. kind: of its line (net.json). model: its name as the page shows it, or null
  function setOf(list, kind, line, model) { if (!list || !RIDE.kinds.includes(kind)) return null; if (kind === 0) return list.sets.shinkansen ? 'shinkansen' : null; const m = model || ''; if (KIHA.test(m)) return list.sets.diesel ? 'diesel' : null; if (NONE.test(m)) return null; if (list.diesel.includes(line)) return list.sets.diesel ? 'diesel' : null; if (list.unknown.includes(line)) return null; return list.sets.emu ? 'emu' : null; }

  // the motion of a train as the engine has worked it out for the leg it is on: null = not known; run false = it stands. Seconds of the timetable, metres a second
  function motion(live, id) { try { const dv = root.TrainDrive && root.TrainDrive.motion ? root.TrainDrive.motion(id) : null; if (dv) return dv; /* the viewer drives this train (trains-drive.js): its own motion, in the same words; tg, ts: how long speeding up and braking last, tol: how far a piece may be out of step */ const D = live.D, t = D.trains.get(id); if (!t || t.leg == null) return null; const k = Math.max(1e-6, +live.S.speed || 1); if (!(t.leg & 1) || !(t.T > 0)) return { run: false, k }; const q = live.time().sec + (t.off || 0) - t.t0 - t.dep; if (!(q >= -1 && q <= t.T + 1)) return { run: false, k }; const qq = clamp(q, 0, t.T), v = t.m ? root.TrainLive.fast(t.m, qq) : t.vm; return { run: true, k, q: qq, T: t.T, ta: t.ta, tg: t.ta, ts: t.m ? t.m.tb : t.ta, v, vm: t.vm }; } catch (e) { return null; } }

  // how loud the cruise is at v metres a second
  const loud = (S, v) => clamp(Math.pow(Math.max(0, v) / S.v, RIDE.pow), S.lo || 0, RIDE.most);
  // how much of the whole ride is heard at clock speed k
  const share = (k) => clamp((RIDE.fade[1] - k) / (RIDE.fade[1] - RIDE.fade[0]), 0, 1);

  /* What should sound now: the gain of each piece (their squares add up to 1 before the loudness of the cruise, so a fade keeps the power) and the place in the two one-shot pieces.
     r, left: real seconds since the train left and until it stands. */
  function want(m, S) { const o = { go: 0, run: 0, slow: 0, goAt: 0, slowAt: 0 }; if (!m || !m.run || !S) return o; const X = RIDE.x, r = m.q / m.k, left = (m.T - m.q) / m.k, ta = m.ta / m.k, tg = m.tg != null ? m.tg / m.k : ta, ts = m.ts != null ? m.ts / m.k : ta; let wg = 0, ws = 0;
    if (S.go) { const end = Math.min(S.go.len - S.go.t0 - 0.2, Math.max(tg, 3)); wg = clamp((end - r) / X, 0, 1); o.goAt = clamp(S.go.t0 - RIDE.pre + r, 0, S.go.len); }
    if (S.slow) { const win = Math.min(S.slow.stop - 0.2, Math.max(ts, 3) + X); ws = clamp((win - left) / X, 0, 1); o.slowAt = clamp(S.slow.stop - left, 0, S.slow.len); }
    o.go = Math.sqrt(wg * (1 - ws)); o.slow = Math.sqrt(ws); o.run = S.run ? Math.sqrt((1 - wg) * (1 - ws)) * loud(S, m.v) : 0; return o; }

  /* The player. E: { sound: TrainSound, live(): the engine or null, kind(line id), model(train id), get(url) -> Promise<ArrayBuffer>, json(url) -> Promise, doc, later(f, ms), clear(h) } */
  function player(E) {
    let on = false, id = null, duck = false, list = null, asked = false, timer = 0, dead = false, ctx = null, master = null, set = null, name = null; const bufs = new Map(), voices = { go: null, run: null, slow: null }, log = [];
    const url = (f) => RIDE.base + f + (E.v ? '?v=' + E.v : '');
    function ask() { if (asked) return; asked = true; E.json(url('list.json')).then((j) => { if (j && j.f === 1 && j.sets) { list = j; if (E.change) E.change(); } }, () => { E.later(() => { asked = false; }, 30000); /* not there: asked again after half a minute */ }); }
    function buffer(f) { let b = bufs.get(f); if (b) return b; b = { ready: null, at: 0 }; bufs.set(f, b); E.get(url(f)).then((raw) => new Promise((ok, no) => { const p = ctx.decodeAudioData(raw, ok, no); if (p && p.then) p.then(ok, no); })).then((d) => { b.ready = d; }, () => { bufs.delete(f); b.lost = true; }); return b; }
    const train = () => { const L = E.live(); if (!L || id == null) return null; let t = null; try { t = L.train(id); } catch (e) { t = null; } return t; };
    function quiet(v, t = 0.04) { if (!v) return; try { v.g.gain.setTargetAtTime(0, ctx.currentTime, t); v.src.stop(ctx.currentTime + t * 6 + 0.05); } catch (e) { /* gone */ } }
    function still() { for (const k of ['go', 'run', 'slow']) { quiet(voices[k]); voices[k] = null; } }
    function voice(k, P, at) { const b = buffer(P.f); if (!b.ready) return null; const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b.ready; g.gain.value = 0; src.connect(g); g.connect(master); const v = { src, g, k, from: ctx.currentTime, at, loop: P.body != null, len: P.len };
      if (v.loop) { src.loop = true; src.loopStart = P.lead; src.loopEnd = P.lead + P.body; src.start(0, P.lead); } else { src.start(0, at); src.onended = () => { if (voices[k] === v) voices[k] = null; }; } log.push([k, +at.toFixed(2)]); if (log.length > 60) log.shift(); return v; }
    function beat() { E.clear(timer); timer = 0; if (dead || !on || id == null) return; timer = E.later(beat, RIDE.beat); if (!list) { ask(); return; }
      /* train(): the piece of the trip that runs now (a train that goes on as another piece keeps the id it was followed with) */ const L = E.live(), t = train(), m = L && t ? motion(L, t.id) : null, n = t ? setOf(list, E.kind(t.line.id), t.line.id, t.model) : null, hidden = !!(E.doc && E.doc.hidden), part = m ? share(m.k) : 0;
      if (!n || !m || part <= 0 || hidden) { if (ctx) { master.gain.setTargetAtTime(0, ctx.currentTime, 0.1); still(); } name = n; set = n ? list.sets[n] : null; return; }
      if (!ctx) { const c = E.sound.context(), out = c && E.sound.output(); if (!c || !out) return; ctx = c; master = ctx.createGain(); master.gain.value = 0; master.connect(out); }
      if (ctx.state !== 'running') return; if (n !== name) { still(); name = n; set = list.sets[n]; }
      const w = want(m, set), now = ctx.currentTime; master.gain.setTargetAtTime(RIDE.level * part * (duck ? RIDE.duck : 1), now, duck ? 0.1 : 0.3);
      for (const k of ['go', 'run', 'slow']) { const P = set[k], g = w[k]; let v = voices[k]; if (!P) continue; const at = k === 'go' ? w.goAt : k === 'slow' ? w.slowAt : 0;
        if (v && !v.loop && Math.abs(v.at + (now - v.from) - at) > ((m && m.tol) || RIDE.off) && g > 0.001) { quiet(v); v = voices[k] = null; /* the clock jumped: the piece begins again at the right place */ }
        if (!v && g > 0.001 && (P.body != null || at < P.len - 0.3)) v = voices[k] = voice(k, P, at);
        if (v) { v.g.gain.setTargetAtTime(g, now, 0.06); if (g <= 0.001) { v.idle = (v.idle || 0) + 1; if (v.idle > 8) { quiet(v); voices[k] = null; } } else v.idle = 0; } } }
    const wake = () => { if (!dead && on && id != null && !timer) beat(); }, rest = () => { E.clear(timer); timer = 0; if (ctx) { still(); if (master) master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); } };
    const api = {
      setOn(v) { v = !!v; if (v === on) return; on = v; if (on) wake(); else rest(); },
      follow(i) { i = i == null ? null : i; if (i === id) return; id = i; name = null; set = null; if (ctx) still(); if (id == null) rest(); else wake(); },
      duck(v) { duck = !!v; /* the next look, at most 0.1 s later, sets the level */ },
      /* is there something to hear for this train, so that the switch shows: before the list has come, by the kind of the line alone */
      has(i) { const L = E.live(); if (!L || i == null) return false; let t = null; try { t = L.train(i); } catch (e) { t = null; } if (!t) return false; const k = E.kind(t.line.id); return list ? !!setOf(list, k, t.line.id, t.model) : RIDE.kinds.includes(k); },
      state: () => ({ on, id, set: name, list: !!list, voices: Object.fromEntries(Object.entries(voices).map(([k, v]) => [k, v ? { at: v.at, from: v.from, loop: v.loop } : null])), files: [...bufs].map(([f, b]) => [f, !!b.ready]), log: log.slice(-12) }),
      destroy() { dead = true; rest(); } };
    return api; }

  const api = { RIDE, setOf, motion, want, loud, share, player };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TrainRide = api; const S = root.TrainSound; if (!S || !S.join) return;
  const T = () => root.__trains || null, live = () => { const t = T(); return (t && t.live) || null; };
  const p = player({ sound: S, live, v: (root.MAP_PAGE && root.MAP_PAGE.live) || '', doc: root.document, later: (f, ms) => root.setTimeout(f, ms), clear: (h) => root.clearTimeout(h),
    kind: (l) => { const L = live(); try { const N = L.D.net; return N.lines.kind[N.lnAt.get(l)]; } catch (e) { return -1; } },
    get: (u) => root.fetch(u).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }), json: (u) => root.fetch(u).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }) });
  p.ambient = true; /* heard only with the box "Ambient train sounds" ticked (TrainSound.ambient) */ api.now = p; S.join(p);
})(typeof window !== 'undefined' ? window : globalThis);
