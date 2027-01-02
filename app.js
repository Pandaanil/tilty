import { edgeAngle, zeroFor, StillReader, PoseReader, Session, Simulator, orient, findMount, balance, wrap180, judge, steady, RestReader, Training, trouble } from './core.js';
import * as sensor from './sensor.js';
import { SOUNDS, startSound, setSound, setVoice, canSpeak, speak, tone, tryOut, stopTry, chime, even, alarm } from './sound.js';
import { Dial, edgePicture } from './dial.js';
import { Measure } from './measure.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dec = (n, d = 1) => n.toFixed(d);
const deg = (n) => `${dec(n, n % 1 ? 1 : 0)}°`;
const pct = (x) => `${Math.round(x * 100)}%`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const day = (at) => new Date(at).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const SIDE = { A: 'Left side', B: 'Right side' };

// ---- saved data ----
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: works until reload */ } };
// Names the German version of this app gave by itself. Knives the person named stay as they are.
const GERMAN = { Kochmesser: 'Chef’s knife', Taschenmesser: 'Pocket knife', 'Neues Messer': 'New knife' };
const english = (list, key) => list.map((x) => ({ ...x, [key]: GERMAN[x[key]] ?? x[key] }));
let knives = english(load('sw-knives', [
  { id: 'k1', name: 'Chef’s knife', target: 15, wedge: 3 },
  { id: 'k2', name: 'Santoku', target: 12, wedge: 2.4 },
  { id: 'k3', name: 'Pocket knife', target: 20, wedge: 4 },
]), 'name');
let log = english(load('sw-log', []), 'knife');
// mount: how the chip sits in the housing. offset: its own error. turns: the tip changes direction with the side.
const set = { knife: 'k1', tol: 1.5, sound: true, guide: 'hum', voice: true, train: false, volume: 0.6, mount: null, offset: 0, turns: false, bias: null, tight: 0.2, ...load('sw-set', {}) };
const keep = () => save('sw-set', set);
const keepKnives = () => save('sw-knives', knives);
const knife = () => knives.find((k) => k.id === set.knife) ?? knives[0];

// ---- state ----
const sim = new Simulator();
let source = null; // null, 'demo' or 'sensor'
let link = 'off', battery = null, version = null, drop = null;
let last = null, zero = null, dirty = true;
let fault = null, heardAt = 0, problem = null; // why a connected sensor gives no readings
let session = null, live = null, shown = null, wasBehind = null, paused = false, blind = false, startedAt = 0;
let training = null, notice = null; // notice: [text, until] on the live page
let tab = 'grind';
let waiting = null; // { reader, done } while a pose is being read
const dial = new Dial($('dial')), liveDial = new Dial($('liveDial'));

// ---- samples ----
function sample(t, chip) {
  const s = source === 'sensor' && set.mount ? orient(chip, set.mount) : chip;
  last = s;
  if (waiting) {
    const v = waiting.reader.push(t, waiting.pose ? chip : s.roll);
    if (v !== null) { const { done } = waiting; waiting = null; done(v); }
  }
  if (session && !paused) {
    live = session.push(t, s);
    if (training) trained(training.push(t, live.held, live.angle - session.target, session.tolerance));
    if (live.changed && set.sound && !blind && !training?.alone && Object.values(session.sides).some((b) => b.time > 3)) chime();
  }
  if (tab === 'measure') measure.push(t, chip);
  dirty = true;
}
function trained(r) {
  if (!r) return;
  const lean = Math.abs(r.lean) < 0.5 ? '' : `, ${dec(Math.abs(r.lean))}° too ${r.lean > 0 ? 'steep' : 'shallow'} on average`;
  const text = r === 'alone' ? 'On your own' : `On your own: ${pct(r.share)} on target${lean}`;
  notice = r === 'alone' ? null : [text, performance.now() + 6000];
  if (!set.sound) return;
  if (set.voice && canSpeak()) speak(r === 'alone' ? text : `${Math.round(r.share * 100)} percent${lean ? `, mostly too ${r.lean > 0 ? 'steep' : 'shallow'}` : ''}`);
  else r === 'alone' ? chime() : even();
}
let prev = performance.now(), debt = 0;
function tick(now) {
  // A hidden tab pauses the simulation instead of catching up.
  debt = source === 'demo' ? debt + Math.min(0.1, (now - prev) / 1000) : 0;
  prev = now;
  for (; debt >= 1 / 52; debt -= 1 / 52) sample(sim.t, sim.next(1 / 52));
  const stuck = source === 'sensor' && link === 'on' ? trouble(fault, (now - heardAt) / 1000) : null;
  if (stuck !== problem) { if (stuck && !problem && session && set.sound) alarm(); problem = stuck; dirty = true; }
  const note = $('seekNote'), text = problem ?? STILL;
  if (note && note.textContent !== text) note.textContent = text;
  if (dirty) { dirty = false; session ? drawLive() : tab === 'measure' ? measure.draw() : drawIdle(); }
  requestAnimationFrame(tick);
}
/** Reads the roll once it is still. simPose is what the simulated hand does meanwhile. */
function readRoll(simPose, done) { sim.setPose(simPose); waiting = { reader: new StillReader(), done }; dirty = true; }
function readPose(done) { waiting = { reader: new PoseReader(), pose: true, done }; }

