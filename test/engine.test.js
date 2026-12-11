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

const L0 = D.linkTest(D.LINK_DEFAULTS);
function ctxFor(modes, extra) {
  const sel = D.selectionStats(cov, D.defaultSelection(cov));
  const pit = D.runValidation(modes);
  return Object.assign({ linkW: L0.passWeight, scope: sel.shareOfIncremental, clean: pit.failed === 0, sponsors: 2, veto: false, walk: false }, extra);
}
const P = (o) => Object.assign({}, D.ECON_DEFAULTS, o);

test('links: Wilson interval decides pass, fail or inconclusive', () => {
  const r = Object.fromEntries(L0.rows.map(x => [x.id, x.outcome]));
  assert.deepEqual(r, { opt: 'pass', fut: 'pass', adr: 'pass', etf: 'pass', xven: 'pass', ca: 'inconclusive' });
  assert.equal(L0.passWeight, 0.9);
  const bad = D.linkTest([Object.assign({}, D.LINK_DEFAULTS[0], { correct: 700 })]);
  assert.equal(bad.rows[0].outcome, 'fail');
  const none = D.linkTest([Object.assign({}, D.LINK_DEFAULTS[0], { have: 9999 })]); // no real gain
  assert.equal(none.passWeight, 0);
});

test('money test: hindsight in vendor history leaves Extend as the answer', () => {
  const e = D.evaluateStrategies(P(), ctxFor(D.DEFAULT_MODES));
  assert.equal(e.choice.id, 'extend');
  assert.ok(e.opts.filter(o => o.vendor).every(o => !o.eligible));
});

test('money test: with clean history Hybrid clears 2x its $260k extra cost over Extend (memo figures)', () => {
  const e = D.evaluateStrategies(P(), ctxFor(ALL_PIT));
  const h = e.opts.find(o => o.id === 'hybrid'), x = e.extend;
  assert.equal(Math.round(x.cost), 370);
  assert.equal(Math.round(h.cost - x.cost), 260);
  assert.equal(Math.round(h.vsExtend.need), 520);
  assert.equal(e.choice.id, 'hybrid');
  assert.ok(Math.abs(e.opts.find(o => o.id === 'all').cost / h.cost - 2.4) < 0.01); // Buy all about 2.4x Hybrid
  assert.equal(Math.round(e.opts.find(o => o.id === 'build').cost - x.cost), 135);
});

test('money test: at $350k Extend venue costs the Hybrid gap nearly vanishes', () => {
  const e = D.evaluateStrategies(P({ venue: 350 }), ctxFor(ALL_PIT));
  assert.ok(Math.abs(e.opts.find(o => o.id === 'hybrid').cost - e.extend.cost) <= 10);
});

test('money test: a higher hurdle or no real gain sends the decision back to Extend', () => {
  assert.equal(D.evaluateStrategies(P({ hurdle: 2.5 }), ctxFor(ALL_PIT)).choice.id, 'extend');
  assert.equal(D.evaluateStrategies(P(), ctxFor(ALL_PIT, { linkW: 0 })).choice.id, 'extend');
});

test('money test: alpha and the evaluation fee never change the ranking', () => {
  const a = D.evaluateStrategies(P(), ctxFor(ALL_PIT)), b = D.evaluateStrategies(P({ alpha: 99999, evalFee: 5000 }), ctxFor(ALL_PIT));
  assert.deepEqual(a.opts.map(o => o.value - o.cost), b.opts.map(o => o.value - o.cost));
});

test('money test: one sponsor allows only a narrow purchase; none means Extend', () => {
  const one = D.evaluateStrategies(P(), ctxFor(ALL_PIT, { sponsors: 1 }));
  assert.ok(!one.opts.find(o => o.id === 'hybrid').eligible && one.opts.find(o => o.id === 'sel').eligible);
  assert.equal(D.evaluateStrategies(P(), ctxFor(ALL_PIT, { sponsors: 0 })).choice.id, 'extend');
});

test('money test: counter-offer ceiling is the cost at which the option just passes', () => {
  const ctx = ctxFor(ALL_PIT), e = D.evaluateStrategies(P({ updateFee: 450 }), ctx);
  assert.equal(e.choice.id, 'extend');
  const c = e.ceiling, at = D.evaluateStrategies(P({ updateFee: 450 - c.cut }), ctx).opts.find(o => o.id === c.option.id);
  assert.ok(Math.abs(at.vsExtend.dv - at.vsExtend.need) < 1e-6);
});

test('walk-away: hindsight, refused must-haves and manual triggers', () => {
  assert.equal(D.walkAway({}, D.TERM_DEFAULTS, true).any, false);
  assert.equal(D.walkAway({}, D.TERM_DEFAULTS, false).hit.hindsight, true);
  assert.equal(D.walkAway({}, Object.assign({}, D.TERM_DEFAULTS, { eval: 'refused' }), true).hit.fee, true);
  assert.equal(D.walkAway({ mnpi: true }, D.TERM_DEFAULTS, true).any, true);
});

test('governance: vetoes block; no vendor purchase means verdict extend', () => {
  const ok = Object.fromEntries(D.GATES.map(g => [g.id, 'approved']));
  assert.equal(D.evaluateGovernance(ok, true).verdict, 'ready');
  assert.equal(D.evaluateGovernance(Object.assign({}, ok, { legal: 'pending' }), true).verdict, 'waiting');
  const v = D.evaluateGovernance(Object.assign({}, ok, { compliance: 'failed' }), true);
  assert.equal(v.verdict, 'blocked'); assert.equal(v.vetoFailed, true);
  assert.equal(D.evaluateGovernance(ok, false).verdict, 'extend');
});

test('governance: data quality gate follows hindsight and link results', () => {
  const x = { sponsors: D.SPONSOR_DEFAULTS, choice: { id: 'hybrid', vendor: true }, links: L0 };
  assert.equal(D.autoGates(Object.assign({ pit: D.runValidation(D.DEFAULT_MODES) }, x)).technical, 'failed');
  assert.equal(D.autoGates(Object.assign({ pit: D.runValidation(ALL_PIT) }, x)).technical, 'approved');
  assert.equal(D.autoGates(Object.assign({ pit: D.runValidation(ALL_PIT) }, x)).sponsor, 'pending'); // one signed, one pending
});

test('decision points: midpoint exits on hindsight, narrows on inconclusive links', () => {
  const base = { disc: { coverage: true, archive: true, answers: true }, sponsors: D.SPONSOR_DEFAULTS, statuses: { legal: 'approved', compliance: 'approved', infosec: 'approved' }, terms: D.TERM_DEFAULTS, links: L0, walk: { any: false } };
  const dirty = D.stages(Object.assign({ pit: D.runValidation(D.DEFAULT_MODES), econ: D.evaluateStrategies(P(), ctxFor(D.DEFAULT_MODES)) }, base));
  assert.equal(dirty[2].state, 'bad');
  const clean = D.stages(Object.assign({ pit: D.runValidation(ALL_PIT), econ: D.evaluateStrategies(P(), ctxFor(ALL_PIT)) }, base));
  assert.equal(clean[1].state, 'ok'); assert.equal(clean[2].state, 'wait'); assert.equal(clean[3].state, 'ok');
});
