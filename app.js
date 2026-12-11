/* DataIQ UI. Reads engine.js (window.DIQ) and samples.js (window.DIQ_SAMPLES). */
{
  const D = window.DIQ, SAMP = window.DIQ_SAMPLES;
  const KEY = 'dataiq.v1';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const M = D.fmtMoney, pct = x => Math.round(x * 100) + '%';
  const fmtN = x => x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? Math.round(x / 1e3) + 'k' : String(Math.round(x));
  const SCOL = { all: 'var(--c-all)', sel: 'var(--c-sel)', build: 'var(--c-build)', hybrid: 'var(--c-hybrid)', extend: 'var(--c-extend)' };
  const VIEWS = ['overview', 'coverage', 'point-in-time', 'economics', 'governance'];

  /* ---------- state ---------- */
  const fresh = () => ({
    exText: SAMP.existing, veText: SAMP.vendor, exName: 'existing_coverage.csv (sample)', veName: 'vendor_coverage.csv (sample)',
    sel: null, covFilter: 'all', modes: Object.assign({}, D.DEFAULT_MODES), uploaded: null, upName: '', tol: 2,
    econ: Object.assign({}, D.ECON_DEFAULTS), preset: 'base', gates: Object.assign({}, D.GATE_DEFAULTS),
    sponsors: D.SPONSOR_DEFAULTS.map(s => Object.assign({}, s)), ev: 'tkr', asof: {}, logEv: 'all', lastRun: null,
  });
  let S = fresh();
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = Object.assign(fresh(), saved, { econ: Object.assign({}, D.ECON_DEFAULTS, saved.econ) }); } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };

  let X; // derived results
  function derive() {
    const ex = D.loadCoverage(S.exText), ve = D.loadCoverage(S.veText);
    const cov = D.compareCoverage(ex.rows, ve.rows);
    const keys = S.sel || D.defaultSelection(cov);
    const sel = D.selectionStats(cov, keys);
    const pit = D.runValidation(S.modes, { tolerance: S.tol, uploaded: S.uploaded });
    const ctx = { sel: sel.shareOfIncremental, selVendor: sel.shareOfVendor, replaceable: cov.totals.replaceable, flaws: pit.defects };
    const res = D.evaluateStrategies(S.econ, ctx);
    const top = D.best(res);
    const auto = D.autoGates({ sponsors: S.sponsors, run: top.run, selStats: sel, pit, bestNpv: top.npv });
    const gov = D.evaluateGovernance(Object.assign({}, S.gates, { sponsor: auto.sponsor, coverage: auto.coverage, technical: auto.technical, financial: auto.financial }));
    const dec = D.decide({ cov, sel, pit, res, gov, p: S.econ });
    const scen = ['bear', 'bull'].map(k => { const r = D.evaluateStrategies(Object.assign({}, S.econ, D.PRESETS[k]), ctx); const b = D.best(r); return { k, name: b.npv > 0 ? b.name : 'Continue with existing', npv: b.npv }; });
    X = { ex, ve, cov, keys: new Set(keys), sel, pit, ctx, res, top, auto, gov, dec, scen };
  }

  /* ---------- small UI pieces ---------- */
  const statusChip = s => {
    const m = { approved: ['ok', 'Approved'], failed: ['bad', 'Failed'], pending: ['wait', 'Pending'], 'not started': ['na', 'Not started'] }[s] || ['na', s];
    return `<span class="chip ${m[0]}">${m[1]}</span>`;
  };
  const verdictText = v => ({ blocked: 'Cannot proceed', waiting: 'Awaiting approvals', ready: 'Cleared for procurement' }[v]);
  const verdictCls = v => ({ blocked: 'bad', waiting: 'wait', ready: 'ok' }[v]);
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800); }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied'); }
    catch (e) { toast('Copy was blocked by the browser'); }
  }

  /* ---------- Overview ---------- */
  function vOverview() {
    const { cov, sel, pit, dec, gov, res, scen } = X, t = cov.totals;
    const answers = ['Buy', 'Build', 'Continue with existing'];
    const on = a => dec.choice ? (a === 'Buy' && (dec.choice.answer === 'Buy' || dec.choice.id === 'hybrid')) || (a === 'Build' && (dec.choice.id === 'build' || dec.choice.id === 'hybrid')) || (a === 'Continue with existing' && dec.choice.id === 'extend') : a === 'Continue with existing';
    const maxAbs = Math.max(...res.map(r => Math.abs(r.npv)), 1);
    const pipe = [
      ['Discovery', 'Vendor profiled', 'ok'],
      ['Coverage', pct(t.coverage) + ' already held', 'ok'],
      ['Technical validation', pit.defects ? pit.defects + ' events defective' : 'All events pass', pit.defects ? 'bad' : 'ok'],
      ['Financial case', dec.choice ? dec.choice.name + ' ' + M(dec.choice.npv) : 'No positive NPV', dec.choice ? 'ok' : 'bad'],
      ['Approvals', gov.approved + ' of ' + gov.mandatory + ' mandatory', gov.failed.length ? 'bad' : gov.pending.length ? 'wait' : 'ok'],
      ['Procurement', verdictText(gov.verdict), verdictCls(gov.verdict)],
    ];
    return `<div class="wrap band">
      <div class="hero">
        <section class="verdict ${dec.choice ? '' : 'none'}" aria-labelledby="rec">
          <p class="k">Recommended strategy for this dataset</p>
          <h1 id="rec">${esc(dec.headline)}</h1>
          <div class="answers" aria-label="Buy, build or continue">${answers.map(a => `<span class="${on(a) ? 'on' : ''}">${a}</span>`).join('')}</div>
          <ul>${dec.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
          <div class="gate-line"><span class="chip ${verdictCls(gov.verdict)}">${verdictText(gov.verdict)}</span><span>${dec.blockers.length ? esc(dec.blockers.join(' · ')) : 'Every mandatory gate is approved.'}</span></div>
          <div class="row"><button class="btn pri" data-copy="memo" type="button">Copy decision memo</button>
          <span class="scen">Scenario check: ${scen.map(s => `<span>${s.k === 'bear' ? 'Bear' : 'Bull'} case → <b>${esc(s.name)}</b></span>`).join(' · ')}</span></div>
        </section>
        <aside class="panel profile" aria-label="Vendor profile">
          <h2>Vendor profile</h2>
          <dl>
            <dt>Vendor</dt><dd>Global Market Data Provider</dd>
            <dt>Asset classes</dt><dd>${esc(t.assets.join(', '))}</dd>
            <dt>Historical coverage</dt><dd>${t.historyYears} years (${t.years[0]}–${t.years[1]})</dd>
            <dt>Exchanges</dt><dd>${t.vendorExchanges}</dd>
            <dt>Evaluation fee</dt><dd>${M(S.econ.evalFee)} <span class="note">sunk</span></dd>
            <dt>Existing coverage</dt><dd>${pct(t.coverage)}</dd>
            <dt>Business-unit sponsors</dt><dd>${S.sponsors.filter(s => s.status !== 'declined').length}</dd>
            <dt>Evaluation status</dt><dd>${gov.verdict === 'ready' ? 'Ready to contract' : 'In progress'}</dd>
          </dl>
        </aside>
      </div>
      <div class="pipe" aria-label="Evaluation pipeline">${pipe.map(p => `<div class="${p[2]}"><b>${p[0]}</b><span>${esc(p[1])}</span></div>`).join('')}</div>
      <div class="mods">
        <a class="mod" href="#coverage"><span class="k">Coverage &amp; overlap <span>Open</span></span>
          <span class="num">${pct(sel.shareOfVendor)}</span><span>of the vendor universe is genuinely incremental and in scope, across ${sel.exchanges} exchanges. ${t.newExchanges} exchanges are entirely new to the firm.</span>
          <div class="stack-bar" style="height:12px;margin-top:4px"><div class="sb-held" style="width:${t.coverage * 100}%"></div><div class="sb-gap" style="width:${(t.incIY - sel.iy) / Math.max(t.vendorIY, 1) * 100}%"></div><div class="sb-new in" style="width:${sel.shareOfVendor * 100}%"></div></div></a>
        <a class="mod" href="#point-in-time"><span class="k">Point-in-time validator <span>Open</span></span>
          <span class="num ${pit.defects ? 'bad' : 'ok'}">${(pit.accuracy * 100).toFixed(1)}%</span><span>of ${pit.total} dated checks match what was knowable. ${pit.counts.lookahead} look-ahead, ${pit.counts.mapping} mapping and ${pit.counts.restatement} restatement failures.</span></a>
        <a class="mod" href="#economics"><span class="k">Economics &amp; decision <span>Open</span></span>
          <div class="mini">${res.map(r => `<div><span>${r.name}</span><span style="position:relative;height:8px"><i style="position:absolute;${r.npv >= 0 ? 'left:50%' : 'right:50%'};width:${Math.abs(r.npv) / maxAbs * 50}%;height:8px;background:${SCOL[r.id]}"></i><i style="position:absolute;left:50%;top:-3px;height:14px;width:1px;background:#50606d"></i></span><em>${M(r.npv)}</em></div>`).join('')}</div>
          <span class="note">${S.econ.horizon}-year NPV at ${S.econ.rate}%</span></a>
        <a class="mod" href="#governance"><span class="k">Governance <span>Open</span></span>
          <span class="num">${gov.approved}/${gov.mandatory}</span><span>mandatory gates approved. ${gov.failed.length ? gov.failed.length + ' failed: ' + esc(gov.failed.map(g => g.name).join(', ')) + '.' : 'No gate has failed.'}</span></a>
      </div>
    </div>`;
  }

  function memo() {
    const { cov, sel, pit, dec, gov, res, scen } = X;
    const L = [];
    L.push('DataIQ decision memo: Global Market Data Provider');
    L.push('');
    L.push('Recommendation: ' + dec.headline + (dec.choice ? ' (' + dec.choice.answer + ')' : '') + '. Procurement status: ' + verdictText(gov.verdict).toLowerCase() + '.');
    L.push('');
    L.push('Why');
    dec.reasons.forEach(r => L.push('- ' + r));
    L.push('');
    L.push('Strategy comparison (' + S.econ.horizon + '-year NPV at ' + S.econ.rate + '%, $ thousands)');
    res.slice().sort((a, b) => b.npv - a.npv).forEach(r => L.push('- ' + r.name + ': NPV ' + M(r.npv) + '; one-time ' + M(r.oneTime) + '; run ' + M(r.run) + '/yr; break-even research value ' + (isFinite(r.hurdle) ? M(r.hurdle) + '/yr' : 'n/a')));
    L.push('');
    L.push('What would change the decision');
    scen.forEach(s => L.push('- ' + (s.k === 'bear' ? 'Bear' : 'Bull') + ' case: ' + s.name));
    if (pit.defects) L.push('- Vendor remediation of ' + pit.defects + ' point-in-time defects (currently ' + (pit.accuracy * 100).toFixed(1) + '% accuracy)');
    L.push('');
    L.push('Open items');
    if (!dec.blockers.length) L.push('- None');
    dec.blockers.forEach(b => L.push('- ' + b));
    L.push('');
    L.push('Coverage: ' + pct(cov.totals.coverage) + ' already held; in-scope incremental ' + pct(sel.shareOfVendor) + ' of the vendor universe. Evaluation fee of ' + M(S.econ.evalFee) + ' is sunk and excluded.');
    L.push('Figures are illustrative.');
    return L.join('\n');
  }

  /* ---------- Coverage ---------- */
  function upCard(which) {
    const isEx = which === 'ex', p = isEx ? X.ex : X.ve;
    return `<div class="up" data-drop="${which}">
      <h3><span>${isEx ? 'Existing coverage' : 'Vendor coverage'}</span><span class="note">${p.rows.length} slices</span></h3>
      <p class="note">${esc(isEx ? S.exName : S.veName)}</p>
      <div class="row">
        <label class="btn sm" for="f-${which}">Upload CSV</label><input class="sr" type="file" id="f-${which}" accept=".csv,text/csv">
        <button class="btn sm" type="button" data-sample="${which}">Use sample</button>
        <button class="btn sm" type="button" data-copy="${which}">Copy sample CSV</button>
      </div>
      ${p.errors.length ? `<div class="err">${p.errors.slice(0, 3).map(esc).join('<br>')}${p.errors.length > 3 ? '<br>+' + (p.errors.length - 3) + ' more' : ''}</div>` : ''}
    </div>`;
  }

  function cellFor(mic, asset) {
    const rows = X.cov.rows.filter(r => (r.mic || r.exchange).toUpperCase() === mic && r.asset === asset);
    if (!rows.length) {
      const only = X.cov.existingOnly.find(r => (r.mic || r.exchange).toUpperCase() === mic && r.asset === asset);
      return only ? `<span class="cell c-only" title="${esc(only.exchange + ' ' + asset + ': held today, not offered by the vendor (' + only.e.start + '–' + only.e.end + ')')}">Ours only</span>` : '<span class="cell c-none">–</span>';
    }
    const st = rows.some(r => r.status === 'new') ? 'new' : rows.some(r => r.status === 'partial') ? 'partial' : 'held';
    const inc = rows.filter(r => r.inc > 0), on = inc.length && inc.every(r => X.keys.has(r.key));
    const tip = rows.map(r => r.type + ': vendor ' + r.v.start + '–' + r.v.end + ', ' + r.v.inst.toLocaleString('en-US') + ' instruments' + (r.e ? '; held ' + r.e.start + '–' + r.e.end : '') + (r.inc > 0 ? '; gap: ' + r.reasons.map(x => x.text).join(', ') : '')).join(' | ');
    const label = { held: 'Held', partial: 'Partial', new: 'New' }[st];
    if (!inc.length) return `<span class="cell c-${st}" title="${esc(tip)}">${label}</span>`;
    return `<button type="button" class="cell c-${st} ${on ? 'in' : ''}" data-cell="${esc(inc.map(r => r.key).join(';'))}" aria-pressed="${on}" title="${esc(tip)}">${label}${on ? ' · in scope' : ''}</button>`;
  }

  function vCoverage() {
    const { cov, sel } = X, t = cov.totals;
    const assets = t.assets.length ? t.assets : D.ASSETS;
    const exMap = new Map();
    for (const r of cov.rows.concat(cov.existingOnly)) { const id = (r.mic || r.exchange).toUpperCase(); if (!exMap.has(id)) exMap.set(id, { id, name: r.exchange, mic: r.mic, region: r.region, gap: false }); if (r.inc > 0 || r.eIY) exMap.get(id).gap = true; }
    const regions = ['Americas', 'Europe', 'EMEA', 'Asia-Pacific'];
    const rlist = [...new Set([...exMap.values()].map(e => e.region))].sort((a, b) => ((regions.indexOf(a) + 1) || 99) - ((regions.indexOf(b) + 1) || 99));
    const mx = rlist.map(rg => {
      const exs = [...exMap.values()].filter(e => e.region === rg && (S.covFilter === 'all' || e.gap));
      if (!exs.length) return '';
      return `<tr class="rg"><td colspan="${assets.length + 1}">${esc(rg)}</td></tr>` + exs.map(e => `<tr><td class="ex" title="${esc(e.name)}">${esc(e.name)}<small>${esc(e.mic)}</small></td>${assets.map(a => `<td>${cellFor(e.id, a)}</td>`).join('')}</tr>`).join('');
    }).join('');
    const gaps = cov.rows.filter(r => r.inc > 0).sort((a, b) => b.inc - a.inc);
    const maxA = Math.max(...cov.byAsset.map(a => a.vIY), 1), maxR = Math.max(...cov.byRegion.map(a => a.vIY), 1);
    const hbar = (g, max) => `<div class="hb"><div class="t"><b>${esc(g.name)}</b><span>${pct(g.overlap / g.vIY)} held · ${fmtN(g.inc)} incremental</span></div>
      <div class="tr" style="width:${g.vIY / max * 100}%"><i class="sb-held" style="width:${g.overlap / g.vIY * 100}%"></i><i class="sb-gap" style="width:${g.histIY / g.vIY * 100}%"></i><i class="sb-new" style="width:${g.newIY / g.vIY * 100}%"></i></div></div>`;
    const gapOther = t.incIY - sel.iy;
    return `<div class="wrap band">
      <h1>${t.vendorIY ? pct(t.coverage) + ' of this dataset is already in-house' : 'Load two coverage files to compare'}</h1>
      <p class="lead">Coverage is measured in instrument-years: instruments covered times years of history, for every exchange, asset class and instrument type. Upload your own files or edit the samples; columns are exchange, mic, region, asset_class, instrument_type, start_year, end_year, instruments.</p>
      <div class="ups">${upCard('ex')}${upCard('ve')}</div>
      <div class="figs">
        <div class="fig"><p class="k">What do we already have?</p><span class="num">${fmtN(t.overlapIY)}</span><p>instrument-years duplicated in-house: ${pct(t.coverage)} of the vendor universe.</p></div>
        <div class="fig m"><p class="k">What is missing?</p><span class="num">${fmtN(t.incIY)}</span><p>${pct(t.vendorIY ? t.incIY / t.vendorIY : 0)} of the universe: ${fmtN(t.newIY)} on venues or asset classes we lack, ${fmtN(t.partialIY)} as history or breadth gaps.</p></div>
        <div class="fig a"><p class="k">What is genuinely incremental?</p><span class="num ok">${fmtN(sel.iy)}</span><p>${pct(sel.shareOfVendor)} of the universe in scope: ${sel.slices} slices on ${sel.exchanges} exchanges. Click map cells to change scope.</p></div>
      </div>
      <div class="stack-bar" aria-label="Vendor universe split">
        <div class="sb-held" style="width:${t.coverage * 100}%">Already held ${pct(t.coverage)}</div>
        <div class="sb-gap" style="width:${gapOther / Math.max(t.vendorIY, 1) * 100}%" title="Gaps outside scope"></div>
        <div class="sb-new in" style="width:${sel.shareOfVendor * 100}%">${pct(sel.shareOfVendor)}</div>
      </div>
      <div class="legend"><span><i class="sb-held"></i>Already held</span><span><i class="sb-gap"></i>Gap, out of scope</span><span><i style="background:var(--acc)"></i>Gap, in scope</span><span><i class="sb-new"></i>New to the firm</span></div>
    </div>
    <div class="wrap band">
      <div class="cov-grid">
        <section>
          <div class="filters"><h2>Coverage map</h2>
            <div class="seg" role="group" aria-label="Filter exchanges"><button type="button" data-covf="all" aria-pressed="${S.covFilter === 'all'}">All exchanges</button><button type="button" data-covf="gaps" aria-pressed="${S.covFilter === 'gaps'}">Gaps only</button></div></div>
          <div class="legend" style="margin:10px 0 4px"><span><i class="c-held"></i>Held</span><span><i class="c-partial"></i>Partial: history or breadth gap</span><span><i class="c-new"></i>New to the firm</span><span><i style="border:1px solid #6b4a46"></i>Ours only</span><span><i style="background:var(--acc)"></i>In scope</span></div>
          <div class="scroll"><table class="mx"><thead><tr><th>Exchange</th>${assets.map(a => `<th>${esc(a)}</th>`).join('')}</tr></thead><tbody>${mx}</tbody></table></div>
        </section>
        <section style="display:grid;gap:26px">
          <div><h2>By asset class</h2><div class="bars" style="margin-top:14px">${cov.byAsset.map(g => hbar(g, maxA)).join('')}</div></div>
          <div><h2>By region</h2><div class="bars" style="margin-top:14px">${cov.byRegion.map(g => hbar(g, maxR)).join('')}</div></div>
          <div><h2>What the vendor cannot replace</h2>
            <p class="lead" style="margin-top:6px">The vendor could supply ${pct(t.replaceable)} of what we hold today. Retiring the legacy feed would lose:</p>
            <table style="margin-top:8px"><tbody>${cov.existingOnly.map(r => `<tr><td>${esc(r.exchange)}</td><td>${esc(r.asset)}</td><td class="r">${r.e.start}–${r.e.end}</td></tr>`).join('') || '<tr><td>Nothing outside the vendor universe.</td></tr>'}
            <tr><td colspan="2">Pre-${t.years[0]} history held in-house</td><td class="r">${fmtN(Math.max(0, t.existingIY - t.overlapIY - cov.existingOnly.reduce((s, r) => s + r.eIY, 0)))} inst-yrs</td></tr></tbody></table></div>
        </section>
      </div>
    </div>
    <div class="wrap band">
      <div class="filters"><h2>Incremental slices</h2>
        <div class="row"><button class="btn sm" type="button" data-scope="new">New venues only (default)</button><button class="btn sm" type="button" data-scope="all">All gaps</button><button class="btn sm" type="button" data-scope="none">Clear</button></div></div>
      <p class="lead">Scope sets the selective-buy and hybrid strategies in the economics model. ${gaps.length} slices have a gap.</p>
      <div class="scroll" style="margin-top:12px"><table class="stack"><thead><tr><th>In scope</th><th>Exchange</th><th>Asset class</th><th>Gap</th><th class="r">Instrument-years</th></tr></thead><tbody>
      ${gaps.map(r => `<tr><td><input type="checkbox" data-sel="${esc(r.key)}" ${X.keys.has(r.key) ? 'checked' : ''} aria-label="Include ${esc(r.exchange + ' ' + r.asset)}"></td><td>${esc(r.exchange)}</td><td>${esc(r.asset)}</td><td>${esc(r.reasons.map(x => x.text).join(', '))}</td><td class="r">${r.inc.toLocaleString('en-US')}</td></tr>`).join('')}
      </tbody></table></div>
    </div>`;
  }

  /* ---------- Point-in-time ---------- */
  const evById = id => D.EVENTS.find(e => e.id === id);
  const shortDate = d => { const [y, m] = d.split('-').map(Number); return D.MON[m - 1] + ' ' + String(y).slice(2); };
  function evChip(pe) {
    if (!pe.fails) return `<span class="chip ok">Pass</span>`;
    return `<span class="chip bad">${esc(D.CATS[pe.cat].label)}</span>`;
  }
  function timelineHTML(ev) {
    const vrecs = D.vendorRecords(ev, S.modes[ev.id], S.uploaded);
    const [a, b] = ev.window, total = D.daysBetween(a, b) + 1;
    const x = d => Math.max(0, Math.min(100, D.daysBetween(a, d) / total * 100));
    const segs = D.timeline(ev, vrecs, S.tol);
    const merge = (key, cls) => { const out = []; for (const s of segs) { const k = (s[key] ?? '∅') + '|' + cls(s); const l = out[out.length - 1]; if (l && l.k === k) l.to = s.to; else out.push({ k, from: s.from, to: s.to, v: s[key], c: cls(s) }); } return out; };
    const truthSegs = merge('truth', s => (s.truth == null ? 'n' : 't'));
    const venSegs = merge('vendor', s => (s.cat === 'match' ? (s.vendor == null ? 'n' : 'm') : s.cat === 'latency' ? 'l' : 'x'));
    const lane = (label, list) => `<div class="lane"><span>${label}</span><div class="track">${list.map(s => `<div class="sg ${s.c}" style="left:${x(s.from)}%;width:${x(s.to) - x(s.from)}%" title="${esc(D.fmtDate(s.from) + ': ' + (s.v ?? 'no record'))}"><span>${esc(s.v ?? (s.c === 'x' ? 'missing' : 'no record'))}</span></div>`).join('')}</div></div>`;
    const months = []; { let [y, m] = a.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } for (; ; m++) { if (m > 12) { m = 1; y++; } const d = y + '-' + String(m).padStart(2, '0') + '-01'; if (d > b) break; months.push(d); } }
    const every = Math.max(1, Math.ceil(months.length / 7));
    const asof = S.asof[ev.id] || ev.probe;
    let prev = -99;
    const marks = ev.steps.map(([d], i) => { const px = x(d); const lo = px - prev < 5; prev = px; return `<div class="mk ${lo ? 'lo' : ''}" style="left:${px}%"><b style="${lo ? 'left:2px' : ''}">${i + 1}</b></div>`; }).join('');
    return `<div class="tl">
      <div class="marks">${marks}<div class="cur" style="left:${x(asof)}%"></div></div>
      ${lane('What was knowable<br><small class="note">firm record</small>', truthSegs)}
      ${lane('What the vendor returns<br><small class="note">as-of query</small>', venSegs)}
      <div class="axis">${months.filter((_, i) => i % every === 0).map(d => `<span style="left:${x(d)}%">${shortDate(d)}</span>`).join('')}</div>
    </div>`;
  }
  function readoutHTML(ev) {
    const vrecs = D.vendorRecords(ev, S.modes[ev.id], S.uploaded);
    const asof = S.asof[ev.id] || ev.probe;
    const j = D.judge(ev, vrecs, asof, S.tol) || { cat: 'match', expected: undefined, got: undefined };
    const cat = D.CATS[j.cat];
    let cls = 'ok', title = 'Consistent on this date', body = 'The vendor returns exactly what was knowable on ' + D.fmtDate(asof) + '.';
    if (j.cat === 'latency') { cls = 'lag'; title = 'Recording lag within tolerance'; body = 'The vendor recorded the change ' + j.lag + ' day' + (j.lag === 1 ? '' : 's') + ' after it became effective, inside the ' + S.tol + '-day tolerance. A backtest on this date sees the old value, which is conservative, not look-ahead.'; }
    else if (cat.fail) {
      cls = 'bad'; title = cat.label + ' detected';
      body = S.modes[ev.id] === 'flawed' ? ev.flawText.replace('{date}', D.fmtDate(asof)) : j.cat === 'breach' ? 'The vendor took ' + j.lag + ' days to record the change, beyond the ' + S.tol + '-day tolerance.' : 'The vendor returned "' + (j.got ?? 'nothing') + '" where "' + (j.expected ?? 'nothing') + '" was knowable on ' + D.fmtDate(asof) + '.';
    }
    return `<div class="read">
        <div><span class="k">Backtest date</span><b>${D.fmtDate(asof)}</b></div>
        <div><span class="k">Knowable on that date</span><b>${esc(j.expected ?? 'No record yet')}</b></div>
        <div><span class="k">Vendor returns</span><b class="${cat.fail ? 'bad' : ''}">${esc(j.got ?? 'No record')}</b></div>
      </div>
      <div class="find ${cls}"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`;
  }

  function vPit() {
    const { pit } = X, ev = evById(S.ev), pe = pit.perEvent.find(p => p.id === ev.id);
    const [a, b] = ev.window, total = D.daysBetween(a, b);
    const asof = S.asof[ev.id] || ev.probe;
    const hasUp = S.uploaded && S.uploaded[ev.id];
    const failing = pit.checks.filter(c => D.CATS[c.cat].fail && (S.logEv === 'all' || c.event === S.logEv));
    const catRows = [['lookahead', 'Look-ahead bias'], ['mapping', 'Incorrect historical mappings'], ['restatement', 'Silent restatements'], ['survivorship', 'Survivorship gaps'], ['breach', 'Latency breaches'], ['mismatch', 'Other value mismatches'], ['latency', 'Lags within tolerance (pass)']];
    return `<div class="wrap band">
      <h1>Did the vendor know it then?</h1>
      <p class="lead">A backtest on any date may only use what was knowable that day. We hold a point-in-time record for six corporate events and replay the vendor's history against it. Switch each vendor history between incorrect and correct to see the validator respond.</p>
      <div class="pit">
        <div class="evs" role="list">${D.EVENTS.map(e => { const p = pit.perEvent.find(x => x.id === e.id); return `<button type="button" role="listitem" class="evb" data-ev="${e.id}" aria-current="${e.id === ev.id}"><b>${esc(e.title)}</b><small>${esc(e.entity)} · ${p.mode === 'pit' ? 'correct history' : p.mode === 'uploaded' ? 'uploaded history' : 'incorrect history'}</small>${evChip(p)}</button>`; }).join('')}</div>
        <section class="detail" aria-labelledby="evt">
          <div class="dh">
            <div><p class="k">${esc(ev.entity)} · ${esc(ev.field)}</p><h2 id="evt">${esc(ev.title)}</h2><p class="lead" style="margin-top:6px">${esc(ev.summary)}</p></div>
            <div class="seg" role="group" aria-label="Vendor history version">
              <button type="button" class="bad" data-mode="flawed" aria-pressed="${S.modes[ev.id] === 'flawed'}">Incorrect history</button>
              <button type="button" class="good" data-mode="pit" aria-pressed="${S.modes[ev.id] === 'pit'}">Correct history</button>
              ${hasUp ? `<button type="button" data-mode="uploaded" aria-pressed="${S.modes[ev.id] === 'uploaded'}">Uploaded</button>` : ''}
            </div>
          </div>
          <ol class="steps">${ev.steps.map(([d, t], i) => `<li><span class="pin">${i + 1}</span><b>${D.fmtDate(d)}</b>${esc(t)}</li>`).join('')}</ol>
          <div id="tl">${timelineHTML(ev)}</div>
          <div class="asof"><label for="asof">Move the backtest date</label><input type="range" id="asof" min="0" max="${total}" value="${D.daysBetween(a, asof)}" aria-valuetext="${D.fmtDate(asof)}"></div>
          <div id="readout">${readoutHTML(ev)}</div>
          <p class="note">Across its full history this event produced ${pe.checks} dated checks: ${pe.fails ? pe.fails + ' failed (' + esc(D.CATS[pe.cat].label.toLowerCase()) + ')' : 'all passed'}${pe.latency ? ', ' + pe.latency + ' within the latency tolerance' : ''}.</p>
        </section>
      </div>
    </div>
    <div class="wrap band">
      <div class="filters"><h2>Validation suite</h2>
        <div class="row">
          <label class="k" for="tol">Latency tolerance (days)</label><input type="number" id="tol" min="0" max="30" value="${S.tol}" style="width:80px">
          <label class="btn sm" for="f-pit">Upload vendor history</label><input class="sr" type="file" id="f-pit" accept=".csv,text/csv">
          <button class="btn sm" type="button" data-copy="pit">Copy sample history CSV</button>
          <button class="btn pri" type="button" id="run-suite">Run validation suite</button>
        </div></div>
      <p class="note" style="margin-top:6px">${S.lastRun ? 'Last run ' + esc(S.lastRun) + ' · ' : ''}${pit.total} checks across ${D.EVENTS.length} events: semi-annual dates from 2012, monthly from 2021, plus the day before, of and after every effective and recorded date.${S.upName ? ' Uploaded: ' + esc(S.upName) + '.' : ''}</p>
      <div class="suite">
        <div class="panel">
          <div class="acc"><span class="num ${pit.defects ? 'bad' : 'ok'}">${(pit.accuracy * 100).toFixed(1)}%</span><span class="k">validation accuracy<br>${pit.total - pit.failed} of ${pit.total} checks</span></div>
          <div class="cats">${catRows.map(([k, l]) => `<div><span>${l}</span><b class="${pit.counts[k] && D.CATS[k].fail ? 'bad' : ''}">${pit.counts[k]}</b></div>`).join('')}</div>
          <p class="note" style="margin-top:12px">Technical gate needs 95% accuracy and zero look-ahead, mapping, restatement or survivorship defects.</p>
        </div>
        <div>
          <h3>Failures by event</h3>
          <div style="margin-top:12px">${pit.perEvent.map(p => `<div class="evbar"><span>${esc(evById(p.id).title)}</span><span class="tr"><i style="width:${p.fails / p.checks * 100}%"></i></span><span class="${p.fails ? 'bad' : 'ok'}" style="text-align:right">${p.fails}/${p.checks}</span></div>`).join('')}</div>
          <div class="filters" style="margin-top:16px"><h3>Failed checks</h3>
            <select id="logev" aria-label="Filter failed checks" style="width:auto"><option value="all">All events</option>${D.EVENTS.map(e => `<option value="${e.id}" ${S.logEv === e.id ? 'selected' : ''}>${esc(e.title)}</option>`).join('')}</select></div>
          <div class="log">${failing.length ? `<table class="stack"><thead><tr><th>Event</th><th>Backtest date</th><th>Knowable</th><th>Vendor</th><th>Finding</th></tr></thead><tbody>${failing.slice(0, 200).map(c => `<tr><td>${esc(evById(c.event).title)}</td><td>${D.fmtDate(c.date)}</td><td>${esc(c.expected ?? '–')}</td><td class="bad">${esc(c.got ?? 'missing')}</td><td>${esc(D.CATS[c.cat].label)}</td></tr>`).join('')}</tbody></table>` : '<p style="padding:14px" class="ok">No failed checks.</p>'}</div>
        </div>
      </div>
    </div>`;
  }

  /* ---------- Economics ---------- */
  const FIELDS = [
    ['Value', [['research', 'Research value', '$k/yr, full incremental set', 100, true, 0, 8000], ['prob', 'Probability value is realised', '%', 5, true, 0, 100], ['horizon', 'Horizon', 'years', 1], ['rate', 'Discount rate', '%', 0.5]]],
    ['Vendor', [['feeAll', 'Licence, full dataset', '$k/yr', 50, true, 0, 4000], ['selMarkup', 'Carve-out price markup', '× per unit of scope', 0.1], ['selFloor', 'Carve-out minimum', '% of full licence', 5], ['exch', 'Exchange fees', '$k/yr, all venues', 25], ['integ', 'Integration', '$k one-time', 25], ['ops', 'Operations', '$k/yr', 25], ['ttv', 'Time to value', 'months', 1], ['remed', 'Remediation per defective event', '$k one-time', 5]]],
    ['Build', [['build', 'Engineering build', '$k one-time', 100], ['buildRun', 'Run team', '$k/yr', 50], ['buildMonths', 'Build time', 'months', 1], ['direct', 'Direct venue feeds', '$k/yr', 25], ['backfill', 'History purchase', '$k one-time', 50]]],
    ['Existing provider', [['existing', 'Legacy feed cost retirable', '$k/yr', 50], ['parallel', 'Parallel run before retiring', 'months', 1], ['extFee', 'Extension fee', '$k/yr', 25], ['extShare', 'Gap the extension covers', '% of incremental value', 5], ['extMonths', 'Extension lead time', 'months', 1]]],
    ['Sunk', [['evalFee', 'Evaluation fee', '$k, excluded from the decision', 10]]],
  ];
  function vEcon() {
    return `<div class="wrap band">
      <div id="econ-head"></div>
      <div class="econ">
        <form class="inputs" id="econ-form" onsubmit="return false">
          <div class="row"><div class="seg" role="group" aria-label="Scenario presets">${['base', 'bear', 'bull'].map(k => `<button type="button" data-preset="${k}" aria-pressed="${S.preset === k}">${k[0].toUpperCase() + k.slice(1)} case</button>`).join('')}</div></div>
          ${FIELDS.map(([g, fs]) => `<fieldset><legend>${g}</legend>${fs.map(([k, l, u, st, rng, mn, mx]) => `<div class="f"><label for="in-${k}">${l}<small>${u}</small></label><input type="number" id="in-${k}" data-p="${k}" step="${st}" min="0" value="${S.econ[k]}">${rng ? `<input type="range" data-p="${k}" data-r="1" min="${mn}" max="${mx}" step="${st}" value="${S.econ[k]}" aria-label="${l}">` : ''}</div>`).join('')}</fieldset>`).join('')}
        </form>
        <div class="out" id="econ-out"></div>
      </div>
    </div>`;
  }
  function econOut() {
    const { res, dec, ctx, sel, pit } = X, p = S.econ;
    const top = dec.top, choice = dec.choice;
    $('#econ-head').innerHTML = `<h1>${choice ? esc(choice.name) + ' clears the bar by ' + M(choice.npv) : 'No option clears the bar: continue with what we have'}</h1>
      <p class="lead">${choice ? 'Over ' + p.horizon + ' years at ' + p.rate + '%, ' + esc(choice.name.toLowerCase()) + ' needs ' + M(choice.hurdle) + ' a year of research value to break even; the model assumes ' + M(p.research) + ' at ' + p.prob + '% probability. Runner-up: ' + esc(dec.second.name.toLowerCase()) + ' at ' + M(dec.second.npv) + '.' : 'The best option, ' + esc(top.name.toLowerCase()) + ', loses ' + M(-top.npv) + '. It would need ' + M(top.hurdle) + ' a year of research value.'}${dec.close ? ' The top two are within 10% of each other: treat this as a close call.' : ''}</p>`;
    const maxAbs = Math.max(...res.map(r => Math.abs(r.npv)), 1);
    const sens = D.sensitivity(p, ctx, top.id, 0.25);
    const sMax = Math.max(...sens.map(s => Math.max(Math.abs(s.lo - s.base), Math.abs(s.hi - s.base))), 1);
    const wName = id => id === 'none' ? 'continue with existing' : D.STRATS.find(s => s.id === id).name.toLowerCase();
    const flipTxt = s => { const base = top.npv > 0 ? top.id : 'none'; const f = []; if (s.loWinner !== base) f.push('−25% → ' + wName(s.loWinner)); if (s.hiWinner !== base) f.push('+25% → ' + wName(s.hiWinner)); return f.length ? `<small class="flip">Decision flips: ${f.join('; ')}</small>` : `<small>${M(s.lo)} to ${M(s.hi)}</small>`; };
    $('#econ-out').innerHTML = `
      <section><h2>Net present value by strategy</h2>
        <div class="npv" style="margin-top:14px">${res.map(r => `<div class="nr ${choice && r.id === choice.id ? 'top' : ''}"><b>${r.name}</b><span class="tr"><span class="z" style="left:50%"></span><i style="${r.npv >= 0 ? 'left:50%' : 'right:50%'};width:${Math.abs(r.npv) / maxAbs * 50}%;background:${SCOL[r.id]}"></i></span><em class="${r.npv < 0 ? 'bad' : ''}">${M(r.npv)}</em></div>`).join('')}</div>
      </section>
      <section class="scroll"><table class="stack"><thead><tr><th>Strategy</th><th class="r">One-time</th><th class="r">Run / yr</th><th class="r">PV cost</th><th class="r">PV value</th><th class="r">Break-even value / yr</th><th class="r">Payback</th><th class="r">Live in</th></tr></thead><tbody>
        ${res.map(r => `<tr><td><b style="color:${SCOL[r.id]}">${r.name}</b><br><span class="note">${esc(r.note)}</span></td><td class="r">${M(r.oneTime)}</td><td class="r">${M(r.run)}</td><td class="r">${M(r.pvCost)}</td><td class="r">${M(r.pvValue)}</td><td class="r">${isFinite(r.hurdle) ? M(r.hurdle) : 'n/a'}</td><td class="r">${r.payback ? r.payback + ' mo' : 'beyond horizon'}</td><td class="r">${r.ttv} mo</td></tr>`).join('')}
      </tbody></table></section>
      <section><h2>Cumulative discounted cash flow</h2><svg id="chart" role="img" aria-label="Cumulative net present value by month for each strategy"></svg></section>
      <section><h2>What moves the ${choice ? esc(top.name.toLowerCase()) : 'best option\'s'} NPV</h2><p class="lead" style="margin-top:4px">Each input moved ±25%, everything else held.</p>
        <div class="torn" style="margin-top:14px">${sens.map(s => { const l = Math.min(s.lo, s.hi) - s.base, h = Math.max(s.lo, s.hi) - s.base; return `<div class="tn"><span>${s.label}</span><span class="tr"><i style="left:${50 + l / sMax * 50}%;width:${(h - l) / sMax * 50}%;background:${SCOL[top.id]};opacity:.8"></i><span class="z" style="left:50%"></span></span>${flipTxt(s)}</div>`; }).join('')}</div>
      </section>
      <p class="note">Linked inputs: selective and hybrid scope is ${pct(ctx.sel)} of incremental coverage (${sel.slices} slices, set on Coverage). Remediation is charged for ${pit.defects} defective point-in-time events. Buy all can retire ${pct(ctx.replaceable)} of the legacy feed. ${choice && choice.id === 'sel' ? 'Carve-out licence: ' + M(choice.selFee) + '/yr. ' : ''}The ${M(p.evalFee)} evaluation fee is sunk and excluded.</p>`;
    drawChart();
  }
  function drawChart() {
    const svg = $('#chart'); if (!svg) return;
    const W = svg.clientWidth || 600, H = svg.clientHeight || 280, L = 64, R = 112, T = 12, B = 28;
    const res = X.res, N = res[0].curve.length - 1;
    const all = res.flatMap(r => r.curve), lo = Math.min(0, ...all), hi = Math.max(0, ...all);
    const xs = m => L + m / N * (W - L - R), ys = v => T + (hi - v) / ((hi - lo) || 1) * (H - T - B);
    const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw || 1))), step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw);
    let g = '';
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) { g += `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="#26313b"/><text x="${L - 8}" y="${ys(v) + 4}" text-anchor="end" fill="#93a1ad" font-size="12">${M(v)}</text>`; }
    g += `<line x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}" stroke="#64727e"/>`;
    for (let y = 1; y <= N / 12; y++) g += `<text x="${xs(y * 12)}" y="${H - 8}" text-anchor="middle" fill="#93a1ad" font-size="12">Yr ${y}</text>`;
    const ends = res.map(r => ({ id: r.id, name: r.name, y: ys(r.curve[N]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    for (const r of res) g += `<polyline fill="none" stroke="${SCOL[r.id]}" stroke-width="${X.dec.choice && r.id === X.dec.choice.id ? 3 : 1.8}" points="${r.curve.map((v, m) => xs(m).toFixed(1) + ',' + ys(v).toFixed(1)).join(' ')}"/>`;
    for (const e of ends) g += `<text x="${W - R + 8}" y="${e.y + 4}" fill="${SCOL[e.id]}" font-size="13" font-weight="600">${e.name}</text>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = g;
  }
  const chartRO = new ResizeObserver(() => drawChart());

  /* ---------- Governance ---------- */
  function vGov() {
    const { gov, auto, top } = X, a = auto._sponsor;
    const autoSrc = { sponsor: ['coverage of sponsor funding below', '#governance'], coverage: ['Coverage', '#coverage'], technical: ['Point-in-time validator', '#point-in-time'], financial: ['Economics', '#economics'] };
    const h = gov.verdict === 'blocked' ? 'The purchase cannot proceed: ' + gov.failed.length + ' mandatory gate' + (gov.failed.length > 1 ? 's have' : ' has') + ' failed'
      : gov.verdict === 'waiting' ? 'No gate has failed; ' + gov.pending.length + ' approval' + (gov.pending.length > 1 ? 's' : '') + ' outstanding' : 'Every mandatory gate is approved: proceed to contract';
    const sum = a.signedAmt + S.sponsors.filter(s => s.status === 'pending').reduce((t, s) => t + (+s.amount || 0), 0);
    const scale = Math.max(sum, a.need, top.run, 1);
    return `<div class="wrap band">
      <h1>${esc(h)}</h1>
      <div class="gov-v ${gov.verdict}"><span class="chip ${verdictCls(gov.verdict)}">${verdictText(gov.verdict)}</span><span>${gov.approved} of ${gov.mandatory} mandatory gates approved.${gov.failed.length ? ' Failed: ' + esc(gov.failed.map(g => g.name).join(', ')) + '.' : ''}${gov.pending.length ? ' Pending: ' + esc(gov.pending.map(g => g.name).join(', ')) + '.' : ''}</span></div>
      <div class="gates">${gov.gates.map(g => `<div class="gate ${g.status === 'failed' ? 'failed' : ''}">
        <div><b>${esc(g.name)}</b><small>${esc(g.owner)} · ${g.mandatory ? 'mandatory' : 'advisory'}</small></div>
        <div class="d">${esc(g.detail)}</div>
        <div>${g.auto ? `<div class="auto">${statusChip(g.status)}<br>Automatic, from <a href="${autoSrc[g.id][1]}">${g.id === 'sponsor' ? 'sponsor commitments' : autoSrc[g.id][0]}</a></div>`
          : `<label class="sr" for="g-${g.id}">${esc(g.name)} status</label><select id="g-${g.id}" data-gate="${g.id}">${['not started', 'pending', 'approved', 'failed'].map(s => `<option value="${s}" ${g.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>`}</div>
      </div>`).join('')}</div>
    </div>
    <div class="wrap band">
      <div class="two">
        <section><h2>Sponsor commitments</h2>
          <p class="lead">Sponsors must fund 60% of the recommended strategy's run cost (${M(top.run)}/yr), so ${M(a.need)}/yr.</p>
          <div class="fund"><div class="tr"><i style="width:${a.signedAmt / scale * 100}%;background:var(--acc)"></i><i style="width:${(sum - a.signedAmt) / scale * 100}%;background:var(--pend)"></i><span class="need" style="left:${a.need / scale * 100}%"></span></div>
          <div class="legend"><span><i style="background:var(--acc)"></i>Signed ${M(a.signedAmt)}</span><span><i style="background:var(--pend)"></i>Pending ${M(sum - a.signedAmt)}</span><span><i style="background:var(--ink);width:3px"></i>Required ${M(a.need)}</span></div></div>
        </section>
        <section><h2>Path to contract</h2>
          <ol class="steps" style="grid-template-columns:minmax(0,1fr);margin-top:12px">${[['Sponsors sign', ['sponsor']], ['Technical and coverage case', ['technical', 'coverage']], ['Financial case', ['financial']], ['Legal, Compliance, InfoSec', ['legal', 'compliance', 'infosec']], ['Procurement signs contract', []]].map(([n, ids], i) => { const gs = gov.gates.filter(g => ids.includes(g.id)); const st = !ids.length ? (gov.verdict === 'ready' ? 'Ready' : 'Waiting on gates above') : gs.every(g => g.status === 'approved') ? 'Done' : gs.some(g => g.status === 'failed') ? 'Failed' : 'Open'; return `<li><span class="pin">${i + 1}</span><b>${n}</b><span class="${st === 'Failed' ? 'bad' : st === 'Done' || st === 'Ready' ? 'ok' : ''}">${st}</span></li>`; }).join('')}</ol>
        </section>
      </div>
      <div class="scroll" style="margin-top:20px"><table class="stack"><thead><tr><th>Business unit</th><th>Use case</th><th class="r">Commitment $k/yr</th><th>Status</th><th></th></tr></thead><tbody>
        ${S.sponsors.map(s => `<tr><td><input type="text" data-sp="${s.id}" data-f="unit" value="${esc(s.unit)}" aria-label="Business unit"></td><td><input type="text" data-sp="${s.id}" data-f="use" value="${esc(s.use)}" aria-label="Use case"></td><td class="r"><input type="number" data-sp="${s.id}" data-f="amount" value="${esc(s.amount)}" min="0" step="25" aria-label="Commitment" style="max-width:120px"></td><td><select data-sp="${s.id}" data-f="status" aria-label="Status">${['signed', 'pending', 'declined'].map(o => `<option ${s.status === o ? 'selected' : ''} value="${o}">${o[0].toUpperCase() + o.slice(1)}</option>`).join('')}</select></td><td><button class="btn sm" type="button" data-rmsp="${s.id}" aria-label="Remove ${esc(s.unit)}">Remove</button></td></tr>`).join('')}
      </tbody></table></div>
      <button class="btn sm" type="button" id="add-sp" style="margin-top:12px">Add sponsor</button>
    </div>`;
  }

  /* ---------- routing & render ---------- */
  const route = () => { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : 'overview'; };
  function render() {
    derive();
    const v = route();
    document.querySelectorAll('nav.tabs a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false'));
    const html = { overview: vOverview, coverage: vCoverage, 'point-in-time': vPit, economics: vEcon, governance: vGov }[v]();
    $('#view').innerHTML = html;
    if (v === 'economics') { econOut(); chartRO.disconnect(); chartRO.observe($('#chart')); }
    save();
  }
  function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }
  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

  /* ---------- files ---------- */
  function readFile(file, cb) { const r = new FileReader(); r.onload = () => cb(String(r.result)); r.readAsText(file); }
  function takeCoverage(which, file) {
    readFile(file, text => {
      if (which === 'ex') { S.exText = text; S.exName = file.name; } else { S.veText = text; S.veName = file.name; }
      S.sel = null; rerenderKeepScroll(); toast(file.name + ' loaded');
    });
  }
  function takePit(file) {
    readFile(file, text => {
      const p = D.parsePitCSV(text);
      if (!Object.keys(p.records).length) { toast(p.errors[0] || 'No usable rows'); return; }
      S.uploaded = p.records; S.upName = file.name;
      for (const id in p.records) S.modes[id] = 'uploaded';
      S.lastRun = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      rerenderKeepScroll(); toast(Object.keys(p.records).length + ' events loaded' + (p.errors.length ? ', ' + p.errors.length + ' rows skipped' : ''));
    });
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('button,[data-cell]'); if (!t) return;
    const d = t.dataset;
    if (d.copy) { copy(d.copy === 'memo' ? memo() : d.copy === 'ex' ? SAMP.existing : d.copy === 've' ? SAMP.vendor : SAMP.pit, d.copy === 'memo' ? 'Decision memo' : 'Sample CSV'); return; }
    if (d.sample) { if (d.sample === 'ex') { S.exText = SAMP.existing; S.exName = 'existing_coverage.csv (sample)'; } else { S.veText = SAMP.vendor; S.veName = 'vendor_coverage.csv (sample)'; } S.sel = null; }
    else if (d.cell) { const keys = d.cell.split(';'), set = new Set(X.keys), on = keys.every(k => set.has(k)); keys.forEach(k => on ? set.delete(k) : set.add(k)); S.sel = [...set]; }
    else if (d.covf) S.covFilter = d.covf;
    else if (d.scope) S.sel = d.scope === 'new' ? null : d.scope === 'all' ? X.cov.rows.filter(r => r.inc > 0).map(r => r.key) : [];
    else if (d.ev) S.ev = d.ev;
    else if (d.mode) S.modes[S.ev] = d.mode;
    else if (d.preset) { S.preset = d.preset; S.econ = Object.assign({}, D.ECON_DEFAULTS, D.PRESETS[d.preset]); }
    else if (d.rmsp) S.sponsors = S.sponsors.filter(s => s.id !== d.rmsp);
    else if (t.id === 'add-sp') S.sponsors.push({ id: 's' + Date.now(), unit: 'New business unit', use: 'Describe the use case', amount: 100, status: 'pending' });
    else if (t.id === 'run-suite') { S.lastRun = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); rerenderKeepScroll(); toast(X.pit.total + ' checks run: ' + X.pit.failed + ' failed'); return; }
    else if (t.id === 'reset-all') { S = fresh(); }
    else return;
    rerenderKeepScroll();
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'asof') {
      const ev = evById(S.ev); S.asof[ev.id] = D.addDays(ev.window[0], +t.value);
      t.setAttribute('aria-valuetext', D.fmtDate(S.asof[ev.id]));
      $('#tl').innerHTML = timelineHTML(ev); $('#readout').innerHTML = readoutHTML(ev); save(); return;
    }
    if (t.dataset.p) {
      const k = t.dataset.p, v = parseFloat(t.value); if (!Number.isFinite(v) || v < 0) return;
      S.econ[k] = v; S.preset = 'custom';
      document.querySelectorAll(`[data-p="${k}"]`).forEach(x => { if (x !== t) x.value = v; });
      document.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', 'false'));
      derive(); econOut(); save();
    }
  });
  document.addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (t.id === 'f-ex' || t.id === 'f-ve') { if (t.files[0]) takeCoverage(t.id.slice(2), t.files[0]); return; }
    if (t.id === 'f-pit') { if (t.files[0]) takePit(t.files[0]); return; }
    if (d.sel) { const set = new Set(X.keys); t.checked ? set.add(d.sel) : set.delete(d.sel); S.sel = [...set]; }
    else if (t.id === 'tol') { const v = parseInt(t.value, 10); if (!(v >= 0)) return; S.tol = v; }
    else if (t.id === 'logev') S.logEv = t.value;
    else if (d.gate) S.gates[d.gate] = t.value;
    else if (d.sp) { const s = S.sponsors.find(x => x.id === d.sp); if (!s) return; s[d.f] = d.f === 'amount' ? Math.max(0, +t.value || 0) : t.value; }
    else return;
    rerenderKeepScroll();
  });
  ['dragover', 'dragleave', 'drop'].forEach(type => document.addEventListener(type, e => {
    const z = e.target.closest && e.target.closest('[data-drop]'); if (!z) return;
    e.preventDefault();
    if (type === 'dragover') z.classList.add('drag');
    else { z.classList.remove('drag'); if (type === 'drop' && e.dataTransfer.files[0]) takeCoverage(z.dataset.drop, e.dataTransfer.files[0]); }
  }));
  document.addEventListener('keydown', e => {
    if (route() !== 'point-in-time' || e.target.matches('input,select,textarea')) return;
    const i = D.EVENTS.findIndex(x => x.id === S.ev);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const n = D.EVENTS[(i + (e.key === 'ArrowDown' ? 1 : D.EVENTS.length - 1)) % D.EVENTS.length]; if (document.activeElement && document.activeElement.dataset.ev) { e.preventDefault(); S.ev = n.id; rerenderKeepScroll(); const b = document.querySelector(`[data-ev="${n.id}"]`); if (b) b.focus(); } }
  });

  render();
}