// ---- start page ----
const pressed = (on) => `aria-pressed="${on}"`;
function drawIdle() {
  const k = knife(), e = last && edgeAngle(last.roll, zero ?? { A: 0, B: 0 });
  $('num').textContent = e && zero ? `${shown = steady(shown, Math.min(99, e.angle))}°` : '';
  $('say').textContent = !source ? 'Connect the sensor, or try the app without it.'
    : link === 'lost' && source === 'sensor' ? 'Connection lost. Looking for the sensor. Press its button in case it is asleep.'
    : problem ? problem
    : waiting ? 'Keep it still …'
    : zero === null ? 'Lay the sensor on the wet stone. The arrow points to where the tip of the knife will be.'
    : 'Zeroed. Put the sensor on the blade close to the spine, arrow towards the tip.';
  dial.draw({ angle: e && zero ? e.angle : k.target, side: e && zero && e.angle > 3 ? e.side : 'A', band: [k.target - set.tol, k.target + set.tol] });
}
function controls() {
  const k = knife(); set.knife = k.id;
  $('knives').innerHTML = knives.map((x) => `<button data-v="${esc(x.id)}" ${pressed(x === k)}>${esc(x.name)}<small>${x.used ? 'last ' : ''}${deg(x.target)}</small></button>`).join('');
  $('goal').textContent = deg(k.target); $('less').disabled = k.target <= 8; $('more').disabled = k.target >= 35;
  $('soundPick').innerHTML = `<span><b>Sound</b><small>${set.sound ? `${SOUNDS[set.guide]}${set.voice && canSpeak() ? ' with voice' : ''}, volume ${pct(set.volume)}` : 'off'}</small></span><span>Change</span>`;
  $('tols').innerHTML = [0.5, 1, 1.5, 2, 3].map((v) => `<button data-v="${v}" ${pressed(v === set.tol)}>± ${deg(v)}</button>`).join('');
  const help = blind ? 'none' : set.train ? 'train' : 'full';
  for (const b of $('help').children) b.setAttribute('aria-pressed', b.dataset.v === help);
  $('helpNote').textContent = HELP[help];
  $('go').textContent = !source ? (sensor.supported() ? 'Connect sensor' : 'Try without a sensor') : zero === null ? 'Zero on the stone' : 'Start sharpening';
  $('go').disabled = Boolean(waiting) || (source === 'sensor' && link !== 'on');
  $('alt').hidden = source ? zero === null : !sensor.supported();
  $('alt').textContent = source ? 'Zero again' : 'Try it';
  $('link').dataset.s = source === 'sensor' ? link : 'off';
  $('link').querySelector('span').textContent = source === 'demo' ? 'Demo' : source !== 'sensor' ? 'No sensor' : link === 'lost' ? 'Searching' : battery === null ? 'Connected' : `Battery ${battery}%`;
  measure.controls();
  sim.target = k.target; sim.wedge = k.wedge;
  dirty = true;
}
const pick = (box, then) => { $(box).onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { then(b.dataset.v); keep(); controls(); } }; };
pick('knives', (v) => { set.knife = v; });
for (const [id, step] of [['less', -0.5], ['more', 0.5]]) $(id).onclick = () => { const k = knife(); k.target = Math.min(35, Math.max(8, k.target + step)); keepKnives(); controls(); };
pick('tols', (v) => { set.tol = Number(v); });
const HELP = {
  full: 'Sound, colour and number all the time.',
  train: 'Help comes and goes, so your hand learns the angle. In between you hear only a tick, and then how well you held it.',
  none: 'No angle, colour or guiding sound, only a tick. The report shows how well you did.',
};
pick('help', (v) => { blind = v === 'none'; if (!blind) set.train = v === 'train'; });

function zeroNow() {
  readRoll('stone', (v) => { zero = zeroFor(v, set.offset, source === 'sensor' && set.turns); sim.setPose('rest'); controls(); });
  controls();
}
$('go').onclick = () => { if (!source) sensor.supported() ? connect() : demo(); else if (zero === null) zeroNow(); else begin(); };
$('alt').onclick = () => (source ? zeroNow() : demo());
function demo() { source = 'demo'; zero = null; waiting = null; sim.setPose('rest'); measure.reset(); controls(); }
function endDemo() { source = null; zero = null; waiting = null; last = shown = null; quiz = null; measure.reset(); show(tab); }

