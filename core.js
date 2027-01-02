// Pure measuring logic: no DOM, no Bluetooth. Shared by the app and the tests.
// Angles are in degrees, times in seconds, accelerations in g.

export const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

/**
 * Side A: the sensor looks up with the spine to the left of its arrow, so the LEFT face
 * of the blade is on the stone (seen from the handle, edge down). Side B is the right face.
 */
export const SIDE_NAME = { A: 'Left', B: 'Right' };

/**
 * Zero for both sides. The stone's tilt adds to one reading and, if the tip points the
 * other way after the change of side, subtracts from the other. offset is the sensor's own error.
 */
export const zeroFor = (roll, offset = 0, turns = false) => ({ A: roll, B: turns ? wrap180(2 * offset - roll) : roll });

/**
 * The sensor sits on the UPPER face of the blade, so it reads the angle between
 * that face and the stone. The edge angle per side is measured to the blade's
 * centre line, which lies half the wedge below the upper face.
 */
export function edgeAngle(roll, zero, wedge = 0) {
  const a = wrap180(roll - zero.A), b = wrap180(roll - zero.B);
  // Split half-way between both zeros, so neither side reads the other's.
  const side = a + b >= 0 ? 'A' : 'B';
  return { angle: Math.abs(side === 'A' ? a : b) - wedge / 2, side };
}

export function judge(angle, target, tolerance) {
  const d = angle - target;
  if (Math.abs(d) <= tolerance) return 'on';
  return d > 0 ? 'steep' : 'shallow';
}

/** Averages the roll and only reports a value once it has been still. */
export class StillReader {
  constructor(seconds = 1, maxSpread = 0.3) { this.seconds = seconds; this.maxSpread = maxSpread; this.buf = []; }
  push(t, roll) {
    this.buf.push([t, roll]);
    while (this.buf.length && t - this.buf[0][0] > this.seconds) this.buf.shift();
    if (this.buf.length < 10 || t - this.buf[0][0] < this.seconds * 0.9) return null;
    const ref = this.buf[0][1];
    const v = this.buf.map(([, r]) => wrap180(r - ref));
    if (Math.max(...v) - Math.min(...v) > this.maxSpread) return null;
    return wrap180(ref + v.reduce((a, b) => a + b, 0) / v.length);
  }
}

const RAD = Math.PI / 180;
export const upOf = ({ roll, pitch }) => [-Math.sin(pitch * RAD), Math.cos(pitch * RAD) * Math.sin(roll * RAD), Math.cos(pitch * RAD) * Math.cos(roll * RAD)];
/** Quarter turns between the chip and the arrow on the housing. */
const turned = (turn, x, y) => [[x, y], [y, -x], [-x, -y], [-y, x]][turn];

/** Turns a sample from the chip's axes into the housing's: X to the tip, Y to the left. */
export function orient(s, { turn = 0, flip = false } = {}) {
  const u = upOf(s), [x, y] = turned(turn, u[0], u[1]), z = flip ? -u[2] : u[2];
  const [ax, ay] = turned(turn, s.ax, s.ay);
  return { ...s, ax, ay, roll: Math.atan2(y, z) / RAD, pitch: Math.atan2(-x, Math.hypot(y, z)) / RAD };
}

/** Finds the mounting from two poses: flat, then with the left long side lifted. */
export function findMount(flat, lifted) {
  const a = upOf(flat), b = upOf(lifted);
  const lift = [0, 1, 2, 3].map((k) => turned(k, b[0] - a[0], b[1] - a[1])[1]);
  const best = Math.max(...lift), turn = lift.indexOf(best);
  // Between two axes, or barely lifted: better ask again than guess.
  if (best < 0.17 || Math.abs(lift[(turn + 1) % 4]) > best / 2) return null;
  return { turn, flip: a[2] < 0 };
}

// ---- Measure: angle gauge and level ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

/**
 * Removes the chip's zero error along X and Y (in g; the firmware learns Z by itself).
 * The sensor sends only the direction of up + bias, so its length is solved for first.
 */
export function unbias(u, bias) {
  const b = [...bias, 0], along = dot(u, b), size = along + Math.sqrt(along * along + 1 - dot(b, b));
  return u.map((x, i) => size * x - b[i]);
}

/** The zero error from two flat poses, the second turned by half a turn. Null if they cannot be right. */
export function findBias(a, b) {
  const across = (u) => Math.hypot(u[0], u[1]), bias = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  // 0.08 g is twice the typical error in the datasheet; 0.17 is about 10 degrees.
  return across(a) > 0.17 || across(b) > 0.17 || a[2] * b[2] < 0 || Math.hypot(...bias) > 0.08 ? null : bias;
}

