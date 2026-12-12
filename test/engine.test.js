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
const P = (o) => Object.assign({}, D.ECON_DEFAULTS, o);
const CTX = (o) => Object.assign({ value: 614000, sponsors: 2, clean: true, linksOk: true, veto: '', walk: false }, o);
const SAMPLES = { existing: read('existing_coverage.csv'), vendor: read('vendor_coverage.csv'), pit: read('vendor_pit_history.csv') };
const run = id => D.evaluateAll(D.applyScenario(SAMPLES, null, id));

test('links: Wilson interval decides pass, fail or inconclusive', () => {
  const r = Object.fromEntries(L0.rows.map(x => [x.id, x.outcome]));
  assert.deepEqual(r, { opt: 'pass', fut: 'pass', adr: 'pass', etf: 'pass', xven: 'pass', ca: 'inconclusive' });
  assert.equal(L0.passWeight, 0.9);
  const bad = D.linkTest([Object.assign({}, D.LINK_DEFAULTS[0], { correct: 700 })]);
  assert.equal(bad.rows[0].outcome, 'fail');
  const none = D.linkTest([Object.assign({}, D.LINK_DEFAULTS[0], { have: 9999 })]); // no real gain
  assert.equal(none.passWeight, 0);
});

test('PIT: base case has no look-ahead; back-filled history fails 3 of 6 events', () => {
  assert.equal(D.runValidation(ALL_PIT, { tolerance: 2 }).failed, 0);
  assert.equal(D.runValidation(D.DEFAULT_MODES, { tolerance: 2 }).defects, 3);
});

test('money test: every self-test matches the document to $1', () => {
  const t = D.selfTest();
  assert.equal(t.length, 17);
  for (const r of t) assert.ok(r.ok, r.name + ': got ' + r.got + ', want ' + r.want);
});

test('money test: EACs, gaps and the 2.40× five-year ratio', () => {
  const e = D.evaluateStrategies(P(), CTX()), E = id => Math.round(e.opts.find(o => o.id === id).eac);
  assert.deepEqual([E('extend'), E('build'), E('hybrid'), E('sel'), E('all')], [535173, 674076, 797961, 845575, 1919925]);
  assert.equal(Math.round(e.gaps.he.dc), 262788); assert.equal(Math.round(e.gaps.he.need), 525575);
  assert.equal(Math.round(e.gaps.hb.dc), 123885); assert.equal(Math.round(e.gaps.hb.need), 247769);
  assert.equal(e.tcoRatio.toFixed(2), '2.40');
  assert.equal(D.approx(e.gaps.he.dc) + ' / ' + D.approx(e.gaps.he.need), '≈ $263k / ≈ $526k');
  assert.equal(D.approx(e.gaps.hb.dc) + ' / ' + D.approx(e.gaps.hb.need), '≈ $124k / ≈ $248k');
});

test('money test: decision walk steps Extend → Build → Hybrid in the base case', () => {
  const e = D.evaluateStrategies(P(), CTX());
  assert.equal(e.choice.id, 'hybrid');
  assert.deepEqual(e.steps.filter(s => s.pass).map(s => s.to.id), ['build', 'hybrid']);
});

test('money test: at $350k Extend venue costs the gap nearly vanishes and Build is cheaper than Extend', () => {
  const e = D.evaluateStrategies(P({ ext: 350000 }), CTX()), by = id => e.opts.find(o => o.id === id);
  assert.equal(Math.round(e.gaps.he.dc), 12788);
  assert.equal(D.approx(e.gaps.he.dc), '≈ $13k');
  assert.ok(by('build').eac < by('extend').eac);
});

test('money test: alpha is never counted', () => {
  const a = D.evaluateAll(D.applyScenario(SAMPLES, null, 'base'));
  const s = D.applyScenario(SAMPLES, null, 'base'); s.sponsors.forEach(x => { x.alpha = 5e6; });
  const b = D.evaluateAll(s);
  assert.equal(a.econ.V, b.econ.V); assert.equal(a.outcome, b.outcome);
});

test('money test: the evaluation-fee credit changes the one-time cost', () => {
  const full = D.evaluateStrategies(P(), CTX()).opts.find(o => o.id === 'hybrid');
  const half = D.evaluateStrategies(P({ credit: 50 }), CTX()).opts.find(o => o.id === 'hybrid');
  assert.equal(half.upfront - full.upfront, 50000);
});

test('sponsors: the ledger gives $366k and $248k of countable value', () => {
  assert.deepEqual(D.SPONSOR_DEFAULTS.map(D.sponsorValue), [366000, 248000]);
});