// ---- sharpening ----
let lock = null;
const needsScreen = () => Boolean(session) || (tab === 'measure' && source !== null && measure.on);
async function stayAwake() {
  if (lock && !lock.released) return;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed or battery saver */ }
  if (!needsScreen()) letSleep(); // left while the request was running
}
function letSleep() { lock?.release().catch(() => {}); lock = null; }
function begin() {
  startSound(); waiting = null; paused = false; live = shown = wasBehind = null; startedAt = Date.now();
  session = new Session({ zero, wedge: knife().wedge, target: knife().target, tolerance: set.tol });
  training = set.train && !blind ? new Training() : null; notice = null;
  sim.manual = null; sim.setPose('sharpen');
  $('live').hidden = false; $('end').focus(); stayAwake(); tools();
}
function tools() {
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  $('liveKnife').textContent = `${knife().name}, target ${deg(knife().target)} ± ${deg(set.tol)}`;
  dirty = true;
}
const SAY = { on: 'On target', steep: 'Lower the spine', shallow: 'Raise the spine' };
function drawLive() {
  const k = knife(), gone = source !== 'demo' && (link !== 'on' || problem), on = live?.held && !paused && !gone, hide = blind || Boolean(training?.alone);
  const off = live ? live.angle - k.target : 0;
  tone(!on || !set.sound || document.hidden ? 'off' : hide ? 'alone' : 'guide', off, set.tol);
  $('live').dataset.s = on && !hide ? live.state : '';
  $('liveSide').textContent = live?.side ? SIDE[live.side] : '';
  $('liveNum').textContent = hide ? '?' : live ? `${shown = steady(shown, Math.min(99, live.angle))}°` : '–';
  $('liveSay').textContent = gone ? (source ? (problem ? 'No readings from the sensor' : 'Looking for the sensor') : 'Sensor gone, tap Done') : paused ? 'Paused' : !on ? 'Ready when you are' : hide ? 'Hold the angle by feel' : SAY[live.state];
  liveDial.draw({ angle: hide || !live ? null : live.angle, side: live?.side ?? 'A', band: hide ? null : [k.target - set.tol, k.target + set.tol] });
  const { A, B } = session.sides, b = balance(A.inBand, B.inBand);
  $('liveClock').textContent = clock(A.time + B.time);
  // Only speaks up on the side that has to catch up. Everything else can wait for the report.
  const catchUp = b.behind && b.behind === live?.side;
  if (wasBehind && !b.behind && live?.side === wasBehind && set.sound && !hide) even();
  wasBehind = b.behind;
  $('hint').textContent = notice && performance.now() < notice[1] ? notice[0] : catchUp && !hide && !paused ? `${clock(b.seconds)} more until both sides are even` : '';
}
$('pause').onclick = () => { paused = !paused; if (!paused) session.t = null; tools(); };
$('mute').onclick = $('soundPick').onclick = () => {
  let dev = 0;
  const hear = () => {
    const n = $('tryNote'); if (!n) return;
    n.textContent = Math.abs(dev) <= set.tol ? 'On target' : `${dec(Math.abs(dev))}° too ${dev > 0 ? 'steep: lower' : 'shallow: raise'} the spine`;
    set.sound ? tryOut(dev, set.tol) : stopTry();
  };
  sheet(`<h2>Sound</h2><p class="soft">The sound is as high as the spine. Too high: lower the spine. Too low: raise it. On target it stays quiet and calm, so you know the app is listening.</p>
  <div class="sounds">${Object.entries(SOUNDS).map(([id, name]) => `<button data-kind="${id}" ${pressed(set.sound && id === set.guide)}>${name}</button>`).join('')}</div>
  <label class="field">Tilt the blade and listen<input id="tilt" type="range" min="-6" max="6" step="0.1" value="0"></label>
  <p id="tryNote" class="try"></p>
  ${canSpeak() ? `<label class="switch"><input type="checkbox" id="voice"${set.voice ? ' checked' : ''}><span><b>Say the correction</b>“Lower 3” means 3° too steep. Only when you stay off for more than a second.</span></label>` : ''}
  <label class="field">Volume<input id="volume" type="range" min="0.05" max="1" step="0.05" value="${set.volume}"></label>
  <div class="row"><button data-kind="off" ${pressed(!set.sound)}>No sound</button><button class="main" data-do="close">Done</button></div>`, (b) => {
    set.sound = b.dataset.kind !== 'off'; if (set.sound) set.guide = b.dataset.kind;
    setSound(set.guide, set.volume); keep(); hear();
    $('sheetBody').querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', x === b));
  });
  $('tilt').oninput = (e) => { dev = Number(e.target.value); hear(); };
  if ($('voice')) $('voice').onchange = (e) => { set.voice = e.target.checked; setVoice(set.voice); keep(); };
  $('volume').oninput = (e) => { set.volume = Number(e.target.value); setSound(set.guide, set.volume); keep(); };
  startSound(); hear();
};
$('end').onclick = () => {
  const r = store();
  session = live = shown = null; training = null; stopTry(); tone('off'); letSleep();
  sim.setPose('rest'); $('live').hidden = true; controls(); report(r); show('report');
};
/** Saves the running session. Called again for the same one, it replaces the entry. */
function store() {
  const r = { ...session.report(), knife: knife().name, at: startedAt, blind, alone: training?.all.time >= 5 ? training.all.on / training.all.time : null, demo: source === 'demo' };
  if (r.time >= 1 && !r.demo) { knife().used = startedAt; keepKnives(); }
  if (r.time >= 1) { log = [r, ...log.filter((x) => x.at !== startedAt)].slice(0, 500); save('sw-log', log); }
  return r;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { if (needsScreen()) stayAwake(); return; }
  // The phone may end a hidden page without notice.
  if (session) { tone('off'); store(); }
});