/** Direction of up in the housing's axes: X to the arrow, Y to its left, Z out of the lid. */
export function upward(chip, bias = [0, 0], { turn = 0, flip = false } = {}) {
  const u = unbias(upOf(chip), bias);
  return [...turned(turn, u[0], u[1]), flip ? -u[2] : u[2]];
}

/** Angle between two poses, 0 to 180 degrees, whichever way the sensor was tilted. */
export function between(a, b) {
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return Math.atan2(Math.hypot(...c), dot(a, b)) / RAD;
}

/**
 * Lying (or hanging under something): arrow and left say how far that end is too high.
 * Standing: lean says how far the face is off plumb, positive when the lid looks upwards.
 */
export function levelOf(u) {
  const up = (x) => Math.asin(Math.max(-1, Math.min(1, x))) / RAD;
  if (Math.abs(u[2]) < Math.SQRT1_2) return { standing: true, lean: up(u[2]), off: Math.abs(up(u[2])) };
  return { standing: false, arrow: up(u[0]), left: up(u[1]), off: Math.atan2(Math.hypot(u[0], u[1]), Math.abs(u[2])) / RAD };
}

export const perMetre = (degrees) => 1000 * Math.tan(degrees * RAD);

/** Calms the direction of up, so tenths can be read. */
export class Smoother {
  constructor(seconds = 0.3) { this.seconds = seconds; this.u = null; this.t = null; }
  push(t, u) {
    // A real move passes straight through, or its last tenths would trickle in for seconds.
    const moved = !this.u || Math.hypot(...u.map((x, i) => x - this.u[i])) > 0.02;
    const k = moved ? 1 : Math.min(1, Math.max(0, t - this.t) / this.seconds);
    this.t = t;
    return (this.u = unit((this.u ?? u).map((x, i) => x + (u[i] - x) * k)));
  }
}

/** Averages the pose once the sensor has lain truly still, for a calibration. */
export class RestReader {
  constructor(seconds = 1.5, maxSpread = 0.004) { this.seconds = seconds; this.maxSpread = maxSpread; this.buf = []; }
  push(t, s) {
    this.buf.push([t, upOf(s)]);
    while (t - this.buf[0][0] > this.seconds) this.buf.shift();
    if (this.buf.length < 10 || t - this.buf[0][0] < this.seconds * 0.9) return null;
    const axis = [0, 1, 2].map((i) => this.buf.map(([, u]) => u[i]));
    if (axis.some((v) => Math.max(...v) - Math.min(...v) > this.maxSpread)) return null;
    return unit(axis.map((v) => v.reduce((a, b) => a + b, 0)));
  }
}

/** Like StillReader, but for the whole pose and with a looser limit for a hand. */
export class PoseReader {
  constructor(seconds = 0.8, maxSpread = 0.04) { this.seconds = seconds; this.maxSpread = maxSpread; this.buf = []; }
  push(t, s) {
    this.buf.push([t, upOf(s), s]);
    while (t - this.buf[0][0] > this.seconds) this.buf.shift();
    if (this.buf.length < 10 || t - this.buf[0][0] < this.seconds * 0.9) return null;
    for (const i of [0, 1, 2]) {
      const v = this.buf.map(([, u]) => u[i]);
      if (Math.max(...v) - Math.min(...v) > this.maxSpread) return null;
    }
    return s;
  }
}

/** Whole degrees that do not flicker: they only move once the angle has clearly left them. */
export function steady(shown, angle, step = 1) {
  return shown === null || Math.abs(angle - shown) > 0.7 * step ? Math.round(angle / step) * step : shown;
}

/** Counts one stroke per full back-and-forth, from acceleration across the blade. */
export class StrokeCounter {
  constructor(threshold = 0.08, minPeriod = 0.35) {
    this.threshold = threshold; this.minPeriod = minPeriod; this.armed = false; this.last = -Infinity;
  }
  push(t, ay, roll, pitch = 0) {
    const linear = ay - Math.sin(roll * RAD) * Math.cos(pitch * RAD);
    if (linear < -this.threshold) this.armed = true;
    if (this.armed && linear > this.threshold && t - this.last >= this.minPeriod) {
      this.armed = false; this.last = t; return true;
    }
    return false;
  }
}

const emptySide = () => ({ strokes: 0, time: 0, inBand: 0, sum: 0, sq: 0 });
const PLAUSIBLE = [3, 45]; // degrees; outside this the knife is being handled, not sharpened
const PUT_DOWN = [0.15, 6]; // degrees, s: no hand holds the knife this still for so long

/**
 * Compares the seconds spent on target per side. Strokes would mislead: a long blade
 * is sharpened in sections. Small differences are not worth a hint.
 */
