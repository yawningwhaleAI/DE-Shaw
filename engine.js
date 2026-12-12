/* DataDiligence decision engine. Pure functions, no DOM. Works in the browser (window.DIQ) and in Node (require). */
(function (root) {
  'use strict';

  /* ---------- helpers ---------- */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const toUTC = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
  const fromUTC = t => { const x = new Date(t); return x.getUTCFullYear() + '-' + String(x.getUTCMonth() + 1).padStart(2, '0') + '-' + String(x.getUTCDate()).padStart(2, '0'); };
  const addDays = (d, n) => fromUTC(toUTC(d) + n * 864e5);
  const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);
  const fmtDate = d => { const [y, m, dd] = d.split('-').map(Number); return dd + ' ' + MON[m - 1] + ' ' + y; };
  const fmtMoney = k => { // input in $ thousands
    const s = k < 0 ? '−' : '', a = Math.abs(k);
    return a >= 1000 ? s + '$' + (a / 1000).toFixed(a >= 10000 ? 1 : 2) + 'M' : s + '$' + Math.round(a) + 'k';
  };

  function parseCSV(text) {
    const rows = []; let row = [], f = '', q = false;
    text = String(text || '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); f = '';
        if (row.some(x => x.trim() !== '')) rows.push(row);
        row = [];
      } else f += c;
    }
    row.push(f); if (row.some(x => x.trim() !== '')) rows.push(row);
    if (!rows.length) return [];
    const h = rows[0].map(x => x.trim().toLowerCase().replace(/\s+/g, '_'));
    return rows.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] ?? '').trim()])));
  }

  /* ---------- 01 Coverage & overlap ---------- */
  const ASSETS = ['Equities', 'ETFs', 'Options', 'Futures'];
  function normAsset(s) {
    s = (s || '').trim(); const l = s.toLowerCase();
    if (l.startsWith('equit') || l.startsWith('stock')) return 'Equities';
    if (l.startsWith('etf')) return 'ETFs';
    if (l.startsWith('opt')) return 'Options';
    if (l.startsWith('fut')) return 'Futures';
    return s ? s[0].toUpperCase() + s.slice(1) : '';
  }

  function loadCoverage(text) {
    const raw = parseCSV(text), errors = [], map = new Map();
    const need = ['exchange', 'asset_class', 'start_year', 'end_year'];
    if (!raw.length) return { rows: [], errors: ['No rows found'] };
    const miss = need.filter(k => !(k in raw[0]));
    if (miss.length) return { rows: [], errors: ['Missing column(s): ' + miss.join(', ')] };
    raw.forEach((r, i) => {
      const s = parseInt(r.start_year, 10), e = parseInt(r.end_year, 10);
      const n = r.instruments === undefined || r.instruments === '' ? 1 : Number(r.instruments);
      if (!r.exchange || !r.asset_class || !Number.isFinite(s) || !Number.isFinite(e) || e < s || !(n >= 0)) {
        errors.push('Row ' + (i + 2) + ' skipped: check exchange, asset_class, years and instruments'); return;
      }
      const row = { exchange: r.exchange, mic: (r.mic || '').toUpperCase(), region: r.region || 'Other', asset: normAsset(r.asset_class), type: r.instrument_type || normAsset(r.asset_class), start: s, end: e, inst: n };
      const k = covKey(row);
      if (map.has(k)) { // merge duplicate slices: union of span, sum of instruments
        const p = map.get(k); p.start = Math.min(p.start, s); p.end = Math.max(p.end, e); p.inst += n;
        errors.push('Row ' + (i + 2) + ' merged with an earlier row for the same exchange and instrument type');
      } else map.set(k, row);
    });
    return { rows: [...map.values()], errors };
  }
  const covKey = r => [(r.mic || r.exchange).toUpperCase(), r.asset, String(r.type || r.asset).toLowerCase()].join('|');
  const span = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start) + 1);

  function compareCoverage(existing, vendor) {
    const E = new Map(existing.map(r => [covKey(r), r]));
    const V = new Map(vendor.map(r => [covKey(r), r]));
    const rows = [];
    for (const v of vendor) {
      const k = covKey(v), e = E.get(k) || null;
      const vIY = (v.end - v.start + 1) * v.inst;
      let overlap = 0; const reasons = [];
      if (e) {
        overlap = span(e, v) * Math.min(e.inst, v.inst);
        if (e.start > v.start) reasons.push({ kind: 'history', text: 'History ' + v.start + '–' + Math.min(e.start - 1, v.end) });
        if (e.end < v.end) reasons.push({ kind: 'history', text: 'Recent ' + Math.max(e.end + 1, v.start) + '–' + v.end });
        if (v.inst > e.inst) reasons.push({ kind: 'breadth', text: '+' + (v.inst - e.inst).toLocaleString('en-US') + ' instruments' });
      } else reasons.push({ kind: 'new', text: 'Not held today' });
      const inc = vIY - overlap;
      rows.push({ key: k, exchange: v.exchange, mic: v.mic, region: v.region, asset: v.asset, type: v.type, v, e, vIY, overlap, inc, reasons, status: !e ? 'new' : inc <= 0 ? 'held' : 'partial' });
    }
    const existingOnly = existing.filter(r => !V.has(covKey(r))).map(r => ({ key: covKey(r), exchange: r.exchange, mic: r.mic, region: r.region, asset: r.asset, type: r.type, e: r, eIY: (r.end - r.start + 1) * r.inst }));

    const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
    const vendorIY = sum(rows, r => r.vIY), overlapIY = sum(rows, r => r.overlap), incIY = vendorIY - overlapIY;
    const existingIY = sum(existing, r => (r.end - r.start + 1) * r.inst);
    const exId = r => (r.mic || r.exchange).toUpperCase();
    const vendorEx = new Set(vendor.map(exId)), existingEx = new Set(existing.map(exId));
    const newEx = [...vendorEx].filter(x => !existingEx.has(x));
    const group = f => {
      const m = new Map();
      for (const r of rows) { const g = f(r); const o = m.get(g) || { name: g, vIY: 0, overlap: 0, inc: 0, newIY: 0, histIY: 0 }; o.vIY += r.vIY; o.overlap += r.overlap; o.inc += r.inc; if (r.status === 'new') o.newIY += r.inc; else o.histIY += r.inc; m.set(g, o); }
      return [...m.values()];
    };
    const years = vendor.length ? [Math.min(...vendor.map(r => r.start)), Math.max(...vendor.map(r => r.end))] : [0, 0];
    return {
      rows, existingOnly,
      totals: {
        vendorIY, overlapIY, incIY, existingIY,
        coverage: vendorIY ? overlapIY / vendorIY : 0,
        newIY: sum(rows.filter(r => r.status === 'new'), r => r.inc),
        partialIY: sum(rows.filter(r => r.status === 'partial'), r => r.inc),
        replaceable: existingIY ? overlapIY / existingIY : 0, // share of what we hold today that the vendor could also supply
        vendorExchanges: vendorEx.size, newExchanges: newEx.length, newExchangeIds: newEx,
        assets: ASSETS.filter(a => vendor.some(r => r.asset === a)).concat([...new Set(vendor.map(r => r.asset))].filter(a => !ASSETS.includes(a))),
        years, historyYears: years[1] - years[0] + 1,
      },
      byAsset: group(r => r.asset), byRegion: group(r => r.region),
    };
  }

  /* Default "genuinely incremental" scope: slices the firm does not hold at all. */
  const defaultSelection = cmp => cmp.rows.filter(r => r.status === 'new').map(r => r.key);
  function selectionStats(cmp, keys) {
    const set = new Set(keys); let iy = 0, n = 0; const ex = new Set();
    for (const r of cmp.rows) if (set.has(r.key) && r.inc > 0) { iy += r.inc; n++; ex.add(r.mic || r.exchange); }
    const t = cmp.totals;
    return { iy, slices: n, exchanges: ex.size, shareOfIncremental: t.incIY ? iy / t.incIY : 0, shareOfVendor: t.vendorIY ? iy / t.vendorIY : 0 };
  }

  /* ---------- 02 Point-in-time validator ----------
     Every record is bitemporal: vf = date the value became valid in the world, kf = date it was known.
     A backtest running on date d may only see records with vf <= d and kf <= d. */
  const EVENTS = [
    {
      id: 'tkr', kind: 'symbology', title: 'Ticker change', entity: 'Abacus Corp', field: 'Ticker',
      summary: 'Ticker ABC becomes XYZ, effective 1 Jun 2023. The vendor records the change on 3 Jun 2023.',
      window: ['2022-11-01', '2023-09-30'], probe: '2023-01-16',
      steps: [['2023-01-16', 'Correct historical ticker is ABC'], ['2023-06-01', 'Ticker change becomes effective'], ['2023-06-03', 'Vendor records the change in its system']],
      truth: [{ v: 'ABC', vf: '2012-03-01', kf: '2012-03-01' }, { v: 'XYZ', vf: '2023-06-01', kf: '2023-06-01' }],
      pit: [{ v: 'ABC', vf: '2012-03-01', kf: '2012-03-01' }, { v: 'XYZ', vf: '2023-06-01', kf: '2023-06-03' }],
      flawed: [{ v: 'XYZ', vf: '2012-03-01', kf: '2012-03-01' }],
      flawText: 'The vendor shows XYZ for {date}, even though the ticker change happened in June 2023. The historical record has been back-filled with future information.',
    },
    {
      id: 'nwl', kind: 'universe', title: 'Delisting after acquisition', entity: 'Northwind Labs (NWL)', field: 'Listing status',
      summary: 'NWL is acquired and delisted on 15 Sep 2022. A survivor-only history drops it entirely.',
      window: ['2021-09-01', '2023-03-31'], probe: '2022-03-15',
      steps: [['2022-03-15', 'NWL trades normally and belongs in the universe'], ['2022-09-15', 'Acquisition closes; NWL delisted'], ['2022-09-16', 'Vendor records the delisting']],
      truth: [{ v: 'Listed', vf: '2012-05-10', kf: '2012-05-10' }, { v: 'Delisted (acquired)', vf: '2022-09-15', kf: '2022-09-15' }],
      pit: [{ v: 'Listed', vf: '2012-05-10', kf: '2012-05-10' }, { v: 'Delisted (acquired)', vf: '2022-09-15', kf: '2022-09-16' }],
      flawed: [],
      flawText: 'NWL is missing on {date}, although it was listed and tradable. Dropping dead companies inflates backtest returns (survivorship bias).',
    },
    {
      id: 'eps', kind: 'fundamental', title: 'Earnings restatement', entity: 'Corvid Systems (CVD)', field: 'FY2022 diluted EPS',
      summary: 'EPS reported at 1.42 on 10 Feb 2023, restated to 1.18 on 21 Aug 2023.',
      window: ['2023-01-01', '2023-12-31'], probe: '2023-04-14',
      steps: [['2023-02-10', 'FY2022 EPS first reported: 1.42'], ['2023-04-14', 'A model trading in April could only know 1.42'], ['2023-08-21', 'Company restates EPS to 1.18']],
      truth: [{ v: '1.42', vf: '2023-02-10', kf: '2023-02-10' }, { v: '1.18', vf: '2023-08-21', kf: '2023-08-21' }],
      pit: [{ v: '1.42', vf: '2023-02-10', kf: '2023-02-10' }, { v: '1.18', vf: '2023-08-21', kf: '2023-08-22' }],
      flawed: [{ v: '1.18', vf: '2023-02-10', kf: '2023-02-10' }],
      flawText: 'On {date} the vendor returns 1.18, a figure only published in August 2023. The original 1.42 was overwritten with no revision history (silent restatement).',
    },
    {
      id: 'idx', kind: 'reference', title: 'Index addition', entity: 'Meridian Freight (MRF)', field: 'Member of LC-500 index',
      summary: 'Addition announced 1 Dec 2023, effective 18 Dec 2023.',
      window: ['2023-06-01', '2024-03-31'], probe: '2023-09-15',
      steps: [['2023-09-15', 'MRF is not yet an index member'], ['2023-12-01', 'Index provider announces the addition'], ['2023-12-18', 'Addition becomes effective']],
      truth: [{ v: 'No', vf: '2014-01-02', kf: '2014-01-02' }, { v: 'Yes', vf: '2023-12-18', kf: '2023-12-01' }],
      pit: [{ v: 'No', vf: '2014-01-02', kf: '2014-01-02' }, { v: 'Yes', vf: '2023-12-18', kf: '2023-12-01' }],
      flawed: [{ v: 'Yes', vf: '2014-01-02', kf: '2014-01-02' }],
      flawText: 'The vendor lists MRF as a member on {date}. Today\'s constituents were applied to all of history, so the backtest trades on an addition nobody knew about.',
    },
    {
      id: 'qrs', kind: 'identifier', title: 'Ticker reused by a new company', entity: 'Ticker QRS', field: 'Company behind QRS',
      summary: 'Quarry Resources (QRS) delists 1 Dec 2020; the symbol is reassigned to Q-Robotics on 12 Jul 2021.',
      window: ['2020-01-01', '2022-03-31'], probe: '2020-06-15',
      steps: [['2020-06-15', 'QRS means Quarry Resources (P-1001)'], ['2020-12-01', 'Quarry delists; QRS unassigned'], ['2021-07-12', 'QRS reassigned to Q-Robotics (P-2044)']],
      truth: [{ v: 'Quarry Resources (P-1001)', vf: '2010-01-04', kf: '2010-01-04' }, { v: 'Unassigned', vf: '2020-12-01', kf: '2020-12-01' }, { v: 'Q-Robotics (P-2044)', vf: '2021-07-12', kf: '2021-06-28' }],
      pit: [{ v: 'Quarry Resources (P-1001)', vf: '2010-01-04', kf: '2010-01-04' }, { v: 'Unassigned', vf: '2020-12-01', kf: '2020-12-02' }, { v: 'Q-Robotics (P-2044)', vf: '2021-07-12', kf: '2021-07-12' }],
      flawed: [{ v: 'Q-Robotics (P-2044)', vf: '2010-01-04', kf: '2010-01-04' }],
      flawText: 'On {date} the vendor maps QRS to Q-Robotics, a company that did not list until July 2021. Quarry Resources\' history is attached to the wrong entity.',
    },
    {
      id: 'split', kind: 'price', title: '3-for-1 stock split', entity: 'Helios Energy (HEL)', field: 'Close on 31 Jan 2024',
      summary: 'Closed at 96.30 on 31 Jan 2024. A 3:1 split on 11 Mar 2024 restates that close to 32.10.',
      window: ['2024-01-01', '2024-06-30'], probe: '2024-02-15',
      steps: [['2024-01-31', 'HEL closes at 96.30'], ['2024-02-15', 'A model in February must see 96.30'], ['2024-03-11', 'Split effective; adjusted close 32.10']],
      truth: [{ v: '96.30', vf: '2024-01-31', kf: '2024-01-31' }, { v: '32.10 (3:1 adjusted)', vf: '2024-03-11', kf: '2024-03-11' }],
      pit: [{ v: '96.30', vf: '2024-01-31', kf: '2024-01-31' }, { v: '32.10 (3:1 adjusted)', vf: '2024-03-11', kf: '2024-03-11' }],
      flawed: [{ v: '32.10 (3:1 adjusted)', vf: '2024-01-31', kf: '2024-01-31' }],
      flawText: 'On {date} the vendor returns the split-adjusted 32.10, an adjustment that only existed after 11 Mar 2024.',
    },
  ];
  const DEFAULT_MODES = { tkr: 'flawed', nwl: 'pit', eps: 'flawed', idx: 'pit', qrs: 'flawed', split: 'pit' };

  const CATS = {
    match: { label: 'Match', fail: false },
    latency: { label: 'Within latency tolerance', fail: false },
    lookahead: { label: 'Look-ahead bias', fail: true },
    mapping: { label: 'Incorrect historical mapping', fail: true },
    restatement: { label: 'Silent restatement', fail: true },
    survivorship: { label: 'Survivorship gap', fail: true },
    breach: { label: 'Latency breach', fail: true },
    mismatch: { label: 'Value mismatch', fail: true },
  };

  function asOf(recs, d, k) {
    let best = null;
    for (const r of recs) if (r.vf <= d && r.kf <= k && (!best || r.vf > best.vf || (r.vf === best.vf && r.kf >= best.kf))) best = r;
    return best;
  }
  const avail = r => (r.vf > r.kf ? r.vf : r.kf);
  function firstAvail(recs, v) { let m = null; for (const r of recs) if (r.v === v && (m === null || avail(r) < m)) m = avail(r); return m; }

  /* Compare what the firm's gold-standard record says was knowable on date d with what the vendor returns. */
  function judge(ev, vrecs, d, tol) {
    const t = asOf(ev.truth, d, d), v = asOf(vrecs, d, d);
    const tv = t ? t.v : undefined, vv = v ? v.v : undefined;
    if (tv === undefined && vv === undefined) return null;
    const out = { date: d, expected: tv, got: vv };
    if (tv === vv) return Object.assign(out, { cat: 'match' });
    if (tv !== undefined) { // vendor has not caught up yet?
      const later = vrecs.filter(r => r.v === tv && r.vf <= d && r.kf > d).sort((a, b) => (a.kf < b.kf ? -1 : 1))[0];
      const priorWasTrue = vv === undefined || ev.truth.some(r => r.v === vv && avail(r) <= d);
      if (later && priorWasTrue) {
        const lag = daysBetween(avail(t), later.kf);
        return Object.assign(out, { cat: lag <= tol ? 'latency' : 'breach', lag });
      }
    }
    if (vv === undefined) return Object.assign(out, { cat: 'survivorship' });
    const fa = firstAvail(ev.truth, vv);
    if (fa !== null && fa > d) return Object.assign(out, { cat: ev.kind === 'fundamental' ? 'restatement' : ev.kind === 'identifier' ? 'mapping' : 'lookahead' });
    return Object.assign(out, { cat: ev.kind === 'identifier' || ev.kind === 'symbology' ? 'mapping' : 'mismatch' });
  }

  function testDates(ev, vrecs) {
    const s = new Set();
    for (let y = 2012; y <= 2020; y++) { s.add(y + '-06-30'); s.add(y + '-12-31'); }
    for (let y = 2021; y <= 2024; y++) for (let m = 1; m <= 12; m++) s.add(y + '-' + String(m).padStart(2, '0') + '-15');
    for (const r of ev.truth.concat(vrecs)) for (const x of [r.vf, r.kf]) { s.add(addDays(x, -1)); s.add(x); s.add(addDays(x, 1)); }
    for (const [x] of ev.steps) s.add(x);
    return [...s].sort();
  }

  const vendorRecords = (ev, mode, uploaded) => mode === 'uploaded' && uploaded && uploaded[ev.id] ? uploaded[ev.id] : mode === 'pit' ? ev.pit : ev.flawed;

  function runValidation(modes, opts) {
    opts = opts || {}; const tol = opts.tolerance ?? 2;
    const checks = [], perEvent = [];
    for (const ev of EVENTS) {
      const mode = (modes && modes[ev.id]) || DEFAULT_MODES[ev.id];
      const vrecs = vendorRecords(ev, mode, opts.uploaded);
      const evChecks = testDates(ev, vrecs).map(d => judge(ev, vrecs, d, tol)).filter(Boolean).map(c => Object.assign(c, { event: ev.id }));
      const fails = evChecks.filter(c => CATS[c.cat].fail);
      const cats = {}; for (const c of fails) cats[c.cat] = (cats[c.cat] || 0) + 1;
      const worst = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
      perEvent.push({ id: ev.id, mode, checks: evChecks.length, fails: fails.length, cat: worst ? worst[0] : null, latency: evChecks.filter(c => c.cat === 'latency').length });
      checks.push(...evChecks);
    }
    const counts = {}; for (const k in CATS) counts[k] = 0;
    for (const c of checks) counts[c.cat]++;
    const failed = checks.filter(c => CATS[c.cat].fail).length;
    return {
      checks, perEvent, counts, total: checks.length, failed,
      accuracy: checks.length ? 1 - failed / checks.length : 1,
      defects: perEvent.filter(e => e.fails > 0).length,
      lookaheadEvents: perEvent.filter(e => e.fails > 0 && ['lookahead', 'restatement', 'mapping'].includes(e.cat)).length,
    };
  }

  /* Segments of a bitemporal series as a backtest would see it day by day inside a window. */
  function timeline(ev, vrecs, tol) {
    const [a, b] = ev.window;
    const pts = new Set([a, addDays(b, 1)]);
    for (const r of ev.truth.concat(vrecs)) for (const x of [r.vf, r.kf]) if (x > a && x <= b) pts.add(x);
    const p = [...pts].sort(), segs = [];
    for (let i = 0; i < p.length - 1; i++) {
      const d = p[i], t = asOf(ev.truth, d, d), v = asOf(vrecs, d, d), j = judge(ev, vrecs, d, tol);
      segs.push({ from: d, to: p[i + 1], truth: t ? t.v : null, vendor: v ? v.v : null, cat: j ? j.cat : 'match' });
    }
    return segs;
  }

  function parsePitCSV(text) {
    const rows = parseCSV(text), out = {}, errors = [];
    const ids = new Set(EVENTS.map(e => e.id)), re = /^\d{4}-\d{2}-\d{2}$/;
    if (rows.length && !['event', 'value', 'valid_from', 'known_from'].every(k => k in rows[0])) return { records: {}, errors: ['Columns must be: event, value, valid_from, known_from'] };
    rows.forEach((r, i) => {
      if (!ids.has(r.event)) return errors.push('Row ' + (i + 2) + ': unknown event "' + r.event + '"');
      if (!re.test(r.valid_from) || !re.test(r.known_from)) return errors.push('Row ' + (i + 2) + ': dates must be YYYY-MM-DD');
      (out[r.event] = out[r.event] || []).push({ v: r.value, vf: r.valid_from, kf: r.known_from });
    });
    return { records: out, errors };
  }

  /* ---------- 02b Link accuracy & real gain ----------
     For each relationship type: how many vendor links are right (precision) and how many true links it finds (recall),
     judged on the Wilson 95% interval against targets agreed before testing. Inconclusive is never a pass. */
  function wilson(k, n, z) {
    z = z || 1.96; if (!(n > 0)) return [0, 1];
    const p = k / n, z2 = z * z, d = 1 + z2 / n, c = p + z2 / (2 * n), s = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n));
    return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)];
  }
  const LINK_DEFAULTS = [
    { id: 'opt', name: 'Option to underlying', pt: 98, rt: 95, weight: 30, checked: 800, correct: 797, gold: 815, have: 520, unchecked: 12 },
    { id: 'fut', name: 'Futures roll chain', pt: 97, rt: 95, weight: 20, checked: 500, correct: 496, gold: 510, have: 410, unchecked: 6 },
    { id: 'adr', name: 'ADR to home share', pt: 97, rt: 90, weight: 15, checked: 400, correct: 396, gold: 415, have: 150, unchecked: 9 },
    { id: 'etf', name: 'ETF to tracked index', pt: 95, rt: 90, weight: 10, checked: 200, correct: 197, gold: 205, have: 180, unchecked: 3 },
    { id: 'xven', name: 'Same instrument across venues', pt: 98, rt: 95, weight: 15, checked: 900, correct: 896, gold: 920, have: 850, unchecked: 4 },
    { id: 'ca', name: 'Links through corporate actions', pt: 95, rt: 90, weight: 10, checked: 120, correct: 115, gold: 130, have: 40, unchecked: 21 },
  ];
  function linkTest(rows) {
    const out = rows.map(r => {
      const n = +r.checked || 0, k = Math.min(+r.correct || 0, n), g = Math.max(+r.gold || 0, k);
      const P = wilson(k, n), R = wilson(k, g), pt = r.pt / 100, rt = r.rt / 100;
      const outcome = n === 0 || g === 0 ? 'inconclusive' : P[1] < pt || R[1] < rt ? 'fail' : P[0] >= pt && R[0] >= rt ? 'pass' : 'inconclusive';
      const gain = Math.max(0, k - Math.min(+r.have || 0, k));
      return Object.assign({}, r, { precision: n ? k / n : 0, recall: g ? k / g : 0, P, R, outcome, gain, gainShare: k ? gain / k : 0, counts: outcome === 'pass' && gain > 0 });
    });
    const tw = out.reduce((s, r) => s + (+r.weight || 0), 0) || 1;
    return {
      rows: out, passWeight: out.filter(r => r.counts).reduce((s, r) => s + (+r.weight || 0), 0) / tw,
      pass: out.filter(r => r.outcome === 'pass').length, inconclusive: out.filter(r => r.outcome === 'inconclusive').length, fail: out.filter(r => r.outcome === 'fail').length,
      newLinks: out.filter(r => r.counts).reduce((s, r) => s + r.gain, 0), unpaid: out.reduce((s, r) => s + (+r.unchecked || 0), 0),
    };
  }

  /* ---------- 03 Money test: equivalent annual cost (US$) ----------
     Year 0 is upfront, years 1..horizon recurring. EAC = PV ÷ annuity factor (3.99271 at 8% over 5 years).
     Viable options are sorted by EAC; the cheapest is the benchmark; a pricier option is chosen only if
     value(option) − value(current) ≥ hurdle × (EAC(option) − EAC(current)). Alpha is shown, never counted. */
  const ECON_DEFAULTS = { H: 2000000, U: 400000, pm: 1, E: 100000, credit: 100, eng: 200000, em: 1, xm: 1, a: 0.5, ext: 100000, r: 8, horizon: 5, hurdle: 2, engineers: 1 };
  const ECON_PRESETS = { base: { label: 'Document base case', set: {} }, venue: { label: 'Extend venue costs $350k', set: { ext: 350000 } } };
  const annuity = (r, n) => (r ? (1 - Math.pow(1 + r, -n)) / r : n);
  const STRATS = [
    { id: 'extend', name: 'Extend existing', answer: 'Continue with existing', vendor: false },
    { id: 'build', name: 'Build', answer: 'Build', vendor: false },
    { id: 'hybrid', name: 'Hybrid', answer: 'Build and buy', vendor: true },
    { id: 'sel', name: 'Selective buy', answer: 'Buy', vendor: true },
    { id: 'all', name: 'Buy all', answer: 'Buy', vendor: true },
  ];
  // [integration eng-years, maintenance eng-years, exchange licences, cloud, legal upfront, legal annual]
  const LINES = {
    all: a => [1.5, 1.0, 400000, 150000, 75000, 25000],
    sel: a => [1.0, 0.5, 100000, 50000, 60000, 20000],
    hybrid: a => [0.75 + a, 0.5 + 0.75 * a, 100000, 50000, 60000, 20000],
    build: a => [2.0 + a, 1.5, 50000, 40000, 15000, 5000],
    extend: a => [0.75, 0.75, 50000, 30000, 30000, 10000],
  };
  const SHARE = { all: () => 1, sel: () => 0.4, hybrid: a => 0.3 * (1 - a) + 0.1, build: () => 0, extend: () => 0 };
  function costLines(id, p) {
    const a = p.a, cr = p.credit / 100, ey = x => x * p.em * p.eng, T = LINES[id](a), s = SHARE[id](a);
    const L = [['Internal identifier layer', ey(1), ey(0.5), false]]; // [label, upfront, annual, vendor]
    if (s) {
      L.push(['One-time history purchase, less evaluation credit', s * p.H * p.pm - cr * p.E, 0, true]);
      L.push(['Evaluation fee', p.E, 0, true]);
      L.push(['Annual updates and corrections', 0, s * p.U * p.pm, true]);
    }
    L.push(['Exchange licences', 0, T[2] * p.xm, false]);
    L.push([id === 'build' ? 'Build' : 'Integration', ey(T[0]), 0, false]);
    L.push(['Maintenance', 0, ey(T[1]), false]);
    if (id === 'extend') L.push(['Incumbent venue add-ons', 0, p.ext, false]);
    L.push(['Cloud and storage', 0, T[3], false]);
    L.push(['Legal, Compliance and admin', T[4], T[5], false]);
    return { s, lines: L };
  }

  /* ctx: { value (countable value of committed sponsors), sponsors (count), clean (point-in-time test passed),
            linksOk (a link type passes with real gain), veto (name of a failed Legal/Compliance/InfoSec gate, or ''), walk (walk-away met) } */
  function evaluateStrategies(p, ctx) {
    const n = Math.max(1, p.horizon), AF = annuity(p.r / 100, n), V = ctx.value || 0, h = p.hurdle;
    const why = id => {
      if (id === 'extend') return '';
      if (ctx.veto) return ctx.veto + ' veto: stop and stay with Extend';
      if (!(ctx.sponsors > 0)) return 'No sponsor has committed';
      if (id === 'build') return p.engineers ? '' : 'No engineers available';
      if (!ctx.clean) return 'Vendor history fails the point-in-time test';
      if (!ctx.linksOk) return 'No link type passes with real gain';
      if (ctx.walk) return 'A walk-away condition is met';
      if (ctx.sponsors < 2 && id !== 'hybrid') return 'Needs two committed sponsors';
      return '';
    };
    const opts = STRATS.map(st => {
      const { s, lines } = costLines(st.id, p), sum = (i, v) => lines.filter(l => v === undefined || l[3] === v).reduce((t, l) => t + l[i], 0);
      const up = sum(1), an = sum(2), w = why(st.id);
      return Object.assign({}, st, {
        name: st.id === 'hybrid' && ctx.sponsors === 1 ? 'Hybrid (narrow, self-funded)' : st.name,
        share: s, lines, upfront: up, annual: an, eac: up / AF + an, pv: up + an * AF, tco: up + an * n,
        vendorEAC: sum(1, true) / AF + sum(2, true), value: st.id === 'extend' ? 0 : st.id === 'build' ? V * p.a : V, eligible: !w, why: w,
      });
    });
    const by = id => opts.find(o => o.id === id);
    const el = opts.filter(o => o.eligible).sort((a, b) => a.eac - b.eac || b.value - a.value);
    let cur = el[0]; const steps = [];
    for (const o of el.slice(1)) {
      const dc = o.eac - cur.eac, dv = o.value - cur.value, need = h * dc, pass = dv > 0 && dv >= need;
      steps.push({ from: cur, to: o, dc, dv, need, pass });
      if (pass) cur = o;
    }
    const gap = (x, y) => ({ dc: by(x).eac - by(y).eac, need: h * (by(x).eac - by(y).eac) });
    // Counter-offer: shown when the cheapest eligible vendor option fails only on price
    let ceiling = null;
    if (!cur.vendor) {
      const o = opts.filter(x => x.vendor && x.eligible).sort((a, b) => a.eac - b.eac)[0];
      if (o) {
        const allowed = (o.value - cur.value) / h, maxV = allowed - (o.eac - o.vendorEAC - cur.eac), k = 1 / AF + p.U / p.H;
        ceiling = { option: o, bench: cur, allowed, maxVendorEAC: maxV, oneTime: Math.max(0, maxV) / k, annual: Math.max(0, maxV) / k * p.U / p.H, possible: maxV > 0 };
      }
    }
    return { opts, steps, choice: cur, extend: by('extend'), AF, V, ceiling, gaps: { he: gap('hybrid', 'extend'), hb: gap('hybrid', 'build'), be: gap('build', 'extend') }, tcoRatio: by('all').tco / by('hybrid').tco };
  }

  /* For each input, the nearest value at which the recommendation changes. */
  function flips(p, ctx) {
    const keys = [['ext', 'Extra incumbent venue costs under Extend', '$'], ['a', 'Archive completeness', 'share'], ['H', 'Vendor full-history price', '$'], ['U', 'Vendor annual updates', '$'], ['pm', 'Vendor price multiplier', '×'], ['em', 'Engineering multiplier', '×'], ['xm', 'Exchange-fee multiplier', '×'], ['hurdle', 'Hurdle multiple', '×']];
    const base = evaluateStrategies(p, ctx).choice.id;
    return keys.map(([k, label, unit]) => {
      const v0 = p[k]; let hit = null;
      for (let i = 1; i <= 300 && !hit; i++) for (const s of [1, -1]) {
        const v = v0 * (1 + s * i / 100);
        if (v < 0 || (unit === 'share' && v > 1)) continue;
        const w = evaluateStrategies(Object.assign({}, p, { [k]: v }), ctx).choice;
        if (w.id !== base) { hit = { value: v, to: w }; break; }
      }
      return { key: k, label, unit, now: v0, hit };
    });
  }

  /* Expected values from the case document (section C5 of the change brief). */
  function selfTest() {
    const ctx = { value: 614000, sponsors: 2, clean: true, linksOk: true, veto: '', walk: false };
    const e = evaluateStrategies(ECON_DEFAULTS, ctx), E = id => e.opts.find(o => o.id === id).eac;
    const one = evaluateStrategies(ECON_DEFAULTS, Object.assign({}, ctx, { value: 366000, sponsors: 1 }));
    const v350 = evaluateStrategies(Object.assign({}, ECON_DEFAULTS, { ext: 350000 }), ctx);
    const t = [
      ['Annuity factor', e.AF, 3.99271, 0.00001], ['EAC Buy all', E('all'), 1919925], ['EAC Selective', E('sel'), 845575], ['EAC Build', E('build'), 674076], ['EAC Hybrid', E('hybrid'), 797961], ['EAC Extend', E('extend'), 535173],
      ['Hybrid − Extend', e.gaps.he.dc, 262788], ['Hurdle Hybrid − Extend', e.gaps.he.need, 525575], ['Hybrid − Build', e.gaps.hb.dc, 123885], ['Hurdle Hybrid − Build', e.gaps.hb.need, 247769],
      ['Build − Extend', e.gaps.be.dc, 138903], ['Hurdle Build − Extend', e.gaps.be.need, 277806], ['5-year TCO Buy all ÷ Hybrid', Math.round(e.tcoRatio * 100) / 100, 2.40, 0.001],
      ['Hybrid − Extend at $350k', v350.gaps.he.dc, 12788], ['One sponsor: max vendor EAC', one.ceiling && one.ceiling.maxVendorEAC, 145441], ['One sponsor: one-time ceiling', one.ceiling && one.ceiling.oneTime, 322874], ['One sponsor: annual ceiling', one.ceiling && one.ceiling.annual, 64575],
    ];
    return t.map(([name, got, want, tol]) => ({ name, got, want, ok: Math.abs(got - want) <= (tol ?? 1) }));
  }

  /* ---------- 04 Governance, decision points, live data and vendor terms ---------- */
  const GATES = [
    { id: 'sponsor', name: 'Business sponsorship', owner: 'Sponsoring business units', mandatory: true, auto: true, detail: 'Two committed sponsors for a shared purchase; one sponsor may fund a narrow purchase alone' },
    { id: 'technical', name: 'Data quality sign-off', owner: 'Security Master and Data Engineering', mandatory: true, auto: true, detail: 'No look-ahead bias in the vendor history, and at least one link type passes its agreed accuracy targets with real gain' },
    { id: 'financial', name: 'Money test', owner: 'Finance', mandatory: true, auto: true, detail: 'The purchase earns at least the hurdle multiple of its extra cost in countable value' },
    { id: 'legal', name: 'Legal', owner: 'Legal (veto)', mandatory: true, auto: false, detail: 'Data rights, SLAs, AI and machine-learning use, ownership of models, what we may keep after the contract ends' },
    { id: 'compliance', name: 'Compliance', owner: 'Compliance (veto)', mandatory: true, auto: false, detail: 'Provenance confirmed venue by venue; no fields carrying MNPI (material non-public information)' },
    { id: 'infosec', name: 'Information security', owner: 'Information security (veto)', mandatory: true, auto: false, detail: 'Vendor security review and encrypted delivery' },
    { id: 'marketdata', name: 'Exchange licences', owner: 'Market-data administration', mandatory: true, auto: true, detail: 'Licence status checked venue by venue on the coverage map; pending while any exchange is at "Check"' },
  ];
  const VETOES = ['legal', 'compliance', 'infosec'];
  const GATE_DEFAULTS = { legal: 'pending', compliance: 'pending', infosec: 'approved' };
  const COMP_CHECKS = [
    { id: 'ids', text: 'Participant and member IDs removed' },
    { id: 'quotes', text: 'Contributor-confidential quotes excluded' },
    { id: 'time', text: 'Timestamps reflect when the data was actually available' },
    { id: 'source', text: 'Source confirmed venue by venue' },
  ];
  const SPONSOR_DEFAULTS = [
    { id: 's1', unit: 'Quant equity', use: 'Cross-asset signal research', test: 'Options and ETFs linked to underlyings without manual mapping', status: 'signed', joined: 'start', hours: 120, rate: 150, errors: 6, errCost: 15000, blocked: 60000, alpha: 0 },
    { id: 's2', unit: 'Systematic futures', use: 'Futures rolls and cross-venue price discovery', test: 'Roll chains and venue links agree with exchange notices', status: 'signed', joined: 'start', hours: 60, rate: 150, errors: 4, errCost: 15000, blocked: 80000, alpha: 0 },
  ];
  const sponsorValue = s => (+s.hours || 0) * (+s.rate || 0) * 12 + (+s.errors || 0) * (+s.errCost || 0) + (+s.blocked || 0);
  const LIVE_DEFAULTS = [
    { id: 'lat', name: 'Latency', target: 'No more than 5 ms added vs the direct feed at the 99th percentile', status: 'pending' },
    { id: 'up', name: 'Uptime and recovery', target: 'At least 99.9% uptime; recovery within 15 minutes', status: 'pending' },
    { id: 'ticks', name: 'Missing or incorrect ticks', target: 'At most 0.01% vs the direct feed', status: 'pending' },
    { id: 'sym', name: 'Symbol mapping', target: 'Every priority symbol mapped the same day', status: 'pending' },
    { id: 'peak', name: 'Peak-day behaviour', target: 'No gaps on the five busiest days of the trial', status: 'pending' },
    { id: 'fail', name: 'Failover', target: 'Automatic, within 60 seconds', status: 'pending' },
    { id: 'lic', name: 'Licensing', target: 'Every venue licence in place before live use', status: 'pending' },
    { id: 'cost', name: 'Full cost, including the trial\'s own exchange fees', target: 'Within the approved trial budget', status: 'pending' },
  ];
  const TERMS = [
    { id: 'eval', ask: 'Evaluation', ideal: 'Historical only; capped fee fully credited to a purchase; 10 weeks from delivery', fallback: 'Half the fee credited; 8 weeks plus a free extension', must: 'Fee capped; no automatic renewal' },
    { id: 'pay', ask: 'Payment', ideal: 'Half at signing, half after the midpoint', fallback: 'Prepaid, with the right to exit and a refund if coverage, fields or history differ from the written answers', must: 'A remedy if the data is not as described' },
    { id: 'price', ask: 'Pricing', ideal: 'One-time purchase of history plus a yearly update fee, only for what passed', fallback: 'Subscription that lets us keep the history delivered', must: 'Nothing paid for data we already hold' },
    { id: 'rights', ask: 'Rights', ideal: 'Research, backtesting and AI use across affiliates; our models stay ours', fallback: 'Named entities; AI for internal research', must: 'Past research reproducible after the contract ends' },
    { id: 'lic', ask: 'Licensing and quality', ideal: 'Every exchange fee disclosed; logged corrections, service credits', fallback: 'Disclosure before purchase; change log', must: 'No hidden fees; no silent historical restatements' },
  ];
  const TERM_DEFAULTS = { eval: 'ideal', pay: 'open', price: 'open', rights: 'open', lic: 'open' };
  const WALK = [
    { id: 'supply', text: 'The vendor cannot show, venue by venue, that it may supply the data' },
    { id: 'mnpi', text: 'Fields that may carry MNPI (material non-public information) cannot be removed' },
    { id: 'fees', text: 'Exchange fees are hidden or make the deal uneconomic' },
    { id: 'hindsight', text: 'The history contains look-ahead bias or can be restated silently', auto: true },
    { id: 'exit', text: 'Past research could not be reproduced after the contract ends, or only works with the vendor\'s own identifiers' },
    { id: 'fee', text: 'The evaluation fee is uncapped or renews automatically', auto: true },
  ];

  function walkAway(manual, terms, clean) {
    const hit = {};
    for (const w of WALK) hit[w.id] = !!(manual && manual[w.id]);
    hit.hindsight = !clean || terms.lic === 'refused';
    hit.fee = terms.eval === 'refused';
    if (terms.rights === 'refused') hit.exit = true;
    const refused = TERMS.filter(t => terms[t.id] === 'refused');
    const list = WALK.filter(w => hit[w.id]).map(w => w.text).concat(refused.filter(t => !['eval', 'lic', 'rights'].includes(t.id)).map(t => 'Non-negotiable refused: ' + t.must.toLowerCase()));
    return { hit, refused, list, any: list.length > 0 };
  }

  /* Exchange licence status per vendor exchange: direct agreement needed, check, or covered. */
  const LIC_DIRECT = ['XCME', 'XNSE'];
  function licStatuses(cov, overrides) {
    const map = {}, ids = [...new Set(cov.rows.map(r => (r.mic || r.exchange).toUpperCase()))], fresh = new Set(cov.totals.newExchangeIds);
    for (const id of ids) map[id] = (overrides && overrides[id]) || (LIC_DIRECT.includes(id) ? 'direct' : fresh.has(id) ? 'check' : 'covered');
    const n = s => Object.values(map).filter(v => v === s).length;
    return { map, check: n('check'), direct: n('direct'), covered: n('covered') };
  }

  function autoGates(x) { // x: { sponsors, choice, pit, links, lic }
    const live = x.sponsors.filter(s => s.status !== 'declined'), signed = x.sponsors.filter(s => s.status === 'signed');
    const narrow = x.choice && x.choice.vendor && live.length === 1;
    return {
      sponsor: signed.length >= 2 || (signed.length === 1 && narrow) ? 'approved' : live.length ? 'pending' : 'failed',
      technical: x.pit.failed === 0 && x.links.passWeight > 0 ? 'approved' : 'failed',
      financial: !x.choice || (!x.choice.vendor && x.choice.id !== 'build') ? 'not needed' : 'approved',
      marketdata: x.lic.check > 0 ? 'pending' : 'approved',
      _s: { live: live.length, signed: signed.length, narrow },
    };
  }

  function evaluateGovernance(statuses, purchase) {
    const gates = GATES.map(g => Object.assign({}, g, { status: statuses[g.id] || 'not started' }));
    const m = gates.filter(g => g.mandatory && g.status !== 'not needed');
    const failed = m.filter(g => g.status === 'failed'), pending = m.filter(g => g.status !== 'approved' && g.status !== 'failed');
    const verdict = !purchase ? 'extend' : failed.length ? 'blocked' : pending.length ? 'waiting' : 'ready';
    return { gates, failed, pending, approved: m.filter(g => g.status === 'approved').length, mandatory: m.length, verdict, vetoFailed: VETOES.some(v => statuses[v] === 'failed') };
  }

  /* Decision points 0 to 3. */
  function stages(x) { // x: { disc, sponsors, statuses, terms, pit, links, econ, walk }
    const live = x.sponsors.filter(s => s.status !== 'declined');
    const tests = live.length > 0 && live.every(s => (s.test || '').trim());
    const d0items = [['Coverage map against what we hold', x.disc.coverage], ['Archives checked for what we can rebuild', x.disc.archive], ['Written vendor answers on sources and exchange fees', x.disc.answers], ['Each sponsor has written down its test', tests]];
    const s0 = !live.length ? { state: 'bad', out: 'Stop: no sponsor commits, stay with Extend' } : !d0items.every(i => i[1]) ? { state: 'wait', out: 'In progress' } : live.length === 1 ? { state: 'ok', out: 'Narrow, self-funded case' } : { state: 'ok', out: 'Proceed to a capped evaluation' };
    const vet = VETOES.every(v => x.statuses[v] === 'approved'), capped = x.terms.eval !== 'open' && x.terms.eval !== 'refused';
    const s1 = s0.state !== 'ok' ? { state: 'na', out: 'After discovery' } : x.terms.eval === 'refused' ? { state: 'bad', out: 'Walk away: fee uncapped or renews' } : VETOES.some(v => x.statuses[v] === 'failed') ? { state: 'bad', out: 'Veto: stay with Extend' } : vet && capped ? { state: 'ok', out: 'Capped evaluation signed' } : { state: 'wait', out: 'Needs ' + [vet ? '' : 'Legal, Compliance and InfoSec', capped ? '' : 'a capped fee'].filter(Boolean).join(' and ') };
    const s2 = s1.state !== 'ok' ? { state: 'na', out: 'After the evaluation starts' } : x.pit.failed > 0 || x.links.passWeight === 0 ? { state: 'bad', out: 'Exit: ' + (x.pit.failed ? 'look-ahead bias found' : 'no link type passes') } : x.links.pass < x.links.rows.length ? { state: 'wait', out: 'Narrow to the ' + x.links.pass + ' link types that pass' } : { state: 'ok', out: 'Continue' };
    const ch = x.econ.choice;
    const s3 = s2.state === 'na' || s2.state === 'bad' ? { state: 'na', out: s2.state === 'bad' ? 'Stay with Extend and record why' : 'After the midpoint' } : x.walk.any ? { state: 'bad', out: 'Walk away' } : { state: ch.vendor || ch.id === 'build' ? 'ok' : 'wait', out: ch.vendor || ch.id === 'build' ? ch.name + ' clears the money test' : 'No purchase clears: stay with Extend' };
    return [
      { n: 0, name: 'Discovery', when: 'About 3 weeks, before paying', items: d0items, ...s0 },
      { n: 1, name: 'Sign capped evaluation', when: 'Once Legal, Compliance and InfoSec agree', ...s1 },
      { n: 2, name: 'Week-5 midpoint', when: 'Continue, narrow or exit on look-ahead bias and accuracy', ...s2 },
      { n: 3, name: 'Purchase decision', when: 'On countable value and full cost', ...s3 },
    ];
  }

  /* ---------- Scenarios and the full pipeline ---------- */
  const clone = x => JSON.parse(JSON.stringify(x));
  const ALL_PIT = () => Object.fromEntries(EVENTS.map(e => [e.id, 'pit']));
  function freshState(samples) {
    return {
      exText: samples.existing, veText: samples.vendor, exName: 'existing_coverage.csv (sample)', veName: 'vendor_coverage.csv (sample)',
      sel: null, covFilter: 'all', lic: {}, licOpen: null, modes: ALL_PIT(), uploaded: null, upName: '', tol: 2,
      links: clone(LINK_DEFAULTS), econ: Object.assign({}, ECON_DEFAULTS), econPreset: 'base', scenario: 'base',
      gates: Object.assign({}, GATE_DEFAULTS), comp: {}, sponsors: clone(SPONSOR_DEFAULTS), terms: Object.assign({}, TERM_DEFAULTS),
      walk: {}, disc: { archive: true, answers: true }, live: { rt: 'not started', targets: clone(LIVE_DEFAULTS) },
      ev: 'tkr', asof: {}, logEv: 'all', lastRun: null,
    };
  }
  const SCENARIOS = [
    { id: 'base', label: 'Base case', expect: 'Hybrid', note: 'Honest history, 2 sponsors, no vetoes', apply: () => {} },
    { id: 'backfilled', label: 'Back-filled history', expect: 'Build', note: 'Vendor history has look-ahead bias', apply: s => { s.modes = Object.assign({}, DEFAULT_MODES); } },
    { id: 'archive90', label: 'Archives 90% complete', expect: 'Build', note: 'We can rebuild most of the history', apply: s => { s.econ.a = 0.9; } },
    { id: 'noeng', label: 'No engineers for Build', expect: 'Hybrid', note: 'Build is not viable', apply: s => { s.econ.engineers = 0; } },
    { id: 'sfout', label: 'Systematic futures withdraws', expect: 'Counter-offer / Extend', note: 'One sponsor left', apply: s => { s.sponsors.find(x => x.id === 's2').status = 'declined'; } },
    { id: 'compliance', label: 'Compliance rejects', expect: 'Walk away → Extend', note: 'Compliance veto', apply: s => { s.gates.compliance = 'failed'; } },
  ];
  const KEEP = ['exText', 'veText', 'exName', 'veName', 'sel', 'covFilter', 'lic', 'licOpen', 'uploaded', 'upName', 'ev', 'asof', 'logEv', 'lastRun'];
  function applyScenario(samples, prev, id) {
    const s = freshState(samples);
    if (prev) for (const k of KEEP) if (k in prev) s[k] = clone(prev[k]);
    SCENARIOS.find(x => x.id === id).apply(s);
    s.scenario = id;
    return s;
  }

  function outcomeLabel(econ, ctx, walk) {
    const ch = econ.choice;
    if (ch.id !== 'extend') return ch.name;
    if (ctx.veto || walk.any) return 'Walk away → Extend';
    if (econ.ceiling) return 'Counter-offer / Extend';
    return 'Extend existing';
  }

  function evaluateAll(S) {
    const ex = loadCoverage(S.exText), ve = loadCoverage(S.veText);
    const cov = compareCoverage(ex.rows, ve.rows);
    const keys = S.sel || defaultSelection(cov);
    const sel = selectionStats(cov, keys);
    const lic = licStatuses(cov, S.lic);
    const pit = runValidation(S.modes, { tolerance: S.tol, uploaded: S.uploaded });
    const links = linkTest(S.links);
    const clean = pit.failed === 0;
    const walk = walkAway(S.walk, S.terms, clean);
    const committed = S.sponsors.filter(s => s.status !== 'declined');
    const vg = GATES.find(g => VETOES.includes(g.id) && S.gates[g.id] === 'failed');
    const ctx = { value: committed.reduce((t, s) => t + sponsorValue(s), 0), sponsors: committed.length, clean, linksOk: links.passWeight > 0, veto: vg ? vg.name : '', walk: walk.any };
    const econ = evaluateStrategies(S.econ, ctx);
    const auto = autoGates({ sponsors: S.sponsors, choice: econ.choice, pit, links, lic });
    const statuses = Object.assign({}, S.gates, { sponsor: auto.sponsor, technical: auto.technical, financial: auto.financial, marketdata: auto.marketdata });
    const gov = evaluateGovernance(statuses, econ.choice.vendor);
    const stg = stages({ disc: Object.assign({ coverage: cov.rows.length > 0 }, S.disc), sponsors: S.sponsors, statuses, terms: S.terms, pit, links, econ, walk });
    const outcome = outcomeLabel(econ, ctx, walk);
    const histPass = clean && links.passWeight > 0;
    const X = { ex, ve, cov, keys: new Set(keys), sel, lic, pit, links, walk, ctx, econ, auto, statuses, gov, stg, outcome, histPass, committed };
    X.dec = decide(X, S);
    return X;
  }

  /* ---------- Decision synthesis ---------- */
  const approx = x => (x < 0 ? '−' : '') + '≈ $' + Math.round(Math.abs(x) / 1000).toLocaleString('en-US') + 'k';
  function decide(X, S) {
    const e = X.econ, ch = e.choice, p = S.econ, step = e.steps.filter(s => s.pass).pop();
    const reasons = [];
    reasons.push(Math.round(X.cov.totals.coverage * 100) + '% of the vendor\'s venue and history coverage is already in-house, and incumbents sell multi-venue history too. What could be new is dated links between related instruments.');
    reasons.push(X.pit.failed ? 'The vendor history fails the point-in-time test: look-ahead bias in ' + X.pit.defects + ' of ' + EVENTS.length + ' known events, so every vendor option is excluded.' : 'The vendor history passes the point-in-time test on all ' + EVENTS.length + ' known events.');
    reasons.push(X.links.pass + ' of ' + X.links.rows.length + ' link types pass their accuracy targets' + (X.links.inconclusive ? ', ' + X.links.inconclusive + ' inconclusive' : '') + (X.links.fail ? ', ' + X.links.fail + ' fail' : '') + '. Only passing types with real gain are paid for.');
    if (X.ctx.veto) reasons.push(X.ctx.veto + ' has vetoed the evaluation: walk away and stay with Extend.');
    if (step) reasons.push(ch.name + ' costs ' + approx(step.dc) + ' a year more than ' + step.from.name.toLowerCase() + ' (equivalent annual cost), so it needs ' + approx(step.need) + ' of countable value; it delivers ' + approx(step.dv) + '.');
    else if (e.ceiling) reasons.push(e.ceiling.option.name + ' fails only on price: ' + (e.ceiling.possible ? 'counter-offer once at up to ' + approx(e.ceiling.oneTime) + ' one-time plus ' + approx(e.ceiling.annual) + ' a year; if refused, stay with Extend.' : 'no vendor price passes, so stay with Extend.'));
    else if (!X.ctx.veto) reasons.push('No pricier option is viable and earns ' + p.hurdle + '× its extra cost, so Extend stays the default.');
    reasons.push('Countable value from ' + X.committed.length + ' committed sponsor' + (X.committed.length === 1 ? '' : 's') + ': ' + approx(e.V) + ' a year. Alpha is shown but never counted.');
    const blockers = X.gov.verdict === 'extend' ? [] : X.gov.failed.map(g => g.name + ' failed').concat(X.gov.pending.map(g => g.name + ' ' + g.status));
    return { choice: ch, headline: X.outcome, answer: ch.answer, reasons, blockers, verdict: X.gov.verdict };
  }

  /* ---------- Sources cited in the case submission (the only sources the app cites) ---------- */
  const SOURCES = [
    ['LSEG Tick History', 'https://www.lseg.com/en/data-analytics/market-data/data-feeds/tick-history'],
    ['BMLL Data and Analytics', 'https://www.bmlltech.com/bmll-data-and-analytics'],
    ['Databento historical data', 'https://databento.com/historical'],
    ['OpenFIGI allocation rules', 'https://www.openfigi.com/about/allocation-rules'],
    ['FCA MS23/1 Wholesale data market study', 'https://www.fca.org.uk/publications/market-studies/ms23-1-wholesale-data-market-study'],
    ['CME ILA Subscriber Addendum (June 2026), cl. 4.2', 'https://www.cmegroup.com/market-data/files/ILA-Subscriber-Addendum-june-2026.pdf'],
    ['SEC Risk Alert, 26 April 2022', 'https://www.sec.gov/files/code-ethics-risk-alert.pdf'],
    ['D. E. Shaw: What We Do', 'https://www.deshaw.com/what-we-do'],
    ['FISD Alternative Data Council DDQs', 'https://fisd.net/alternative-data-council/'],
    ['A-Team Insight (2026): Why good data still doesn\'t get licensed', 'https://a-teaminsight.com/blog/why-good-data-still-doesnt-get-licensed-what-breaks-trials-and-what-fixes-them/'],
    ['Neudata: The truth about trials', 'https://www.neudata.co/sentry-intelligence/the-truth-about-trials'],
    ['NSE Non-Display Policy', 'https://nsearchives.nseindia.com/web/sites/default/files/inline-files/Non_Display_Policy.pdf'],
    ['SEC press release 2021-176', 'https://www.sec.gov/newsroom/press-releases/2021-176'],
    ['Lowenstein Sandler: Key considerations for alternative data and AI vendors to investment firms', 'https://www.lowenstein.com/news-insights/publications/articles/key-considerations-for-alternative-data-and-ai-vendors-to-investment-firms-demonstrating-compliance-in-the-face-of-an-evolving-regulatory-environment'],
  ].map(([title, url], i) => ({ n: i + 1, title, url }));

  const API = {
    MON, addDays, daysBetween, fmtDate, fmtMoney, approx, parseCSV, clone,
    ASSETS, loadCoverage, compareCoverage, defaultSelection, selectionStats, licStatuses, LIC_DIRECT,
    EVENTS, DEFAULT_MODES, CATS, asOf, judge, runValidation, timeline, vendorRecords, parsePitCSV,
    wilson, LINK_DEFAULTS, linkTest,
    ECON_DEFAULTS, ECON_PRESETS, STRATS, annuity, costLines, evaluateStrategies, flips, selfTest,
    GATES, VETOES, GATE_DEFAULTS, COMP_CHECKS, SPONSOR_DEFAULTS, sponsorValue, LIVE_DEFAULTS, TERMS, TERM_DEFAULTS, WALK, walkAway, autoGates, evaluateGovernance, stages,
    SOURCES, freshState, SCENARIOS, applyScenario, evaluateAll, decide,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DIQ = API;
})(typeof self !== 'undefined' ? self : this);
