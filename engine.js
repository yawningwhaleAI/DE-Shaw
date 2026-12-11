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

  /* ---------- 03 Money test ($ thousands a year, averaged over the horizon) ----------
     Extend is the default. Options that pass the technical, operational and compliance checks are ranked by full annual cost;
     each step up in cost must earn at least `hurdle` times its extra cost in countable value. Alpha is noted, never counted. */
  const ECON_DEFAULTS = {
    horizon: 5, hurdle: 2,
    hours: 160, rate: 175, errors: 6, errCost: 45, blocked: 4, blockedVal: 40, alpha: 1000,
    extendShare: 20, archive: 50, engineers: 1,
    extFee: 120, mapping: 150, venue: 100,
    buildEng: 900, buildRun: 200, archiveFiles: 125,
    histFull: 1500, updateFee: 300, integ: 250, exch: 130,
    selFee: 480, idMap: 120,
    allFee: 1100, allExch: 300, allOps: 60,
    central: 400, centralRun: 120,
    evalFee: 100, evalCredit: 50,
  };
  const PRESETS = {
    base: { label: 'Memo base case', set: {} },
    venue: { label: 'Extend venue costs $350k', set: { venue: 350 } },
    archive: { label: 'Archives complete', set: { archive: 100 } },
    nobuild: { label: 'No engineers for Build', set: { engineers: 0 } },
  };
  const STRATS = [
    { id: 'extend', name: 'Extend existing', answer: 'Continue with existing', vendor: false },
    { id: 'build', name: 'Build', answer: 'Build', vendor: false },
    { id: 'hybrid', name: 'Hybrid', answer: 'Build and buy', vendor: true },
    { id: 'sel', name: 'Selective buy', answer: 'Buy', vendor: true },
    { id: 'all', name: 'Buy all', answer: 'Buy', vendor: true },
  ];
  const countable = p => ({ hours: p.hours * p.rate * 12 / 1000, errors: p.errors * p.errCost, blocked: p.blocked * p.blockedVal });

  /* ctx: { linkW (share of value in link types that pass with real gain), scope (Selective scope, share of incremental coverage),
            clean (vendor history passed the no-hindsight test), sponsors (committed or pending sponsors), veto (a Legal/Compliance/InfoSec veto failed), walk (a walk-away trigger is hit) } */
  function evaluateStrategies(p, ctx) {
    const h = Math.max(1, p.horizon), V0 = countable(p), V = V0.hours + V0.errors + V0.blocked;
    const es = p.extendShare / 100, ar = p.archive / 100, lw = ctx.linkW, sc = ctx.scope;
    const vendorOk = ctx.clean && lw > 0 && !ctx.veto && !ctx.walk;
    const why = id => {
      if (id === 'extend') return '';
      if (!(ctx.sponsors > 0)) return 'No sponsor has committed';
      if (id === 'build') return p.engineers ? '' : 'No engineers available';
      if (!ctx.clean) return 'Vendor history fails the no-hindsight test';
      if (ctx.veto) return 'Legal, Compliance or InfoSec veto';
      if (ctx.walk) return 'A walk-away condition is met';
      if (!(lw > 0)) return 'No link type passes with real gain';
      if (ctx.sponsors < 2 && id !== 'sel') return 'One sponsor: narrow purchase only';
      return '';
    };
    const defs = {
      extend: { lines: [['Incumbent extension fees', p.extFee], ['Internal mapping for gaps', p.mapping], ['Extra incumbent venue costs', p.venue]], share: es, vendorCost: 0 },
      build: { lines: [['Engineering build (spread over horizon)', p.buildEng / h], ['Run team', p.buildRun], ['Archived exchange files', p.archiveFiles]], share: ar * 0.85 + (1 - ar) * es, vendorCost: 0 },
      hybrid: { lines: [['History we cannot rebuild (one-time, spread)', p.histFull * (1 - ar) / h], ['Yearly update fee', p.updateFee], ['Integration (spread)', p.integ / h], ['Exchange fees', p.exch]], share: es + (1 - es) * lw, vendorCost: p.histFull * (1 - ar) / h + p.updateFee },
      sel: { lines: [['Named-slice subscription', p.selFee], ['Mapping to vendor identifiers', p.idMap], ['Exchange fees', p.exch]], share: es + (1 - es) * lw * sc, vendorCost: p.selFee },
      all: { lines: [['Full licence', p.allFee], ['Exchange fees, all venues', p.allExch], ['Operations', p.allOps], ['Integration (spread)', p.integ / h]], share: es + (1 - es) * lw, vendorCost: p.allFee },
    };
    const opts = STRATS.map(s => {
      const d = defs[s.id], cost = d.lines.reduce((t, l) => t + l[1], 0), w = why(s.id);
      return Object.assign({}, s, { lines: d.lines, cost, total: cost * h, value: V * d.share, share: d.share, vendorCost: d.vendorCost, eligible: !w, why: w });
    });
    const ext = opts[0];
    for (const o of opts) { o.vsExtend = { dc: o.cost - ext.cost, dv: o.value - ext.value, need: p.hurdle * (o.cost - ext.cost) }; o.vsExtend.pass = o.id === 'extend' || o.vsExtend.dv >= o.vsExtend.need; }
    // step up from the cheapest passing option
    const el = opts.filter(o => o.eligible).sort((a, b) => a.cost - b.cost || b.value - a.value);
    let cur = el[0]; const steps = [];
    for (const o of el.slice(1)) {
      const dc = o.cost - cur.cost, dv = o.value - cur.value, need = p.hurdle * dc, pass = dv >= need && dv > 0;
      steps.push({ from: cur, to: o, dc, dv, need, pass });
      if (pass) cur = o;
    }
    // counter-offer: the cost at which the best-value vendor option would pass against Extend (half the countable value at 2x)
    const vbest = opts.filter(o => o.vendor).sort((a, b) => b.value - a.value || a.cost - b.cost)[0];
    const ceilCost = ext.cost + Math.max(0, vbest.value - ext.value) / p.hurdle;
    const ceiling = { option: vbest, cost: ceilCost, vendorFees: Math.max(0, vbest.vendorCost - (vbest.cost - ceilCost)), cut: Math.max(0, vbest.cost - ceilCost) };
    const evalNet = p.evalFee * (1 - (cur.vendor ? p.evalCredit / 100 : 0));
    return { opts, steps, choice: cur, extend: ext, V, V0, ceiling, evalNet };
  }

  /* For each input, the nearest value at which the recommended option changes. */
  function flips(p, ctx) {
    const keys = [['venue', 'Extra incumbent venue costs', '$k/yr'], ['hours', 'Researcher hours saved', 'hours/month'], ['errors', 'Errors avoided', 'a year'], ['archive', 'History already in our archives', '%'], ['updateFee', 'Vendor yearly update fee', '$k/yr'], ['histFull', 'Vendor history price', '$k'], ['extendShare', 'Gap Extend can fill', '%'], ['hurdle', 'Hurdle multiple', '×']];
    const base = evaluateStrategies(p, ctx).choice.id;
    return keys.map(([k, label, unit]) => {
      const v0 = p[k]; let hit = null;
      const cap = unit === '%' ? 100 : Infinity;
      for (let i = 1; i <= 300 && !hit; i++) for (const s of [1, -1]) {
        const v = v0 === 0 ? i * (k === 'venue' ? 5 : 1) * s : v0 * (1 + s * i / 100);
        if (v < 0 || v > cap) continue;
        const w = evaluateStrategies(Object.assign({}, p, { [k]: v }), ctx).choice;
        if (w.id !== base) { hit = { value: v, to: w }; break; }
      }
      return { key: k, label, unit, now: v0, hit };
    });
  }

  /* ---------- 04 Governance, decision points and vendor terms ---------- */
  const GATES = [
    { id: 'sponsor', name: 'Business sponsorship', owner: 'Sponsoring business units', mandatory: true, auto: true, detail: 'Two committed sponsors for a shared purchase; one sponsor may fund a narrow purchase alone' },
    { id: 'technical', name: 'Data quality sign-off', owner: 'Security Master and Data Engineering', mandatory: true, auto: true, detail: 'No hindsight in the vendor history, and at least one link type passes its agreed accuracy targets with real gain' },
    { id: 'financial', name: 'Money test', owner: 'Finance', mandatory: true, auto: true, detail: 'The purchase earns at least the hurdle multiple of its extra cost in countable value' },
    { id: 'legal', name: 'Legal', owner: 'Legal (veto)', mandatory: true, auto: false, detail: 'Data rights, SLAs, AI and machine-learning use, ownership of models, what we keep after exit' },
    { id: 'compliance', name: 'Compliance', owner: 'Compliance (veto)', mandatory: true, auto: false, detail: 'Provenance confirmed venue by venue; no fields carrying non-public information' },
    { id: 'infosec', name: 'Information security', owner: 'Information security (veto)', mandatory: true, auto: false, detail: 'Vendor security review and encrypted delivery' },
    { id: 'marketdata', name: 'Exchange licences', owner: 'Market-data administration', mandatory: true, auto: false, detail: 'Fees and reporting checked venue by venue; some exchanges need a direct licence for non-display use' },
  ];
  const VETOES = ['legal', 'compliance', 'infosec'];
  const GATE_DEFAULTS = { legal: 'pending', compliance: 'pending', infosec: 'approved', marketdata: 'pending' };
  const SPONSOR_DEFAULTS = [
    { id: 's1', unit: 'Quant equity research', use: 'Cross-asset signal research', test: 'Options and ETFs linked to underlyings without manual mapping', claimed: 450, status: 'signed' },
    { id: 's2', unit: 'Systematic futures', use: 'Futures rolls and cross-venue price discovery', test: 'Roll chains and venue links agree with exchange notices', claimed: 300, status: 'pending' },
  ];
  const TERMS = [
    { id: 'eval', ask: 'Evaluation', ideal: 'Historical only; capped fee fully credited to a purchase; 10 weeks from delivery', fallback: 'Half the fee credited; 8 weeks plus a free extension', must: 'Fee capped; no automatic renewal' },
    { id: 'pay', ask: 'Payment', ideal: 'Half at signing, half after the midpoint', fallback: 'Prepaid, with the right to exit and a refund if coverage, fields or history differ from the written answers', must: 'A remedy if the data is not as described' },
    { id: 'price', ask: 'Pricing', ideal: 'One-time purchase of history plus a yearly update fee, only for what passed', fallback: 'Subscription that lets us keep the history delivered', must: 'Nothing paid for data we already hold' },
    { id: 'rights', ask: 'Rights', ideal: 'Research, backtesting and AI use across affiliates; our models stay ours', fallback: 'Named entities; AI for internal research', must: 'Past research can be reproduced after exit' },
    { id: 'lic', ask: 'Licensing and quality', ideal: 'Every exchange fee disclosed; logged corrections, service credits', fallback: 'Disclosure before purchase; change log', must: 'No hidden fees; no silent changes to history' },
  ];
  const TERM_DEFAULTS = { eval: 'fallback', pay: 'open', price: 'open', rights: 'open', lic: 'open' };
  const WALK = [
    { id: 'supply', text: 'The vendor cannot show, venue by venue, that it may supply the data' },
    { id: 'mnpi', text: 'Fields that may carry non-public information cannot be removed' },
    { id: 'fees', text: 'Exchange fees are hidden or make the deal uneconomic' },
    { id: 'hindsight', text: 'The history contains hindsight or can be changed silently', auto: true },
    { id: 'exit', text: 'Past research could not be reproduced after we leave, or only works with the vendor\'s own identifiers' },
    { id: 'fee', text: 'The evaluation fee is uncapped or renews automatically', auto: true },
  ];

  function walkAway(manual, terms, clean) {
    const hit = {};
    for (const w of WALK) hit[w.id] = !!(manual && manual[w.id]);
    hit.hindsight = !clean || terms.lic === 'refused';
    hit.fee = terms.eval === 'refused';
    if (terms.rights === 'refused') hit.exit = true;
    const refused = TERMS.filter(t => terms[t.id] === 'refused');
    const list = WALK.filter(w => hit[w.id]).map(w => w.text).concat(refused.filter(t => !['eval', 'lic', 'rights'].includes(t.id)).map(t => 'Must-have refused: ' + t.must.toLowerCase()));
    return { hit, refused, list, any: list.length > 0 };
  }

  function autoGates(x) { // x: { sponsors, choice, pit, links }
    const live = x.sponsors.filter(s => s.status !== 'declined'), signed = x.sponsors.filter(s => s.status === 'signed');
    const narrow = x.choice && x.choice.id === 'sel';
    const sponsor = signed.length >= 2 || (signed.length === 1 && narrow) ? 'approved' : live.length ? 'pending' : 'failed';
    return {
      sponsor,
      technical: x.pit.failed === 0 && x.links.passWeight > 0 ? 'approved' : 'failed',
      financial: !x.choice || !x.choice.vendor && x.choice.id !== 'build' ? 'not needed' : 'approved',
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
    const d0done = d0items.every(i => i[1]);
    const s0 = !live.length ? { state: 'bad', out: 'Stop: no sponsor commits, stay with Extend' } : !d0done ? { state: 'wait', out: 'In progress' } : live.length === 1 ? { state: 'ok', out: 'Narrow, self-funded case' } : { state: 'ok', out: 'Proceed to a capped evaluation' };
    const vet = VETOES.every(v => x.statuses[v] === 'approved'), capped = x.terms.eval !== 'open' && x.terms.eval !== 'refused';
    const s1 = s0.state !== 'ok' ? { state: 'na', out: 'After discovery' } : x.terms.eval === 'refused' ? { state: 'bad', out: 'Walk away: fee uncapped or renews' } : vet && capped ? { state: 'ok', out: 'Capped evaluation signed' } : { state: 'wait', out: 'Needs ' + [vet ? '' : 'Legal, Compliance and InfoSec', capped ? '' : 'a capped fee'].filter(Boolean).join(' and ') };
    const s2 = s1.state !== 'ok' ? { state: 'na', out: 'After the evaluation starts' } : x.pit.failed > 0 || x.links.passWeight === 0 ? { state: 'bad', out: 'Exit: ' + (x.pit.failed ? 'hindsight found' : 'no link type passes') } : x.links.pass < x.links.rows.length ? { state: 'wait', out: 'Narrow to the ' + x.links.pass + ' link types that pass' } : { state: 'ok', out: 'Continue' };
    const ch = x.econ.choice;
    const s3 = s2.state === 'na' || s2.state === 'bad' ? { state: 'na', out: s2.state === 'bad' ? 'Stay with Extend and record why' : 'After the midpoint' } : x.walk.any ? { state: 'bad', out: 'Walk away' } : { state: ch.vendor || ch.id === 'build' ? 'ok' : 'wait', out: ch.vendor || ch.id === 'build' ? ch.name + ' clears the money test' : 'No purchase clears: stay with Extend' };
    return [
      { n: 0, name: 'Discovery', when: 'About 3 weeks, before paying', items: d0items, ...s0 },
      { n: 1, name: 'Sign capped evaluation', when: 'Once Legal, Compliance and InfoSec agree', ...s1 },
      { n: 2, name: 'Week-5 midpoint', when: 'Continue, narrow or exit on hindsight and accuracy', ...s2 },
      { n: 3, name: 'Purchase decision', when: 'On countable value and full cost', ...s3 },
    ];
  }

  /* ---------- Decision synthesis ---------- */
  function decide(x) { // x: { cov, pit, links, econ, gov, p, walk }
    const e = x.econ, ch = e.choice, p = x.p, step = e.steps.filter(s => s.pass).pop();
    const reasons = [];
    reasons.push(Math.round(x.cov.totals.coverage * 100) + '% of the vendor\'s venue and history coverage is already in-house; incumbents sell the rest too. What could be new is dated links between related instruments.');
    reasons.push(x.pit.failed ? 'The vendor history fails the no-hindsight test on ' + x.pit.defects + ' of ' + EVENTS.length + ' known events, so every vendor option is excluded.' : 'The vendor history passes the no-hindsight test on all ' + EVENTS.length + ' known events.');
    reasons.push(x.links.pass + ' of ' + x.links.rows.length + ' link types pass their accuracy targets' + (x.links.inconclusive ? ', ' + x.links.inconclusive + ' inconclusive' : '') + (x.links.fail ? ', ' + x.links.fail + ' fail' : '') + '. Only passing types with real gain are paid for.');
    if (step) reasons.push(ch.name + ' costs ' + fmtMoney(step.dc) + ' a year more than ' + step.from.name.toLowerCase() + ', so it needs ' + fmtMoney(step.need) + ' of countable value; it delivers ' + fmtMoney(step.dv) + '.');
    else {
      const v = e.opts.find(o => o.id === 'hybrid');
      reasons.push(v.eligible ? 'No pricier option earns ' + p.hurdle + '× its extra cost: Hybrid would need ' + fmtMoney(v.vsExtend.need) + ' and delivers ' + fmtMoney(v.vsExtend.dv) + '.' : 'Extend is the default, and no pricier option is eligible and clears the ' + p.hurdle + '× hurdle.');
    }
    reasons.push('Alpha (' + fmtMoney(p.alpha) + ' a year, illustrative) is noted as upside but not counted.');
    const blockers = x.gov.verdict === 'extend' ? [] : x.gov.failed.map(g => g.name + ' failed').concat(x.gov.pending.map(g => g.name + ' ' + g.status));
    return { choice: ch, headline: ch.id === 'extend' ? 'Extend existing' : ch.name, answer: ch.answer, reasons, blockers, verdict: x.gov.verdict };
  }

  const API = {
    MON, addDays, daysBetween, fmtDate, fmtMoney, parseCSV,
    ASSETS, loadCoverage, compareCoverage, defaultSelection, selectionStats,
    EVENTS, DEFAULT_MODES, CATS, asOf, judge, runValidation, timeline, vendorRecords, parsePitCSV,
    wilson, LINK_DEFAULTS, linkTest,
    ECON_DEFAULTS, PRESETS, STRATS, countable, evaluateStrategies, flips,
    GATES, VETOES, GATE_DEFAULTS, SPONSOR_DEFAULTS, TERMS, TERM_DEFAULTS, WALK, walkAway, autoGates, evaluateGovernance, stages, decide,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.DIQ = API;
})(typeof self !== 'undefined' ? self : this);
