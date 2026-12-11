/* DataIQ UI. Reads engine.js (window.DIQ) and samples.js (window.DIQ_SAMPLES). */
{
  const D = window.DIQ, SAMP = window.DIQ_SAMPLES;
  const KEY = 'dataiq.v2';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const M = D.fmtMoney, pct = x => Math.round(x * 100) + '%';
  const fmtN = x => x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? Math.round(x / 1e3) + 'k' : String(Math.round(x));
  const SCOL = { all: 'var(--c-all)', sel: 'var(--c-sel)', build: 'var(--c-build)', hybrid: 'var(--c-hybrid)', extend: 'var(--c-extend)' };
  const VIEWS = ['overview', 'coverage', 'point-in-time', 'economics', 'governance', 'vendor-terms'];
  const clone = x => JSON.parse(JSON.stringify(x));

  /* ---------- state ---------- */
  const fresh = () => ({
    exText: SAMP.existing, veText: SAMP.vendor, exName: 'existing_coverage.csv (sample)', veName: 'vendor_coverage.csv (sample)',
    sel: null, covFilter: 'all', modes: Object.assign({}, D.DEFAULT_MODES), uploaded: null, upName: '', tol: 2,
    links: clone(D.LINK_DEFAULTS), econ: Object.assign({}, D.ECON_DEFAULTS), preset: 'base',
    gates: Object.assign({}, D.GATE_DEFAULTS), sponsors: clone(D.SPONSOR_DEFAULTS),
    terms: Object.assign({}, D.TERM_DEFAULTS), walk: {}, disc: { archive: true, answers: false },
    ev: 'tkr', asof: {}, logEv: 'all', lastRun: null,
  });
  let S = fresh();
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = Object.assign(fresh(), saved, { econ: Object.assign({}, D.ECON_DEFAULTS, saved.econ) }); } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };

  let X; // derived results
  function context(pit, links, sel, walk) {
    return { linkW: links.passWeight, scope: sel.shareOfIncremental, clean: pit.failed === 0, sponsors: S.sponsors.filter(s => s.status !== 'declined').length, veto: D.VETOES.some(v => S.gates[v] === 'failed'), walk: walk.any };
  }
  function derive() {
    const ex = D.loadCoverage(S.exText), ve = D.loadCoverage(S.veText);
    const cov = D.compareCoverage(ex.rows, ve.rows);
    const keys = S.sel || D.defaultSelection(cov);
    const sel = D.selectionStats(cov, keys);
    const pit = D.runValidation(S.modes, { tolerance: S.tol, uploaded: S.uploaded });
    const links = D.linkTest(S.links);
    const walk = D.walkAway(S.walk, S.terms, pit.failed === 0);
    const ctx = context(pit, links, sel, walk);
    const econ = D.evaluateStrategies(S.econ, ctx);
    const auto = D.autoGates({ sponsors: S.sponsors, choice: econ.choice, pit, links });
    const statuses = Object.assign({}, S.gates, { sponsor: auto.sponsor, technical: auto.technical, financial: auto.financial });
    const gov = D.evaluateGovernance(statuses, econ.choice.vendor);
    const stg = D.stages({ disc: Object.assign({ coverage: cov.rows.length > 0 }, S.disc), sponsors: S.sponsors, statuses, terms: S.terms, pit, links, econ, walk });
    const dec = D.decide({ cov, pit, links, econ, gov, p: S.econ, walk });
    const scen = [['If the vendor history passes', S.econ, Object.assign({}, ctx, { clean: true, walk: walk.list.length > (pit.failed ? 1 : 0) })]]
      .concat(['venue', 'archive'].map(k => [D.PRESETS[k].label, Object.assign({}, S.econ, D.PRESETS[k].set), ctx]))
      .map(([label, p, c]) => ({ label, name: D.evaluateStrategies(p, c).choice.name }));
    X = { ex, ve, cov, keys: new Set(keys), sel, pit, links, walk, ctx, econ, auto, statuses, gov, stg, dec, scen };
  }

  /* ---------- small UI pieces ---------- */
  const statusChip = s => {
    const m = { approved: ['ok', 'Approved'], failed: ['bad', 'Failed'], pending: ['wait', 'Pending'], 'not started': ['na', 'Not started'], 'not needed': ['na', 'Not needed'] }[s] || ['na', s];
    return `<span class="chip ${m[0]}">${m[1]}</span>`;
  };
  const verdictText = v => ({ blocked: 'Cannot proceed', waiting: 'Awaiting approvals', ready: 'Cleared for procurement', extend: 'No vendor purchase' }[v]);
  const verdictCls = v => ({ blocked: 'bad', waiting: 'wait', ready: 'ok', extend: 'na' }[v]);
  const stChip = (st, txt) => `<span class="chip ${st === 'na' ? 'na' : st}">${esc(txt)}</span>`;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800); }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied'); }
    catch (e) { toast('Copy was blocked by the browser'); }
  }

  /* ---------- Overview ---------- */
  function vOverview() {
    const { cov, sel, pit, links, dec, gov, econ, scen, stg, walk } = X, t = cov.totals, ch = econ.choice, p = S.econ;
    const on = a => a === 'Buy' ? ch.vendor : a === 'Build' ? ch.id === 'build' || ch.id === 'hybrid' : ch.id === 'extend';
    const vend = econ.opts.filter(o => o.id !== 'extend');
    const maxV = Math.max(...vend.map(o => Math.max(o.vsExtend.dv, o.vsExtend.need, 1)));
    const pipe = stg.map(s => [s.n + ' ' + s.name, s.out, s.state]).concat([['Approvals', gov.approved + ' of ' + gov.mandatory + ' mandatory', gov.failed.length ? 'bad' : gov.pending.length ? 'wait' : 'ok'], ['Live data', 'Separate decision, after history passes', 'na']]);
    const line = gov.verdict === 'extend'
      ? (ch.id === 'build' ? 'Build in-house; the vendor is not needed.' : 'Stay with Extend, keep building our identifier layer and point-in-time archive, and record why.')
      : dec.blockers.length ? dec.blockers.join(' · ') : 'Every mandatory gate is approved.';
    return `<div class="wrap band">
      <div class="hero">
        <section class="verdict ${ch.vendor || ch.id === 'build' ? '' : 'none'}" aria-labelledby="rec">
          <p class="k">Recommendation</p>
          <h1 id="rec">${esc(dec.headline)}</h1>
          <div class="answers" aria-label="Buy, build or continue">${['Buy', 'Build', 'Continue with existing'].map(a => `<span class="${on(a) ? 'on' : ''}">${a}</span>`).join('')}</div>
          <ul>${dec.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
          <div class="gate-line"><span class="chip ${verdictCls(gov.verdict)}">${verdictText(gov.verdict)}</span><span>${esc(line)}</span></div>
          <div class="row"><button class="btn pri" data-copy="memo" type="button">Copy decision memo</button>
          <span class="scen">${scen.map(s => `<span>${esc(s.label)} → <b>${esc(s.name)}</b></span>`).join(' · ')}</span></div>
        </section>
        <aside class="panel profile" aria-label="Vendor profile">
          <h2>Vendor profile</h2>
          <dl>
            <dt>Vendor</dt><dd>Global Market Data Provider</dd>
            <dt>Asset classes</dt><dd>${esc(t.assets.join(', '))}</dd>
            <dt>Historical coverage</dt><dd>${t.historyYears} years (${t.years[0]}–${t.years[1]})</dd>
            <dt>Exchanges</dt><dd>${t.vendorExchanges}</dd>
            <dt>Evaluation fee</dt><dd>${M(p.evalFee)} capped, ${p.evalCredit}% credited</dd>
            <dt>Existing coverage</dt><dd>${pct(t.coverage)}</dd>
            <dt>Business-unit sponsors</dt><dd>${S.sponsors.filter(s => s.status !== 'declined').length}</dd>
            <dt>Evaluation status</dt><dd>${gov.verdict === 'ready' ? 'Ready to contract' : walk.any ? 'Walk-away condition met' : 'In progress'}</dd>
          </dl>
          <p class="note" style="margin-top:12px">Built in every scenario, central budget: identifier layer on open standards and our own point-in-time archive, ${M(p.central)} one-time plus ${M(p.centralRun)} a year.</p>
        </aside>
      </div>
      <div class="pipe" aria-label="Decision points">${pipe.map(q => `<div class="${q[2]}"><b>${esc(q[0])}</b><span>${esc(q[1])}</span></div>`).join('')}</div>
      <div class="mods">
        <a class="mod" href="#coverage"><span class="k">Coverage &amp; overlap <span>Open</span></span>
          <span class="num">${pct(t.coverage)}</span><span>of the vendor's venue and history coverage is already held. ${pct(sel.shareOfVendor)} is new and in scope for a selective buy, across ${sel.exchanges} exchanges.</span></a>
        <a class="mod" href="#point-in-time"><span class="k">Validation <span>Open</span></span>
          <span class="num ${pit.failed ? 'bad' : 'ok'}">${pit.failed ? 'Hindsight' : 'Clean'}</span><span>${pit.failed ? pit.defects + ' of ' + D.EVENTS.length + ' events show hindsight, which fails the test outright.' : 'No hindsight across ' + pit.total + ' dated checks.'} ${links.pass} of ${links.rows.length} link types pass; ${links.inconclusive} inconclusive.</span></a>
        <a class="mod" href="#economics"><span class="k">Money test against Extend <span>Open</span></span>
          <div class="mini">${vend.map(o => `<div><span>${o.name}</span><span style="position:relative;height:8px;background:var(--p2)"><i style="position:absolute;left:0;width:${Math.max(0, o.vsExtend.dv) / maxV * 100}%;height:8px;background:${o.eligible ? SCOL[o.id] : 'var(--dim)'}"></i><i style="position:absolute;left:${Math.min(100, Math.max(0, o.vsExtend.need) / maxV * 100)}%;top:-3px;height:14px;width:2px;background:var(--ink)"></i></span><em class="${o.eligible && o.vsExtend.pass ? 'ok' : o.eligible ? 'bad' : ''}">${o.eligible ? (o.vsExtend.pass ? 'Clears' : 'Short') : 'Excluded'}</em></div>`).join('')}</div>
          <span class="note">Bar: extra countable value. Tick: ${p.hurdle}× the extra cost.</span></a>
        <a class="mod" href="#governance"><span class="k">Governance &amp; vendor terms <span>Open</span></span>
          <span class="num">${gov.approved}/${gov.mandatory}</span><span>mandatory gates approved. ${walk.any ? walk.list.length + ' walk-away condition' + (walk.list.length > 1 ? 's' : '') + ' met.' : 'No walk-away condition met.'}</span></a>
      </div>
    </div>`;
  }

  function memo() {
    const { cov, pit, links, dec, gov, econ, scen, walk } = X, p = S.econ;
    const L = ['DataIQ decision memo: Global Market Data Provider', ''];
    L.push('Recommendation: ' + dec.headline + '. Status: ' + verdictText(gov.verdict).toLowerCase() + '.', '', 'Why');
    dec.reasons.forEach(r => L.push('- ' + r));
    L.push('', 'Money test (' + p.hurdle + '× hurdle, $ thousands a year, ' + p.horizon + '-year average)');
    econ.opts.forEach(o => L.push('- ' + o.name + ': cost ' + M(o.cost) + ', countable value ' + M(o.value) + (o.id === 'extend' ? ' (default)' : o.eligible ? '; vs Extend needs ' + M(o.vsExtend.need) + ', delivers ' + M(o.vsExtend.dv) + (o.vsExtend.pass ? ' (clears)' : ' (short)') : '; excluded: ' + o.why)));
    L.push('', 'What would change the decision');
    scen.forEach(s => L.push('- ' + s.label + ': ' + s.name));
    if (walk.any) { L.push('', 'Walk-away conditions met'); walk.list.forEach(w => L.push('- ' + w)); }
    if (dec.blockers.length) { L.push('', 'Open items'); dec.blockers.forEach(b => L.push('- ' + b)); }
    L.push('', 'Coverage: ' + pct(cov.totals.coverage) + ' already held. Hindsight: ' + (pit.failed ? 'found in ' + pit.defects + ' events' : 'none') + '. Link types passing: ' + links.pass + ' of ' + links.rows.length + '.');
    L.push('Evaluation fee ' + M(p.evalFee) + ' tracked separately. Alpha noted, not counted. Figures are illustrative.');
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
      <p class="lead">Coverage is measured in instrument-years: instruments covered times years of history, for every exchange, asset class and instrument type. Venue and history coverage is also sold by incumbents, so this is the discovery check, not the case for buying: what could be new is dated links between related instruments, tested on the Validation page. Columns are exchange, mic, region, asset_class, instrument_type, start_year, end_year, instruments.</p>
      <div class="ups">${upCard('ex')}${upCard('ve')}</div>
      <div class="figs">
        <div class="fig"><p class="k">What do we already have?</p><span class="num">${fmtN(t.overlapIY)}</span><p>instrument-years duplicated in-house: ${pct(t.coverage)} of the vendor universe.</p></div>
        <div class="fig m"><p class="k">What is missing?</p><span class="num">${fmtN(t.incIY)}</span><p>${pct(t.vendorIY ? t.incIY / t.vendorIY : 0)} of the universe: ${fmtN(t.newIY)} on venues or asset classes we lack, ${fmtN(t.partialIY)} as history or breadth gaps.</p></div>
        <div class="fig a"><p class="k">What is genuinely incremental?</p><span class="num ok">${fmtN(sel.iy)}</span><p>${pct(sel.shareOfVendor)} of the universe in scope: ${sel.slices} slices on ${sel.exchanges} exchanges. Click map cells to change the selective scope.</p></div>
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
      <p class="lead">Scope sets what a selective buy would license. ${gaps.length} slices have a gap.</p>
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

  const vPit = () => vPitCore() + linksHTML();
  function vPitCore() {
    const { pit } = X, ev = evById(S.ev), pe = pit.perEvent.find(p => p.id === ev.id);
    const [a, b] = ev.window, total = D.daysBetween(a, b);
    const asof = S.asof[ev.id] || ev.probe;
    const hasUp = S.uploaded && S.uploaded[ev.id];
    const failing = pit.checks.filter(c => D.CATS[c.cat].fail && (S.logEv === 'all' || c.event === S.logEv));
    const catRows = [['lookahead', 'Look-ahead bias'], ['mapping', 'Incorrect historical mappings'], ['restatement', 'Silent restatements'], ['survivorship', 'Survivorship gaps'], ['breach', 'Latency breaches'], ['mismatch', 'Other value mismatches'], ['latency', 'Lags within tolerance (pass)']];
    return `<div class="wrap band">
      <h1>No hindsight: did the vendor know it then?</h1>
      <p class="lead">A backtest on any date may only use what was knowable that day. We hold a point-in-time record for six corporate events and replay the vendor's history against it. Any undisclosed hindsight fails the test outright, which removes every vendor option. Switch each vendor history between incorrect and correct to see the validator respond.</p>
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
      <div class="filters"><h2>Hindsight test log</h2>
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
          <p class="note" style="margin-top:12px">Any failed check fails the test outright. Corrections must be logged and versioned.</p>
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

  /* ---------- Validation: link accuracy & real gain ---------- */
  const pc = x => (x * 100).toFixed(1) + '%';
  function linksHTML() {
    const L = X.links;
    const oc = { pass: ['ok', 'Pass'], fail: ['bad', 'Fail'], inconclusive: ['wait', 'Inconclusive'] };
    const num = (r, f, w) => `<input type="number" min="0" step="1" data-link="${r.id}" data-f="${f}" value="${esc(r[f])}" aria-label="${esc(r.name + ' ' + f)}" style="width:${w || 84}px">`;
    return `<div class="wrap band">
      <div class="filters"><h2>Accuracy and real gain by link type</h2><button class="btn sm" type="button" id="reset-links">Reset sample results</button></div>
      <p class="lead">Blind sample weighted to hard cases. For each link type: how many vendor links are right (precision) and how many true links it finds (recall), judged on the low end of the 95% confidence range against targets agreed before testing. Inconclusive means more data, never an automatic pass. Only correct links our data and providers miss count as real gain; links nothing can check are not paid for.</p>
      <div class="figs">
        <div class="fig a"><p class="k">Value in link types that pass with real gain</p><span class="num ${L.passWeight ? 'ok' : 'bad'}">${pct(L.passWeight)}</span><p>${L.pass} pass, ${L.inconclusive} inconclusive, ${L.fail} fail. This share sets what Hybrid, Selective and Buy all deliver.</p></div>
        <div class="fig"><p class="k">New correct links</p><span class="num">${L.newLinks.toLocaleString('en-US')}</span><p>in passing types that our data and current providers miss.</p></div>
        <div class="fig m"><p class="k">Links not paid for</p><span class="num">${L.unpaid.toLocaleString('en-US')}</span><p>could not be checked against exchange or clearing-house notices.</p></div>
      </div>
      <div class="scroll" style="margin-top:18px"><table class="links"><thead><tr><th>Link type</th><th>Targets<br>precision / recall</th><th>Vendor links checked</th><th>Correct</th><th>True links in sample</th><th class="r">Precision<br>low end</th><th class="r">Recall<br>low end</th><th>Result</th><th>Already have</th><th class="r">Real gain</th><th>Unchecked</th><th>Value weight</th></tr></thead><tbody>
      ${L.rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td class="nw">${num(r, 'pt', 64)} / ${num(r, 'rt', 64)}</td><td>${num(r, 'checked')}</td><td>${num(r, 'correct')}</td><td>${num(r, 'gold')}</td>
        <td class="r ${r.P[0] * 100 >= r.pt ? 'ok' : r.P[1] * 100 < r.pt ? 'bad' : ''}">${pc(r.precision)}<br><span class="note">≥ ${pc(r.P[0])}</span></td>
        <td class="r ${r.R[0] * 100 >= r.rt ? 'ok' : r.R[1] * 100 < r.rt ? 'bad' : ''}">${pc(r.recall)}<br><span class="note">≥ ${pc(r.R[0])}</span></td>
        <td><span class="chip ${oc[r.outcome][0]}">${oc[r.outcome][1]}</span></td><td>${num(r, 'have')}</td><td class="r">${r.gain.toLocaleString('en-US')}<br><span class="note">${pct(r.gainShare)}</span></td><td>${num(r, 'unchecked', 70)}</td><td>${num(r, 'weight', 64)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="note" style="margin-top:10px">Sample results are illustrative. Option-to-underlying links carry the strictest target because a wrong link silently contaminates research; add sample size to resolve an inconclusive type.</p>
    </div>`;
  }

  /* ---------- Money test ---------- */
  const FIELDS = [
    ['Countable value', [['hours', 'Researcher hours saved', 'hours a month', 10, true, 0, 600], ['rate', 'Loaded cost of an hour', '$', 5], ['errors', 'Data errors avoided', 'a year', 1], ['errCost', 'Cost of an error', '$k each', 5], ['blocked', 'Blocked research unlocked', 'projects a year', 1], ['blockedVal', 'Value per project', '$k, agreed with sponsors', 5], ['alpha', 'Alpha upside', '$k a year, noted, not counted', 50]]],
    ['Model', [['hurdle', 'Hurdle multiple', '× the extra cost', 0.1], ['horizon', 'Horizon', 'years', 1], ['extendShare', 'Gap Extend can fill', '% of countable value', 5], ['archive', 'Needed history already in our archives', '%', 5, true, 0, 100], ['engineers', 'Engineers available for Build', '1 = yes, 0 = no', 1]]],
    ['Extend existing', [['extFee', 'Incumbent extension fees', '$k a year', 10], ['mapping', 'Internal mapping for gaps', '$k a year', 10], ['venue', 'Extra incumbent venue costs', '$k a year', 10, true, 0, 500]]],
    ['Build', [['buildEng', 'Engineering build', '$k one-time', 50], ['buildRun', 'Run team', '$k a year', 10], ['archiveFiles', 'Archived exchange files', '$k a year', 5]]],
    ['Hybrid', [['histFull', 'Vendor history, full price', '$k one-time; we buy only what we cannot rebuild', 50], ['updateFee', 'Yearly update fee', '$k a year', 10], ['integ', 'Integration', '$k one-time', 25], ['exch', 'Exchange fees', '$k a year', 10]]],
    ['Selective buy', [['selFee', 'Named-slice subscription', '$k a year', 10], ['idMap', 'Mapping to vendor identifiers', '$k a year', 10]]],
    ['Buy all', [['allFee', 'Full licence', '$k a year', 50], ['allExch', 'Exchange fees, all venues', '$k a year', 10], ['allOps', 'Operations', '$k a year', 10]]],
    ['Outside the comparison', [['central', 'Identifier layer and archive', '$k one-time, central budget, every scenario', 25], ['centralRun', 'Its running cost', '$k a year', 10], ['evalFee', 'Evaluation fee', '$k, capped, tracked separately', 10], ['evalCredit', 'Fee credited to a purchase', '%', 5]]],
  ];
  function vEcon() {
    return `<div class="wrap band">
      <div id="econ-head"></div>
      <div class="econ">
        <form class="inputs" id="econ-form" onsubmit="return false">
          <div class="seg" role="group" aria-label="Scenarios" style="flex-wrap:wrap">${Object.entries(D.PRESETS).map(([k, v]) => `<button type="button" data-preset="${k}" aria-pressed="${S.preset === k}">${esc(v.label)}</button>`).join('')}</div>
          ${FIELDS.map(([g, fs]) => `<fieldset><legend>${g}</legend>${fs.map(([k, l, u, st, rng, mn, mx]) => `<div class="f"><label for="in-${k}">${l}<small>${u}</small></label><input type="number" id="in-${k}" data-p="${k}" step="${st}" min="0" value="${S.econ[k]}">${rng ? `<input type="range" data-p="${k}" data-r="1" min="${mn}" max="${mx}" step="${st}" value="${S.econ[k]}" aria-label="${l}">` : ''}</div>`).join('')}</fieldset>`).join('')}
        </form>
        <div class="out" id="econ-out"></div>
      </div>
    </div>`;
  }
  function econOut() {
    const { econ, ctx, links, sel } = X, p = S.econ, ch = econ.choice, ext = econ.extend, V0 = econ.V0;
    const passed = econ.steps.filter(s => s.pass).pop();
    $('#econ-head').innerHTML = `<h1>${ch.id === 'extend' ? 'Stay with Extend existing' : esc(ch.name) + ' clears the ' + p.hurdle + '× money test'}</h1>
      <p class="lead">${passed ? esc(ch.name) + ' costs ' + M(passed.dc) + ' a year more than ' + esc(passed.from.name.toLowerCase()) + ', so it must deliver ' + M(passed.need) + ' of countable value; it delivers ' + M(passed.dv) + '.' : 'Extend is the default. No pricier option is both eligible and earns ' + p.hurdle + '× its extra cost in countable value.'} Countable value is researcher time, errors avoided and blocked research unlocked; engineering is already inside each option's cost, and alpha is noted but not counted.</p>`;
    const vend = econ.opts.filter(o => o.id !== 'extend');
    const maxV = Math.max(...vend.map(o => Math.max(Math.abs(o.vsExtend.dv), o.vsExtend.need, 1)));
    const flips = D.flips(p, ctx);
    const fv = f => f.unit === '×' ? f.hit.value.toFixed(2) + '×' : f.unit === '%' ? Math.round(f.hit.value) + '%' : f.unit.startsWith('$') ? M(f.hit.value) : Math.round(f.hit.value) + ' ' + f.unit;
    const now = f => f.unit === '×' ? f.now + '×' : f.unit === '%' ? f.now + '%' : f.unit.startsWith('$') ? M(f.now) : f.now + ' ' + f.unit;
    const c = econ.ceiling;
    $('#econ-out').innerHTML = `
      <section><h2>Step up from the cheapest option that passes</h2>
        <div class="ladder">${(() => { const el = econ.opts.filter(o => o.eligible).sort((a, b) => a.cost - b.cost); return `<div class="lr"><span class="chip ok">Start</span><span><b>${esc(el[0].name)}</b>: the cheapest eligible option, ${M(el[0].cost)} a year</span></div>`; })()}
        ${econ.steps.map(s => `<div class="lr"><span class="chip ${s.pass ? 'ok' : 'bad'}">${s.pass ? 'Clears' : 'Short'}</span><span><b>${esc(s.to.name)}</b> vs ${esc(s.from.name.toLowerCase())}: ${s.dc >= 0 ? M(s.dc) + ' a year more' : M(-s.dc) + ' a year less'}, ${s.dv > 0 ? 'needs ' + M(Math.max(0, s.need)) + ', delivers ' + M(s.dv) : 'adds no countable value'}</span></div>`).join('')}
        ${econ.opts.filter(o => !o.eligible).map(o => `<div class="lr"><span class="chip na">Excluded</span><span><b>${esc(o.name)}</b>: ${esc(o.why)}</span></div>`).join('')}</div>
      </section>
      <section><h2>Extra countable value against Extend</h2><p class="lead" style="margin-top:4px">Bar: what each option adds over Extend. Tick: ${p.hurdle}× its extra cost, the value it must reach.</p>
        <div class="npv" style="margin-top:14px">${vend.map(o => `<div class="nr ${o.id === ch.id ? 'top' : ''}"><b>${o.name}</b><span class="tr" style="background:var(--p2);border-radius:3px"><i style="left:0;width:${Math.max(0, o.vsExtend.dv) / maxV * 100}%;background:${o.eligible ? SCOL[o.id] : 'var(--dim)'}"></i><span class="z" style="left:${Math.min(100, Math.max(0, o.vsExtend.need) / maxV * 100)}%;border-left:2px solid var(--ink)"></span></span><em class="${!o.eligible ? '' : o.vsExtend.pass ? 'ok' : 'bad'}">${o.eligible ? M(o.vsExtend.dv) : 'Excluded'}</em></div>`).join('')}</div>
      </section>
      <section class="scroll"><table class="stack"><thead><tr><th>Option</th><th class="r">Full cost / yr</th><th class="r">${p.horizon}-yr total</th><th class="r">Countable value / yr</th><th class="r">Extra cost vs Extend</th><th class="r">Needs</th><th class="r">Extra value</th></tr></thead><tbody>
        ${econ.opts.map(o => `<tr><td><b style="color:${SCOL[o.id]}">${o.name}</b>${o.id === ch.id ? ' <span class="chip ok">Recommended</span>' : ''}<br><span class="note">${o.lines.map(l => esc(l[0]) + ' ' + M(l[1])).join(' · ')}</span></td><td class="r">${M(o.cost)}</td><td class="r">${M(o.total)}</td><td class="r">${M(o.value)}</td><td class="r">${o.id === 'extend' ? '–' : M(o.vsExtend.dc)}</td><td class="r">${o.id === 'extend' ? '–' : M(Math.max(0, o.vsExtend.need))}</td><td class="r ${o.id === 'extend' ? '' : o.vsExtend.pass ? 'ok' : 'bad'}">${o.id === 'extend' ? '–' : M(o.vsExtend.dv)}</td></tr>`).join('')}
      </tbody></table></section>
      <div class="two">
        <section><h2>Countable value</h2>
          <div class="cats" style="margin-top:8px">
            <div><span>Researcher time: ${p.hours} h/month × $${p.rate}</span><b>${M(V0.hours)}</b></div>
            <div><span>Errors avoided: ${p.errors} × ${M(p.errCost)}</span><b>${M(V0.errors)}</b></div>
            <div><span>Blocked research unlocked: ${p.blocked} × ${M(p.blockedVal)}</span><b>${M(V0.blocked)}</b></div>
            <div><span><b>Full countable value a year</b></span><b>${M(econ.V)}</b></div>
            <div><span class="note">Alpha upside, noted, not counted</span><span class="note">${M(p.alpha)}</span></div>
          </div>
          <p class="note" style="margin-top:10px">Extend delivers ${p.extendShare}%. Build delivers what our archives can rebuild (${p.archive}% of history). Vendor options deliver the ${pct(links.passWeight)} in link types that pass with real gain; Selective only its ${pct(sel.shareOfIncremental)} scope from Coverage.</p>
        </section>
        <section><h2>What flips the decision</h2>
          <div class="cats" style="margin-top:8px">${flips.map(f => `<div><span>${esc(f.label)} <span class="note">now ${now(f)}</span></span>${f.hit ? `<b class="flip">at ${fv(f)} → ${esc(f.hit.to.name)}</b>` : '<span class="note">no change in range</span>'}</div>`).join('')}</div>
        </section>
      </div>
      <div class="two">
        <section class="panel"><h3>Counter-offer ceiling</h3>
          <p style="margin-top:8px">${esc(c.option.name)} passes against Extend at up to <b>${M(c.cost)}</b> a year in total, which leaves at most <b>${M(c.vendorFees)}</b> a year for the vendor's own fees (quoted: ${M(c.option.vendorCost)}).</p>
          <p class="note" style="margin-top:6px">${c.cut > 0 ? 'The quote breaks the money test: make one counter-offer ' + M(c.cut) + ' a year lower, otherwise stay with Extend.' : 'The current quote is inside the ceiling.'}</p></section>
        <section class="panel"><h3>Tracked separately</h3>
          <p style="margin-top:8px">Evaluation fee ${M(p.evalFee)}, capped; ${p.evalCredit}% credited if we buy, so its net cost is ${M(econ.evalNet)}. The identifier layer and archive (${M(p.central)} plus ${M(p.centralRun)} a year) are centrally funded and built in every scenario, so they do not change the ranking.</p></section>
      </div>`;
  }

  /* ---------- Governance ---------- */
  function vGov() {
    const { gov, stg, econ, auto } = X, p = S.econ, ch = econ.choice;
    const live = S.sponsors.filter(s => s.status !== 'declined'), claimed = live.reduce((t, s) => t + (+s.claimed || 0), 0) || 1;
    const purchaseCost = ch.vendor ? ch.cost : econ.opts.find(o => o.id === 'hybrid').cost;
    const h = gov.verdict === 'extend' ? (ch.id === 'build' ? 'No vendor purchase: Build in-house' : 'No vendor purchase: stay with Extend and record why')
      : gov.verdict === 'blocked' ? 'The purchase cannot proceed: ' + gov.failed.length + ' mandatory gate' + (gov.failed.length > 1 ? 's have' : ' has') + ' failed'
      : gov.verdict === 'waiting' ? 'No gate has failed; ' + gov.pending.length + ' approval' + (gov.pending.length > 1 ? 's' : '') + ' outstanding' : 'Every mandatory gate is approved: proceed to contract';
    const path = !live.length ? 'No sponsor commits: stop and stay with Extend.' : live.length === 1 ? 'One sponsor: it may fund a narrow purchase alone, after the same technical, commercial and compliance tests.' : live.length + ' sponsors: a shared purchase, funded in proportion to the value each claims.';
    const src = { sponsor: '#governance', technical: '#point-in-time', financial: '#economics' };
    return `<div class="wrap band">
      <h1>${esc(h)}</h1>
      <div class="gov-v ${gov.verdict === 'extend' ? 'waiting' : gov.verdict}"><span class="chip ${verdictCls(gov.verdict)}">${verdictText(gov.verdict)}</span><span>${gov.approved} of ${gov.mandatory} mandatory gates approved.${gov.failed.length ? ' Failed: ' + esc(gov.failed.map(g => g.name).join(', ')) + '.' : ''}${gov.pending.length ? ' Pending: ' + esc(gov.pending.map(g => g.name).join(', ')) + '.' : ''}</span></div>
      <h2 style="margin-top:28px">Decision points</h2>
      <div class="stg">${stg.map(s => `<div class="st ${s.state}"><div class="row" style="justify-content:space-between"><b>${s.n}. ${esc(s.name)}</b>${stChip(s.state, s.state === 'ok' ? 'Done' : s.state === 'bad' ? 'Stop' : s.state === 'wait' ? 'Open' : 'Later')}</div><span class="note">${esc(s.when)}</span><p>${esc(s.out)}</p>
        ${s.items ? `<ul class="chk">${s.items.map(([t, v], i) => `<li>${i === 1 || i === 2 ? `<label><input type="checkbox" data-disc="${i === 1 ? 'archive' : 'answers'}" ${v ? 'checked' : ''}> ${esc(t)}</label>` : `<span class="${v ? 'ok' : 'bad'}">${v ? 'Done' : 'Open'}</span> ${esc(t)}`}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>
      <p class="note" style="margin-top:10px">Live data is a separate decision: if the historical test passes, a 3 to 6 month side-by-side trial on 2 or 3 priority venues against direct exchange feeds, judged on delay, uptime, recovery, missing ticks, symbol mapping, peak-day behaviour and full cost.</p>
      <h2 style="margin-top:28px">Gates</h2>
      <div class="gates">${gov.gates.map(g => `<div class="gate ${g.status === 'failed' ? 'failed' : ''}">
        <div><b>${esc(g.name)}</b><small>${esc(g.owner)} · ${g.mandatory ? 'mandatory' : 'advisory'}</small></div>
        <div class="d">${esc(g.detail)}</div>
        <div>${g.auto ? `<div class="auto">${statusChip(g.status)}<br>Automatic, from <a href="${src[g.id]}">${g.id === 'sponsor' ? 'sponsors below' : g.id === 'technical' ? 'Validation' : 'Money test'}</a></div>`
          : `<label class="sr" for="g-${g.id}">${esc(g.name)} status</label><select id="g-${g.id}" data-gate="${g.id}">${['not started', 'pending', 'approved', 'failed'].map(s => `<option value="${s}" ${g.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>`}</div>
      </div>`).join('')}</div>
      <p class="note" style="margin-top:10px">When people disagree: Legal, Compliance and InfoSec first, then data integrity, then engineering cost, then the commercial case. No sponsor can override a failed sign-off.</p>
    </div>
    <div class="wrap band">
      <h2>Sponsors and who pays</h2>
      <p class="lead">${esc(path)} Business units fund the evaluation and any purchase in proportion to the value they claim, so overstating value costs them money. The central budget pays for the identifier layer and archive.</p>
      <div class="scroll" style="margin-top:14px"><table class="stack"><thead><tr><th>Business unit</th><th>Use case</th><th>Written test</th><th class="r">Claimed value $k/yr</th><th>Status</th><th class="r">Pays</th><th></th></tr></thead><tbody>
        ${S.sponsors.map(s => { const sh = s.status === 'declined' ? 0 : (+s.claimed || 0) / claimed; return `<tr><td><input type="text" data-sp="${s.id}" data-f="unit" value="${esc(s.unit)}" aria-label="Business unit"></td><td><input type="text" data-sp="${s.id}" data-f="use" value="${esc(s.use)}" aria-label="Use case"></td><td><input type="text" data-sp="${s.id}" data-f="test" value="${esc(s.test)}" aria-label="Written test"></td><td class="r"><input type="number" data-sp="${s.id}" data-f="claimed" value="${esc(s.claimed)}" min="0" step="25" aria-label="Claimed value" style="max-width:110px"></td><td><select data-sp="${s.id}" data-f="status" aria-label="Status">${['signed', 'pending', 'declined'].map(o => `<option ${s.status === o ? 'selected' : ''} value="${o}">${o[0].toUpperCase() + o.slice(1)}</option>`).join('')}</select></td><td class="r nw">${pct(sh)}<br><span class="note">${M(sh * p.evalFee)} eval · ${M(sh * purchaseCost)}/yr</span></td><td><button class="btn sm" type="button" data-rmsp="${s.id}" aria-label="Remove ${esc(s.unit)}">Remove</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <button class="btn sm" type="button" id="add-sp" style="margin-top:12px">Add sponsor</button>
      <p class="note" style="margin-top:8px">Annual share shown against ${esc(ch.vendor ? ch.name : 'Hybrid')} at ${M(purchaseCost)} a year. ${auto._s.signed} signed sponsor${auto._s.signed === 1 ? '' : 's'}.</p>
    </div>`;
  }

  /* ---------- Vendor terms ---------- */
  function vTerms() {
    const { walk, econ } = X, c = econ.ceiling;
    const agreed = D.TERMS.filter(t => ['ideal', 'fallback', 'must'].includes(S.terms[t.id])).length;
    const opts = [['open', 'Not agreed'], ['ideal', 'Ideal agreed'], ['fallback', 'Fall-back agreed'], ['must', 'Must-have only'], ['refused', 'Must-have refused']];
    return `<div class="wrap band">
      <h1>${walk.any ? 'Walk away: ' + walk.list.length + ' condition' + (walk.list.length > 1 ? 's' : '') + ' met' : agreed + ' of ' + D.TERMS.length + ' terms agreed; no walk-away condition met'}</h1>
      <p class="lead">The vendor will not rewrite its master agreement, so we accept it and negotiate the order form, the evaluation terms and, if allowed, a side letter. Our leverage is modest but real: Extend is a genuine alternative, and the coverage map shows exactly what we already hold. In return we offer a fast decision and expert product feedback, not promises of volume.</p>
      <div class="scroll" style="margin-top:18px"><table class="stack"><thead><tr><th>Ask</th><th>Ideal</th><th>Fall-back</th><th>Must have</th><th>Status</th></tr></thead><tbody>
        ${D.TERMS.map(t => `<tr class="${S.terms[t.id] === 'refused' ? 'refused' : ''}"><td><b>${esc(t.ask)}</b></td><td>${esc(t.ideal)}</td><td>${esc(t.fallback)}</td><td>${esc(t.must)}</td><td><select data-term="${t.id}" aria-label="${esc(t.ask)} status">${opts.map(([v, l]) => `<option value="${v}" ${S.terms[t.id] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>
    </div>
    <div class="wrap band">
      <div class="two">
        <section><h2>Walk away if</h2>
          <ul class="chk" style="margin-top:12px">${D.WALK.map(w => `<li>${w.auto ? `<span class="${walk.hit[w.id] ? 'bad' : 'ok'}">${walk.hit[w.id] ? 'Met' : 'Clear'}</span> ${esc(w.text)} <span class="note">automatic</span>` : `<label><input type="checkbox" data-walk="${w.id}" ${walk.hit[w.id] ? 'checked' : ''}> ${esc(w.text)}</label>`}</li>`).join('')}
          <li><span class="${c.cut > 0 ? 'bad' : 'ok'}">${c.cut > 0 ? 'Met' : 'Clear'}</span> The price breaks the ceiling <span class="note">automatic: one counter-offer at ${M(c.vendorFees)} a year, then stay with Extend</span></li></ul>
          ${walk.refused.length ? `<p class="bad" style="margin-top:10px">Refused must-haves: ${esc(walk.refused.map(t => t.ask).join(', '))}.</p>` : ''}
        </section>
        <section><h2>Order of talks</h2>
          <ol class="steps" style="grid-template-columns:minmax(0,1fr);margin-top:12px">${['Agree our non-negotiables internally first', 'Ask the vendor for information before discussing price', 'Set the evaluation scope from the coverage map', 'Negotiate the purchase only on what passed', 'Lock in expansion options while we still have leverage: pre-priced further venues for 12 to 18 months', 'Sign, or stay with Extend and record why'].map((t, i) => `<li><span class="pin">${i + 1}</span><b>${esc(t)}</b></li>`).join('')}</ol>
          <p class="note" style="margin-top:12px">If it succeeds: one relationship owner, quarterly usage and defect reviews, product feedback, prompt payment and clean usage reporting, so renewals rest on measured value. Whatever the outcome, the firm keeps this test kit for the next dataset.</p>
        </section>
      </div>
    </div>`;
  }

  /* ---------- routing & render ---------- */
  const route = () => { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : 'overview'; };
  function render() {
    derive();
    const v = route();
    document.querySelectorAll('nav.tabs a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false'));
    $('#view').innerHTML = { overview: vOverview, coverage: vCoverage, 'point-in-time': vPit, economics: vEcon, governance: vGov, 'vendor-terms': vTerms }[v]();
    if (v === 'economics') econOut();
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
    else if (d.preset) { S.preset = d.preset; S.econ = Object.assign({}, D.ECON_DEFAULTS, D.PRESETS[d.preset].set); }
    else if (d.rmsp) S.sponsors = S.sponsors.filter(s => s.id !== d.rmsp);
    else if (t.id === 'add-sp') S.sponsors.push({ id: 's' + Date.now(), unit: 'New business unit', use: 'Describe the use case', test: '', claimed: 100, status: 'pending' });
    else if (t.id === 'reset-links') S.links = clone(D.LINK_DEFAULTS);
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
      S.econ[k] = k === 'engineers' ? (v > 0 ? 1 : 0) : v; S.preset = 'custom';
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
    else if (d.term) S.terms[d.term] = t.value;
    else if (d.walk) S.walk[d.walk] = t.checked;
    else if (d.disc) S.disc[d.disc] = t.checked;
    else if (d.link) { const r = S.links.find(x => x.id === d.link); const v = parseFloat(t.value); if (!r || !(v >= 0)) return; r[d.f] = v; }
    else if (d.sp) { const s = S.sponsors.find(x => x.id === d.sp); if (!s) return; s[d.f] = d.f === 'claimed' ? Math.max(0, +t.value || 0) : t.value; }
    else return;
    rerenderKeepScroll();
  });
  ['dragover', 'dragleave', 'drop'].forEach(type => document.addEventListener(type, e => {
    const z = e.target.closest && e.target.closest('[data-drop]'); if (!z) return;
    e.preventDefault();
    if (type === 'dragover') z.classList.add('drag');
    else { z.classList.remove('drag'); if (type === 'drop' && e.dataTransfer.files[0]) takeCoverage(z.dataset.drop, e.dataTransfer.files[0]); }
  }));

  render();
}
