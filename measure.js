// The Measure page: angle gauge and level. The maths is in core.js, the sensor and the sheet belong to app.js.
import { Smoother, upward, between, levelOf, perMetre, findBias, steady } from './core.js';

const TIGHT = [0.1, 0.2, 0.5];
const HOLD = 0.8; // s level before it says so
const one = (x) => Math.abs(x).toFixed(1);
const RAD = Math.PI / 180;

export class Measure {
  constructor(app) {
    this.app = app; this.mode = 'angle'; this.demoBias = null; this.reset();
    const { $, set, keep } = app;
    $('measureMode').onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { this.mode = v; this.refresh(); } };
    $('tight').onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { set.tight = Number(v); keep(); this.controls(); this.draw(); } };
    $('measureGo').onclick = () => (!app.state().source ? app.start() : this.mode === 'angle' ? this.zeroNow() : this.levelling ? this.end() : this.startLevel());
    $('measureAlt').onclick = () => (app.state().source ? this.end() : app.demo());
    $('calibrate').onclick = () => this.calibrate();
  }

  /** A new or lost sensor: nothing measured before counts any more. */
  reset() { this.zero = null; this.levelling = false; this.demoBias = null; this.clear(); this.pose(); }
  clear() { this.smooth = new Smoother(); this.up = null; this.shown = null; this.shownFacts = {}; this.since = null; this.said = false; }
  /** Measuring right now: from zeroing or Start until Done. */
  get on() { return this.mode === 'level' ? this.levelling : Boolean(this.zero); }
  startLevel() { this.levelling = true; this.refresh(); }
  end() { if (this.mode === 'level') this.levelling = false; else this.zero = null; this.refresh(); }
  refresh() { this.clear(); this.pose(); this.controls(); this.draw(); this.app.awake(); }
  enter() { this.clear(); this.pose(); }
  /** What the simulated hand does. */
  pose() { this.app.pose(this.mode === 'level' ? (this.levelling ? 'feet' : 'table') : this.zero ? 'blade' : 'table'); }

  /** The simulated sensor has its own error, which must not end up in the settings of the real one. */
  get bias() { return this.app.state().source === 'demo' ? this.demoBias : this.app.set.bias; }
  get mount() { return this.app.state().source === 'demo' ? undefined : this.app.set.mount ?? undefined; }

  push(t, chip) { this.up = this.smooth.push(t, upward(chip, this.bias ?? undefined, this.mount)); this.t = t; }

  zeroNow() {
    if (!this.up) return;
    this.zero = this.up; this.shown = null; this.pose(); this.controls(); this.draw(); this.app.awake();
  }

  controls() {
    const { $, set, pressed, state } = this.app, { source, link } = state(), level = this.mode === 'level';
    for (const b of $('measureMode').children) b.setAttribute('aria-pressed', b.dataset.v === this.mode);
    $('tightBox').hidden = !level;
    $('tight').innerHTML = TIGHT.map((v) => `<button data-v="${v}" ${pressed(v === set.tight)}>± ${v}°</button>`).join('');
    $('measureGo').textContent = !source ? 'Connect sensor' : level ? (this.levelling ? 'Done' : 'Start') : this.zero ? 'Zero again' : 'Zero here';
    const away = source === 'sensor' && link !== 'on';
    $('measureGo').disabled = away && !this.levelling; // Done always works
    $('measureAlt').hidden = Boolean(source) && (level || !this.zero); $('measureAlt').textContent = source ? 'Done' : 'Try it';
    $('calibrate').hidden = !source;
    $('calibrate').disabled = away;
    $('calibrate').innerHTML = `<span><b>${this.bias ? 'Calibrated' : 'Not calibrated yet'}</b><small>${this.bias ? 'Repeat it if the temperature has changed a lot.' : 'Readings can be off by 2° or more. Takes a minute.'}</small></span><span>${this.bias ? 'Repeat' : 'Calibrate'}</span>`;
  }

  draw() {
    const { source, link, problem } = this.app.state();
    if (!source || problem || !this.up || (source === 'sensor' && link !== 'on')) {
      this.since = null; this.said = false; this.smooth = new Smoother(); this.up = null;
      this.show('', !source ? 'Connect the sensor, or try it without one.' : link === 'lost' ? 'Connection lost. Looking for the sensor.' : problem ?? 'Waiting for the sensor.', []);
      this.mode === 'level' ? this.vial(0, 0, false, true) : this.wedge(null);
    } else this.mode === 'level' ? this.drawLevel() : this.drawAngle();
  }
  show(num, say, facts) {
    const { $ } = this.app;
    $('measureNum').textContent = num;
    // Only on change, or a screen reader would repeat it with every sample.
    if ($('measureSay').textContent !== say) $('measureSay').textContent = say;
    $('measureFacts').innerHTML = facts.map(([value, name]) => `<span><b>${value}</b>${name}</span>`).join('');
  }
  calm(name, value, step = 0.1) { return (this.shownFacts[name] = steady(this.shownFacts[name] ?? null, value, step)); }

  drawAngle() {
    if (!this.zero) { this.show('', 'Put it on the reference surface, such as the saw table, and zero it.', []); this.wedge(null); return; }
    const a = between(this.zero, this.up), shown = (this.shown = steady(this.shown, a, 0.1));
    this.show(`${one(shown)}°`, a < 2 ? 'Zeroed. Now put it on the other surface.' : 'Keep the arrow along the same edge.',
      [[`${one(90 - shown)}°`, shown > 90 ? 'past square' : 'short of square'], [`${one(180 - shown)}°`, 'to a straight line']]);
    this.wedge(a);
  }

  drawLevel() {
    if (!this.levelling) { this.show('', 'Lay, hang or stand it on the surface, then start.', []); this.vial(0, 0, false, true); return; }
    const l = levelOf(this.up), ok = l.off <= this.app.set.tight, off = this.calm(l.standing ? 'lean' : 'off', l.off);
    const mm = (name, x) => `${Math.abs(this.calm(name, perMetre(x), 0.5)).toFixed(1)} mm/m`;
    this.since = ok ? this.since ?? this.t : null;
    if (this.since !== null && this.t - this.since > HOLD && !this.said) { this.said = true; if (this.app.set.sound) this.app.even(); }
    // Clearly off again before it may say so again, not just a wobble at the limit.
    if (l.off > this.app.set.tight + 0.15) this.said = false;
    if (l.standing) {
      this.show(`${one(off)}°`, ok ? 'Plumb' : `The top leans ${l.lean > 0 ? 'away from' : 'towards'} the lid side`, [[mm('leanMm', l.lean), 'off plumb']]);
      this.plumb(l.lean, ok); return;
    }
    const part = (name, x, plus, minus, even) => [mm(name, x), Math.abs(x) < 0.05 ? even : `${x > 0 ? plus : minus} too high`];
    const steep = Math.abs(l.arrow) > Math.abs(l.left) ? (l.arrow > 0 ? 'the end without the arrow' : 'the arrow end') : (l.left > 0 ? 'the right side' : 'the left side');
    this.show(`${one(off)}°`, ok ? 'Level' : `Raise ${steep}`, [part('arrow', l.arrow, 'Arrow end', 'Other end', 'Along the arrow is level'), part('left', l.left, 'Left side', 'Right side', 'Left to right is level')]);
    this.vial(l.left, l.arrow, ok);
  }

  // ---- drawings ----
  wedge(angle) {
    const X = 190, Y = 200, R = 150, a = Math.min(180, angle ?? 0), at = (d, r) => `${(X + r * Math.cos(d * RAD)).toFixed(1)} ${(Y - r * Math.sin(d * RAD)).toFixed(1)}`;
    let marks = '';
    for (let d = 0; d <= 180; d += 5) marks += `M${at(d, R)}L${at(d, R + (d % 45 ? 6 : 13))}`;
    const text = [45, 90, 135].map((d) => { const [x, y] = at(d, R + 26).split(' '); return `<text x="${x}" y="${Number(y) + 4}">${d}</text>`; }).join('');
    this.picture('Angle between the two surfaces', `<path class="marks" d="${marks}"/><g class="numbers">${text}</g><path class="base" d="M20 ${Y}H360"/>
      ${angle === null ? '' : `<path class="sweep" d="M${X} ${Y}L${at(0, R - 8)}A${R - 8} ${R - 8} 0 0 0 ${at(a, R - 8)}Z"/>`}
      <g transform="rotate(${-a} ${X} ${Y})"><path class="steel" d="M${X} ${Y - 3}h${R - 8}v6h${8 - R}z"/><rect class="sensor" x="${X + 70}" y="${Y - 18}" width="46" height="15" rx="3"/><circle class="light" cx="${X + 78}" cy="${Y - 10.5}" r="2"/></g>`);
  }
  /** The bubble goes to the high side, like in a real vial. Seen from above, arrow up. */
  vial(left, arrow, ok, idle = false) {
    const X = 190, Y = 118, R = 92, size = Math.hypot(left, arrow), k = size ? ((R - 18) * Math.min(1, size / 3)) / size : 0;
    this.picture('Bubble level seen from above', `<circle class="ring" cx="${X}" cy="${Y}" r="${R}"/><circle class="ring" cx="${X}" cy="${Y}" r="${18 + (R - 18) / 3}"/><path class="ring" d="M${X - R} ${Y}H${X + R}M${X} ${Y - R}V${Y + R}"/>
      <path class="needle" d="M${X} 20V4M${X - 6} 11l6-7 6 7"/><g class="${ok ? 'ok' : ''}">${idle ? '' : `<circle class="bubble" cx="${(X - left * k).toFixed(1)}" cy="${(Y - arrow * k).toFixed(1)}" r="18"/>`}</g><circle class="goal-ring" cx="${X}" cy="${Y}" r="20"/>`);
  }
  /** Side view, lid to the right. The lean is drawn four times as large. */
  plumb(lean, ok) {
    const d = Math.max(-40, Math.min(40, -4 * lean));
    this.picture('Surface seen from the side against a plumb line', `<path class="base" d="M190 12V220"/><g class="${ok ? 'ok' : ''}" transform="rotate(${d.toFixed(1)} 190 210)"><rect class="bubble" x="184" y="26" width="6" height="184"/><rect class="sensor" x="190" y="90" width="15" height="46" rx="3"/></g>`);
  }
  picture(label, svg) { const pic = this.app.$('measurePic'); pic.setAttribute('aria-label', label); pic.innerHTML = svg; }

  // ---- calibration ----
  calibrate() {
    const { sheet, seek, rest, $ } = this.app;
    const step = (n, title, text, pose, read) => sheet(`<h2>${title}</h2><p>${text}</p><div class="row"><button class="main" data-do="go">It’s in place</button><button data-do="close">Cancel</button></div><p class="soft">Step ${n} of 2</p>`, () => {
      this.app.pose(pose); $('sheetBody').querySelector('.row').outerHTML = seek; rest(read);
    });
    const first = (again) => step(1, again ? 'That did not work' : 'Lay the sensor flat', `${again ? 'The two readings do not fit together. ' : ''}Put it on a firm, roughly level table with its long side against something straight, such as a ruler. The table does not have to be perfect.`, 'table', (a) => {
      step(2, 'Turn it around', 'Half a turn on the same spot, with the other long side against the ruler. The arrow now points the other way.', 'turned', (b) => {
        const bias = findBias(a, b);
        if (!bias) return first(true);
        if (this.app.state().source === 'demo') this.demoBias = bias; else { this.app.set.bias = bias; this.app.keep(); }
        this.zero = null; this.clear(); this.pose(); this.controls();
        sheet(`<h2>Calibrated</h2><p>The sensor was off by ${(Math.asin(Math.hypot(...bias)) / RAD).toFixed(1)}°. The app now removes that.</p><p class="soft">To check it, use Level and turn the sensor around once more. The reading should stay the same and only change its direction.</p><div class="row"><button class="main" data-do="close">Done</button></div>`);
      });
    });
    first();
  }
}
