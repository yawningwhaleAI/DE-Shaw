// Run: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const D = require('../engine.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8');

const ex = D.loadCoverage(read('existing_coverage.csv')).rows;
const ve = D.loadCoverage(read('vendor_coverage.csv')).rows;
const cov = D.compareCoverage(ex, ve);
const ALL_PIT = Object.fromEntries(D.EVENTS.map(e => [e.id, 'pit']));
const ALL_BAD = Object.fromEntries(D.EVENTS.map(e => [e.id, 'flawed']));

test('CSV parser handles quotes, commas and CRLF', () => {
  const r = D.parseCSV('a,b\r\n"x, y","say ""hi"""\r\n');
  assert.deepEqual(r, [{ a: 'x, y', b: 'say "hi"' }]);
});

test('coverage: sample case shows 85% existing coverage, 15 years, 40+ exchanges', () => {
  assert.equal(Math.round(cov.totals.coverage * 100), 85);
  assert.equal(cov.totals.historyYears, 15);
  assert.ok(cov.totals.vendorExchanges >= 40);
  assert.equal(cov.totals.overlapIY + cov.totals.incIY, cov.totals.vendorIY);
});

test('coverage: classifies held, partial history gap, new venue and existing-only', () => {
  const a = D.loadCoverage('exchange,mic,asset_class,start_year,end_year,instruments\nA,AAA,Equities,2011,2025,10\nB,BBB,Equities,2016,2025,10\nZ,ZZZ,Futures,2010,2025,5\n').rows;
  const b = D.loadCoverage('exchange,mic,asset_class,start_year,end_year,instruments\nA,AAA,Equities,2011,2025,10\nB,BBB,Equities,2011,2025,10\nC,CCC,Options,2011,2025,10\n').rows;
  const c = D.compareCoverage(a, b);
  const st = Object.fromEntries(c.rows.map(r => [r.mic, r.status]));
  assert.deepEqual(st, { AAA: 'held', BBB: 'partial', CCC: 'new' });
  assert.equal(c.rows.find(r => r.mic === 'BBB').inc, 5 * 10); // 2011-2015 missing
  assert.deepEqual(c.existingOnly.map(r => r.mic), ['ZZZ']);
});

test('coverage: rejects files with missing columns', () => {
  assert.match(D.loadCoverage('exchange,asset_class\nA,Equities').errors[0], /Missing column/);
});

test('PIT: the ABC→XYZ back-fill is flagged as look-ahead for January 2023', () => {
  const ev = D.EVENTS.find(e => e.id === 'tkr');
  const bad = D.judge(ev, ev.flawed, '2023-01-16', 2);
  assert.equal(bad.cat, 'lookahead'); assert.equal(bad.expected, 'ABC'); assert.equal(bad.got, 'XYZ');
  assert.equal(D.judge(ev, ev.pit, '2023-01-16', 2).cat, 'match');
});

test('PIT: two-day vendor recording lag passes at tolerance 2 and breaches at tolerance 1', () => {
  const ev = D.EVENTS.find(e => e.id === 'tkr');
  assert.equal(D.judge(ev, ev.pit, '2023-06-02', 2).cat, 'latency');
  assert.equal(D.judge(ev, ev.pit, '2023-06-02', 1).cat, 'breach');
});

test('PIT: each flawed history is caught with the right finding', () => {
  const r = D.runValidation(ALL_BAD);
  const cat = Object.fromEntries(r.perEvent.map(e => [e.id, e.cat]));
  assert.deepEqual(cat, { tkr: 'lookahead', nwl: 'survivorship', eps: 'restatement', idx: 'lookahead', qrs: 'mapping', split: 'lookahead' });
});

test('PIT: fully point-in-time vendor history scores 100%', () => {
  const r = D.runValidation(ALL_PIT, { tolerance: 2 });
  assert.equal(r.accuracy, 1); assert.equal(r.defects, 0);
});