// ---- sensor ----
async function connect() {
  const events = {
    onSample: (t, s) => { fault = null; heardAt = performance.now(); sample(t, s); },
    onFault: (f) => { fault = f; },
    onBattery: (v) => { battery = v; controls(); },
    onVersion: (v) => { version = v; },
    onState: (s) => {
      if (session && set.sound && link === 'on' && s !== 'on') alarm();
      link = s; fault = null; heardAt = performance.now();
      if (s === 'off') { source = null; drop = null; battery = null; version = null; waiting = null; last = null; if (!session) zero = null; measure.reset(); }
      controls();
    },
  };
  try {
    startSound();
    const old = source; source = 'sensor'; zero = null; waiting = null; measure.reset();
    try { drop = await sensor.connect(events); } catch (e) { source = old; throw e; }
    controls();
    if (!set.mount) setup();
  } catch (e) {
    link = 'off'; controls();
    // Closing the browser's own list of devices is not an error.
    if (e.name !== 'NotFoundError') sheet('<h2>The sensor does not answer</h2><p>Press its button until the LED blinks twice at a time. Then check that Bluetooth is on and try again.</p><div class="row"><button class="main" data-do="retry">Connect again</button></div>', () => { closeSheet(); connect(); });
  }
}

// ---- sheet: settings and guided steps ----
let onSheet = null;
function sheet(html, click) { $('sheetBody').innerHTML = html; onSheet = click; if (!$('sheet').open) $('sheet').showModal(); }
function closeSheet() { $('sheet').close(); }
$('sheet').onclose = () => { if (waiting?.pose) waiting = null; onSheet = null; stopTry(); measure.pose(); controls(); };
$('sheet').onclick = (e) => {
  if (e.target === $('sheet')) return closeSheet();
  const b = e.target.closest('button'); if (b?.dataset.do === 'close') closeSheet(); else if (b) onSheet?.(b);
};

