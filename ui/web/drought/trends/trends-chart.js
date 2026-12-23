/* Apache ECharts rainfall charts. All plotted values come from the evidence API. */
TsirdTrends.createChart = function createChart(d) {
  const T = TsirdTrends, { h, num, signed } = T;
  const el = (id) => document.getElementById(id);
  const INK = '#0f3d56', TEXT = '#334155', MUTED = '#526077', GRID = '#e6ebf1', COMPARE = '#7c3aed', TREND = '#be185d', AVERAGE = '#1d4ed8';
  const FONT = '"Segoe UI", "Noto Sans Ethiopic", Roboto, Arial, sans-serif';
  const MONTHS = ['June', 'July', 'August', 'September'];
  const state = { view: 'history', subject: null, compare: null };
  const chart = window.echarts ? echarts.init(el('chart'), null, { renderer: 'canvas' }) : null;
  if (!chart) el('chart').textContent = 'The chart library is unavailable. Open the table below for all values.';
  else new ResizeObserver(() => chart.resize()).observe(el('chart'));

  const period = `1991–${d.end}`;
  const barColor = (s) => T.DEPARTURE.colors[T.step(T.DEPARTURE, s.pct)];
  const narrow = () => el('chart').clientWidth < 620;

  // Trailing mean, only where all five consecutive seasons exist.
  function average(seasons) {
    const by = new Map(seasons.map((s) => [s.year, s.mm]));
    return seasons.map((s) => { const v = [0, 1, 2, 3, 4].map((k) => by.get(s.year - k)); return v.includes(undefined) ? null : v.reduce((a, b) => a + b) / 5; });
  }

  const COLOURED = ['history', 'anomaly', 'percent', 'ranking'];
  el('bar-key').append('≤ −50%', h('div', { class: 'ramp' }, T.DEPARTURE.colors.map((c) => h('i', { style: `background:${c}` }))), '≥ +30% vs normal');

  const VIEWS = {
    history: {
      title: () => 'Kiremt rainfall', unit: 'mm', zoom: true,
      note: (s) => {
        if (!s.row) return `Area-weighted mean of all study-area grid cells. Bars are coloured by departure from the ${num(s.normal)} mm normal. The trend test is run for localities and grid cells, not for this regional mean.`;
        const r = s.row, ci = r.ci ? `nominal 95% interval ${signed(r.ci[0], 1)} to ${signed(r.ci[1], 1)}` : 'interval withheld';
        return `Sen’s slope ${signed(r.slope, 1)} mm per decade (${ci}). ${T.isSupported(r) ? `Candidate statistical support for ${r.status.toLowerCase()}.` : T.isWithheld(r) ? 'Trend inference is withheld for this record, so the line is descriptive only.' : 'Not statistically supported: the line is descriptive only.'}`;
      },
    },
    anomaly: { title: () => 'rainfall anomaly', unit: 'mm from normal', zoom: true, note: (s) => `Difference from the 1991–2020 mean of ${num(s.normal)} mm. Zero is normal.` },
    percent: { title: () => 'rainfall anomaly in percent', unit: '% from normal', zoom: true, note: () => 'Percentage departure from the 1991–2020 mean, which allows wetter and drier localities to be compared fairly.' },
    ranking: { title: () => 'seasons ranked from driest to wettest', unit: 'mm', zoom: false, note: (s) => { const x = s.seasons.at(-1); return `Kiremt ${x.year} is the ${T.rankText(x.rank, s.seasons.length).toLowerCase()} seasons. The dark outline marks it.`; } },
    monthly: { title: () => 'rainfall by month', unit: 'mm', zoom: false, note: (s) => {
      if (!s.monthly) return '';
      const i = +el('month-year').value - 1991, m = monthData(s, i);
      const worst = m.map((x, k) => ({ k, gap: x.value - x.normal })).sort((a, b) => a.gap - b.gap)[0];
      return worst.gap < 0 ? `In ${1991 + i}, the largest monthly shortfall was ${MONTHS[worst.k]}: ${num(worst.gap)} mm against its 1991–2020 mean.` : `In ${1991 + i}, no month was below its 1991–2020 mean.`;
    } },
    sensitivity: { title: (s) => (s.row ? 'slope by analysis end year' : 'median Woreda slope by analysis end year'), unit: 'mm per decade', zoom: false, note: (s) => {
      const v = sensitivity(s);
      if (!v?.length) return '';
      const last = v.at(-1), top = v.reduce((a, b) => (Math.abs(b.slope - last.slope) > Math.abs(a.slope - last.slope) ? b : a));
      return `Records start in 1991. Ending in ${top.end} gives ${signed(top.slope, 1)}; ending in ${last.end} gives ${signed(last.slope, 1)} mm per decade. ${v.some((x) => /Drying|Wetting/.test(x.status) || x.supported) ? 'Statistical support also depends on the end year.' : 'No end year gives a statistically supported trend.'}${v.some((x) => !x.eligible) ? ' Hollow points mean inference is withheld.' : ''}`;
    } },
  };

  function monthData(s, i) {
    const base = s.monthly.slice(0, 30);
    return MONTHS.map((_, k) => ({ value: s.monthly[i][k], normal: base.reduce((a, y) => a + y[k], 0) / 30 }));
  }
  function sensitivity(s) {
    if (!s.row) return d.analytics?.sensitivity?.Woreda.map((c) => ({ end: c.end, slope: c.median_slope, lo: null, hi: null, q: null, eligible: true, status: '', supported: c.drying + c.wetting, counts: c }));
    return s.sensitivity?.values?.map((v, i) => ({ end: s.sensitivity.ends[i], slope: v[0], lo: v[1], hi: v[2], p: v[3], q: v[4], eligible: v[4] != null, status: v[5] }));
  }

  const tooltip = (formatter, trigger = 'axis') => ({
    trigger, confine: true, backgroundColor: INK, borderWidth: 0, padding: [9, 12], textStyle: { color: '#fff', fontSize: 13, fontFamily: FONT },
    axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(14,165,233,.09)' } }, formatter,
  });
  // Tooltips are DOM nodes built from text, so names cannot inject markup.
  const tip = (title, big, lines) => h('div', null, h('div', { style: 'opacity:.85' }, title), h('div', { style: 'font-size:17px;font-weight:700' }, big), lines.filter(Boolean).map((t) => h('div', null, t)));
  const yAxis = (label, extra) => ({ type: 'value', name: label, nameLocation: 'end', nameGap: 14, nameTextStyle: { color: MUTED, align: 'left', padding: [0, 0, 0, -34], fontSize: 12 }, axisLabel: { color: MUTED, formatter: (v) => num(v) }, splitLine: { lineStyle: { color: GRID } }, ...extra });
  const xAxis = (data, extra) => ({ type: 'category', data, axisLine: { lineStyle: { color: '#94a3b8' }, onZero: false }, axisTick: { show: false }, axisLabel: { color: TEXT, hideOverlap: true }, ...extra });

  function option() {
    const s = state.subject, view = state.view, c = state.compare, seasons = s.seasons, latest = seasons.at(-1), small = narrow();
    const common = { textStyle: { fontFamily: FONT }, animationDuration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350, grid: { left: 58, right: small ? 30 : 34, top: 58, bottom: 44 } };
    const legend = (data) => ({ top: 4, right: small ? 0 : 28, left: small ? 0 : undefined, type: 'scroll', itemWidth: 20, textStyle: { color: TEXT }, data });

    if (view === 'monthly') {
      const i = +el('month-year').value - 1991, m = monthData(s, i), year = String(1991 + i);
      const series = [['1991–2020 mean', '#b4c0ce', m.map((x) => x.normal)], [year, '#0369a1', m.map((x) => x.value)]];
      if (c?.monthly) series.push([`${c.title}, ${year}`, COMPARE, c.monthly[i]]);
      return { ...common, legend: legend(series.map((x) => x[0])), xAxis: xAxis(MONTHS), yAxis: yAxis('mm'),
        tooltip: tooltip((p) => tip(`${p[0].name} ${year}`, `${num(m[p[0].dataIndex].value)} mm`, [`Month normal ${num(m[p[0].dataIndex].normal)} mm`, `${signed(100 * (m[p[0].dataIndex].value / m[p[0].dataIndex].normal - 1))}% vs normal`, c?.monthly && `${c.title}: ${num(c.monthly[i][p[0].dataIndex])} mm`])),
        series: series.map(([name, color, data]) => ({ name, type: 'bar', data, barMaxWidth: 58, barGap: '6%', itemStyle: { color, borderRadius: [4, 4, 0, 0] }, label: { show: !small, position: 'top', color: TEXT, formatter: (p) => num(p.value) } })) };
    }
    if (view === 'sensitivity') {
      const v = sensitivity(s), other = c && c.row && sensitivity(c);
      const color = INK;
      return { ...common, legend: other ? legend([s.title, c.title]) : undefined, xAxis: xAxis(v.map((x) => `1991–${x.end}`), { axisLabel: { color: TEXT, hideOverlap: true, formatter: small ? (t) => t.slice(5) : undefined } }), yAxis: yAxis('mm per decade'),
        tooltip: tooltip((p) => { const x = v[p[0].dataIndex]; return tip(`1991–${x.end}`, `${signed(x.slope, 1)} mm per decade`, x.counts ? [`Median of ${x.counts.assessed} Woredas`, `${x.counts.positive} positive slopes`, `${x.supported} supported of ${x.counts.eligible} eligible`] : [x.lo != null ? `Nominal 95% interval ${signed(x.lo, 1)} to ${signed(x.hi, 1)}` : 'Interval withheld', x.q != null ? `p ${num(x.p, 3)}; adjusted q ${num(x.q, 3)}` : 'Inference withheld', x.q != null && (x.status === T.CLEAR ? 'Not statistically supported' : `Supported ${x.status.toLowerCase()}`)]); }),
        series: [
          { type: 'custom', silent: true, z: 1, tooltip: { show: false }, data: v.map((x, i) => [i, x.lo, x.hi]).filter((x) => x[1] != null), renderItem: (_, api) => {
            const a = api.coord([api.value(0), api.value(1)]), b = api.coord([api.value(0), api.value(2)]), w = 7;
            const line = (x1, y1, x2, y2) => ({ type: 'line', shape: { x1, y1, x2, y2 }, style: { stroke: '#64748b', lineWidth: 1.6 } });
            return { type: 'group', children: [line(a[0], a[1], b[0], b[1]), line(a[0] - w, a[1], a[0] + w, a[1]), line(b[0] - w, b[1], b[0] + w, b[1])] };
          }, encode: { x: 0, y: [1, 2] } },
          { name: s.title, type: 'line', z: 3, symbolSize: 12, lineStyle: { color, width: 2 }, itemStyle: { color }, data: v.map((x) => ({ value: x.slope, symbol: 'circle', itemStyle: { color: x.eligible ? color : '#fff', borderColor: color, borderWidth: 2 } })),
            label: { show: true, position: 'right', offset: [2, -13], color: TEXT, fontWeight: 600, backgroundColor: 'rgba(255,255,255,.9)', padding: [1, 3], formatter: (p) => signed(p.value) },
            markLine: { silent: true, animation: false, symbol: 'none', label: { show: false }, lineStyle: { color: '#475569', type: 'solid', width: 1.2 }, data: [{ yAxis: 0 }] } },
          ...(other ? [{ name: c.title, type: 'line', z: 2, symbolSize: 9, lineStyle: { color: COMPARE, width: 2 }, itemStyle: { color: COMPARE }, data: other.map((x) => x.slope) }] : []),
        ] };
    }

    const rows = view === 'ranking' ? [...seasons].sort((a, b) => a.mm - b.mm || a.year - b.year) : seasons;
    const field = view === 'anomaly' ? 'anomaly' : view === 'percent' ? 'pct' : 'mm';
    const digits = view === 'percent' ? 1 : 0, suffix = view === 'percent' ? '%' : ' mm';
    const value = (x) => (field === 'mm' ? num(x.mm) : signed(x[field], digits)) + suffix;
    const bars = rows.map((x) => {
      const last = x.year === latest.year;
      return { value: x[field], itemStyle: { color: barColor(x), borderColor: last ? '#0f172a' : 'rgba(71,85,105,.45)', borderWidth: last ? 2.5 : .6, borderRadius: x[field] < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0] },
        label: last ? { show: true, position: x[field] < 0 ? 'bottom' : 'top', color: '#0f172a', fontWeight: 700, fontSize: 13, backgroundColor: 'rgba(255,255,255,.92)', padding: [2, 4], borderRadius: 3, formatter: value(x) } : { show: false } };
    });
    const reference = field === 'mm' ? s.normal : 0;
    const barName = `${s.title} (colour: % from normal)`;
    const series = [{ name: barName, type: 'bar', data: bars, barCategoryGap: small ? '14%' : '22%', z: 2,
      markLine: { silent: true, animation: false, symbol: 'none', z: 4, data: [{ yAxis: reference }], lineStyle: { color: INK, width: 1.8, type: field === 'mm' ? [7, 4] : 'solid' },
        label: { show: true, position: 'insideStartTop', distance: [4, 4], color: INK, fontWeight: 700, fontSize: 12, backgroundColor: 'rgba(255,255,255,.88)', padding: [2, 5], borderRadius: 3, formatter: field === 'mm' ? `Normal 1991–2020: ${num(s.normal)} mm` : 'Normal 1991–2020' } },
      markArea: view === 'history' && el('show-range').checked && s.row?.low != null ? { silent: true, z: 0, itemStyle: { color: 'rgba(14,116,144,.10)' }, data: [[{ yAxis: s.row.low }, { yAxis: s.row.high }]] } : undefined }];
    const names = [];
    if (view === 'history' && s.row?.slope != null && el('show-sen').checked) {
      const label = `Sen’s slope ${signed(s.row.slope, 1)} mm/decade${T.isSupported(s.row) ? '' : ', descriptive'}`;
      names.push(label);
      series.push({ name: label, type: 'line', z: 5, symbol: 'none', lineStyle: { color: TREND, width: 2.4, type: T.isSupported(s.row) ? 'solid' : [9, 5] }, itemStyle: { color: TREND }, data: rows.map((x) => s.row.intercept + (s.row.slope * x.year) / 10) });
    }
    if (view === 'history' && el('show-average').checked) {
      names.push('5-year average (trailing)');
      series.push({ name: '5-year average (trailing)', type: 'line', z: 5, symbol: 'none', lineStyle: { color: AVERAGE, width: 2.4 }, itemStyle: { color: AVERAGE }, data: average(rows) });
    }
    const compared = c && new Map(c.seasons.map((x) => [x.year, x]));
    if (compared) {
      names.push(c.title);
      series.push({ name: c.title, type: 'line', z: 6, symbol: 'circle', symbolSize: 6, lineStyle: { color: COMPARE, width: view === 'ranking' ? 0 : 1.8 }, itemStyle: { color: COMPARE }, data: rows.map((x) => compared.get(x.year)?.[field] ?? null) });
    }
    return { ...common, grid: { ...common.grid, bottom: VIEWS[view].zoom ? 78 : 44 }, legend: names.length ? legend(names) : undefined,
      xAxis: xAxis(rows.map((x) => String(x.year)), view === 'ranking' ? { axisLabel: { color: TEXT, rotate: 90, interval: small ? 2 : 0, fontSize: 11 } } : {}),
      yAxis: yAxis(VIEWS[view].unit, view === 'history' || view === 'ranking' ? { min: 0 } : {}),
      dataZoom: VIEWS[view].zoom ? [{ type: 'slider', height: 20, bottom: 14, borderColor: '#cbd5e1', fillerColor: 'rgba(3,105,161,.12)', handleStyle: { color: '#fff', borderColor: '#0369a1' }, showDataShadow: false, brushSelect: false, minValueSpan: 4, labelFormatter: (_, t) => t, textStyle: { color: MUTED } }] : undefined,
      tooltip: tooltip((p) => {
        const x = rows[p[0].dataIndex], y = compared?.get(x.year);
        return tip(`Kiremt ${x.year}`, `${num(x.mm)} mm`, [`${signed(x.anomaly)} mm (${signed(x.pct, 1)}%) vs normal`, `${T.rankText(x.rank, seasons.length)} seasons`, `Percentile ${num(x.percentile)} of 1991–2020`, y && `${c.title}: ${num(y.mm)} mm (${signed(y.pct, 1)}%)`]);
      }), series };
  }

  function table() {
    const s = state.subject, c = state.compare;
    if (state.view === 'monthly') {
      return { columns: ['Year', ...MONTHS.map((m) => m + ' (mm)'), ...(c?.monthly ? MONTHS.map((m) => `${c.title} ${m} (mm)`) : [])], rows: s.monthly.map((m, i) => [1991 + i, ...m, ...(c?.monthly ? c.monthly[i] : [])]) };
    }
    if (state.view === 'sensitivity') {
      return { columns: ['End year', 'Slope (mm/decade)', '95% low', '95% high', 'p', 'Adjusted q', 'Evidence'], rows: sensitivity(s).map((x) => [x.end, x.slope, x.lo, x.hi, x.p ?? null, x.q ?? null, x.counts ? `Median of Woredas; ${x.supported} supported` : x.status]) };
    }
    const other = c && new Map(c.seasons.map((x) => [x.year, x.mm]));
    const rows = state.view === 'ranking' ? [...s.seasons].sort((a, b) => a.rank - b.rank) : s.seasons;
    return { columns: ['Year', 'Rainfall (mm)', 'Normal (mm)', 'Anomaly (mm)', 'Anomaly (%)', 'Rank (1 = driest)', 'Percentile 1991–2020', ...(other ? [`${c.title} (mm)`] : [])],
      rows: rows.map((x) => [x.year, x.mm, s.normal, x.anomaly, x.pct, x.rank, x.percentile, ...(other ? [other.get(x.year) ?? null] : [])]) };
  }

  function render() {
    const s = state.subject;
    if (!s) return;
    const monthly = Boolean(s.monthly), sens = Boolean(sensitivity(s)?.length);
    for (const b of document.querySelectorAll('[data-chart]')) {
      b.disabled = !s.seasons.length || (b.dataset.chart === 'monthly' && !monthly) || (b.dataset.chart === 'sensitivity' && !sens);
      b.title = b.disabled ? 'Not available for this record in the current analytics build' : '';
    }
    if ((state.view === 'monthly' && !monthly) || (state.view === 'sensitivity' && !sens)) state.view = 'history';
    for (const b of document.querySelectorAll('[data-chart]')) b.setAttribute('aria-pressed', String(b.dataset.chart === state.view));
    for (const o of document.querySelectorAll('.chart-options [data-for]')) o.hidden = o.dataset.for !== 'compare' && o.dataset.for !== state.view;
    if (state.view === 'history') {
      el('show-sen').parentElement.hidden = s.row?.slope == null;
      el('show-range').parentElement.hidden = s.row?.low == null;
    }
    const view = VIEWS[state.view];
    el('bar-key').hidden = !COLOURED.includes(state.view);
    el('chart-title').textContent = `${s.title}: ${view.title(s)}`;
    el('chart-subtitle').textContent = `${s.level} • June–September, ${period} • ${view.unit}`;
    for (const id of ['chart-png', 'chart-csv', 'chart-reset']) el(id).disabled = !s.seasons.length;
    if (!s.seasons.length) {
      chart?.clear();
      el('chart-note').textContent = 'No rainfall assessment is available for this record.';
      el('chart-table').replaceChildren();
      return;
    }
    el('chart-note').textContent = view.note(s);
    el('chart').setAttribute('aria-label', `${el('chart-title').textContent}. ${view.note(s)} All values are in the table below.`);
    el('chart-reset').hidden = !view.zoom;
    chart?.setOption(option(), true);
    const t = table();
    el('chart-table').replaceChildren(h('thead', null, h('tr', null, t.columns.map((x) => h('th', null, x)))),
      h('tbody', null, t.rows.map((r) => h('tr', null, r.map((v, i) => h('td', { class: typeof v === 'number' || v == null ? 'num' : null }, v == null ? '—' : typeof v === 'string' ? v : i === 0 ? String(v) : num(v, Number.isInteger(v) ? 0 : 1)))))));
  }

  const file = () => `tsird-kiremt-${T.slug(state.subject.title)}-${state.view}`;
  el('chart-csv').onclick = () => {
    const t = table();
    T.download(file() + '.csv', T.csv(d, ['Locality', 'Level', 'ID', ...t.columns], t.rows.map((r) => [state.subject.title, state.subject.level, state.subject.id, ...r])), 'text/csv;charset=utf-8');
  };
  el('chart-png').onclick = () => {
    if (!chart) return;
    const holder = h('div', { style: 'position:fixed;left:-4000px;top:0;width:1400px;height:800px' });
    document.body.append(holder);
    const copy = echarts.init(holder, null, { renderer: 'canvas', width: 1400, height: 800 });
    const base = option(), zoom = chart.getOption().dataZoom?.[0];
    const wrap = (t, n) => t.split(' ').reduce((a, w) => { if ((a.at(-1) + ' ' + w).length > n) a.push(w); else a[a.length - 1] = (a.at(-1) + ' ' + w).trim(); return a; }, ['']).join('\n');
    copy.setOption({ ...base, animation: false, backgroundColor: '#fff',
      title: { text: el('chart-title').textContent, subtext: el('chart-subtitle').textContent, left: 40, top: 20, textStyle: { color: INK, fontSize: 26, fontFamily: FONT }, subtextStyle: { color: MUTED, fontSize: 16, fontFamily: FONT } },
      legend: base.legend ? { ...base.legend, top: 98, left: 40, right: undefined, textStyle: { color: TEXT, fontSize: 15 } } : undefined,
      grid: { left: 84, right: 50, top: 168, bottom: 132 },
      dataZoom: zoom ? [{ type: 'inside', start: zoom.start, end: zoom.end }] : undefined,
      graphic: [{ type: 'text', left: 40, bottom: 26, style: { text: wrap(el('chart-note').textContent, 165) + `\nSource: CHIRPS v3 final, Climate Hazards Center UCSB. Analysis: TSIRD Drought Intelligence. PUBLIC REVIEW – EXPERIMENTAL, scientific approval pending. Build ${d.key.slice(0, 12)}.`, fill: MUTED, font: `14px ${FONT}`, lineHeight: 20 } },
        ...(COLOURED.includes(state.view) ? [{ type: 'text', right: 50, top: 34, style: { text: 'Bar colour: ≤ −50% to ≥ +30% from normal', fill: MUTED, font: `14px ${FONT}` } },
          ...T.DEPARTURE.colors.map((c, i) => ({ type: 'rect', left: 1080 + i * 30, top: 60, shape: { width: 30, height: 14 }, style: { fill: c } }))] : [])],
    });
    T.download(file() + '.png', copy.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#fff' }), 'image/png');
    copy.dispose();
    holder.remove();
  };
  el('chart-reset').onclick = () => chart?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
  for (const b of document.querySelectorAll('[data-chart]')) b.onclick = () => { state.view = b.dataset.chart; render(); };
  for (const id of ['show-sen', 'show-average', 'show-range', 'month-year']) el(id).onchange = render;
  for (let y = d.end; y >= 1991; y--) el('month-year').add(new Option(String(y), String(y)));
  matchMedia('(max-width: 760px)').addEventListener('change', render);

  return { state, chart, setSubject(s) { state.subject = s; render(); }, setCompare(s) { state.compare = s; render(); } };
};
