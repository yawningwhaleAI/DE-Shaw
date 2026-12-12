/* DataIQ UI. Reads engine.js (window.DIQ) and samples.js (window.DIQ_SAMPLES). */
{
  const D = window.DIQ, SAMP = window.DIQ_SAMPLES;
  const KEY = 'dataiq.v3';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = x => Math.round(x * 100) + '%';
  const usd = x => (x < 0 ? '−' : '') + '$' + Math.round(Math.abs(x)).toLocaleString('en-US');
  const A = D.approx; // "≈ $263k"
  const fmtN = x => x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? Math.round(x / 1e3) + 'k' : String(Math.round(x));
  const SCOL = { all: 'var(--c-all)', sel: 'var(--c-sel)', build: 'var(--c-build)', hybrid: 'var(--c-hybrid)', extend: 'var(--c-extend)' };
  const VIEWS = ['overview', 'coverage', 'point-in-time', 'economics', 'governance', 'vendor-terms'];
  const clone = D.clone;

  /* ---------- state: the document's base case by default ---------- */
  const fresh = () => D.freshState(SAMP);
  let S = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) S = Object.assign(fresh(), saved, { econ: Object.assign({}, D.ECON_DEFAULTS, saved.econ) });
  } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };
  const custom = () => { S.scenario = 'custom'; };

  let X; // derived results
  const derive = () => { X = D.evaluateAll(S); };

  /* Self-tests against the document's numbers (±$1), reported in the console. */
  const SELF = D.selfTest();
  if (window.console) {
    const bad = SELF.filter(t => !t.ok);
    console.info('DataIQ self-tests: ' + (SELF.length - bad.length) + ' of ' + SELF.length + ' pass');
    if (console.table) console.table(SELF.map(t => ({ test: t.name, got: Math.round(t.got * 100) / 100, want: t.want, ok: t.ok })));
    if (bad.length) console.warn('Self-tests failing: ' + bad.map(t => t.name).join(', '));
  }

  /* ---------- small UI pieces ---------- */
  const statusChip = s => {
    const m = { approved: ['ok', 'Approved'], failed: ['bad', 'Failed'], pending: ['wait', 'Pending'], 'not started': ['na', 'Not started'], 'not needed': ['na', 'Not needed'] }[s] || ['na', s];
    return `<span class="chip ${m[0]}">${m[1]}</span>`;
  };
  const verdictText = v => ({ blocked: 'Cannot proceed', waiting: 'Awaiting approvals', ready: 'Cleared for procurement', extend: 'No vendor purchase' }[v]);
  const verdictCls = v => ({ blocked: 'bad', waiting: 'wait', ready: 'ok', extend: 'na' }[v]);
  const stChip = (st, txt) => `<span class="chip ${st === 'na' ? 'na' : st}">${esc(txt)}</span>`;
  const sec = n => `<p class="k sec">${['', 'Section 1 · Value &amp; Evaluation', 'Section 2 · Internal Alignment &amp; Governance', 'Section 3 · Vendor Strategy'][n]}</p>`;
  /* Citations: numbers refer to the 14 sources in the footer panel. */
  function cite(...ns) {
    const run = ns.length > 2 && ns.every((n, i) => !i || n === ns[i - 1] + 1);
    const one = (label, list) => `<a href="#" class="cite" data-src="${list.join(',')}" title="${esc(list.map(n => D.SOURCES[n - 1].title).join('; '))}">[${label}]</a>`;
    return '<sup>' + (run ? one(ns[0] + '–' + ns[ns.length - 1], ns) : ns.map(n => one(n, [n])).join('')) + '</sup>';
  }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800); }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied'); }
    catch (e) { toast('Copy was blocked by the browser'); }
  }
  const evalLine = () => {
    const st = S.terms.eval, E = A(S.econ.E).replace('≈ ', '');
    if (st === 'refused') return E + ': uncapped or renews automatically, so walk away';
    if (st === 'fallback') return E + ', capped and half credited (fallback) · ideal: fully credited';
    if (st === 'ideal') return E + ', capped and fully credited (ideal) · fallback: half credited';
    return E + ', capped; credit not yet agreed · ideal: fully credited · fallback: half credited';
  };
  const ceilingText = c => c.possible
    ? 'Counter-offer once at up to ' + usd(c.oneTime) + ' one-time + ' + usd(c.annual) + '/year; if refused, stay with Extend.'
    : 'No vendor price passes the money test, so do not counter-offer: stay with Extend.';
  const researchBet = () => !X.econ.choice.vendor && X.committed.some(s => +s.alpha > 0);

  /* ---------- Overview ---------- */
  function vOverview() {
    const { cov, sel, pit, links, dec, gov, econ, stg, walk, outcome } = X, t = cov.totals, ch = econ.choice;
    const on = a => a === 'Buy' ? ch.vendor : a === 'Build' ? ch.id === 'build' || ch.id === 'hybrid' : ch.id === 'extend';
    const pipe = stg.map(s => [s.n + ' ' + s.name, s.out, s.state]).concat([
      ['Approvals', gov.approved + ' of ' + gov.mandatory + ' mandatory', gov.failed.length ? 'bad' : gov.pending.length ? 'wait' : 'ok'],
      ['Live data', X.histPass ? 'Real-time trial unlocked; separate decision' : 'Locked until the historical test passes', X.histPass ? 'wait' : 'na']]);
    const line = gov.verdict === 'extend'
      ? (ch.id === 'build' ? 'Build in-house; the vendor is not needed.' : 'Stay with Extend, keep building our identifier layer and point-in-time archive, and record why.')
      : dec.blockers.length ? dec.blockers.join(' · ') : 'Every mandatory gate is approved.';
    const sorted = econ.opts.slice().sort((a, b) => a.eac - b.eac), maxE = Math.max(...sorted.map(o => o.eac));
    return `<div class="wrap band">
      <div class="presets" role="group" aria-label="Scenarios from the case document">
        <span class="k">Scenarios from the document</span>
        <div class="pre">${D.SCENARIOS.map(sc => `<button type="button" data-scen="${sc.id}" aria-pressed="${S.scenario === sc.id}"><b>${esc(sc.label)}</b><small>${esc(sc.note)} → ${esc(sc.expect)}</small></button>`).join('')}</div>
        ${S.scenario === 'custom' ? '<p class="note">Inputs changed by hand: no preset is active.</p>' : ''}
      </div>
      <div class="hero">
        <section class="verdict ${ch.vendor || ch.id === 'build' ? '' : 'none'}" aria-labelledby="rec">
          <p class="k">Recommendation</p>
          <h1 id="rec">${esc(outcome)}</h1>
          <div class="answers" aria-label="Buy, build or continue">${['Buy', 'Build', 'Continue with existing'].map(a => `<span class="${on(a) ? 'on' : ''}">${a}</span>`).join('')}</div>
          <ul>${dec.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
          ${econ.ceiling ? `<div class="card-c"><b>Counter-offer ceiling</b><span>${esc(ceilingText(econ.ceiling))}</span></div>` : ''}
          ${researchBet() ? `<div class="card-c bet"><b>Research bet available</b><span>Small, time-boxed purchase funded by its sponsors, reviewed after 12 months, every veto intact.</span></div>` : ''}
          <div class="gate-line"><span class="chip ${verdictCls(gov.verdict)}">${verdictText(gov.verdict)}</span><span>${esc(line)}</span></div>
          <div class="row"><button class="btn pri" data-copy="memo" type="button">Copy decision memo</button></div>
        </section>
        <aside class="panel profile" aria-label="Vendor profile">
          <h2>Vendor profile</h2>
          <dl>
            <dt>Vendor</dt><dd>Global Market Data Provider</dd>
            <dt>Asset classes</dt><dd>${esc(t.assets.join(', '))}</dd>
            <dt>Historical coverage</dt><dd>${t.historyYears} years (${t.years[0]}–${t.years[1]})</dd>
            <dt>Exchanges</dt><dd>${t.vendorExchanges}</dd>
            <dt>Evaluation fee</dt><dd>${esc(evalLine())}</dd>
            <dt>Existing coverage</dt><dd>${pct(t.coverage)}</dd>
            <dt>Business-unit sponsors</dt><dd>${X.committed.length}</dd>
            <dt>Evaluation status</dt><dd>${gov.verdict === 'ready' ? 'Ready to contract' : walk.any ? 'Walk-away condition met' : 'In progress'}</dd>
          </dl>
          <p class="note" style="margin-top:12px">Every option includes our own identifier layer on open standards ${cite(4)} and point-in-time archive, so past research stays reproducible whatever we decide.</p>
        </aside>
      </div>
      <div class="pipe" aria-label="Decision points">${pipe.map(q => `<div class="${q[2]}"><b>${esc(q[0])}</b><span>${esc(q[1])}</span></div>`).join('')}</div>
      <div class="mods">
        <a class="mod" href="#coverage"><span class="k">Coverage &amp; overlap <span>Open</span></span>
          <span class="num">${pct(t.coverage)}</span><span>of the vendor's venue and history coverage is already held. ${pct(sel.shareOfVendor)} is new to the firm across ${sel.exchanges} exchanges. Licences: ${X.lic.direct} direct agreement${X.lic.direct === 1 ? '' : 's'}, ${X.lic.check} to check.</span></a>
        <a class="mod" href="#point-in-time"><span class="k">Validation <span>Open</span></span>
          <span class="num ${pit.failed ? 'bad' : 'ok'}">${pit.failed ? 'FAIL' : 'PASS'}</span><span>${pit.failed ? 'Look-ahead bias in ' + pit.defects + ' of ' + D.EVENTS.length + ' events fails the point-in-time test outright.' : 'No undisclosed look-ahead bias across the ' + D.EVENTS.length + ' known events.'} ${links.pass} of ${links.rows.length} link types pass; ${links.inconclusive} inconclusive.</span></a>
        <a class="mod" href="#economics"><span class="k">Money test: equivalent annual cost <span>Open</span></span>
          <div class="mini">${sorted.map(o => `<div><span>${esc(o.name.replace(' (narrow, self-funded)', ''))}</span><span style="position:relative;height:8px;background:var(--p2)"><i style="position:absolute;left:0;width:${o.eac / maxE * 100}%;height:8px;background:${o.eligible ? SCOL[o.id] : 'var(--dim)'}"></i></span><em class="${o.id === ch.id ? 'ok' : ''}">${o.id === ch.id ? 'Chosen' : o.eligible ? A(o.eac) : 'Excluded'}</em></div>`).join('')}</div>
          <span class="note">Bar: equivalent annual cost. A pricier option must earn ${S.econ.hurdle === 2 ? 'twice' : S.econ.hurdle + '×'} its extra cost.</span></a>
        <a class="mod" href="#governance"><span class="k">Governance &amp; vendor terms <span>Open</span></span>
          <span class="num">${gov.approved}/${gov.mandatory}</span><span>mandatory gates approved. ${walk.any ? walk.list.length + ' walk-away condition' + (walk.list.length > 1 ? 's' : '') + ' met.' : 'No walk-away condition met.'}</span></a>
      </div>
    </div>`;
  }

  function memo() {
    const { cov, pit, links, dec, gov, econ, walk, outcome, lic, committed } = X, p = S.econ;
    const L = ['DataIQ decision memo: Global Market Data Provider', ''];
    L.push('Recommendation: ' + outcome + '. Status: ' + verdictText(gov.verdict).toLowerCase() + '.', '');
    L.push('1. Value & Evaluation');
    L.push('- Coverage: ' + pct(cov.totals.coverage) + ' of the vendor universe is already held; incumbents also sell multi-venue history [1-3].');
    L.push('- Point-in-time test: ' + (pit.failed ? 'FAIL: look-ahead bias in ' + pit.defects + ' of ' + D.EVENTS.length + ' events' : 'PASS: no undisclosed look-ahead bias') + '.');
    L.push('- Link types passing: ' + links.pass + ' of ' + links.rows.length + ' (' + links.inconclusive + ' inconclusive).');
    L.push('- Money test: equivalent annual cost over ' + p.horizon + ' years at ' + p.r + '%; a pricier option must earn at least ' + (p.hurdle === 2 ? 'twice' : p.hurdle + '×') + ' its extra cost in countable value.');
    econ.opts.forEach(o => L.push('  - ' + o.name + ': EAC ' + usd(o.eac) + ', value ' + usd(o.value) + (o.eligible ? '' : ' (excluded: ' + o.why + ')')));
    L.push('  - Hybrid vs Extend ' + A(econ.gaps.he.dc) + ' / ' + A(econ.gaps.he.need) + '; Hybrid vs Build ' + A(econ.gaps.hb.dc) + ' / ' + A(econ.gaps.hb.need) + '.');
    if (econ.ceiling) L.push('- ' + ceilingText(econ.ceiling));
    dec.reasons.forEach(r => L.push('- ' + r));
    L.push('', '2. Internal Alignment & Governance');
    committed.forEach(s => L.push('- ' + s.unit + ' (' + s.status + ', joined ' + (s.joined === 'later' ? 'later' : 'at start') + '): countable value ' + usd(D.sponsorValue(s)) + ' a year; alpha ' + usd(+s.alpha || 0) + ' noted, not counted.'));
    if (!committed.length) L.push('- No sponsor has committed.');
    gov.gates.forEach(g => L.push('- ' + g.name + ': ' + g.status));
    L.push('- Exchange licences: ' + lic.direct + ' direct agreements needed, ' + lic.check + ' to check [6][12].');
    L.push('- Live data: ' + (X.histPass ? 'real-time trial unlocked; production trading needs separate approval.' : 'locked until the historical test passes.'));
    if (dec.blockers.length) dec.blockers.forEach(b => L.push('- Open: ' + b));
    L.push('', '3. Vendor Strategy');
    D.TERMS.forEach(t => L.push('- ' + t.ask + ': ' + ({ open: 'not agreed', ideal: 'ideal agreed', fallback: 'fallback agreed', must: 'non-negotiable only', refused: 'non-negotiable refused' }[S.terms[t.id]])));
    L.push('- Evaluation fee: ' + evalLine() + '.');
    L.push(walk.any ? '- Walk away: ' + walk.list.join('; ') + '.' : '- No walk-away condition met.');
    L.push('', 'Sources');
    D.SOURCES.forEach(s => L.push('[' + s.n + '] ' + s.title + ': ' + s.url));
    L.push('', 'All vendors, counts, events and dollar figures are synthetic and illustrative.');
    return L.join('\n');
  }

  /* Licence badge per exchange (coverage map). */
  const LIC = { direct: ['bad', 'Direct agreement needed'], check: ['wait', 'Check'], covered: ['ok', 'Covered'] };
  function licBadge(id) {
    const st = X.lic.map[id]; if (!st) return '';
    return `<button type="button" class="lic chip ${LIC[st][0]}" data-lic="${esc(id)}" aria-expanded="${S.licOpen === id}">${LIC[st][1]}</button>`;
  }
  function licRow(id, span) {
    return `<tr class="licrow"><td colspan="${span}"><div class="licbox"><span>Exchange licensing can apply regardless of the vendor contract ${cite(6, 12)}.</span>
      <label class="row"><span class="k">Status for ${esc(id)}</span><select data-licset="${esc(id)}" style="width:auto">${Object.entries(LIC).map(([k, v]) => `<option value="${k}" ${X.lic.map[id] === k ? 'selected' : ''}>${v[1]}</option>`).join('')}</select></label></div></td></tr>`;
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
    const regions = ['Americas', 'Europe', 'Middle East & Africa', 'Asia-Pacific'];
    const rlist = [...new Set([...exMap.values()].map(e => e.region))].sort((a, b) => ((regions.indexOf(a) + 1) || 99) - ((regions.indexOf(b) + 1) || 99));
    const mx = rlist.map(rg => {
      const exs = [...exMap.values()].filter(e => e.region === rg && (S.covFilter === 'all' || e.gap));
      if (!exs.length) return '';
      return `<tr class="rg"><td colspan="${assets.length + 1}">${esc(rg)}</td></tr>` + exs.map(e => `<tr><td class="ex" title="${esc(e.name)}">${esc(e.name)}<small>${esc(e.mic)}</small>${licBadge(e.id)}</td>${assets.map(a => `<td>${cellFor(e.id, a)}</td>`).join('')}</tr>${S.licOpen === e.id && X.lic.map[e.id] ? licRow(e.id, assets.length + 1) : ''}`).join('');
    }).join('');
    const gaps = cov.rows.filter(r => r.inc > 0).sort((a, b) => b.inc - a.inc);
    const maxA = Math.max(...cov.byAsset.map(a => a.vIY), 1), maxR = Math.max(...cov.byRegion.map(a => a.vIY), 1);
    const hbar = (g, max) => `<div class="hb"><div class="t"><b>${esc(g.name)}</b><span>${pct(g.overlap / g.vIY)} held · ${fmtN(g.inc)} incremental</span></div>
      <div class="tr" style="width:${g.vIY / max * 100}%"><i class="sb-held" style="width:${g.overlap / g.vIY * 100}%"></i><i class="sb-gap" style="width:${g.histIY / g.vIY * 100}%"></i><i class="sb-new" style="width:${g.newIY / g.vIY * 100}%"></i></div></div>`;
    const gapOther = t.incIY - sel.iy;
    return `<div class="wrap band">
      <p class="k sec">Section 1 · Value &amp; Evaluation</p>
      <h1>${t.vendorIY ? pct(t.coverage) + ' of this dataset is already in-house' : 'Load two coverage files to compare'}</h1>
      <p class="lead">Coverage is measured in instrument-years: instruments covered times years of history, for every exchange, asset class and instrument type. Venue and history coverage is also sold by incumbents ${cite(1, 2, 3)}, so this is the discovery check, not the case for buying: what could be new is dated links between related instruments, tested on the Validation page. Columns are exchange, mic, region, asset_class, instrument_type, start_year, end_year, instruments.</p>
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
          <p class="note" style="margin:4px 0 8px">Exchange licences: ${X.lic.direct} direct agreement${X.lic.direct === 1 ? '' : 's'} needed, ${X.lic.check} to check, ${X.lic.covered} covered. Click a badge to see why and change it ${cite(6, 12)}. The Exchange licences gate stays Pending until no exchange is at Check.</p>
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
    const lags = pit.perEvent.filter(p => p.latency > 0 && !p.fails).length;
    const failing = pit.checks.filter(c => D.CATS[c.cat].fail && (S.logEv === 'all' || c.event === S.logEv));
    const catRows = [['lookahead', 'Look-ahead bias'], ['mapping', 'Incorrect historical mappings'], ['restatement', 'Silent restatements'], ['survivorship', 'Survivorship gaps'], ['breach', 'Latency breaches'], ['mismatch', 'Other value mismatches'], ['latency', 'Lags within tolerance (pass)']];
    return `<div class="wrap band">
      <p class="k sec">Section 1 · Value &amp; Evaluation</p>
      <h1>Point-in-time integrity: did the vendor know it then?</h1>
      <p class="lead">A backtest on any date may only use what was knowable that day, so the vendor history must be bitemporal. Every link carries two dates: when it was true and when the vendor recorded it. We hold a point-in-time record for six corporate events and replay the vendor's history against it. Any undisclosed look-ahead bias, including silent historical restatements, fails the point-in-time test outright, which removes every vendor option. Switch each vendor history between incorrect and correct to see the validator respond.</p>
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
      <div class="filters"><h2>Point-in-time test log</h2>
        <div class="row">
          <label class="k" for="tol">Latency tolerance (days)</label><input type="number" id="tol" min="0" max="30" value="${S.tol}" style="width:80px">
          <label class="btn sm" for="f-pit">Upload vendor history</label><input class="sr" type="file" id="f-pit" accept=".csv,text/csv">
          <button class="btn sm" type="button" data-copy="pit">Copy sample history CSV</button>
          <button class="btn pri" type="button" id="run-suite">Run validation suite</button>
        </div></div>
      <p class="note" style="margin-top:6px">${S.lastRun ? 'Last run ' + esc(S.lastRun) + ' · ' : ''}${pit.total} checks across ${D.EVENTS.length} events: semi-annual dates from 2012, monthly from 2021, plus the day before, of and after every effective and recorded date.${S.upName ? ' Uploaded: ' + esc(S.upName) + '.' : ''}</p>
      <div class="suite">
        <div class="panel">
          <div class="pv ${pit.failed ? 'bad' : 'ok'}">${pit.failed ? 'FAIL: look-ahead bias in ' + pit.defects + ' of ' + D.EVENTS.length + ' events' : 'PASS: no undisclosed look-ahead; ' + lags + ' lag' + (lags === 1 ? '' : 's') + ' within tolerance'}</div>
          <p class="note" style="margin-top:6px">${(pit.total - pit.failed).toLocaleString('en-US')} of ${pit.total.toLocaleString('en-US')} checks passed (shown for diagnosis only, not a score)</p>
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
      <p class="lead">Blind sample weighted to hard cases. For each link type, precision = how many vendor links are correct; recall = how many true links the vendor finds. Both are judged on the low end of the 95% confidence range against targets agreed before testing. Inconclusive means more data, never an automatic pass. Only correct links our data and providers miss count as real gain; links nothing can check are not paid for.</p>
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

  /* ---------- Money test: equivalent annual cost ---------- */
  const FIELDS = [
    ['Vendor quote (illustrative)', [['H', 'Full-history price', '$ one-time, for all of the history', 50000], ['U', 'Annual updates and corrections', '$ a year, for all of the history', 10000], ['pm', 'Vendor price multiplier', '×', 0.05], ['E', 'Evaluation fee', '$, capped', 10000], ['credit', 'Fee credited to a purchase', '%, set by the evaluation term', 50]]],
    ['Our costs (illustrative)', [['eng', 'Loaded engineer-year', '$', 10000], ['em', 'Engineering multiplier', '×', 0.05], ['xm', 'Exchange-fee multiplier', '×', 0.05], ['a', 'Archive completeness', 'share of the needed history we can rebuild, 0 to 1', 0.05, true, 0, 1], ['ext', 'Extra incumbent venue costs under Extend', '$ a year', 10000, true, 0, 500000]]],
    ['Model', [['r', 'Discount rate', '%', 0.5], ['horizon', 'Horizon', 'years', 1], ['hurdle', 'Hurdle multiple', '× the extra cost', 0.1], ['engineers', 'Engineers available for Build', '1 = yes, 0 = no', 1]]],
  ];
  const EAC_TIP = n => 'Spreads one-time costs over ' + (n === 5 ? 'five' : n) + ' years; conservative for buying history, which keeps its value longer.';
  function vEcon() {
    return `<div class="wrap band">
      ${sec(1)}
      <div id="econ-head"></div>
      <div class="econ">
        <form class="inputs" id="econ-form" onsubmit="return false">
          <div class="seg" role="group" aria-label="Money-test scenarios" style="flex-wrap:wrap">${Object.entries(D.ECON_PRESETS).map(([k, v]) => `<button type="button" data-preset="${k}" aria-pressed="${S.econPreset === k}">${esc(v.label)}</button>`).join('')}</div>
          <p class="note">All dollar inputs are illustrative.</p>
          ${FIELDS.map(([g, fs]) => `<fieldset><legend>${g}</legend>${fs.map(([k, l, u, st, rng, mn, mx]) => `<div class="f"><label for="in-${k}">${l}<small>${u}</small></label><input type="number" id="in-${k}" data-p="${k}" step="${st}" min="0" value="${S.econ[k]}">${rng ? `<input type="range" data-p="${k}" data-r="1" min="${mn}" max="${mx}" step="${st}" value="${S.econ[k]}" aria-label="${l}">` : ''}</div>`).join('')}</fieldset>`).join('')}
        </form>
        <div class="out" id="econ-out"></div>
      </div>
    </div>`;
  }
  const rule = p => 'A pricier option must earn at least ' + (p.hurdle === 2 ? 'twice' : p.hurdle + '×') + ' its extra cost in countable value.';
  function econOut() {
    const { econ, ctx, committed } = X, p = S.econ, ch = econ.choice, by = id => econ.opts.find(o => o.id === id);
    const passed = econ.steps.filter(s => s.pass).pop(), n = p.horizon;
    $('#econ-head').innerHTML = `<h1>${ch.id === 'extend' ? 'Stay with Extend existing' : esc(ch.name) + ' clears the money test'}</h1>
      <p class="lead">${rule(p)} ${passed ? esc(ch.name) + ' costs ' + A(passed.dc) + ' a year more than ' + esc(passed.from.name.toLowerCase()) + ' in equivalent annual cost, so it needs ' + A(passed.need) + '; it delivers ' + A(passed.dv) + '.' : 'No pricier option is both viable and earns its hurdle, so ' + esc(ch.name.toLowerCase()) + ' stays.'} Costs are compared as equivalent annual cost (EAC): present value at ${p.r}% over ${n} years, divided by the annuity factor ${econ.AF.toFixed(5)}. Countable value is researcher time, errors avoided and blocked research unlocked; alpha is shown but never counted.</p>`;
    const flips = D.flips(p, ctx);
    const fv = (f, v) => f.unit === '×' ? (+v).toFixed(2) + '×' : f.unit === 'share' ? pct(v) : A(v);
    const g = econ.gaps, near = Math.abs(g.he.dc) < 50000, buildCheaper = by('build').eac < by('extend').eac;
    const el = econ.opts.filter(o => o.eligible).sort((a, b) => a.eac - b.eac);
    const gapRow = (label, x) => `<tr><td>${label}</td><td class="r">${A(x.dc)} / ${A(x.need)}</td></tr>`;
    $('#econ-out').innerHTML = `
      <section><h2>Decision walk: cheapest viable option first</h2>
        <div class="ladder"><div class="lr"><span class="chip ok">Start</span><span><b>${esc(el[0].name)}</b>: the cheapest viable option, EAC ${A(el[0].eac)} a year</span></div>
        ${econ.steps.map(s => `<div class="lr"><span class="chip ${s.pass ? 'ok' : 'bad'}">${s.pass ? 'Step up' : 'Short'}</span><span><b>${esc(s.to.name)}</b> vs ${esc(s.from.name.toLowerCase())}: ${A(s.dc)} a year more, ${s.dv > 0 ? 'needs ' + A(s.need) + ', delivers ' + A(s.dv) : 'adds no countable value'}</span></div>`).join('')}
        ${econ.opts.filter(o => !o.eligible).map(o => `<div class="lr"><span class="chip na">Excluded</span><span><b>${esc(o.name)}</b>: ${esc(o.why)}</span></div>`).join('')}</div>
      </section>
      <div class="two">
        <section><h2>Extra cost and what it must earn</h2>
          <table style="margin-top:8px"><thead><tr><th>Comparison</th><th class="r">Extra EAC / needs (${p.hurdle}×)</th></tr></thead><tbody>
            ${gapRow('Hybrid vs Extend', g.he)}${gapRow('Hybrid vs Build', g.hb)}${gapRow('Build vs Extend', g.be)}</tbody></table>
          ${near ? `<p class="flipnote" style="margin-top:10px"><b>Hybrid vs Extend: ${A(g.he.dc)}, the gap nearly vanishes.</b> ${buildCheaper ? 'Build becomes cheaper than Extend, so Build is the benchmark.' : ''}</p>` : buildCheaper ? '<p class="note" style="margin-top:10px">Build is cheaper than Extend, so Build is the benchmark.</p>' : ''}
          <p class="note" style="margin-top:10px">Undiscounted ${n}-year cost: Buy all is ${econ.tcoRatio.toFixed(2)}× Hybrid (${A(by('all').tco)} vs ${A(by('hybrid').tco)}).</p>
        </section>
        <section><h2>Countable value</h2>
          <div class="cats" style="margin-top:8px">${committed.map(s => `<div><span>${esc(s.unit)} <span class="note">${s.hours} h/month × $${s.rate} × 12 + ${s.errors} errors × ${usd(s.errCost)} + ${usd(s.blocked)} blocked research</span></span><b>${usd(D.sponsorValue(s))}</b></div>`).join('') || '<div><span>No committed sponsor</span><b>$0</b></div>'}
            <div><span><b>Countable value a year (V)</b></span><b>${usd(econ.V)}</b></div>
            <div><span class="note">Alpha upside, shown, never counted</span><span class="note">${usd(committed.reduce((t, s) => t + (+s.alpha || 0), 0))}</span></div></div>
          <p class="note" style="margin-top:10px">Extend delivers $0 of new value; Build delivers V × archive completeness (${pct(p.a)}); vendor options deliver V. Edit the sponsor ledger on <a href="#governance">Governance</a>.</p>
        </section>
      </div>
      <section class="scroll"><table class="stack"><thead><tr><th>Option</th><th class="r">Vendor share s</th><th class="r">One-time</th><th class="r">Annual</th><th class="r"><abbr title="${esc(EAC_TIP(n))}">EAC / year</abbr></th><th class="r">${n}-year cost</th><th class="r">Countable value</th></tr></thead><tbody>
        ${econ.opts.map(o => `<tr><td><b style="color:${SCOL[o.id]}">${esc(o.name)}</b>${o.id === ch.id ? ' <span class="chip ok">Chosen</span>' : o.eligible ? '' : ' <span class="chip na">Excluded</span>'}
          <details><summary class="note">Cost lines</summary><table class="lines"><tbody>${o.lines.map(l => `<tr><td>${esc(l[0])}${l[3] ? ' <span class="note">vendor</span>' : ''}</td><td class="r">${l[1] ? usd(l[1]) : ''}</td><td class="r">${l[2] ? usd(l[2]) + '/yr' : ''}</td></tr>`).join('')}</tbody></table></details></td>
          <td class="r">${o.share ? +o.share.toFixed(3) : '–'}</td><td class="r">${usd(o.upfront)}</td><td class="r">${usd(o.annual)}</td><td class="r"><b>${usd(o.eac)}</b></td><td class="r">${usd(o.tco)}</td><td class="r">${usd(o.value)}</td></tr>`).join('')}
      </tbody></table>
      <p class="note" style="margin-top:8px">EAC: ${esc(EAC_TIP(n))} One-time includes the evaluation fee less the share credited to a purchase (${p.credit}%).</p></section>
      <div class="two">
        <section class="panel" style="align-self:start"><h3>Counter-offer ceiling</h3>
          <p style="margin-top:8px">${econ.ceiling ? esc(ceilingText(econ.ceiling)) : ch.vendor ? 'The current quote clears the money test; no counter-offer is needed.' : 'No vendor option is viable, so there is nothing to counter-offer.'}</p>
          ${econ.ceiling ? `<p class="note" style="margin-top:6px">Based on ${esc(econ.ceiling.option.name)} against ${esc(econ.ceiling.bench.name.toLowerCase())}: the vendor's own lines may cost at most ${usd(econ.ceiling.maxVendorEAC)} a year in EAC.</p>` : ''}</section>
        <section><h2>What flips the decision</h2>
          <div class="cats" style="margin-top:8px">${flips.map(f => `<div><span>${esc(f.label)} <span class="note">now ${fv(f, f.now)}</span></span>${f.hit ? `<b class="flip">at ${fv(f, f.hit.value)} → ${esc(f.hit.to.name)}</b>` : '<span class="note">no change in range</span>'}</div>`).join('')}</div>
        </section>
      </div>
      <p class="note">Self-tests against the document: ${SELF.filter(t => t.ok).length} of ${SELF.length} pass (details in the browser console).</p>`;
  }

  /* ---------- Governance ---------- */
  function liveHTML() {
    const open = X.histPass, L = S.live;
    const rows = [
      ['Historical data', 'Coverage, point-in-time test and link accuracy', X.histPass ? ['ok', 'Passed'] : X.pit.failed ? ['bad', 'Failed'] : ['wait', 'Testing']],
      ['Real-time research and monitoring', open ? 'Side-by-side trial of 3 to 6 months on 2 or 3 priority venues against direct exchange feeds' : 'Locked until the historical test passes', open ? ['wait', 'Unlocked'] : ['na', 'Locked']],
      ['Production trading', 'Locked: needs separate technical, operational, compliance and business approval', ['na', 'Locked']],
    ];
    return `<div class="wrap band">
      <h2>Live data: a separate decision</h2>
      <p class="lead">Live data is judged only after the history passes, and never changes the recommendation above. Agree check-ins during the trial so it ends in a decision ${cite(10)}.</p>
      <div class="live">${rows.map(r => `<div class="lv ${r[2][0]}"><div><b>${r[0]}</b><span class="note">${esc(r[1])}</span></div><span class="chip ${r[2][0]}">${r[2][1]}</span></div>`).join('')}</div>
      <div class="scroll" style="margin-top:14px"><table class="stack"><thead><tr><th>Trial target</th><th>Agreed level</th><th>Result</th></tr></thead><tbody>
        ${L.targets.map(t => `<tr><td><b>${esc(t.name)}</b></td><td><input type="text" data-live="${t.id}" data-f="target" value="${esc(t.target)}" aria-label="${esc(t.name)} target" ${open ? '' : 'disabled'}></td><td><select data-live="${t.id}" data-f="status" aria-label="${esc(t.name)} result" ${open ? '' : 'disabled'}>${[['pending', 'Pending'], ['met', 'Met'], ['missed', 'Missed']].map(([v, l]) => `<option value="${v}" ${t.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>
      <p class="note" style="margin-top:10px">${open ? L.targets.filter(t => t.status === 'met').length + ' of ' + L.targets.length + ' targets met, ' + L.targets.filter(t => t.status === 'missed').length + ' missed. ' : ''}Until then, live data serves research, monitoring or backup only.</p>
    </div>`;
  }
  function vGov() {
    const { gov, stg, econ, auto, committed } = X, ch = econ.choice;
    const pay = ch.vendor ? ch : econ.opts.find(o => o.id === 'hybrid');
    const totalV = committed.reduce((t, s) => t + D.sponsorValue(s), 0) || 1, startV = committed.filter(s => s.joined !== 'later').reduce((t, s) => t + D.sponsorValue(s), 0) || 1;
    const h = gov.verdict === 'extend' ? (ch.id === 'build' ? 'No vendor purchase: Build in-house' : 'No vendor purchase: ' + X.outcome)
      : gov.verdict === 'blocked' ? 'The purchase cannot proceed: ' + gov.failed.length + ' mandatory gate' + (gov.failed.length > 1 ? 's have' : ' has') + ' failed'
      : gov.verdict === 'waiting' ? 'No gate has failed; ' + gov.pending.length + ' approval' + (gov.pending.length > 1 ? 's' : '') + ' outstanding' : 'Every mandatory gate is approved: proceed to contract';
    const path = !committed.length ? 'No sponsor commits: stop and stay with Extend.' : committed.length === 1 ? 'One sponsor: the narrow path. It may fund a narrow Hybrid purchase alone, judged on its own value, after the same technical, commercial and compliance tests; Selective and Buy all need two committed sponsors.' : committed.length + ' sponsors: a shared Hybrid purchase needs two or more, funded in proportion to the countable value each claims.';
    const src = { sponsor: ['#governance', 'sponsors below'], technical: ['#point-in-time', 'Validation'], financial: ['#economics', 'Money test'], marketdata: ['#coverage', 'the coverage map'] };
    const num = (s, f, w, st) => `<input type="number" data-sp="${s.id}" data-f="${f}" value="${esc(s[f])}" min="0" step="${st || 1}" aria-label="${esc(s.unit + ' ' + f)}" style="width:${w}px">`;
    return `<div class="wrap band">
      ${sec(2)}
      <h1>${esc(h)}</h1>
      <div class="gov-v ${gov.verdict === 'extend' ? 'waiting' : gov.verdict}"><span class="chip ${verdictCls(gov.verdict)}">${verdictText(gov.verdict)}</span><span>${gov.approved} of ${gov.mandatory} mandatory gates approved.${gov.failed.length ? ' Failed: ' + esc(gov.failed.map(g => g.name).join(', ')) + '.' : ''}${gov.pending.length ? ' Pending: ' + esc(gov.pending.map(g => g.name).join(', ')) + '.' : ''}</span></div>
      <h2 style="margin-top:28px">Decision points</h2>
      <div class="stg">${stg.map(s => `<div class="st ${s.state}"><div class="row" style="justify-content:space-between"><b>${s.n}. ${esc(s.name)}</b>${stChip(s.state, s.state === 'ok' ? 'Done' : s.state === 'bad' ? 'Stop' : s.state === 'wait' ? 'Open' : 'Later')}</div><span class="note">${esc(s.when)}</span><p>${esc(s.out)}</p>
        ${s.items ? `<ul class="chk">${s.items.map(([t, v], i) => `<li>${i === 1 || i === 2 ? `<label><input type="checkbox" data-disc="${i === 1 ? 'archive' : 'answers'}" ${v ? 'checked' : ''}> ${esc(t)}</label>` : `<span class="${v ? 'ok' : 'bad'}">${v ? 'Done' : 'Open'}</span> ${esc(t)}`}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>
      <h2 style="margin-top:28px">Gates</h2>
      <div class="gates">${gov.gates.map(g => `<div class="gate ${g.status === 'failed' ? 'failed' : ''}">
        <div><b>${esc(g.name)}</b><small>${esc(g.owner)} · ${g.mandatory ? 'mandatory' : 'advisory'}</small></div>
        <div class="d">${esc(g.detail)}${g.id === 'marketdata' ? ' ' + cite(6, 12) : g.id === 'compliance' ? ' ' + cite(7, 13) : ''}</div>
        <div>${g.auto ? `<div class="auto">${statusChip(g.status)}<br>Automatic, from <a href="${src[g.id][0]}">${src[g.id][1]}</a></div>`
          : `<label class="sr" for="g-${g.id}">${esc(g.name)} status</label><select id="g-${g.id}" data-gate="${g.id}">${['not started', 'pending', 'approved', 'failed'].map(s => `<option value="${s}" ${g.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>`}</div>
      </div>`).join('')}</div>
      <div class="two" style="margin-top:18px">
        <section class="panel"><h3>Compliance field checklist</h3>
          <ul class="chk" style="margin-top:10px">${D.COMP_CHECKS.map(c => `<li><label><input type="checkbox" data-comp="${c.id}" ${S.comp[c.id] ? 'checked' : ''}> ${esc(c.text)}</label></li>`).join('')}</ul>
          <p class="note" style="margin-top:8px">${D.COMP_CHECKS.filter(c => S.comp[c.id]).length} of ${D.COMP_CHECKS.length} confirmed ${cite(7, 13)}. Vendor due-diligence questionnaires ${cite(9)} and current regulatory expectations ${cite(14)} set the questions.</p></section>
        <section><p class="note">When people disagree: Legal, Compliance and InfoSec first, then data integrity, then engineering cost, then the commercial case. No sponsor can override a failed sign-off.</p></section>
      </div>
    </div>
    <div class="wrap band">
      <h2>Sponsors and who pays</h2>
      <p class="lead">${esc(path)} Business units fund the evaluation and any purchase in proportion to the countable value they claim, so overstating value costs them money. Teams that join later pay their fair share.</p>
      <div class="scroll" style="margin-top:14px"><table class="stack sp"><thead><tr><th>Business unit</th><th>Use case</th><th>Written test</th><th>Hours saved / month</th><th>$ / hour</th><th>Errors avoided / yr</th><th>$ per error</th><th>Blocked research $ / yr</th><th>Alpha $ / yr<br><span class="note">shown, not counted</span></th><th class="r">Countable value</th><th>Joined</th><th>Status</th><th class="r">Pays</th><th></th></tr></thead><tbody>
        ${S.sponsors.map(s => {
          const live = s.status !== 'declined', v = D.sponsorValue(s), later = s.joined === 'later';
          const shA = live ? v / totalV : 0, shU = live && !later ? v / startV : 0;
          return `<tr><td><input type="text" data-sp="${s.id}" data-f="unit" value="${esc(s.unit)}" aria-label="Business unit"></td><td><input type="text" data-sp="${s.id}" data-f="use" value="${esc(s.use)}" aria-label="Use case"></td><td><input type="text" data-sp="${s.id}" data-f="test" value="${esc(s.test)}" aria-label="Written test"></td>
          <td>${num(s, 'hours', 80)}</td><td>${num(s, 'rate', 80, 5)}</td><td>${num(s, 'errors', 70)}</td><td>${num(s, 'errCost', 100, 1000)}</td><td>${num(s, 'blocked', 110, 5000)}</td><td>${num(s, 'alpha', 110, 5000)}</td>
          <td class="r nw"><b>${usd(v)}</b></td>
          <td><select data-sp="${s.id}" data-f="joined" aria-label="Joined">${[['start', 'At start'], ['later', 'Later']].map(([o, l]) => `<option value="${o}" ${(s.joined || 'start') === o ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
          <td><select data-sp="${s.id}" data-f="status" aria-label="Status">${['signed', 'pending', 'declined'].map(o => `<option ${s.status === o ? 'selected' : ''} value="${o}">${o[0].toUpperCase() + o.slice(1)}</option>`).join('')}</select></td>
          <td class="r nw">${live ? (later ? usd(shA * pay.annual) + '/yr<br><span class="note">share of the remaining cost</span>' : usd(shU * pay.upfront) + ' one-time<br>' + usd(shA * pay.annual) + '/yr') : '–'}</td>
          <td><button class="btn sm" type="button" data-rmsp="${s.id}" aria-label="Remove ${esc(s.unit)}">Remove</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <button class="btn sm" type="button" id="add-sp" style="margin-top:12px">Add sponsor</button>
      <p class="note" style="margin-top:8px">Shares shown against ${esc(pay.name)}: ${usd(pay.upfront)} one-time plus ${usd(pay.annual)} a year. Founding sponsors split the one-time cost; every committed sponsor shares the annual cost by value. ${auto._s.signed} signed sponsor${auto._s.signed === 1 ? '' : 's'}.</p>
    </div>
    ${liveHTML()}`;
  }

  /* ---------- Vendor terms ---------- */
  function vTerms() {
    const { walk, econ } = X, c = econ.ceiling;
    const agreed = D.TERMS.filter(t => ['ideal', 'fallback', 'must'].includes(S.terms[t.id])).length;
    const opts = [['open', 'Not agreed'], ['ideal', 'Ideal agreed'], ['fallback', 'Fallback agreed'], ['must', 'Non-negotiable only'], ['refused', 'Non-negotiable refused']];
    const priceHit = !!(c && econ.choice.id === 'extend');
    return `<div class="wrap band">
      ${sec(3)}
      <h1>${walk.any ? 'Walk away: ' + walk.list.length + ' condition' + (walk.list.length > 1 ? 's' : '') + ' met' : agreed + ' of ' + D.TERMS.length + ' terms agreed; no walk-away condition met'}</h1>
      <p class="lead">The vendor will not rewrite its master agreement, so we accept it and negotiate the order form, the evaluation terms and, if allowed, a side letter. Data vendors hold real market power ${cite(5)}, so our leverage is modest but real: Extend is a genuine alternative, and the coverage map shows exactly what we already hold. We test on a sample we choose, not the vendor's own ${cite(11)}. In return we offer a fast decision and expert product feedback, not promises of volume.</p>
      <p class="note" style="margin-top:8px">Evaluation fee: ${esc(evalLine())}. Setting the evaluation term updates the credit in the money test.</p>
      <div class="scroll" style="margin-top:18px"><table class="stack"><thead><tr><th>Ask</th><th>Ideal</th><th>Fallback</th><th>Non-negotiable</th><th>Status</th></tr></thead><tbody>
        ${D.TERMS.map(t => `<tr class="${S.terms[t.id] === 'refused' ? 'refused' : ''}"><td><b>${esc(t.ask)}</b></td><td>${esc(t.ideal)}</td><td>${esc(t.fallback)}</td><td>${esc(t.must)}</td><td><select data-term="${t.id}" aria-label="${esc(t.ask)} status">${opts.map(([v, l]) => `<option value="${v}" ${S.terms[t.id] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>
    </div>
    <div class="wrap band">
      <div class="two">
        <section><h2>Walk away if</h2>
          <ul class="chk" style="margin-top:12px">${D.WALK.map(w => `<li>${w.auto ? `<span class="${walk.hit[w.id] ? 'bad' : 'ok'}">${walk.hit[w.id] ? 'Met' : 'Clear'}</span> ${esc(w.text)} <span class="note">automatic</span>` : `<label><input type="checkbox" data-walk="${w.id}" ${walk.hit[w.id] ? 'checked' : ''}> ${esc(w.text)}</label>`}</li>`).join('')}
          <li><span class="${priceHit ? 'bad' : 'ok'}">${priceHit ? 'Met' : 'Clear'}</span> The price breaks the money test <span class="note">automatic${priceHit ? ': ' + esc(ceilingText(c)) : ''}</span></li></ul>
          ${walk.refused.length ? `<p class="bad" style="margin-top:10px">Non-negotiable refused: ${esc(walk.refused.map(t => t.ask).join(', '))}.</p>` : ''}
        </section>
        <section><h2>Order of talks</h2>
          <ol class="steps" style="grid-template-columns:minmax(0,1fr);margin-top:12px">${['Agree our non-negotiables internally first', 'Ask the vendor for information before discussing price', 'Set the evaluation scope from the coverage map', 'Negotiate the purchase only on what passed', 'Lock in expansion options while we still have leverage: pre-priced further venues for 12 to 18 months', 'Sign, or stay with Extend and record why'].map((t, i) => `<li><span class="pin">${i + 1}</span><b>${esc(t)}</b></li>`).join('')}</ol>
          <p class="note" style="margin-top:12px">If it succeeds: one relationship owner, quarterly usage and defect reviews ${cite(10)}, product feedback, prompt payment and clean usage reporting, so renewals rest on measured value. Whatever the outcome, the firm keeps this test kit for the next dataset.</p>
        </section>
      </div>
    </div>`;
  }

  /* ---------- Sources panel ---------- */
  function openSources(hi) {
    const box = $('#sources'), list = $('#src-list');
    list.innerHTML = D.SOURCES.map(s => `<li class="${hi && hi.includes(s.n) ? 'hi' : ''}"><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a><small>${esc(s.url.replace(/^https:\/\//, '').split('/')[0])}</small></li>`).join('');
    box.hidden = false; openSources.back = document.activeElement; $('#src-close').focus();
  }
  function closeSources() { $('#sources').hidden = true; if (openSources.back && openSources.back.focus) openSources.back.focus(); }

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
      S.sel = null; custom(); rerenderKeepScroll(); toast(file.name + ' loaded');
    });
  }
  function takePit(file) {
    readFile(file, text => {
      const p = D.parsePitCSV(text);
      if (!Object.keys(p.records).length) { toast(p.errors[0] || 'No usable rows'); return; }
      S.uploaded = p.records; S.upName = file.name;
      for (const id in p.records) S.modes[id] = 'uploaded';
      S.lastRun = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      custom(); rerenderKeepScroll(); toast(Object.keys(p.records).length + ' events loaded' + (p.errors.length ? ', ' + p.errors.length + ' rows skipped' : ''));
    });
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const c = e.target.closest('a.cite,#open-sources');
    if (c) { e.preventDefault(); openSources(c.dataset.src ? c.dataset.src.split(',').map(Number) : null); return; }
    if (e.target.id === 'sources' || e.target.closest('#src-close')) { closeSources(); return; }
    const t = e.target.closest('button,[data-cell]'); if (!t) return;
    const d = t.dataset;
    if (d.copy) { copy(d.copy === 'memo' ? memo() : d.copy === 'ex' ? SAMP.existing : d.copy === 've' ? SAMP.vendor : SAMP.pit, d.copy === 'memo' ? 'Decision memo' : 'Sample CSV'); return; }
    if (d.scen) { S = D.applyScenario(SAMP, S, d.scen); toast(D.SCENARIOS.find(x => x.id === d.scen).label + ' loaded'); }
    else if (d.sample) { if (d.sample === 'ex') { S.exText = SAMP.existing; S.exName = 'existing_coverage.csv (sample)'; } else { S.veText = SAMP.vendor; S.veName = 'vendor_coverage.csv (sample)'; } S.sel = null; custom(); }
    else if (d.cell) { const keys = d.cell.split(';'), set = new Set(X.keys), on = keys.every(k => set.has(k)); keys.forEach(k => on ? set.delete(k) : set.add(k)); S.sel = [...set]; }
    else if (d.lic) S.licOpen = S.licOpen === d.lic ? null : d.lic;
    else if (d.covf) S.covFilter = d.covf;
    else if (d.scope) S.sel = d.scope === 'new' ? null : d.scope === 'all' ? X.cov.rows.filter(r => r.inc > 0).map(r => r.key) : [];
    else if (d.ev) S.ev = d.ev;
    else if (d.mode) { S.modes[S.ev] = d.mode; custom(); }
    else if (d.preset) { S.econPreset = d.preset; S.econ = Object.assign({}, D.ECON_DEFAULTS, { credit: S.econ.credit }, D.ECON_PRESETS[d.preset].set); custom(); }
    else if (d.rmsp) { S.sponsors = S.sponsors.filter(s => s.id !== d.rmsp); custom(); }
    else if (t.id === 'add-sp') { S.sponsors.push({ id: 's' + Date.now(), unit: 'New business unit', use: 'Describe the use case', test: '', status: 'pending', joined: 'later', hours: 0, rate: 150, errors: 0, errCost: 15000, blocked: 0, alpha: 0 }); custom(); }
    else if (t.id === 'reset-links') { S.links = clone(D.LINK_DEFAULTS); custom(); }
    else if (t.id === 'run-suite') { S.lastRun = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); rerenderKeepScroll(); toast(X.pit.total + ' checks run: ' + X.pit.failed + ' failed'); return; }
    else if (t.id === 'reset-all') { S = fresh(); toast('Base case restored'); }
    else return;
    rerenderKeepScroll();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sources').hidden) closeSources(); });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'asof') {
      const ev = evById(S.ev); S.asof[ev.id] = D.addDays(ev.window[0], +t.value);
      t.setAttribute('aria-valuetext', D.fmtDate(S.asof[ev.id]));
      $('#tl').innerHTML = timelineHTML(ev); $('#readout').innerHTML = readoutHTML(ev); save(); return;
    }
    if (t.dataset.p) {
      const k = t.dataset.p; let v = parseFloat(t.value); if (!Number.isFinite(v) || v < 0) return;
      if (k === 'a') v = Math.min(1, v);
      if (k === 'horizon' && v < 1) return;
      S.econ[k] = k === 'engineers' ? (v > 0 ? 1 : 0) : v; S.econPreset = 'custom'; custom();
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
    else if (t.id === 'tol') { const v = parseInt(t.value, 10); if (!(v >= 0)) return; S.tol = v; custom(); }
    else if (t.id === 'logev') S.logEv = t.value;
    else if (d.licset) { S.lic[d.licset] = t.value; custom(); }
    else if (d.gate) { S.gates[d.gate] = t.value; custom(); }
    else if (d.comp) S.comp[d.comp] = t.checked;
    else if (d.term) { S.terms[d.term] = t.value; if (d.term === 'eval') { if (t.value === 'ideal') S.econ.credit = 100; else if (t.value === 'fallback') S.econ.credit = 50; } custom(); }
    else if (d.walk) { S.walk[d.walk] = t.checked; custom(); }
    else if (d.disc) { S.disc[d.disc] = t.checked; custom(); }
    else if (d.live) { const r = S.live.targets.find(x => x.id === d.live); if (!r) return; r[d.f] = t.value; }
    else if (d.link) { const r = S.links.find(x => x.id === d.link); const v = parseFloat(t.value); if (!r || !(v >= 0)) return; r[d.f] = v; custom(); }
    else if (d.sp) { const s = S.sponsors.find(x => x.id === d.sp); if (!s) return; s[d.f] = ['unit', 'use', 'test', 'status', 'joined'].includes(d.f) ? t.value : Math.max(0, +t.value || 0); custom(); }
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
