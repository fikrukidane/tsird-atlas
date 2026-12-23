/* TSIRD Rainfall Trends workspace: summary, selection sync, profile and table. */
(async () => {
  const T = TsirdTrends, { h, num, signed } = T;
  const el = (id) => document.getElementById(id);
  const API = '/map/api/drought/public/trends/evidence-9b4b786efc72';
  const fail = (text) => { el('load-state').textContent = text; el('load-state').classList.add('is-error'); };

  let d;
  try {
    const response = await fetch(API + "/summary.json", { cache: 'no-store' });
    if (!response.ok) throw Error(String(response.status));
    d = await response.json();
  } catch {
    return fail('Rainfall trend evidence is unavailable. Please reload or report the problem using Public review & feedback.');
  }
  if (!d.summary) return fail('The retained snapshot has no assessed rainfall history, so no trend or seasonal figures are shown.');

  const { region, counts } = d.summary, W = counts.Woreda, latest = region.latest;
  const rows = { Woreda: [], Tabia: [], Native: [] };
  for (const r of d.rows) rows[r.level]?.push(r);
  const REGION = { title: 'Tigray study area', level: 'Study area', id: 'region', seasons: region.seasons, normal: region.normal, monthly: d.analytics?.region_monthly, row: null };
  el('load-state').hidden = true;
  el('workspace').hidden = false;

  /* Summary */
  const start = region.seasons[0].year;
  el('meta').textContent = `Kiremt (June–September) • ${start}–${d.end} • CHIRPS v3 final • ${region.n} of ${d.end - 1990} seasons complete`;
  el('headline').textContent = d.summary.headline;
  const wet = latest.anomaly > 0;
  const card = (label, value, unit, note, cls) => h('div', { class: 'card ' + (cls || '') }, h('span', null, label), h('strong', null, value, unit && h('small', null, ' ' + unit)), h('em', null, note));
  el('cards').replaceChildren(
    card(`Kiremt ${d.end} rainfall`, num(latest.mm, 1), 'mm', 'Study-area mean'),
    card('Historical normal', num(region.normal, 1), 'mm', '1991–2020 mean'),
    card('Departure from normal', signed(latest.pct, 1) + '%', '', `${signed(latest.anomaly)} mm; ${T.rankText(latest.rank, region.n).toLowerCase()} seasons`, 'is-key' + (wet ? ' is-wet' : '')),
    card('Woredas at record low', `${W.record_low} of ${W.assessed}`, '', 'Assessed Woredas, towns included'),
    card('Area at record low', num(d.summary.record_low_area_pct) + '%', '', `Of ${num(d.summary.area_km2)} km², by ~5 km cell`));
  el('denominators').textContent = `${W.records} source Woreda records: ${W.assessed} assessed for rainfall, ${W.excluded} excluded. Of the ${W.assessed} assessed, ${W.eligible} are eligible for trend inference and ${W.withheld} have inference withheld.`;

  const next = region.seasons.filter((s) => s.year !== d.end).reduce((a, b) => (b.mm < a.mm ? b : a));
  const previous = `The ${region.record_low ? 'previous driest' : 'driest'} was ${next.year} (${num(next.mm)} mm).`;
  const deepest = rows.Woreda.filter((r) => r.history).sort((a, b) => a.history.latest.pct - b.history.latest.pct).slice(0, 4);
  const sens = d.analytics?.sensitivity?.Woreda, last = sens?.at(-1);
  const peak = sens?.reduce((a, b) => (Math.abs(b.median_slope - last.median_slope) > Math.abs(a.median_slope - last.median_slope) ? b : a));
  el('answers').replaceChildren(
    h('div', null, h('h3', null, `How unusual was Kiremt ${d.end}?`), h('p', null, `${T.rankText(latest.rank, region.n)} seasons for the study area. ${previous} The wettest was ${region.wettest.year} (${num(region.wettest.mm)} mm).`)),
    h('div', null, h('h3', null, 'Where was rainfall furthest below normal?'), h('p', null, ...deepest.flatMap((r, i) => [i ? ', ' : '', h('button', { type: 'button', class: 'link', onclick: () => pick(r, true) }, r.name), ` ${signed(r.history.latest.pct)}%`]), '.')),
    h('div', null, h('h3', null, 'Is there a long-term change?'), h('p', null, `${W.drying + W.wetting} of ${W.eligible} eligible Woredas show a supported trend. `,
      peak && peak !== last ? `Slopes depend on the end year: the median is ${signed(peak.median_slope)} mm per decade ending in ${peak.end}, but ${signed(last.median_slope)} ending in ${last.end}.` : '')));

  /* Views */
  const map = T.createMap(d, { onSelect: (r) => pick(r, false) });
  const chart = T.createChart(d);
  let level = 'Woreda', selected = null, request = 0, limit = 100;
  const press = (selector, key, value) => document.querySelectorAll(selector).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[key] === value)));
  document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => { press('[data-view]', 'view', b.dataset.view); map.setView(b.dataset.view); }; });
  document.querySelectorAll('[data-level]').forEach((b) => { b.onclick = () => { setLevel(b.dataset.level); if (selected && selected.level !== level) pick(null); }; });
  function setLevel(value) {
    if (value === level && limit === 100) return;
    level = value; limit = 100;
    press('[data-level]', 'level', level);
    map.setLevel(level);
    table();
  }

  /* Profiles are fetched once; a changed fingerprint is refused, not mixed. */
  const cache = new Map();
  async function subject(r) {
    if (!r) return REGION;
    const key = r.level + '/' + r.id;
    if (!cache.has(key)) {
      const response = await fetch(API + "/profiles-" + Math.floor(r.profile / 64) + ".json", { cache: 'no-store' });
      if (!response.ok) throw Error('This profile is unavailable.');
      const detail = await response.json();
      if (detail.key !== d.key) throw Error('The evidence was rebuilt. Reload the page to continue.');
      const profile = detail.details[r.profile % 64];
      if (!profile || profile.id !== r.id || profile.level !== r.level) throw Error('Profile identity mismatch.');
      const full = { ...r, history: profile.history, interpretation: profile.interpretation };
      detail.analytics = profile;
      cache.set(key, { title: T.name(r), level: T.levelName(r), id: r.id, seasons: full.history?.seasons || [], normal: full.history?.normal, row: full.history ? full : null, record: full, monthly: detail.analytics?.monthly, sensitivity: detail.analytics?.sensitivity });
    }
    return cache.get(key);
  }
  async function pick(r, zoom) {
    const token = ++request;
    if (r && r.level !== level) setLevel(r.level);
    selected = r;
    document.body.dataset.reviewContext = ['CHIRPS v3 final', 'Kiremt 1991–' + d.end, r ? T.levelName(r) + ' ' + T.name(r) + ' (' + r.id + ')' : 'Tigray study area', 'Build ' + d.key.slice(0,12)].join(' · ');
    map.select(r, zoom);
    document.querySelectorAll('#results tbody tr').forEach((tr) => tr.classList.toggle('is-selected', Boolean(r) && tr.dataset.id === String(r.id)));
    if (r) el('profile').setAttribute('aria-busy', 'true');
    try {
      const s = await subject(r);
      if (token !== request) return;
      profile(s, r);
      chart.setSubject(s);
    } catch (error) {
      if (token === request) el('profile').replaceChildren(h('h3', null, r ? T.fullName(r) : ''), h('p', null, error.message));
    }
    el('profile').removeAttribute('aria-busy');
  }

  function profile(s, r) {
    const history = r ? r.history : region, record = s.record;
    const lines = r ? record.interpretation : [d.summary.headline, `The study-area mean is descriptive. Trend tests are run for each Woreda, Tabia and grid cell.`];
    const parts = [h('h3', null, r ? T.name(r) : REGION.title, h('small', null, [r && r.level !== 'Native' && r.name_ti, r ? T.levelName(r) : 'Area-weighted regional mean'].filter(Boolean).join(' • ')))];
    if (history) {
      const x = history.latest;
      parts.push(
        h('div', { class: 'hero' }, h('strong', null, num(x.mm) + ' mm'), h('span', { class: x.anomaly > 0 ? 'is-wet' : null }, `${signed(x.pct)}% vs normal`)),
        h('p', { class: 'meta' }, `Kiremt ${x.year} total; normal is ${num(history.normal)} mm`),
        h('div', { class: 'rank-bar', role: 'img', 'aria-label': `${T.rankText(x.rank, history.n)} seasons` }, h('i', { style: `left:${2 + (96 * (x.rank - 1)) / Math.max(1, history.n - 1)}%` })),
        h('div', { class: 'rank-ends' }, h('span', null, 'Driest'), h('strong', null, `${T.rankText(x.rank, history.n)} seasons`), h('span', null, 'Wettest')));
    }
    parts.push(h('div', { class: 'interpretation' }, lines.map((t) => h('p', null, t))));
    if (history) {
      const x = history.latest, facts = [
        ['Departure from normal', `${signed(x.anomaly)} mm`],
        ['Percentile of 1991–2020', num(x.percentile)],
        ['Driest season', `${history.driest.year}`, `${num(history.driest.mm)} mm`],
        ['Wettest season', `${history.wettest.year}`, `${num(history.wettest.mm)} mm`]];
      if (r) {
        facts.push(['Sen’s slope', record.slope == null ? '—' : `${signed(record.slope, 1)} mm/decade`, record.ci ? `95% interval ${signed(record.ci[0])} to ${signed(record.ci[1])}` : 'Interval withheld'],
          ['Trend evidence', T.evidence(record), record.q == null ? (record.reason || '').split(/ • |;/)[0] : `p ${num(record.p, 3)}; adjusted q ${num(record.q, 2)}`],
          ['Dry seasons', record.dry == null ? '—' : `${record.dry} of ${record.n}`, record.dry == null ? null : `${num(T.dryShare(record))}% of seasons`],
          ['Data completeness', `${record.n} of ${d.end - 1990} seasons`]);
      } else facts.push(['Data completeness', `${region.n} of ${d.end - 1990} seasons`]);
      parts.push(h('dl', { class: 'facts' }, facts.flatMap(([k, v, small]) => [h('dt', null, k), h('dd', null, v, small && h('small', null, small))])));
    }
    parts.push(h('div', { class: 'profile-actions' }, r
      ? [h('button', { type: 'button', onclick: () => { pick(null); map.home?.(); } }, 'Show study area'), history && h('button', { type: 'button', onclick: () => compare(s) }, 'Use as comparison')]
      : h('p', { class: 'meta' }, 'Select a place on the map, in the table or by search to see its own record.')));
    el('profile').replaceChildren(...parts);
    el('profile').scrollTop = 0;
  }

  /* Search and comparison share one name index. */
  const index = new Map();
  for (const r of [...rows.Woreda, ...rows.Tabia]) {
    if (!r.name) continue;
    let label = `${T.fullName(r)} (${r.level}${r.parent ? ', ' + r.parent : ''})`;
    if (index.has(label)) label = label.slice(0, -1) + `, ID ${r.id})`;
    index.set(label, r);
  }
  const fill = (list, labels) => list.replaceChildren(...labels.map((v) => h('option', { value: v })));
  fill(el('search-options'), [...index.keys()]);
  fill(el('compare-options'), [REGION.title, ...[...index].filter(([, r]) => r.history).map(([k]) => k)]);
  function find(text) {
    const q = text.trim().toLowerCase();
    if (!q) return null;
    if (index.has(text)) return index.get(text);
    const starts = (r) => [r.name, r.name_ti].some((v) => v && v.toLowerCase() === q);
    return [...index.values()].find(starts) || [...index].find(([k]) => k.toLowerCase().startsWith(q))?.[1] || [...index].find(([k]) => k.toLowerCase().includes(q))?.[1];
  }
  function search() {
    const input = el('search-input'), r = find(input.value);
    input.setCustomValidity(r || !input.value.trim() ? '' : 'No matching Woreda or Tabia');
    if (r) pick(r, true); else input.reportValidity();
  }
  el('search').onsubmit = (e) => { e.preventDefault(); search(); };
  el('search-input').oninput = (e) => { e.target.setCustomValidity(''); if (index.has(e.target.value)) search(); };

  function compare(s) {
    chart.setCompare(s);
    el('compare').value = s ? s.title : '';
    el('compare-clear').hidden = !s;
  }
  el('compare').onchange = async (e) => {
    const text = e.target.value;
    if (!text.trim()) return compare(null);
    const r = text === REGION.title ? null : find(text);
    if (r === undefined || (r && !r.history)) { e.target.setCustomValidity('No assessed locality matches'); e.target.reportValidity(); return; }
    try { compare(await subject(r)); } catch (error) { e.target.setCustomValidity(error.message); e.target.reportValidity(); }
  };
  el('compare').oninput = (e) => e.target.setCustomValidity('');
  el('compare-clear').onclick = () => compare(null);

  /* Table */
  const columns = [
    ['Locality', (r) => T.name(r)], ['Within', (r) => r.parent || ''],
    [`${d.end} (mm)`, (r) => r.history?.latest.mm, (v) => num(v)], ['Normal (mm)', (r) => r.history?.normal, (v) => num(v)],
    ['Departure', (r) => r.history?.latest.pct, (v) => signed(v, 1) + '%'], ['Rank (1 = driest)', (r) => r.history?.latest.rank, (v) => num(v)],
    ['Dry seasons', (r) => (r.history ? r.dry : null), (v) => num(v)], ['Slope (mm/decade)', (r) => r.slope, (v) => signed(v, 1)],
    ['Nominal 95% interval', (r) => r.ci?.[0], (v, r) => `${signed(r.ci[0])} to ${signed(r.ci[1])}`], ['Trend evidence', (r) => T.evidence(r)],
  ];
  let order = { column: 4, up: true };
  function matches() {
    const q = el('filter-text').value.trim().toLowerCase(), status = el('filter-evidence').value, get = columns[order.column][1], sign = order.up ? 1 : -1;
    return rows[level].filter((r) => (!q || [r.name, r.name_ti, r.id, r.parent].some((v) => String(v ?? '').toLowerCase().includes(q))) && (!status || r.status === status) && (!el('filter-low').checked || r.history?.record_low))
      .sort((a, b) => { const x = get(a), y = get(b); if (x == null || y == null) return (x == null) - (y == null); return sign * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))); });
  }
  function table() {
    const found = matches(), noun = { Woreda: 'Woreda records', Tabia: 'Tabia records', Native: 'grid cells' }[level];
    el('table-count').textContent = `${num(found.length)} of ${num(rows[level].length)} ${noun}` + (found.length > limit ? `; showing the first ${limit}` : '') + '. Excluded records stay listed.';
    el('results').tHead.replaceChildren(h('tr', null, columns.map(([label, , f], i) => (i === 1 && level !== 'Tabia' ? null : h('th', { class: f ? 'num' : null, 'aria-sort': order.column === i ? (order.up ? 'ascending' : 'descending') : 'none' },
      h('button', { type: 'button', onclick: () => { order = { column: i, up: order.column === i ? !order.up : true }; table(); } }, label + (order.column === i ? (order.up ? ' ▲' : ' ▼') : '')))))));
    el('results').tBodies[0].replaceChildren(...(found.length ? found.slice(0, limit).map((r) => h('tr', { 'data-id': r.id, class: selected?.level === r.level && selected?.id === r.id ? 'is-selected' : null },
      columns.map(([, get, f], i) => {
        const v = get(r);
        if (i === 1 && level !== 'Tabia') return null;
        if (i === 0) return h('td', null, h('button', { type: 'button', class: 'link', onclick: () => pick(r, true) }, T.fullName(r)));
        return h('td', { class: f ? 'num' : null }, i === 4 && v != null && h('i', { class: 'swatch', style: `background:${T.DEPARTURE.colors[T.step(T.DEPARTURE, v)]}` }), v == null || v === '' ? '—' : f ? f(v, r) : v);
      }))) : [h('tr', null, h('td', { colspan: columns.length }, 'No records match these filters.'))]));
    el('table-more').hidden = found.length <= limit;
  }
  el('table-more').onclick = () => { limit += 200; table(); };
  el('filter-text').oninput = el('filter-evidence').onchange = el('filter-low').onchange = () => { limit = 100; table(); };
  const tableCsv = () => T.download(`tsird-kiremt-${d.end}-${level.toLowerCase()}-comparison.csv`, T.csv(d,
    ['ID', 'Name', 'Name (Tigrinya)', 'Within', 'Level', `Rainfall ${d.end} (mm)`, 'Normal 1991-2020 (mm)', 'Anomaly (mm)', 'Anomaly (%)', 'Rank (1 = driest)', 'Percentile 1991-2020', 'Dry seasons', 'Seasons', 'Slope (mm/decade)', 'Nominal 95% low', 'Nominal 95% high', 'p', 'Adjusted q', 'Trend status', 'Reason'],
    matches().map((r) => { const x = r.history?.latest; return [r.id, r.name, r.name_ti, r.parent, r.level, x?.mm, r.history?.normal, x?.anomaly, x?.pct, x?.rank, x?.percentile, r.history ? r.dry : null, r.n, r.slope, r.ci?.[0], r.ci?.[1], r.p, r.q, r.status, r.reason]; })), 'text/csv;charset=utf-8');
  el('table-csv').onclick = tableCsv;

  /* Technical detail, collapsed by default */
  const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC' : 'Not recorded');
  const line = (label, c) => h('p', null, `${label}: ${num(c.records)} records, ${num(c.assessed)} assessed, ${num(c.excluded)} excluded; ${num(c.eligible)} eligible for trend inference, ${num(c.withheld)} withheld; ${num(c.record_low)} at record low.`);
  const excluded = [...rows.Woreda, ...rows.Tabia].filter((r) => !r.history);
  el('quality').replaceChildren(line('Woreda', W), line('Tabia', counts.Tabia), line('Grid cells', counts.Native),
    h('p', null, 'Excluded: ' + excluded.map((r) => `${T.name(r)} (${r.level} ${r.id}): ${r.reason}`).join('. ') + '.'),
    h('p', null, 'The table shows monthly source files. A receipt confirms where a file came from; it does not validate a climate trend.'));
  for (let y = d.end; y >= 1991; y--) el('readiness').append(h('tr', null, h('td', null, String(y)), ['06', '07', '08', '09'].map((m) => { const s = d.lineage?.[`${y}-${m}`]?.status; return h('td', null, s === 'verified-final-native-grid' ? 'Verified final' : s || 'Missing'); })));
  const st = d.status || {};
  el('provenance').replaceChildren(...[
    ['Scientific approval', d.scientific_approval], ['Trend method', d.method], ['Boundary version', d.boundary], ['Evidence fingerprint', d.key], ['Evidence built', when(d.built)],
    ['Monthly and end-year analytics', d.analytics?.available ? `Built ${when(d.analytics.built)}. Checks: ${d.analytics.checks.join('; ')}.` : 'Not available for this build'],
    ['Last retained check', `${when(st.checked)}${st.last_job_outcome ? ` (${st.last_job_outcome})` : ''}`], ['Provider check', `${when(st.last_source_check)}${st.source_state ? ` (${st.source_state})` : ''}`],
    ['Next eligible season', st.next_eligible_expected], ['Source grid', `${d.grid?.crs}, 0.05° (~5 km)`], ['Software', Object.entries(d.software || {}).map(([k, v]) => `${k} ${v}`).join('; ')],
  ].filter(([, v]) => v).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
  el('downloads').replaceChildren(...[    h('li', null, h('button', { type: 'button', class: 'link', onclick: tableCsv }, 'Current comparison table (CSV)')), h('li', null, 'Use “Save PNG” and “Save CSV” above the chart for the selected place.')].filter(Boolean));

  map.setLevel(level);
  map.home?.();
  table();
  pick(null);
})();