export function balance(a, b) {
  const gap = Math.abs(a - b), most = Math.max(a, b);
  return { behind: gap > Math.max(5, most * 0.15) ? (a < b ? 'A' : 'B') : null, seconds: gap, share: a + b ? a / (a + b) : 0.5 };
}

/** Turns the sample stream into a live state and an end-of-session report. */
export class Session {
  constructor({ zero, wedge, target, tolerance }) {
    Object.assign(this, { zero, wedge, target, tolerance });
    this.sides = { A: emptySide(), B: emptySide() };
    this.bins = {};
    this.strokes = new StrokeCounter();
    this.side = null; this.candidate = null; this.since = 0; this.t = null; this.shown = null; this.lastStroke = -Infinity;
    this.rest = null; // [time, roll] since when it has not moved
  }
  push(t, s) {
    const dt = this.t === null ? 0 : Math.min(0.25, Math.max(0, t - this.t));
    this.t = t;
    const { angle, side } = edgeAngle(s.roll, this.zero, this.wedge);
    // A side only counts after half a second at a sharpening angle, so moving the
    // sensor to the other face does not flicker.
    const inRange = angle > PLAUSIBLE[0] && angle < PLAUSIBLE[1];
    const next = inRange ? side : null;
    if (next !== this.candidate) { this.candidate = next; this.since = t; }
    const changed = next !== null && next !== this.side && t - this.since >= 0.5;
    if (changed) this.side = next;
    this.shown = this.shown === null ? angle : this.shown + (angle - this.shown) * Math.min(1, dt / 0.04);
    const stroke = this.strokes.push(t, s.ay, s.roll, s.pitch);
    if (stroke) this.lastStroke = t;
    const working = inRange && this.side === side && t - this.lastStroke < 2;
    if (!this.rest || Math.abs(wrap180(s.roll - this.rest[1])) > PUT_DOWN[0]) this.rest = [t, s.roll];
    // Guidance must not wait for a stroke: it also has to answer a knife that is only tilted on the stone.
    const held = working || (inRange && this.side === side && t - this.rest[0] < PUT_DOWN[1]);
    if (working) {
      const b = this.sides[side];
      b.time += dt; b.sum += angle * dt; b.sq += angle * angle * dt;
      if (Math.abs(angle - this.target) <= this.tolerance) b.inBand += dt;
      if (stroke) b.strokes++;
      const k = Math.round(angle * 2) / 2;
      this.bins[k] = (this.bins[k] || 0) + dt;
    }
    return { angle: this.shown, side: this.side, state: judge(this.shown, this.target, this.tolerance), working, held, stroke, changed };
  }
  report() {
    const { A, B } = this.sides;
    const time = A.time + B.time;
    const mean = time ? (A.sum + B.sum) / time : 0;
    const one = (b) => ({ strokes: b.strokes, time: b.time, inBand: b.time ? b.inBand / b.time : 0, mean: b.time ? b.sum / b.time : 0 });
    return {
      time, mean, target: this.target, tolerance: this.tolerance,
      inBand: time ? (A.inBand + B.inBand) / time : 0,
      spread: time ? Math.sqrt(Math.max(0, (A.sq + B.sq) / time - mean * mean)) : 0,
      A: one(A), B: one(B), bins: { ...this.bins },
    };
  }
}

const HELPED = 20, ALONE = 10, LATER = 15; // s; two thirds of the time with help, after three rounds half of it
/**
 * Training: help comes and goes, so the hand learns the angle and not the sound. Only time with the knife
 * on the stone counts. push returns 'alone' when the help stops and how it went when it comes back.
 */
export class Training {
  constructor() { this.alone = false; this.left = HELPED; this.round = 0; this.t = null; this.all = { time: 0, on: 0 }; this.clear(); }
  clear() { this.time = this.on = this.sum = 0; }
  push(t, held, dev, tolerance) {
    const dt = this.t === null ? 0 : Math.min(0.25, Math.max(0, t - this.t));
    this.t = t;
    if (!held) return null;
    if (this.alone) {
      const on = Math.abs(dev) <= tolerance ? dt : 0;
      this.time += dt; this.on += on; this.sum += dev * dt; this.all.time += dt; this.all.on += on;
    }
    if ((this.left -= dt) > 0) return null;
    this.alone = !this.alone;
    if (this.alone) { this.clear(); this.left = ++this.round > 3 ? LATER : ALONE; return 'alone'; }
    this.left = this.round >= 3 ? LATER : HELPED;
    return { share: this.on / this.time, lean: this.sum / this.time };
  }
}

/**
 * Motion frame: 0xFA, count, index (u16 LE), then count * 16 bytes:
 * ax ay az gx gy gz (i16, 0.061 mg and 8.75 mdps per count), roll, pitch (i16, 0.01 deg).
 * Layout taken from the MIT-licensed AngleGenie SDK, copyright (c) 2026 Seattle Ultrasonics.
 */
