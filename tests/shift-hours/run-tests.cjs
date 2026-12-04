/**
 * Test runner for the pure logic modules. Run with: node tests/shift-hours/run-tests.cjs
 * No dependencies. Each test prints a line and any failure stops the run with exit code 1.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Loads one of the app's browser scripts and returns what it exports. The scripts live in
 * static/ (inside an ES module package), so they are evaluated directly rather than required.
 * @param {string} relative Path from static/shift-hours/js, such as 'core/TimeMath.js'.
 * @returns {*} The script's module.exports.
 */
function load(relative) {
  const file = path.join(__dirname, '../../static/shift-hours/js', relative);
  const module = { exports: {} };
  new Function('module', 'globalThis', fs.readFileSync(file, 'utf8'))(module, globalThis);
  return module.exports;
}
const TimeMath = load('core/TimeMath.js');
const ShiftStore = load('core/ShiftStore.js');

let passed = 0;
/** Runs one named test. @param {string} name Test name. @param {Function} fn Test body. */
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (err) {
    console.error('FAIL  ' + name + '\n' + err.message);
    process.exitCode = 1;
  }
}

const at = (h, m, s = 0) => new Date(2026, 11, 3, h, m, s);

// ---- Rounding (examples straight from the paper process) ----
test('15:11 rounds to 15:15', () => assert.equal(TimeMath.format(TimeMath.fromDate(at(15, 11))), '15:15'));
test('15:05 rounds to 15:00', () => assert.equal(TimeMath.format(TimeMath.fromDate(at(15, 5))), '15:00'));
test('13:30 stays 13:30', () => assert.equal(TimeMath.format(TimeMath.fromDate(at(13, 30))), '13:30'));
test('23:55 rounds up to 00:00', () => assert.equal(TimeMath.format(TimeMath.fromDate(at(23, 55))), '00:00'));
test('exact midpoint 15:07:30 rounds up', () => assert.equal(TimeMath.format(TimeMath.fromDate(at(15, 7, 30))), '15:15'));
test('offset wraps below midnight', () => assert.equal(TimeMath.format(TimeMath.offset(0, -15)), '23:45'));
test('offset wraps above midnight', () => assert.equal(TimeMath.format(TimeMath.offset(1425, 15)), '00:00'));

// ---- Duration and decimals ----
const t = (s) => TimeMath.parse(s);
test('13:30 to 15:15 is 1,75', () => assert.equal(TimeMath.formatDecimal(TimeMath.durationMinutes(t('13:30'), t('15:15'))), '1,75'));
test('13:30 to 16:15 is 2,75', () => assert.equal(TimeMath.formatDecimal(TimeMath.durationMinutes(t('13:30'), t('16:15'))), '2,75'));
test('13:30 to 15:45 is 2,25 style quarter', () => assert.equal(TimeMath.formatDecimal(TimeMath.durationMinutes(t('13:30'), t('15:45'))), '2,25'));
test('2 h 15 min is 2,25', () => assert.equal(TimeMath.formatDecimal(135), '2,25'));
test('30 minutes is 0,50', () => assert.equal(TimeMath.formatDecimal(30), '0,50'));
test('22:00 to 02:00 counts past midnight', () => assert.equal(TimeMath.durationMinutes(t('22:00'), t('02:00')), 240));
test('same start and finish is zero', () => assert.equal(TimeMath.durationMinutes(600, 600), 0));
test('duration words', () => {
  assert.equal(TimeMath.formatDuration(165), '2 h 45 min');
  assert.equal(TimeMath.formatDuration(180), '3 h');
  assert.equal(TimeMath.formatDuration(45), '45 min');
  assert.equal(TimeMath.formatDuration(0), '0 min');
});
test('parse rejects bad input', () => {
  assert.equal(TimeMath.parse(''), null);
  assert.equal(TimeMath.parse('25:00'), null);
  assert.equal(TimeMath.parse('12:75'), null);
  assert.equal(TimeMath.parse('07:05'), 425);
});

// ---- Store: persistence and the 8 hour hard reset ----
const HOUR = 3600 * 1000;
/** Builds a store with a controllable clock. */
function makeStore(storage, clock) {
  return new ShiftStore({ storage, clock: () => clock.now });
}
test('state survives a reload within 8 hours', () => {
  const storage = new ShiftStore.MemoryStorage();
  const clock = { now: 1000 };
  makeStore(storage, clock).update({ start: 720 });
  clock.now += 6 * HOUR;
  assert.equal(makeStore(storage, clock).state.start, 720);
});
test('state resets after 8 hours', () => {
  const storage = new ShiftStore.MemoryStorage();
  const clock = { now: 1000 };
  makeStore(storage, clock).update({ start: 720 });
  clock.now += 8 * HOUR + 1;
  assert.equal(makeStore(storage, clock).state.start, null);
});
test('exactly 8 hours is still kept', () => {
  const storage = new ShiftStore.MemoryStorage();
  const clock = { now: 1000 };
  makeStore(storage, clock).update({ start: 720 });
  clock.now += 8 * HOUR;
  assert.equal(makeStore(storage, clock).state.start, 720);
});
test('later edits do not extend the 8 hour window', () => {
  const storage = new ShiftStore.MemoryStorage();
  const clock = { now: 1000 };
  const store = makeStore(storage, clock);
  store.update({ start: 720 });
  clock.now += 5 * HOUR;
  store.update({ start: 735 });
  clock.now += 4 * HOUR;
  assert.equal(store.expireIfStale(), true);
  assert.equal(store.state.start, null);
});
test('selecting a field alone does not start the clock', () => {
  const store = makeStore(new ShiftStore.MemoryStorage(), { now: 5 });
  store.update({ selected: 'finish' });
  assert.equal(store.state.createdAt, null);
});
test('corrupt saved data falls back to defaults', () => {
  const storage = new ShiftStore.MemoryStorage();
  storage.setItem('su-shift-hours:v1', '{"start":"banana","createdAt":"x"}');
  const store = makeStore(storage, { now: 5 });
  assert.equal(store.state.start, null);
  assert.equal(store.state.finishLive, true);
});
test('blocked storage does not throw', () => {
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  const store = makeStore(blocked, { now: 5 });
  store.update({ start: 600 });
  assert.equal(store.state.start, 600);
  store.reset();
  assert.equal(store.state.start, null);
});

