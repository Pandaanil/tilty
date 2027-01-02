// Silence means on target. Off target, the sound moves the way the spine has to go: falling means
// lower it, rising means raise it. Further off, the step gets bigger, louder and quicker.
export const SOUNDS = { pluck: 'Pluck', wood: 'Wood', warm: 'Warm', water: 'Water' };
const FULL_AT = 3; // degrees outside the tolerance
const CLEAR = 1; // degrees; an error, or a change of it, this large is answered without waiting
const PATIENCE = 0.25; // s; a smaller wobble this short stays silent
const MIN_GAP = 0.25; // s between two calls, whatever happens
const SETTLED = 0.6; // s; only after being off this long is the way back confirmed

/** 0 within the tolerance, 1 from FULL_AT on. */
export const strength = (outside) => Math.min(1, Math.abs(outside) / FULL_AT);
/** Seconds between two calls while the error stays the same. */
export const interval = (outside) => 0.75 - 0.45 * strength(outside);
/** Where a call starts, as a factor on the home note it ends on: above it when too steep, below when too shallow. */
export const startAt = (outside) => 2 ** ((Math.sign(outside) * (3 + 9 * strength(outside))) / 12);

/** Decides when to speak. No audio in here, so it can be tested. */
export class Guide {
  constructor() { this.last = -Infinity; this.reset(); }
  reset() { this.since = null; this.said = null; }
  /** outside: signed degrees beyond the tolerance, 0 on target, null when there is nothing to guide. */
  push(t, outside) {
    if (outside === null) { this.reset(); return null; }
    if (!outside) {
      const back = this.said !== null && t - this.since >= SETTLED;
      this.reset();
      return back ? 'home' : null;
    }
    if (this.said !== null && Math.sign(outside) !== Math.sign(this.said)) this.reset();
    this.since ??= t;
    if (Math.abs(outside) < CLEAR && t - this.since < PATIENCE) return null;
    const news = this.said === null || Math.abs(outside - this.said) >= CLEAR;
    if (t - this.last < (news ? MIN_GAP : interval(outside))) return null;
    this.last = t; this.said = outside;
    return 'call';
  }
}

let ctx, master, noise, kind = 'pluck', volume = 0.6, preview = null;
const guide = new Guide();

const loudOf = (v) => v * v; // the ear hears volume roughly like this
export function setSound(newKind, newVolume) {
  kind = newKind in SOUNDS ? newKind : 'pluck'; volume = newVolume;
  master?.gain.setTargetAtTime(loudOf(volume), ctx.currentTime, 0.03);
}

/** Browsers only allow sound after a tap, so call this from one. */
export function startSound() {
  try {
    if (!ctx) {
      ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = loudOf(volume); master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    ctx.resume();
  } catch { ctx = null; }
}

const gainTo = (out, value = 0) => { const g = ctx.createGain(); g.gain.value = value; g.connect(out); return g; };
function filter(type, hz, q, out) { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.connect(out); return f; }
/** Swells to level, then dies away. */
function envelope(g, t, level, attack, decay) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
}
/** Stays on the first pitch for a moment, so the ear catches it, then slides home. */
function slide(param, t, from, to) {
  param.setValueAtTime(from, t); param.setValueAtTime(from, t + 0.06); param.exponentialRampToValueAtTime(to, t + 0.24);
}
const run = (node, t, seconds) => { node.start(t); node.stop(t + seconds); };

/** One struck note: a few partials that die away at their own pace. */
function strike(t, partials) {
  for (const [hz, level, decay] of partials) {
    const o = ctx.createOscillator(), g = gainTo(master);
    o.frequency.value = hz; o.connect(g); envelope(g, t, level, 0.006, decay); run(o, t, decay + 0.02);
  }
}
const pluck = (hz, v, decay = 0.7) => [[hz, 0.55 * v, decay], [hz * 2, 0.16 * v, decay / 2], [hz * 3, 0.06 * v, decay / 4]];
const wood = (hz, v) => [[hz, 0.8 * v, 0.09], [hz * 2.7, 0.25 * v, 0.04]];

/** One call per sound: starts at home * from and ends at home. v is 0 to 1. */
const CALL = {
  pluck(t, from, v) { strike(t, pluck(523 * from, v, 0.28)); strike(t + 0.12, pluck(523, v * 0.8, 0.32)); },
  wood(t, from, v) { strike(t, wood(800 * from, v)); strike(t + 0.11, wood(800, v * 0.8)); },
  /** Two soft tones a fifth apart, with the sharp overtones filtered off. */
  warm(t, from, v) {
    const g = gainTo(master), f = filter('lowpass', 1500, 0.5, g); envelope(g, t, 0.35 * v, 0.03, 0.36);
    for (const ratio of [1, 1.5]) { const o = ctx.createOscillator(); o.type = 'triangle'; slide(o.frequency, t, 440 * from * ratio, 440 * ratio); o.connect(f); run(o, t, 0.38); }
  },
  /** Like a splash: noise around a moving centre. Its range is wider, because noise has no clear pitch. */
  water(t, from, v) {
    const g = gainTo(master), f = filter('bandpass', 1000, 2, g), n = ctx.createBufferSource(); envelope(g, t, 1.2 * v, 0.03, 0.36);
    n.buffer = noise; slide(f.frequency, t, 1000 * from ** 1.6, 1000); n.connect(f); run(n, t, 0.38);
  },
};

/** outside: signed degrees beyond the tolerance, 0 on target, null for no guidance. Call it with every new angle. */
export function tone(outside) { if (!preview) play(outside); }

function play(outside) {
  if (!ctx) return;
  const t = ctx.currentTime, what = guide.push(t, outside);
  if (what === 'call') CALL[kind](t, startAt(outside), 0.45 + 0.55 * strength(outside));
  if (what === 'home') CALL[kind](t, 1, 0.3);
}

/** Plays the picked sound as if the blade slowly went too steep, then too shallow. onPhase gets 1, -1 or 0. */
export function tryOut(onPhase = () => {}) {
  startSound(); if (!ctx) return;
  stopTry();
  const from = ctx.currentTime, wave = (x) => Math.max(0, Math.sin(Math.PI * x)) * FULL_AT;
  preview = setInterval(() => {
    const t = ctx.currentTime - from;
    if (t >= 6.5) { stopTry(); onPhase(0); return; }
    const outside = t < 2.5 ? wave(t / 2.5) : t < 3.5 ? 0 : -wave((t - 3.5) / 2.5);
    onPhase(Math.sign(outside)); play(outside);
  }, 30);
}
export function stopTry() { if (!preview) return; clearInterval(preview); preview = null; guide.reset(); }

const notes = (list) => { if (ctx) list.forEach((hz, i) => strike(ctx.currentTime + i * 0.16, pluck(hz, 0.6))); };
/** The app has noticed the other side. */
export const chime = () => notes([660, 880]);
/** Both sides have had the same time on target. */
export const even = () => notes([523, 659, 784]);
/** The sensor is gone. Without this, the silence would sound like a perfect angle. */
export const alarm = () => notes([440, 330, 247]);