export function parseFrame(view) {
  if (view.byteLength < 4 || view.getUint8(0) !== 0xfa) return null;
  const count = view.getUint8(1);
  if (view.byteLength < 4 + 16 * count) return null;
  const index = view.getUint16(2, true);
  return Array.from({ length: count }, (_, k) => {
    const at = (n) => view.getInt16(4 + 16 * k + 2 * n, true);
    return { index: (index + k) & 0xffff, ax: at(0) * 0.000061, ay: at(1) * 0.000061, roll: at(6) / 100, pitch: at(7) / 100 };
  });
}

/** Sent instead of a motion frame while the motion chip fails: 0xFB, reason, chip id. Firmware 1.1 and later. */
export function parseFault(view) {
  if (view.byteLength < 3 || view.getUint8(0) !== 0xfb) return null;
  return { reason: view.getUint8(1), id: view.getUint8(2) };
}
const REASON = { 1: 'it does not answer', 2: 'it is an unknown type', 3: 'it refuses its settings', 4: 'it stopped sending' };

/** Why a connected sensor gives no readings, or null if it does. quiet: seconds since the last one. */
export function trouble(fault, quiet) {
  if (fault) return `The motion chip is not working: ${REASON[fault.reason] ?? 'unknown reason'} (code ${fault.reason}-${fault.id.toString(16)}). The sensor keeps trying. If this stays, unplug it and plug it in again.`;
  return quiet > 2 ? 'Connected, but the sensor sends no readings. If its light blinks fast, its motion chip is not working.' : null;
}

const SIM_BIAS = [0.021, -0.014]; // g, a plausible chip
/** Simulated poses for Measure: [roll, pitch] after so many seconds. */
const MEASURING = {
  table: () => [0.6, -0.3],
  turned: () => [-0.6, 0.3], // the same table with the arrow the other way round
  // From the table onto a saw blade that somebody then tilts towards 45 degrees.
  blade: (t) => [t < 1.2 ? 0.6 : 45 + 6 * Math.exp(-(t - 1.2) / 2.5), -0.3],
  // Somebody turns the feet until it is level, over and over.
  feet: (t) => { const k = Math.min(1, (t % 16) / 9); return [2.2 * (1 - k), -1.4 * (1 - Math.min(1, k * 1.6))]; },
};

/** Simulated knife, hand and stone. The stone is tilted on purpose, so zeroing matters. */
export class Simulator {
  constructor(rng = Math.random) {
    this.rng = rng; this.stoneTilt = 1.4; this.pose = 'rest'; this.manual = null;
    this.target = 15; this.wedge = 3; this.t = 0; this.wander = 0; this.start = 0;
  }
  /** What a chip with a zero error reports for a true pose. */
  chip(roll, pitch) {
    const u = upOf({ roll, pitch }).map((x, i) => x + (SIM_BIAS[i] ?? 0));
    return { roll: Math.atan2(u[1], u[2]) / RAD, pitch: Math.atan2(-u[0], Math.hypot(u[1], u[2])) / RAD, ax: u[0], ay: u[1] };
  }
  setPose(pose) { this.pose = pose; this.start = this.t; }
  next(dt) {
    this.t += dt;
    const noise = (this.rng() - 0.5) * 0.08;
    if (this.pose in MEASURING) {
      const [roll, pitch] = MEASURING[this.pose](this.t - this.start);
      return this.chip(roll + noise, pitch + noise / 2);
    }
    const at = (roll, ay = 0) => ({ roll: wrap180(roll + noise), pitch: 0, ax: 0, ay: Math.sin(roll * RAD) + ay });
    if (this.pose === 'stone' || this.pose === 'rest') return at(this.stoneTilt);
    if (this.pose === 'flat') return at(this.stoneTilt + this.wedge);
    if (this.pose === 'hold') return at(this.stoneTilt + this.manual + this.wedge / 2);
    // Strokes: 1.1 per second, side changes every 16 s with a 1.2 s turn.
    const phase = (this.t - this.start) % 32;
    const dir = phase < 16 ? 1 : -1;
    const into = phase % 16;
    const w = 2 * Math.PI * 1.1 * this.t;
    this.wander += (-this.wander * 0.7 + (this.rng() - 0.5) * 26) * dt;
    let edge = this.manual ?? this.target + this.wander * 1.6 + 0.6 * Math.sin(w);
    let ay = 0.25 * Math.sin(w);
    if (into < 1.2 && this.manual === null) { edge = 60 - into * 35; ay = 0; }
    return at(this.stoneTilt + dir * (edge + this.wedge / 2), ay);
  }
}