test('PIT: uploaded vendor history replaces the built-in one', () => {
  const p = D.parsePitCSV(read('vendor_pit_history.csv'));
  assert.equal(p.errors.length, 0);
  const r = D.runValidation(Object.fromEntries(D.EVENTS.map(e => [e.id, 'uploaded'])), { uploaded: p.records });
  assert.equal(r.perEvent.find(e => e.id === 'tkr').cat, 'lookahead');
  assert.equal(r.perEvent.find(e => e.id === 'nwl').fails, 0);
});

function ctxFor(modes) {
  const sel = D.selectionStats(cov, D.defaultSelection(cov));
  const pit = D.runValidation(modes);
  return { sel: sel.shareOfIncremental, selVendor: sel.shareOfVendor, replaceable: cov.totals.replaceable, flaws: pit.defects };
}

test('economics: base case recommends selective buy; bear stays put; bull buys all', () => {
  const ctx = ctxFor(D.DEFAULT_MODES);
  assert.equal(D.best(D.evaluateStrategies(D.ECON_DEFAULTS, ctx)).id, 'sel');
  const bear = D.best(D.evaluateStrategies(Object.assign({}, D.ECON_DEFAULTS, D.PRESETS.bear), ctx));
  assert.ok(bear.npv < 0);
  assert.equal(D.best(D.evaluateStrategies(Object.assign({}, D.ECON_DEFAULTS, D.PRESETS.bull), ctx)).id, 'all');
});

test('economics: break-even research value really gives zero NPV', () => {
  const ctx = ctxFor(D.DEFAULT_MODES);
  for (const s of D.evaluateStrategies(D.ECON_DEFAULTS, ctx)) {
    const at = D.evaluateStrategies(Object.assign({}, D.ECON_DEFAULTS, { research: s.hurdle }), ctx).find(x => x.id === s.id);
    assert.ok(Math.abs(at.npv) < 1e-6, s.id + ' NPV at hurdle = ' + at.npv);
  }
});

test('economics: evaluation fee is sunk and does not change any NPV', () => {
  const ctx = ctxFor(D.DEFAULT_MODES);
  const a = D.evaluateStrategies(D.ECON_DEFAULTS, ctx), b = D.evaluateStrategies(Object.assign({}, D.ECON_DEFAULTS, { evalFee: 5000 }), ctx);
  assert.deepEqual(a.map(s => s.npv), b.map(s => s.npv));
});

test('economics: fixing PIT defects removes remediation cost from vendor strategies', () => {
  const a = D.evaluateStrategies(D.ECON_DEFAULTS, ctxFor(D.DEFAULT_MODES)).find(s => s.id === 'sel');
  const b = D.evaluateStrategies(D.ECON_DEFAULTS, ctxFor(ALL_PIT)).find(s => s.id === 'sel');
  assert.ok(Math.abs(b.npv - a.npv - 3 * D.ECON_DEFAULTS.remed) < 1e-6);
});

test('governance: a failed mandatory gate blocks; pending waits; all approved is ready', () => {
  const ok = Object.fromEntries(D.GATES.map(g => [g.id, 'approved']));
  assert.equal(D.evaluateGovernance(ok).verdict, 'ready');
  assert.equal(D.evaluateGovernance(Object.assign({}, ok, { legal: 'pending' })).verdict, 'waiting');
  assert.equal(D.evaluateGovernance(Object.assign({}, ok, { compliance: 'failed', legal: 'pending' })).verdict, 'blocked');
  assert.equal(D.evaluateGovernance(Object.assign({}, ok, { modelrisk: 'failed' })).verdict, 'ready'); // advisory only
});

test('governance: technical gate follows the validator', () => {
  const base = { sponsors: D.SPONSOR_DEFAULTS, run: 700, selStats: { shareOfVendor: 0.12 }, bestNpv: 1 };
  assert.equal(D.autoGates(Object.assign({ pit: D.runValidation(D.DEFAULT_MODES) }, base)).technical, 'failed');
  assert.equal(D.autoGates(Object.assign({ pit: D.runValidation(ALL_PIT) }, base)).technical, 'approved');
});