const POSE = {
  flat: '<svg class="pose" viewBox="0 0 320 170"><rect class="case" x="136" y="20" width="48" height="112" rx="6"/><path class="arrow" d="M160 74V34M148 46l12-12 12 12"/><text x="160" y="160" text-anchor="middle">You sit here</text></svg>',
  lift: '<svg class="pose" viewBox="0 0 320 170"><path class="arrow" style="stroke:var(--line)" d="M50 140H270"/><g transform="rotate(30 226 138)"><rect class="case" x="126" y="114" width="100" height="24" rx="5"/></g><path class="go" d="M112 132V74M102 84l10-10 10 10"/><text x="112" y="160" text-anchor="middle">Left long side</text></svg>',
  back: '<svg class="pose" viewBox="0 0 320 170"><rect class="case" x="136" y="20" width="48" height="112" rx="6"/><path class="arrow" d="M160 78V118M148 106l12 12 12-12"/><path class="go" d="M206 44a50 50 0 0 1 0 64M196 102l10 7 6-11"/><text x="160" y="160" text-anchor="middle">You sit here</text></svg>',
};
const STILL = 'Waiting for the sensor to be still.';
const seek = `<div class="progress"><i></i></div><p class="soft" role="status" id="seekNote">${STILL}</p>`;
/** Learns how the chip sits in the housing and its own error, once per device. */
function setup() {
  const chip = (s) => ({ roll: s.roll, pitch: s.pitch, ax: 0, ay: 0 });
  let flat = null, lifted = null;
  const step = (n, title, text, pose, read) => {
    sheet(`<h2>${title}</h2><p>${text}</p>${POSE[pose]}<div class="row"><button class="main" data-do="go">It’s in place</button><button data-do="close">Later</button></div><p class="soft">Step ${n} of 4. You only need to do this once.</p>`, () => {
      $('sheetBody').querySelector('.row').outerHTML = seek; readPose(read);
    });
  };
  const one = () => step(1, 'Lay the sensor flat', 'Put it on a level table. The arrow points away from you.', 'flat', (s) => { flat = chip(s); two(); });
  const two = (again) => step(2, again ? 'That was not clear' : 'Lift the left long side', 'Tilt the sensor about 30° to the right, with the arrow still pointing away from you. Tap the button and hold it still.', 'lift', (s) => {
    lifted = chip(s);
    const m = findMount(flat, lifted);
    if (m) { set.mount = m; three(); } else two(true);
  });
  const three = () => step(3, 'Turn it around', 'Lay it flat in the same spot again, now with the arrow pointing at you. This separates the sensor’s own error from the tilt of the table.', 'back', (s) => {
    const a = orient(flat, set.mount).roll, b = orient(chip(s), set.mount).roll;
    set.offset = wrap180(a + wrap180(b - a) / 2); keep(); four();
  });
  const four = () => sheet(`<h2>How do you change sides?</h2><p>The app needs this to correct for a tilted stone on both sides.</p>
    <div class="row"><button data-turn="0">I flip the knife, the tip keeps pointing the same way</button><button data-turn="1">I switch hands, the tip then points the other way</button></div><p class="soft">Step 4 of 4. You can change it later under Sensor.</p>`, (b) => { set.turns = b.dataset.turn === '1'; zero = null; keep(); closeSheet(); });
  one();
}

$('link').onclick = () => {
  const can = sensor.supported(), on = source === 'sensor';
  sheet(`<h2>Sensor</h2>
  <p class="soft">${on ? `${link === 'lost' ? 'Searching' : 'Connected'}${battery === null ? '' : `, battery ${battery}%${battery <= 15 ? ', please charge' : ''}`}${version ? `, firmware ${esc(version)}` : ''}.`
    : can ? 'Press the button on the sensor until the LED blinks twice at a time. Then connect.'
    : /iPad|iPhone/.test(navigator.userAgent) ? 'Safari has no Bluetooth for web apps. On an iPhone, open the app in the Bluefy browser.'
    : 'This browser does not allow Bluetooth here. Open the app in Chrome at its own https address.'}</p>
  <div class="row">${can ? `<button class="main" data-do="${on ? 'drop' : 'connect'}">${on ? 'Disconnect' : 'Connect sensor'}</button>` : ''}
  ${source === 'demo' ? '<button data-do="enddemo">End demo</button>' : !on ? '<button data-do="demo">Try without a sensor</button>' : ''}${on && link === 'on' ? '<button data-do="setup">Set up again</button>' : ''}</div>
  ${set.mount ? `<label class="switch"><input type="checkbox" id="turns"${set.turns ? ' checked' : ''}><span><b>Tip turns when I change sides</b>On if you switch hands. Zero again afterwards.</span></label>` : ''}
  <div class="item"><h3>Data</h3><p class="soft">Everything stays on this device.</p><div class="row"><button data-do="csv">History as CSV</button><button data-do="backup">Save backup</button><button data-do="restore">Load backup</button></div><p id="dataNote" role="status"></p></div>
  <div class="row"><button data-do="close">Close</button></div>`, (b) => {
    const what = b.dataset.do;
    if (what === 'csv') download('tilty.csv', csv());
    else if (what === 'backup') download('tilty-backup.json', JSON.stringify({ app: 'schleifwinkel', knives, log, set }));
    else if (what === 'restore') restore();
    else if (what === 'setup') setup();
    else { closeSheet(); if (what === 'drop') drop?.(); if (what === 'connect') connect(); if (what === 'demo') demo(); if (what === 'enddemo') endDemo(); }
  });
  if ($('turns')) $('turns').onchange = (e) => { set.turns = e.target.checked; zero = null; keep(); controls(); };
};

