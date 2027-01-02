// Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { strength, interval, startAt, drift, Guide, Talker } from './sound.js';
import { wrap180, edgeAngle, judge, StillReader, StrokeCounter, Session, parseFrame, Simulator, orient, findMount, PoseReader, zeroFor, balance, steady, upOf, unbias, findBias, upward, between, levelOf, perMetre, RestReader, Training, Smoother, parseFault, trouble } from './core.js';

const rng = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} is not within ${e} of ${b}`);

test('angle: stone tilt and half the wedge are removed on both sides', () => {
  assert.deepEqual(edgeAngle(1.4 + 16.5, zeroFor(1.4), 3).side, 'A');
  near(edgeAngle(1.4 + 16.5, zeroFor(1.4), 3).angle, 15, 1e-9);
  near(edgeAngle(1.4 - 16.5, zeroFor(1.4), 3).angle, 15, 1e-9);
  assert.equal(edgeAngle(1.4 - 16.5, zeroFor(1.4), 3).side, 'B');
  near(edgeAngle(-175, zeroFor(170), 0).angle, 15, 1e-9);
  near(wrap180(540), -180, 1e-9);
});

test('judge: limits belong to the band', () => {
  assert.equal(judge(16, 15, 1), 'on');
  assert.equal(judge(16.1, 15, 1), 'steep');
  assert.equal(judge(13.9, 15, 1), 'shallow');
});

test('StillReader waits for stillness and averages across the wrap', () => {
  const r = new StillReader();
  let v = null;
  for (let i = 0; i < 40; i++) v = r.push(i / 52, i * 0.5);
  assert.equal(v, null);
  for (let i = 40; i < 120; i++) v = r.push(i / 52, i % 2 ? 179.95 : -179.95);
  near(Math.abs(v), 180, 0.1);
});

test('strokes: one per back-and-forth, at a held angle', () => {
  const c = new StrokeCounter();
  let n = 0;
  for (let i = 0; i < 520; i++) {
    const t = i / 52;
    if (c.push(t, Math.sin((16 * Math.PI) / 180) + 0.25 * Math.sin(2 * Math.PI * t), 16)) n++;
  }
  near(n, 10, 1);
});

test('session: the simulated run gives plausible numbers for both sides', () => {
  const sim = new Simulator(rng());
  sim.setPose('sharpen');
  const s = new Session({ zero: zeroFor(1.4), wedge: 3, target: 15, tolerance: 1.5 });
  for (let i = 0; i < 52 * 64; i++) s.push(sim.t, sim.next(1 / 52));
  const r = s.report();
  near(r.mean, 15, 0.8);
  assert.ok(r.inBand > 0.3 && r.inBand < 1, `inBand ${r.inBand}`);
  near(r.A.strokes, 32, 6); near(r.B.strokes, 32, 6);
  near(Object.values(r.bins).reduce((a, b) => a + b, 0), r.time, 1e-6);
});

test('session: a knife lying still collects no sharpening time', () => {
  const s = new Session({ zero: zeroFor(0), wedge: 0, target: 15, tolerance: 1 });
  for (let i = 0; i < 520; i++) s.push(i / 52, { roll: 15, pitch: 0, ay: Math.sin((15 * Math.PI) / 180) });
  assert.equal(s.report().time, 0);
});

test('mounting: found for every way the chip can sit, and gives the true roll', () => {
  const R = Math.PI / 180;
  // What a chip turned by k quarters (and maybe upside down) reports for a housing pose.
  const seen = (k, flip, roll, ay = 0) => {
    const up = [0, Math.sin(roll * R), Math.cos(roll * R)];
    const back = ([x, y]) => [[x, y], [-y, x], [-x, -y], [y, -x]][k];
    const [x, y] = back(up), z = flip ? -up[2] : up[2], [ax, a] = back([0, up[1] + ay]);
    return { index: 0, ax, ay: a, roll: Math.atan2(y, z) / R, pitch: Math.atan2(-x, Math.hypot(y, z)) / R };
  };
  for (const flip of [false, true]) for (const k of [0, 1, 2, 3]) {
    const m = findMount(seen(k, flip, 2), seen(k, flip, 32));
    assert.deepEqual(m, { turn: k, flip });
    for (const roll of [16, -16]) near(orient(seen(k, flip, roll), m).roll, roll, 1e-9);
    const c = new StrokeCounter();
    let n = 0;
    for (let i = 0; i < 520; i++) {
      const s = orient(seen(k, flip, 16, 0.25 * Math.sin((2 * Math.PI * i) / 52)), m);
      if (c.push(i / 52, s.ay, s.roll, s.pitch)) n++;
    }
    near(n, 10, 1);
  }
  assert.equal(findMount(seen(0, false, 0), seen(0, false, 4)), null, 'barely lifted');
  const p = (roll, pitch) => ({ roll, pitch });
  assert.equal(findMount(p(0, 0), p(25, 25)), null, 'lifted at a corner');
});

test('zero: a tilted stone counts the right way round when the tip turns', () => {
  const offset = 0.8, tilt = 1.5, zero = zeroFor(offset + tilt, offset, true);
  near(edgeAngle(offset + tilt + 16.5, zero, 3).angle, 15, 1e-9);
  const other = edgeAngle(offset - tilt - 16.5, zero, 3);
  assert.equal(other.side, 'B'); near(other.angle, 15, 1e-9);
});

test('PoseReader accepts a hand-held pose, not a moving one', () => {
  const a = new PoseReader(), b = new PoseReader();
  let still = null, moving = null;
  for (let i = 0; i < 104; i++) {
    still = a.push(i / 52, { roll: 30 + Math.sin(i / 5), pitch: 0 }) ?? still;
    moving = b.push(i / 52, { roll: i / 2, pitch: 0 }) ?? moving;
  }
  near(still.roll, 30, 1.1); assert.equal(moving, null);
});

test('balance: names the side that is behind, ignores small gaps', () => {
  assert.deepEqual([balance(60, 20).behind, balance(20, 60).behind, balance(60, 57).behind, balance(3, 0).behind], ['B', 'A', null, null]);
  assert.equal(balance(0, 0).share, 0.5);
  assert.equal(balance(60, 20).seconds, 40);
});

test('change of side: reported once, and not while the sensor is being moved over', () => {
  const s = new Session({ zero: zeroFor(0), wedge: 0, target: 15, tolerance: 1 }), changes = [];
  for (let i = 0; i < 52 * 12; i++) {
    const t = i / 52;
    // 4 s on the left face, 3 s of handling with wild poses, then the right face
    const roll = t < 4 ? 15 : t < 7 ? (Math.floor(t * 5) * 77) % 360 - 180 : -15;
    if (s.push(t, { roll, pitch: 0, ay: 0 }).changed) changes.push([Math.round(t), s.side]);
  }
  assert.deepEqual(changes, [[1, 'A'], [8, 'B']]);
});

test('parseFault and trouble: say why there are no readings', () => {
  const fault = parseFault(new DataView(Uint8Array.of(0xfb, 2, 0x6c).buffer));
  assert.deepEqual(fault, { reason: 2, id: 0x6c });
  assert.match(trouble(fault, 0), /unknown type \(code 2-6c\)/);
  assert.equal(parseFault(new DataView(Uint8Array.of(0xfa, 0, 0, 0).buffer)), null);
  assert.equal(parseFrame(new DataView(Uint8Array.of(0xfb, 1, 0, 0).buffer)), null);
  assert.equal(trouble(null, 1), null);
  assert.match(trouble(null, 3), /no readings/);
});

test('parseFrame: reads samples and rejects short or foreign data', () => {
  const v = new DataView(new ArrayBuffer(36));
  v.setUint8(0, 0xfa); v.setUint8(1, 2); v.setUint16(2, 65535, true);
  v.setInt16(4 + 2, 1000, true); v.setInt16(4 + 12, 1650, true); v.setInt16(20 + 12, -1650, true);
  const f = parseFrame(v);
  assert.deepEqual(f.map((x) => [x.index, x.roll]), [[65535, 16.5], [0, -16.5]]);
  near(f[0].ay, 0.061, 1e-9);
  assert.equal(parseFrame(new DataView(v.buffer, 0, 30)), null);
  assert.equal(parseFrame(new DataView(new ArrayBuffer(12))), null);
});

test('sound: bigger, quicker calls further off, from above when too steep', () => {
  assert.equal(strength(0), 0); assert.equal(strength(-2), strength(2)); assert.equal(strength(20), 1);
  assert.ok(interval(3) < interval(1));
  assert.ok(startAt(3) > startAt(0.5) && startAt(0.5) > 1 && startAt(-0.5) < 1 && startAt(-3) < startAt(-0.5));
});

/** Feeds the error over time to a Guide, 52 times a second, and lists [time, what]. */
const calls = (seconds, outside) => {
  const g = new Guide(), out = [];
  for (let i = 0; i < seconds * 52; i++) { const what = g.push(i / 52, outside(i / 52)); if (what) out.push([i / 52, what]); }
  return out;
};
test('guide: a clear error is answered at once, a short wobble not at all', () => {
  assert.deepEqual(calls(0.1, () => 2), [[0, 'call']]);
  near(calls(1, () => 0.3)[0][0], 0.25, 0.02);
  assert.ok(calls(5, (t) => (t % 1 < 0.2 ? 0.5 : 0)).every((x) => x[1] === 'alive'));
});
test('guide: a change is heard without waiting for the next turn, but never as a rattle', () => {
  const c = calls(1, (t) => (t < 0.3 ? 1 : -1));
  near(c[1][0], 0.3, 0.02);
  const wild = calls(3, (t) => 3 * Math.sin(40 * t));
  for (let i = 1; i < wild.length; i++) assert.ok(wild[i][0] - wild[i - 1][0] >= 0.249);
});
test('guide: coming back on target is confirmed once, lifting the knife is not', () => {
  assert.deepEqual(calls(3, (t) => (t < 1 ? 2 : 0)).filter((x) => x[1] === 'home').length, 1);
  assert.deepEqual(calls(3, (t) => (t < 1 ? 2 : null)).filter((x) => x[1] === 'home').length, 0);
});
test('guide: on target it shows a sign of life, off the stone it is silent', () => {
  near(calls(10, () => 0).length, 4, 1);
  assert.deepEqual(calls(10, () => null), []);
});
test('hum: leans before the edge, then jumps, higher when too steep', () => {
  assert.equal(drift(0.5, 1.5), 0);
  assert.ok(drift(1.4, 1.5) > 0 && drift(1.4, 1.5) < 1 && drift(1.6, 1.5) > 3 && drift(4, 1.5) > drift(2, 1.5));
  assert.equal(drift(-3, 1.5), -drift(3, 1.5)); assert.equal(drift(20, 1.5), 12);
});
test('voice: names direction and degrees of an error that stays, and does not chatter', () => {
  const say = (seconds, dev) => { const k = new Talker(), out = []; for (let i = 0; i < seconds * 52; i++) { const t = i / 52, d = dev(t), w = k.push(t, Math.sign(d) * Math.max(0, Math.abs(d) - 1.5), d); if (w) out.push(w); } return out; };
  assert.deepEqual(say(6, () => 3.2), ['Lower 3']);
  assert.deepEqual(say(6, (t) => (t < 2 ? 3 : -2)), ['Lower 3', 'Raise 2']);
  assert.deepEqual(say(10, (t) => 3 * Math.sin(2 * Math.PI * t)), []);
});
test('training: 20 s with help, 10 s without, later half and half, and only on the stone', () => {
  const g = new Training(), seen = [];
  for (let i = 0; i <= 52 * 150; i++) { const t = i / 52, r = g.push(t, t < 20 || t >= 30, g.alone ? 1 + (i % 2) * 2 : 0, 1.5); if (r) seen.push([Math.round(t), r]); }
  // 10 s off the stone do not count: the first switch is late by them or not at all.
  assert.deepEqual(seen.map((x) => x[0]), [30, 40, 60, 70, 90, 100, 115, 130, 145]);
  assert.equal(seen[0][1], 'alone'); near(seen[1][1].share, 0.5, 0.01); near(seen[1][1].lean, 2, 0.02);
});

test('guidance: follows a knife that is only tilted on the stone, and stops once it is put down', () => {
  const s = new Session({ zero: zeroFor(0), wedge: 0, target: 15, tolerance: 1.5 }), seen = [];
  for (let i = 0; i < 52 * 20; i++) {
    const t = i / 52, roll = t < 8 ? 15 + 4 * Math.sin(2 * Math.PI * t / 4) : 20;
    const r = s.push(t, { roll, pitch: 0, ay: Math.sin(roll * Math.PI / 180) });
    if (t > 0.6 && t < 8) { assert.ok(r.held && !r.working); seen.push(r.state); }
    if (t > 15) assert.equal(r.held, false);
  }
  assert.deepEqual([...new Set(seen)].sort(), ['on', 'shallow', 'steep']);
  assert.equal(s.report().time, 0);
});

test('steady: ignores a wobble around the half, follows a real change', () => {
  let shown = null;
  const seen = [15.4, 15.6, 15.4, 15.6, 15.9, 15.2, 16.1].map((a) => (shown = steady(shown, a)));
  assert.deepEqual(seen, [15, 15, 15, 15, 16, 15, 16]);
});

test('measure: half a turn finds the zero error, and the angle is then true at any tilt', () => {
  const sim = new Simulator(() => 0.5), bias = findBias(upOf(sim.chip(1.2, -0.7)), upOf(sim.chip(-1.2, 0.7)));
  near(bias[0], 0.021, 1e-4); near(bias[1], -0.014, 1e-4);
  const flat = upward(sim.chip(1, 0), bias);
  for (const a of [0.5, 45, 90, 135, 179]) near(between(flat, upward(sim.chip(1 + a, 0), bias)), a, 0.02);
  // Zeroing alone is not enough: without the calibration a right angle reads wrong.
  assert.ok(Math.abs(between(upward(sim.chip(0, 0)), upward(sim.chip(90, 0))) - 90) > 0.5);
  assert.deepEqual(unbias([0, 0, 1], [0, 0]), [0, 0, 1]);
});

test('measure: a calibration that cannot be right is refused', () => {
  assert.equal(findBias(upOf({ roll: 0, pitch: 0 }), upOf({ roll: 30, pitch: 0 })), null, 'not flat');
  assert.equal(findBias(upOf({ roll: 6, pitch: 0 }), upOf({ roll: 6, pitch: 0 })), null, 'not turned on a slope');
  assert.equal(findBias(upOf({ roll: 1, pitch: 0 }), upOf({ roll: 179, pitch: 0 })), null, 'turned upside down');
});

test('level: names the high end, in every mounting, lying, hanging and standing', () => {
  // Pitch is negative when the arrow end is up, roll is positive when the left side is up.
  const l = levelOf(upward({ roll: 2, pitch: -1 }));
  near(l.arrow, 1, 0.01); near(l.left, 2, 0.01); near(l.off, Math.hypot(1, 2), 0.01); assert.equal(l.standing, false);
  const under = levelOf(upward({ roll: 180, pitch: -1 })); near(under.arrow, 1, 0.01); near(under.off, 1, 0.01);
  const wall = levelOf(upward({ roll: 88, pitch: 0 })); assert.equal(wall.standing, true); near(wall.lean, 2, 1e-6);
  near(levelOf(upward({ roll: 0, pitch: -90 })).lean, 0, 1e-6);
  near(levelOf(upward({ roll: 2, pitch: -1 }, [0, 0], { turn: 2 })).arrow, -1, 0.01);
  near(perMetre(0.1), 1.745, 0.001); assert.ok(perMetre(-1) < 0);
});

test('RestReader: averages at rest, refuses a slow drift', () => {
  const a = new RestReader(), b = new RestReader(); let still = null, drift = null;
  for (let i = 0; i < 104; i++) {
    still = a.push(i / 52, { roll: i % 2 ? 1.04 : 0.96, pitch: 0 }) ?? still;
    drift = b.push(i / 52, { roll: i / 52, pitch: 0 }) ?? drift;
  }
  near(still[1], Math.sin(Math.PI / 180), 1e-4); assert.equal(drift, null);
});

test('steady: tenths hold still too', () => {
  let shown = null;
  assert.deepEqual([45.04, 45.06, 45.0, 45.2].map((a) => (shown = steady(shown, a, 0.1)).toFixed(1)), ['45.0', '45.0', '45.0', '45.2']);
});

test('Smoother: calms noise, but follows a move at once', () => {
  const c = new Smoother(), up = (roll) => upOf({ roll, pitch: 0 }); let u;
  for (let i = 0; i < 104; i++) u = c.push(i / 52, up(i % 2 ? 0.2 : -0.2));
  assert.ok(between(u, up(0)) < 0.05);
  near(between(c.push(2, up(90)), up(90)), 0, 1e-9);
});
