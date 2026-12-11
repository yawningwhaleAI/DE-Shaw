/* DataIQ decision engine. Pure functions, no DOM. Works in the browser (window.DIQ) and in Node (require). */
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

  /* ---------- 03 Economics & decision simulator ($ thousands) ---------- */
  const ECON_DEFAULTS = {
    horizon: 5, rate: 8, research: 2400, prob: 60,
    feeAll: 1200, selFloor: 25, selMarkup: 2.5, exch: 350, integ: 400, ops: 150, ttv: 3,
    build: 2600, buildRun: 750, buildMonths: 18, direct: 450, backfill: 900,
    existing: 800, parallel: 6, extFee: 350, extShare: 30, extMonths: 9, remed: 75, evalFee: 100,
  };
  const PRESETS = {
    base: {},
    bear: { research: 1500, prob: 45, feeAll: 1380, exch: 400 },
    bull: { research: 4000, prob: 70 },
  };
  const STRATS = [
    { id: 'all', name: 'Buy all', answer: 'Buy' },
    { id: 'sel', name: 'Selective buy', answer: 'Buy' },
    { id: 'build', name: 'Build', answer: 'Build' },
    { id: 'hybrid', name: 'Hybrid', answer: 'Buy history, build forward' },
    { id: 'extend', name: 'Extend existing', answer: 'Continue with existing' },
  ];

  /* ctx: sel (share of incremental value in scope), selVendor (scope as share of the vendor universe),
     replaceable (share of today's holdings the vendor also supplies), flaws (PIT events with defects) */
  function strategyDefs(p, ctx) {
    const sel = ctx.sel, fl = ctx.flaws || 0;
    const selFee = p.feeAll * Math.max(p.selFloor / 100, Math.min(1, ctx.selVendor * p.selMarkup));
    const step = s => m => (m > s ? 1 : 0);
    return {
      all: { oneTime: p.integ + p.remed * fl, run: p.feeAll + p.exch + p.ops, share: 1, ramp: step(p.ttv), save: m => (m > p.ttv + p.parallel ? p.existing * ctx.replaceable : 0), note: 'Full licence; can retire the overlapping legacy feed after a parallel run' },
      sel: { oneTime: p.integ * 0.6 + p.remed * fl, run: selFee + p.exch * sel + p.ops * 0.6, share: sel, ramp: step(p.ttv), save: () => 0, note: 'Licence only the incremental slices; priced at a carve-out premium', selFee },
      build: { oneTime: p.build + p.backfill + p.remed * fl, run: p.buildRun + p.direct, share: 1, ramp: step(p.buildMonths), save: () => 0, note: 'Direct venue feeds and in-house capture; history must still be bought' },
      hybrid: { oneTime: p.backfill + p.build * 0.5 + p.remed * fl, run: p.buildRun * 0.5 + p.direct * sel, share: sel, ramp: m => (m > Math.round(p.buildMonths * 0.6) ? 1 : m > p.ttv ? 0.5 : 0), save: () => 0, note: 'Buy history once, capture the incremental venues forward in-house' },
      extend: { oneTime: 100, run: p.extFee, share: p.extShare / 100, ramp: step(p.extMonths), save: () => 0, note: 'Current provider adds part of the gap; no new vendor onboarding' },
    };
  }

  function evaluateStrategies(p, ctx) {
    const N = Math.round(p.horizon * 12), mr = Math.pow(1 + p.rate / 100, 1 / 12) - 1;
    const defs = strategyDefs(p, ctx);
    return STRATS.map(s => {
      const d = defs[s.id];
      let pvCost = d.oneTime, pvValue = 0, pvUnit = 0, cum = -d.oneTime, payback = null;
      const curve = [-d.oneTime];
      for (let m = 1; m <= N; m++) {
        const df = 1 / Math.pow(1 + mr, m);
        const unit = (p.prob / 100) * d.share * d.ramp(m) / 12; // value per $1k/yr of research value
        const val = unit * p.research + d.save(m) / 12, cost = d.run / 12;
        pvCost += cost * df; pvValue += val * df; pvUnit += unit * df;
        cum += (val - cost) * df; curve.push(cum);
        if (payback === null && cum >= 0) payback = m;
      }
      const npv = pvValue - pvCost;
      const fixed = pvValue - pvUnit * p.research - pvCost; // NPV with zero research value
      return Object.assign({}, s, {
        oneTime: d.oneTime, run: d.run, share: d.share, note: d.note, selFee: d.selFee,
        pvCost, pvValue, npv, curve, payback,
        hurdle: pvUnit > 0 ? -fixed / pvUnit : Infinity, // research value per year needed to break even
        ttv: s.id === 'build' ? p.buildMonths : s.id === 'extend' ? p.extMonths : p.ttv,
      });
    });
  }
  const best = res => res.reduce((a, b) => (b.npv > a.npv ? b : a));

  function sensitivity(p, ctx, id, pct) {
    pct = pct ?? 0.25;
    const keys = [['research', 'Research value'], ['feeAll', 'Vendor licence fee'], ['exch', 'Exchange fees'], ['selMarkup', 'Carve-out price markup'], ['integ', 'Integration cost'], ['build', 'Build engineering cost'], ['existing', 'Legacy feed savings'], ['rate', 'Discount rate']];
    const base = evaluateStrategies(p, ctx).find(s => s.id === id).npv;
    return keys.map(([k, label]) => {
      const run = f => { const q = Object.assign({}, p, { [k]: p[k] * f }); const r = evaluateStrategies(q, ctx); const w = best(r); return { npv: r.find(s => s.id === id).npv, winner: w.npv > 0 ? w.id : 'none' }; };
      const lo = run(1 - pct), hi = run(1 + pct);
      return { key: k, label, base, lo: lo.npv, hi: hi.npv, loWinner: lo.winner, hiWinner: hi.winner, swing: Math.abs(hi.npv - lo.npv) };
    }).sort((a, b) => b.swing - a.swing);
  }

  /* ---------- 04 Governance ---------- */
  const GATES = [
    { id: 'sponsor', name: 'Business sponsorship', owner: 'Sponsoring business units', mandatory: true, auto: true, detail: 'At least two signed sponsors funding 60% of the run cost' },
    { id: 'coverage', name: 'Coverage case', owner: 'Data strategy', mandatory: true, auto: true, detail: 'In-scope incremental coverage of at least 5% of the vendor universe' },
    { id: 'technical', name: 'Technical validation', owner: 'Data engineering', mandatory: true, auto: true, detail: 'Point-in-time accuracy of at least 95% and no look-ahead, mapping or restatement defects' },
    { id: 'financial', name: 'Financial case', owner: 'Finance', mandatory: true, auto: true, detail: 'Recommended strategy has positive NPV' },
    { id: 'legal', name: 'Legal', owner: 'Legal', mandatory: true, auto: false, detail: 'Licence scope, derived-data rights, redistribution, termination and retention of history on exit' },
    { id: 'compliance', name: 'Compliance', owner: 'Compliance', mandatory: true, auto: false, detail: 'Provenance attestation, no MNPI, permitted-use review' },
    { id: 'infosec', name: 'Information security', owner: 'Information security', mandatory: true, auto: false, detail: 'SOC 2 Type II, encrypted delivery, vendor risk tiering' },
    { id: 'modelrisk', name: 'Model risk review', owner: 'Risk', mandatory: false, auto: false, detail: 'Advisory review of how research models will consume the data' },
  ];
  const GATE_DEFAULTS = { legal: 'pending', compliance: 'pending', infosec: 'approved', modelrisk: 'not started' };
  const SPONSOR_DEFAULTS = [
    { id: 's1', unit: 'Quant equity research', use: 'Asia and emerging-market equity signals', amount: 350, status: 'signed' },
    { id: 's2', unit: 'Systematic futures', use: 'Futures and options term-structure history', amount: 200, status: 'pending' },
  ];

  function autoGates(x) { // x: {sponsors, run, selStats, pit, bestNpv}
    const signed = x.sponsors.filter(s => s.status === 'signed');
    const funded = x.sponsors.filter(s => s.status !== 'declined').reduce((s, a) => s + (+a.amount || 0), 0);
    const signedAmt = signed.reduce((s, a) => s + (+a.amount || 0), 0);
    const need = 0.6 * x.run;
    const tech = x.pit.accuracy >= 0.95 && x.pit.lookaheadEvents === 0 && x.pit.counts.survivorship === 0;
    return {
      sponsor: signed.length >= 2 && signedAmt >= need ? 'approved' : funded < need || x.sponsors.filter(s => s.status !== 'declined').length < 2 ? 'failed' : 'pending',
      coverage: x.selStats.shareOfVendor >= 0.05 ? 'approved' : 'failed',
      technical: tech ? 'approved' : 'failed',
      financial: x.bestNpv > 0 ? 'approved' : 'failed',
      _sponsor: { signed: signed.length, signedAmt, funded, need },
    };
  }

  function evaluateGovernance(statuses) {
    const gates = GATES.map(g => Object.assign({}, g, { status: statuses[g.id] || 'not started' }));
    const m = gates.filter(g => g.mandatory);
    const failed = m.filter(g => g.status === 'failed'), pending = m.filter(g => g.status !== 'approved' && g.status !== 'failed');
    return { gates, failed, pending, approved: m.filter(g => g.status === 'approved').length, mandatory: m.length, verdict: failed.length ? 'blocked' : pending.length ? 'waiting' : 'ready' };
  }

  /* ---------- Decision synthesis ---------- */
  function decide(x) { // x: {cov, sel, pit, res, gov, p}
    const ranked = x.res.slice().sort((a, b) => b.npv - a.npv), top = ranked[0], second = ranked[1];
    const positive = top.npv > 0;
    const choice = positive ? top : null;
    const reasons = [];
    reasons.push(Math.round(x.cov.totals.coverage * 100) + '% of the vendor universe is already in-house; ' + Math.round(x.sel.shareOfVendor * 100) + '% is in-scope incremental coverage across ' + x.sel.exchanges + ' exchanges.');
    if (choice) reasons.push(choice.name + ' returns ' + fmtMoney(choice.npv) + ' NPV over ' + x.p.horizon + ' years, ' + fmtMoney(choice.npv - second.npv) + ' ahead of ' + second.name.toLowerCase() + '.');
    else reasons.push('No strategy clears its cost: the best, ' + top.name.toLowerCase() + ', returns ' + fmtMoney(top.npv) + '.');
    if (choice && isFinite(choice.hurdle)) reasons.push('Breaks even if the data earns ' + fmtMoney(choice.hurdle) + ' a year of research value, against ' + fmtMoney(x.p.research) + ' assumed.');
    reasons.push(x.pit.defects ? 'Point-in-time validation found defects in ' + x.pit.defects + ' of ' + EVENTS.length + ' test events (' + Math.round(x.pit.accuracy * 100) + '% check accuracy).' : 'Point-in-time validation passed on all ' + EVENTS.length + ' test events.');
    const answer = choice ? choice.answer : 'Continue with existing';
    const headline = choice ? choice.name : 'Continue with what we have';
    const blockers = x.gov.failed.map(g => g.name + ' failed').concat(x.gov.pending.map(g => g.name + ' ' + g.status));
    const close = choice && second.npv > 0 && (choice.npv - second.npv) < 0.1 * Math.abs(choice.npv);
    return { choice, top, second, answer, headline, reasons, blockers, verdict: x.gov.verdict, close };
  }

  const API = {
    MON, addDays, daysBetween, fmtDate, fmtMoney, parseCSV,
    ASSETS, loadCoverage, compareCoverage, defaultSelection, selectionStats,
    EVENTS, DEFAULT_MODES, CATS, asOf, judge, runValidation, timeline, vendorRecords, parsePitCSV,
    ECON_DEFAULTS, PRESETS, STRATS, evaluateStrategies, best, sensitivity,
    GATES, GATE_DEFAULTS, SPONSOR_DEFAULTS, autoGates, evaluateGovernance, decide,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DIQ = API;
})(typeof self !== 'undefined' ? self : this);
