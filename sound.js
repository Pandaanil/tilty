// The height of the sound is the height of the spine: above the home note is too steep, below it too shallow.
// On target there is a quiet sign of life, so silence never leaves the question whether the app is working.
export const SOUNDS = { hum: 'Hum', pluck: 'Pluck', wood: 'Wood' };
const HOME = 440; // Hz
const ALIVE = 2.5; // s between two signs of life of the struck sounds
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

/** Semitones between the hum and its home note. Inside the tolerance it leans a little towards the edge, as an early warning. */
export function drift(dev, tol, off = Math.abs(dev) > tol) {
  const x = Math.abs(dev), y = off ? 3 + 9 * strength(Math.max(0, x - tol)) : Math.max(0, Math.min(1, (2 * x) / tol - 1)) * 0.7;
  return Math.sign(dev) * y;
}

/** What to say about an error that stays: which way, and how many degrees from the target. */
export class Talker {
  constructor() { this.since = this.sign = null; this.last = -Infinity; this.said = 0; }
  push(t, outside, dev) {
    const sign = outside ? Math.sign(outside) : null;
    if (sign !== this.sign) { this.sign = sign; this.since = t; }
    if (!sign || t - this.since < 1.2 || t - this.last < (sign === this.said ? 5 : 2.5)) return null;
    this.last = t; this.said = sign;
    return `${sign > 0 ? 'Lower' : 'Raise'} ${Math.max(1, Math.round(Math.abs(dev)))}`;
  }
}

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
      if (!back && t - this.last < ALIVE) return null;
      this.last = t;
      return back ? 'home' : 'alive';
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

let ctx, master, hum = null, humOff = false, ticked = 0, kind = 'hum', volume = 0.6, preview = null;
const guide = new Guide(), talker = new Talker();

const loudOf = (v) => v * v; // the ear hears volume roughly like this
export function setSound(newKind, newVolume) {
  kind = newKind in SOUNDS ? newKind : 'hum'; volume = newVolume;
  master?.gain.setTargetAtTime(loudOf(volume), ctx.currentTime, 0.03);
}

/** Browsers only allow sound after a tap, so call this from one. */
export function startSound() {
  try {
    if (!ctx) {
      ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = loudOf(volume); master.connect(ctx.destination);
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

/** One call per struck sound: starts at home * from and ends at home. v is 0 to 1. */
const CALL = {
  pluck(t, from, v) { strike(t, pluck(523 * from, v, 0.28)); strike(t + 0.12, pluck(523, v * 0.8, 0.32)); },
  wood(t, from, v) { strike(t, wood(800 * from, v)); strike(t + 0.11, wood(800, v * 0.8)); },
};
const TICK = { pluck: () => pluck(523, 0.14, 0.3), wood: () => wood(800, 0.18), hum: () => wood(600, 0.18) };

/** A running tone: a quiet, steady home note, and a voice that leaves it with the blade. Built once, then only steered. */
function buildHum() {
  const level = gainTo(master), beat = gainTo(level, 1), lfo = ctx.createOscillator(), depth = gainTo(beat.gain);
  const f = filter('lowpass', 900, 0.7, beat), voice = ctx.createOscillator(), home = ctx.createOscillator();
  voice.type = 'sawtooth'; voice.frequency.value = home.frequency.value = HOME; home.type = 'triangle';
  const loud = gainTo(f, 0.5); voice.connect(loud); const under = gainTo(level, 0.5); home.connect(under); lfo.connect(depth);
  for (const o of [voice, home, lfo]) o.start();
  return { level: level.gain, home: under.gain, beat: beat.gain, depth: depth.gain, rate: lfo.frequency, bright: f.frequency, pitch: voice.frequency };
}
function playHum(t, mode, dev, tol) {
  const on = mode === 'guide';
  if (!hum) { if (!on) return; hum = buildHum(); }
  const to = (param, value, slow = 0.04) => param.setTargetAtTime(value, t, slow);
  if (!on) { humOff = false; to(hum.level, 0, 0.06); return; }
  humOff = Math.abs(dev) > tol - (humOff ? 0.2 : 0);
  const s = strength(Math.abs(dev) - tol), d = humOff ? 0.9 : 0.15;
  to(hum.pitch, HOME * 2 ** (drift(dev, tol, humOff) / 12));
  to(hum.bright, !humOff ? 900 : dev > 0 ? 3600 : 1300);
  to(hum.level, humOff ? 0.5 + 0.4 * s : 0.2, 0.05);
  to(hum.home, humOff ? 0.07 : 0.5); // stays as a faint reference, or it would hide which way the voice went
  // Throbs quicker the further off; on target it only breathes.
  to(hum.beat, 1 - d / 2); to(hum.depth, d / 2); to(hum.rate, humOff ? 2.5 + 5.5 * s : 0.4);
}

/** Speaks in the phone's own voice, which also works offline once it is installed. */
export const canSpeak = () => 'speechSynthesis' in globalThis;
export function speak(text) {
  if (!canSpeak() || !volume) return;
  const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 1.15; u.volume = Math.min(1, 0.3 + volume);
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

/**
 * Call it with every new angle. mode: 'guide' follows dev, the signed degrees off the target; 'alone' only ticks,
 * the same whatever the angle; 'off' is silence. So silence always means that the app is not following the knife.
 */
export function tone(mode, dev = 0, tol = 0) { if (!preview) play(mode, dev, tol, voiceOn); }
let voiceOn = false;
export const setVoice = (on) => { voiceOn = on; };

function play(mode, dev, tol, words = false) {
  if (!ctx) return;
  const t = ctx.currentTime, guided = mode === 'guide', outside = guided ? Math.sign(dev) * Math.max(0, Math.abs(dev) - tol) : null;
  playHum(t, kind === 'hum' ? mode : 'off', dev, tol);
  if (mode === 'alone' && t - ticked >= ALIVE) { ticked = t; strike(t, TICK[kind]()); }
  const what = guide.push(t, outside);
  if (kind !== 'hum') {
    if (what === 'call') CALL[kind](t, startAt(outside), 0.45 + 0.55 * strength(outside));
    if (what === 'home') strike(t, TICK[kind]());
    if (what === 'alive') strike(t, TICK[kind]());
  }
  const say = talker.push(t, outside, dev);
  if (say && words) speak(say);
}

let trial = null;
/** Plays a made-up angle from the sound settings until stopTry. */
export function tryOut(dev, tol) {
  startSound(); if (!ctx) return;
  trial = [dev, tol];
  preview ??= setInterval(() => play('guide', ...trial, voiceOn), 40);
}
export function stopTry() {
  if (!preview) return;
  clearInterval(preview); preview = null; play('off', 0, 0);
}

const notes = (list) => { if (ctx) list.forEach((hz, i) => strike(ctx.currentTime + i * 0.16, pluck(hz, 0.6))); };
/** The app has noticed the other side. */
export const chime = () => notes([660, 880]);
/** Both sides have had the same time on target. */
export const even = () => notes([523, 659, 784]);
/** The sensor is gone. Without this, the silence would sound like a perfect angle. */
export const alarm = () => notes([440, 330, 247]);