test('one sponsor: narrow Hybrid only, and the ceiling is $322,874 + $64,575/yr', () => {
  const e = D.evaluateStrategies(P(), CTX({ value: 366000, sponsors: 1 }));
  assert.equal(e.choice.id, 'extend');
  assert.ok(!e.opts.find(o => o.id === 'sel').eligible && !e.opts.find(o => o.id === 'all').eligible);
  assert.equal(Math.round(e.ceiling.maxVendorEAC), 145441);
  assert.equal(Math.round(e.ceiling.oneTime), 322874); assert.equal(Math.round(e.ceiling.annual), 64575);
  assert.equal(D.evaluateStrategies(P(), CTX({ value: 0, sponsors: 0 })).choice.id, 'extend');
});

test('one sponsor: at the ceiling price the narrow Hybrid just passes', () => {
  const ctx = CTX({ value: 366000, sponsors: 1 }), e = D.evaluateStrategies(P(), ctx), o = e.ceiling.option;
  const pm = e.ceiling.maxVendorEAC / (o.share * (P().H / e.AF + P().U)); // credit is 100%, so vendor EAC = s·pm·(H/AF + U)
  const at = D.evaluateStrategies(P({ pm }), ctx), st = at.steps.find(s => s.to.id === 'hybrid');
  assert.ok(Math.abs(st.dv - st.need) < 1e-6);
});

test('a veto excludes every option except Extend', () => {
  const e = D.evaluateStrategies(P(), CTX({ veto: 'Compliance' }));
  assert.equal(e.choice.id, 'extend');
  assert.ok(e.opts.filter(o => o.id !== 'extend').every(o => !o.eligible));
});

test('scenarios: the six document presets give the expected results', () => {
  const got = Object.fromEntries(D.SCENARIOS.map(sc => [sc.id, run(sc.id).outcome]));
  assert.deepEqual(got, { base: 'Hybrid', backfilled: 'Build', archive90: 'Build', noeng: 'Hybrid', sfout: 'Counter-offer / Extend', compliance: 'Walk away → Extend' });
  for (const sc of D.SCENARIOS) assert.equal(got[sc.id], sc.expect);
});

test('live data: locked under back-filled history, unlocked in the base case', () => {
  assert.equal(run('backfilled').histPass, false);
  assert.equal(run('base').histPass, true);
});

test('licences: CME and NSE need a direct agreement; venues new to the firm are at Check', () => {
  const X = run('base');
  assert.equal(X.lic.map.XCME, 'direct'); assert.equal(X.lic.map.XNSE, 'direct');
  assert.ok(X.lic.check > 0); assert.equal(X.statuses.marketdata, 'pending');
  const s = D.applyScenario(SAMPLES, null, 'base');
  for (const id of Object.keys(X.lic.map)) if (X.lic.map[id] === 'check') s.lic[id] = 'covered';
  assert.equal(D.evaluateAll(s).statuses.marketdata, 'approved');
});

test('walk-away: look-ahead bias, refused non-negotiables and manual triggers', () => {
  assert.equal(D.walkAway({}, D.TERM_DEFAULTS, true).any, false);
  assert.equal(D.walkAway({}, D.TERM_DEFAULTS, false).hit.hindsight, true);
  assert.equal(D.walkAway({}, Object.assign({}, D.TERM_DEFAULTS, { eval: 'refused' }), true).hit.fee, true);
  assert.equal(D.walkAway({ mnpi: true }, D.TERM_DEFAULTS, true).any, true);
  assert.match(D.walkAway({}, Object.assign({}, D.TERM_DEFAULTS, { pay: 'refused' }), true).list[0], /^Non-negotiable refused/);
});

test('governance: vetoes block; no vendor purchase means verdict extend', () => {
  const ok = Object.fromEntries(D.GATES.map(g => [g.id, 'approved']));
  assert.equal(D.evaluateGovernance(ok, true).verdict, 'ready');
  assert.equal(D.evaluateGovernance(Object.assign({}, ok, { legal: 'pending' }), true).verdict, 'waiting');
  const v = D.evaluateGovernance(Object.assign({}, ok, { compliance: 'failed' }), true);
  assert.equal(v.verdict, 'blocked'); assert.equal(v.vetoFailed, true);
  assert.equal(D.evaluateGovernance(ok, false).verdict, 'extend');
});

test('governance: data quality gate follows the point-in-time test and link results', () => {
  assert.equal(run('backfilled').statuses.technical, 'failed');
  assert.equal(run('base').statuses.technical, 'approved');
  assert.equal(run('base').statuses.sponsor, 'approved');
});

test('decision points: midpoint exits on look-ahead bias, narrows on inconclusive links', () => {
  const go = id => { const s = D.applyScenario(SAMPLES, null, id); Object.assign(s.gates, { legal: 'approved', compliance: 'approved', infosec: 'approved' }); return D.evaluateAll(s).stg; };
  assert.equal(go('backfilled')[2].state, 'bad');
  const clean = go('base');
  assert.equal(clean[1].state, 'ok'); assert.equal(clean[2].state, 'wait'); assert.equal(clean[3].state, 'ok');
});