function download(name, text) {
  const a = document.createElement('a');
  // The mark at the start makes Excel read ° and accents correctly.
  a.href = URL.createObjectURL(new Blob([name.endsWith('.csv') ? '\ufeff' : '', text], { type: 'text/plain' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function csv() {
  // A leading = + - @ would run as a formula in a spreadsheet.
  const cell = (s) => `"${String(s).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  // Spreadsheets expect the device's own decimal mark, and a separator that differs from it.
  const comma = (1.1).toLocaleString().includes(','), sep = comma ? ';' : ',';
  const n = (x, d = 1) => (comma ? dec(x, d).replace('.', ',') : dec(x, d));
  const rows = log.map((r) => [cell(new Date(r.at).toLocaleString()), cell(r.knife), n(r.target), n(r.tolerance), n(r.mean, 2), n(r.spread, 2), n(100 * r.inBand, 0), Math.round(r.A.time), Math.round(r.B.time), r.A.strokes, r.B.strokes, r.demo ? 'yes' : 'no']);
  return [['Date', 'Knife', 'Target °', 'Tolerance °', 'Average °', 'Spread °', 'On target %', 'Left s', 'Right s', 'Strokes left', 'Strokes right', 'Demo'], ...rows].map((r) => r.join(sep)).join('\r\n');
}
function restore() {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = async () => {
    const say = (t) => { const n = $('dataNote'); if (n) n.textContent = t; };
    try {
      const d = JSON.parse(await input.files[0].text());
      const num = Number.isFinite;
      if (d.app !== 'schleifwinkel' || !d.knives?.length || !Array.isArray(d.log)) throw new Error('foreign file');
      if (!d.knives.every((k) => k.id && k.name && num(k.target) && num(k.wedge)) || !d.log.every((r) => num(r.at) && num(r.mean) && num(r.target) && r.A && r.B && r.bins)) throw new Error('damaged');
      knives = english(d.knives, 'name'); log = english(d.log, 'knife'); Object.assign(set, d.set); keepKnives(); save('sw-log', log); keep(); setSound(set.guide, set.volume); setVoice(set.voice); controls(); show(tab);
      say(`Loaded: ${knives.length} ${knives.length === 1 ? 'knife' : 'knives'} and ${log.length} ${log.length === 1 ? 'session' : 'sessions'}.`);
    } catch { say('This file is not a backup from this app. Nothing was changed.'); }
  };
  input.click();
}

// ---- report ----
function report(r) {
  const box = $('report');
  if (r.time < 1) { box.innerHTML = '<h2>Too short for a report</h2><p class="soft">Draw the knife over the stone a few times on each side.</p><button class="main" data-back="grind">Back to sharpening</button>'; return; }
  const off = r.mean - r.target, lo = r.target - 8, steps = Array.from({ length: 33 }, (_, i) => lo + i / 2);
  const max = Math.max(0.01, ...steps.map((a) => r.bins[a] || 0));
  const side = (s) => `<tr><td>${SIDE[s]}</td><td>${pct(r[s].inBand)}</td><td>${r[s].time ? `${dec(r[s].mean)}°` : '–'}</td><td>${r[s].strokes}</td></tr>`;
  const b = balance(r.A.time * r.A.inBand, r.B.time * r.B.inBand);
  box.innerHTML = `<h2>${Math.abs(off) < 0.3 ? `Right on ${deg(r.target)} on average` : `${dec(Math.abs(off))}° too ${off > 0 ? 'steep' : 'shallow'} on average`}</h2>
  <p class="soft">${esc(r.knife)}, target ${deg(r.target)}, ${day(r.at)}${r.blind ? ', blind test' : ''}${r.demo ? ', demo' : ''}</p>
  <div class="facts"><span><b>${pct(r.inBand)}</b>on target</span><span><b>± ${dec(r.spread)}°</b>spread</span><span><b>${clock(r.time)}</b>sharpening time</span></div>
  ${Number.isFinite(r.alone) ? `<p class="soft">Without help: <b>${pct(r.alone)}</b> on target. This is the number that shows what your hand has learned.</p>` : ''}
  <h3>${b.behind ? `${SIDE[b.behind]} got ${clock(b.seconds)} less` : 'Both sides are even'}</h3>
  ${edgePicture(r.A.time * r.A.inBand, r.B.time * r.B.inBand)}<div class="legend"><span><b>${clock(r.A.time * r.A.inBand)}</b>left on target</span><span><b>${clock(r.B.time * r.B.inBand)}</b>right on target</span></div>
  <table><tr><th></th><th>On target</th><th>Average</th><th>Strokes</th></tr>${side('A')}${side('B')}</table>
  <div class="item"><h3>Time spent at each angle</h3><div class="hist" role="img" aria-label="Distribution of angles around the target">${steps.map((a) => `<i class="${Math.abs(a - r.target) <= r.tolerance ? 'in' : ''}" style="height:${(100 * (r.bins[a] || 0)) / max}%"></i>`).join('')}</div>
  <div class="axis"><span>${deg(lo)}</span><span>Target ${deg(r.target)}</span><span>${deg(lo + 16)}</span></div></div>
  <div class="row"><button class="main" data-back="grind">Keep sharpening</button><button data-back="log">To history</button><button data-drop="${r.at}">Delete</button></div>`;
}
$('report').onclick = (e) => {
  const { back, drop: at } = e.target.dataset;
  if (at && e.target.textContent === 'Delete') { e.target.textContent = 'Really delete'; return; }
  if (at) { log = log.filter((r) => String(r.at) !== at); save('sw-log', log); show('log'); }
  if (back) show(back);
};

// ---- knives ----
function knifePage(note) {
  $('knifeList').innerHTML = knives.map((k) => `<div class="item" data-id="${esc(k.id)}"><div class="fields">
    <label>Name<input type="text" data-f="name" maxlength="40" value="${esc(k.name)}"></label>
    <label>Target °<input type="number" inputmode="decimal" data-f="target" min="8" max="35" step="0.5" value="${k.target}"></label>
    <label>Wedge °<input type="number" inputmode="decimal" data-f="wedge" min="0" max="12" step="0.1" value="${k.wedge}"></label></div>
    <button data-do="wedge">Measure wedge</button> <button class="plain" data-do="del"${knives.length < 2 ? ' disabled' : ''}>Remove</button>${k.used ? `<p class="soft used">Last sharpened on ${day(k.used)}</p>` : ''}<p role="status">${note?.id === k.id ? esc(note.text) : ''}</p></div>`).join('');
}
$('knifeList').onchange = (e) => {
  const k = knives.find((x) => x.id === e.target.closest('[data-id]').dataset.id), f = e.target.dataset.f;
  if (f === 'name') k.name = e.target.value.trim() || k.name;
  else if (Number.isFinite(e.target.valueAsNumber)) k[f] = Math.min(Number(e.target.max), Math.max(Number(e.target.min), e.target.valueAsNumber));
  e.target.value = k[f]; keepKnives(); controls();
};
$('knifeList').onclick = (e) => {
  const what = e.target.dataset.do; if (!what) return;
  const k = knives.find((x) => x.id === e.target.closest('[data-id]').dataset.id), say = (text) => knifePage({ id: k.id, text });
  if (what === 'del') {
    if (e.target.textContent === 'Remove') { e.target.textContent = 'Really remove'; return; }
    knives = knives.filter((x) => x !== k); keepKnives(); controls(); knifePage(); return;
  }
  if (!source || zero === null) return say('First connect the sensor and zero it on the stone, under “Sharpen”.');
  sim.wedge = k.wedge; say('Lay the blade with the sensor flat on the stone and leave it there …');
  readRoll('flat', (v) => {
    const w = Math.round(edgeAngle(v, zero).angle * 10) / 10; sim.setPose('rest');
    if (w <= 12) { k.wedge = w; keepKnives(); }
    controls(); if (tab === 'knifePage') say(w <= 12 ? `Measured: ${dec(w)}°. The app subtracts half of it.` : `${dec(w)}° is too much for a wedge. Is the blade lying flat?`);
  });
};
$('addKnife').onclick = () => { knives.push({ id: `k${Date.now()}`, name: 'New knife', target: 15, wedge: 3 }); keepKnives(); controls(); knifePage(); };

// ---- training ----
let quiz = null; // { goal, errors }
const ROUNDS = 5;
function trainPage() {
  const box = $('trainBody');
  if (!source || zero === null) { box.innerHTML = '<p class="soft">The app names an angle and you set it by feel. Then you see how far off you were. Connect the sensor and zero it on the stone first.</p><button class="main" data-do="grind">Go to zeroing</button>'; return; }
  if (!quiz) { box.innerHTML = `<p class="soft">${ROUNDS} angles by feel. Put the knife on the stone, set the angle you are given and hold still.</p><button class="main" data-do="start">Start practice</button>`; return; }
  if (quiz.errors.length === ROUNDS && !quiz.shown) {
    const mean = quiz.errors.reduce((a, b) => a + Math.abs(b), 0) / ROUNDS, lean = quiz.errors.reduce((a, b) => a + b, 0) / ROUNDS;
    box.innerHTML = `<p class="goal">${dec(mean)}°</p><h3>That is how far off you were on average</h3><p class="soft">${Math.abs(lean) < 0.5 ? 'Sometimes too steep, sometimes too shallow, with no clear tendency.' : `You tend to hold it too ${lean > 0 ? 'steep' : 'shallow'}, by ${dec(Math.abs(lean))}° on average.`}</p><button class="main" data-do="start">Again</button>`; return;
  }
  const quit = ' <button data-do="quit">End practice</button>';
  box.innerHTML = quiz.shown
    ? `<p class="goal">${dec(quiz.shown)}°</p><h3>${judge(quiz.shown, quiz.goal, 1) === 'on' ? 'Spot on' : `${dec(Math.abs(quiz.shown - quiz.goal))}° too ${quiz.shown > quiz.goal ? 'steep' : 'shallow'}`}, the goal was ${quiz.goal}°</h3><button class="main" data-do="next">${quiz.errors.length === ROUNDS ? 'See result' : 'Next angle'}</button>${quit}`
    : `<p class="soft">Angle ${quiz.errors.length + 1} of ${ROUNDS}</p><p class="goal">${quiz.goal}°</p>${source === 'demo' ? '<label class="field">Raise and lower the simulated knife<input id="simHand" type="range" min="5" max="30" step="0.1" value="5"></label>' : ''}${waiting ? seek : '<button class="main" data-do="hold">I’m holding the angle</button>'}${quit}`;
}
$('trainBody').oninput = (e) => { if (e.target.id === 'simHand') sim.manual = Number(e.target.value); };
$('trainBody').onclick = (e) => {
  const what = e.target.dataset.do; if (!what) return;
  if (what === 'grind') return show('grind');
  if (what === 'quit') { quiz = null; waiting = null; sim.setPose('rest'); }
  if (what === 'start') quiz = { errors: [] };
  if (what === 'start' || what === 'next') { quiz.shown = null; if (quiz.errors.length < ROUNDS) quiz.goal = 10 + Math.floor(Math.random() * 13); sim.manual = 5; }
  if (what === 'hold') {
    sim.wedge = knife().wedge; sim.setPose('hold');
    waiting = { reader: new StillReader(0.7, 1.5), done: (v) => { quiz.shown = edgeAngle(v, zero, knife().wedge).angle; quiz.errors.push(quiz.shown - quiz.goal); sim.setPose('rest'); trainPage(); } };
  }
  trainPage();
};

// ---- history ----
function logPage() {
  if (!log.length) { $('logBody').innerHTML = '<p class="soft">After your first sharpening, every session shows up here with its report.</p>'; return; }
  const real = log.filter((r) => !r.demo), recent = (real.length ? real : log).slice(0, 24).reverse(); const shownLog = log.slice(0, 60);
  $('logBody').innerHTML = `<h3 class="label">Time on target, last ${recent.length === 1 ? 'session' : `${recent.length} sessions`}</h3>
  <div class="trend">${recent.map((r) => `<button data-at="${r.at}" style="--h:${Math.max(4, 100 * r.inBand)}%" aria-label="${esc(r.knife)}, ${day(r.at)}: ${pct(r.inBand)}"></button>`).join('')}</div>
  <div class="axis"><span>older</span><span>latest</span></div><div class="sessions">${shownLog.map((r) => `<button class="open" data-at="${r.at}"><span><b>${esc(r.knife)}${r.demo ? ' (demo)' : ''}</b><small>${day(r.at)}, ${clock(r.time)}, target ${deg(r.target)}, average ${dec(r.mean)}°</small></span><strong>${pct(r.inBand)}</strong></button>`).join('')}</div>`;
}
$('logBody').onclick = (e) => { const b = e.target.closest('[data-at]'); if (b) { report(log.find((r) => String(r.at) === b.dataset.at)); show('report'); } };

// ---- measure ----
const measure = new Measure({
  $, set, keep, sheet, closeSheet, seek, pressed, even,
  start: () => { startSound(); sensor.supported() ? connect() : demo(); }, demo,
  state: () => ({ source, link, problem }),
  pose: (name) => { if (tab === 'measure') sim.setPose(name); },
  awake: () => (needsScreen() ? stayAwake() : letSleep()),
  rest: (done) => { waiting = { reader: new RestReader(), pose: true, done }; },
});

// ---- pages ----
function show(to) {
  if (to !== tab) { waiting = null; if (tab === 'train') quiz = null; sim.setPose('rest'); }
  tab = to;
  if (to === 'measure') measure.enter();
  for (const id of ['grind', 'measure', 'knifePage', 'train', 'log', 'report']) $(id).hidden = id !== to;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === (to === 'report' ? 'log' : to)));
  if (to === 'knifePage') knifePage(); if (to === 'train') trainPage(); if (to === 'log') logPage();
  needsScreen() ? stayAwake() : letSleep();
  controls(); scrollTo(0, 0);
}
document.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { startSound(); show(b.dataset.tab); } };
if (!(set.guide in SOUNDS)) set.guide = 'hum';
setSound(set.guide, set.volume); setVoice(set.voice); show('grind'); requestAnimationFrame(tick);

// Installable and usable offline when it runs on its own address. Not inside a preview frame.
if (window === top && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