// ---- Ruler model: hours, then minutes after holding still ----
const RulerModel = load('ui/RulerModel.js');
const BubbleGeometry = load('ui/BubbleGeometry.js');
test('ruler starts on the nearest hour', () => {
  const r = new RulerModel();
  assert.equal(r.begin(800, 200, 0).snapped, 780);
});
test('drag right adds hours, left removes them', () => {
  const r = new RulerModel();
  r.begin(780, 200, 0);
  assert.equal(r.move(272, 10).snapped, 900);
  assert.equal(r.move(128, 20).snapped, 660);
});
test('holding still zooms into minutes', () => {
  const r = new RulerModel();
  r.begin(720, 200, 0);
  r.move(236, 10);
  assert.equal(r.tick(300).mode, 'coarse');
  const s = r.tick(470);
  assert.equal(s.mode, 'fine');
  assert.equal(s.fineHour, 780);
});
test('minutes stage moves in 15 minute steps', () => {
  const r = new RulerModel();
  r.begin(720, 200, 0);
  r.tick(500);
  assert.equal(r.move(244, 510).snapped, 735);
  assert.equal(r.move(332, 520).snapped, 765);
  assert.equal(r.move(376, 530).snapped, 780);
});
test('small jitter does not stop the zoom', () => {
  const r = new RulerModel();
  r.begin(720, 200, 0);
  r.move(204, 200);
  assert.equal(r.tick(460).mode, 'fine');
});
test('going past the hour returns to hours', () => {
  const r = new RulerModel();
  r.begin(720, 200, 0);
  r.tick(500);
  const s = r.move(200 + 44 * 5, 520);
  assert.equal(s.mode, 'coarse');
  assert.equal(s.snapped, 780);
});
test('going below the hour returns to hours', () => {
  const r = new RulerModel();
  r.begin(720, 200, 0);
  r.tick(500);
  const s = r.move(160, 520);
  assert.equal(s.mode, 'coarse');
  assert.equal(r.move(160 - 36, 530).snapped, 660);
});
test('ruler stops at 6 hours each way and responds at once coming back', () => {
  const r = new RulerModel();
  r.begin(720, 200, 0);
  assert.equal(r.move(2000, 10).snapped, 1080);
  assert.equal(r.move(2000 - 36, 20).snapped, 1020);
});
test('edge nudge moves an hour without finger travel', () => {
  const r = new RulerModel();
  r.begin(720, 380, 0);
  assert.equal(r.nudge(1, 10).snapped, 780);
});
test('ruler crosses midnight', () => {
  const r = new RulerModel();
  r.begin(1380, 200, 0);
  assert.equal(TimeMath.wrap(r.move(272, 10).snapped), 60);
});

// ---- Bubble menu geometry ----
test('drag up is Now', () => assert.equal(BubbleGeometry.direction(5, -60), 'now'));
test('drag right is Clear', () => assert.equal(BubbleGeometry.direction(60, 10), 'clear'));
test('drag down is the ruler', () => assert.equal(BubbleGeometry.direction(-10, 60), 'pick'));
test('drag left selects nothing', () => assert.equal(BubbleGeometry.direction(-60, 0), null));
test('no movement selects nothing', () => assert.equal(BubbleGeometry.direction(10, 8), null));
test('cluster stays on screen at the right edge', () => {
  const c = BubbleGeometry.cluster(320, 568, { x: 318, y: 560 });
  for (const b of [c.core, c.now, c.clear, c.pick]) {
    assert.ok(b.x - b.w / 2 >= 0 && b.x + b.w / 2 <= 320, 'x');
    assert.ok(b.y - b.h / 2 >= 0 && b.y + b.h / 2 <= 568, 'y');
  }
});
test('ruler pill sits above the finger', () => {
  const p = BubbleGeometry.pill(390, 844, 780);
  assert.ok(p.y + p.h / 2 < 780);
});

// ---- Contrast of the colour pairs used (WCAG 2.1) ----
/** @param {string} hex "#RRGGBB" @returns {number} Relative luminance. */
function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** @returns {number} Contrast ratio of two hex colours. */
function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const pairs = [
  ['white on pink button', '#FFFFFF', '#E2007D', 4.5],
  ['white on pressed pink', '#FFFFFF', '#990055', 4.5],
  ['white on gradient end', '#FFFFFF', '#875A72', 4.5],
  ['ink on white', '#313131', '#FFFFFF', 4.5],
  ['grey ink on white', '#626262', '#FFFFFF', 4.5],
  ['grey ink on tint', '#626262', '#FFECF6', 4.5],
  ['ink on warning yellow', '#313131', '#E3C700', 4.5],
  ['pressed pink text on background', '#990055', '#FEF9FC', 4.5],
  ['white on ruler pill', '#FFFFFF', '#4D002A', 4.5],
  ['light pink on ruler pill', '#FF66BA', '#4D002A', 4.5],
  ['light pink on toast', '#FF66BA', '#313131', 4.5],
];
for (const [name, fg, bg, min] of pairs) {
  test('contrast ' + name + ' ' + ratio(fg, bg).toFixed(2), () => assert.ok(ratio(fg, bg) >= min));
}

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some failed' : ''));
