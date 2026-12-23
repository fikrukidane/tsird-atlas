/* OpenLayers map: four views, uncertainty hatching, tooltip, legend, selection. */
TsirdTrends.createMap = function createMap(d, { onSelect }) {
  const T = TsirdTrends, { h } = T;
  const el = (id) => document.getElementById(id);
  const state = { view: 'anomaly', level: 'Woreda', selected: null };

  const VIEWS = {
    anomaly: {
      color: (r) => (r.history ? T.DEPARTURE.colors[T.step(T.DEPARTURE, r.history.latest.pct)] : T.NO_DATA),
      hatch: () => false,
      tip: (r) => [`${T.signed(r.history.latest.pct)}% vs normal`, `${T.num(r.history.latest.mm)} mm in ${d.end}; normal ${T.num(r.history.normal)} mm`, T.rankText(r.history.latest.rank, r.history.n) + ' seasons'],
      note: () => `Kiremt ${d.end} rainfall compared with the 1991–2020 mean. This map shows one season, not a long-term trend.`,
    },
    trend: {
      color: (r) => (r.slope == null ? T.NO_DATA : (T.isSupported(r) ? T.SLOPE.supported : T.SLOPE.descriptive)[T.step(T.SLOPE, r.slope)]),
      hatch: T.isWithheld,
      tip: (r) => [`${T.signed(r.slope)} mm per decade`, T.isSupported(r) ? `Statistically ${T.evidence(r).toLowerCase()}` : 'Descriptive slope only; not statistically supported', r.ci ? `Nominal 95% interval ${T.signed(r.ci[0])} to ${T.signed(r.ci[1])}` : 'Interval withheld'],
      note: () => {
        const c = d.summary.counts[state.level];
        return c.drying + c.wetting
          ? `${c.drying} supported drying and ${c.wetting} supported wetting trends among ${c.eligible} eligible records. Pale colours are descriptive slopes only.`
          : `None of these slopes is statistically supported, so every colour is pale. A pale teal area is not evidence of wetting, and a pale brown area is not evidence of drying.`;
      },
    },
    confidence: {
      color: (r) => (T.isExcluded(r) ? T.NO_DATA : T.isWithheld(r) ? T.EVIDENCE.withheld : T.EVIDENCE[r.status]),
      hatch: T.isWithheld,
      tip: (r) => [T.evidence(r), r.q == null ? (r.reason || '').replace(' • ', ': ') : `p ${T.num(r.p, 3)}; adjusted q ${T.num(r.q, 3)}`, `${r.n} seasons`],
      note: () => {
        const c = d.summary.counts[state.level];
        return `${c.eligible} of ${c.assessed} assessed records are eligible for trend inference; ${c.withheld} are withheld. “No supported trend” does not prove that nothing has changed.`;
      },
    },
    recurrence: {
      color: (r) => (T.dryShare(r) == null ? T.NO_DATA : T.RECURRENCE.colors[T.step(T.RECURRENCE, T.dryShare(r))]),
      hatch: () => false,
      tip: (r) => [`${r.dry} dry seasons in ${r.n}`, `${T.num(T.dryShare(r))}% of seasons`, 'Dry: below the local 1991–2020 20th percentile'],
      note: () => 'How often each place fell below its own 1991–2020 20th percentile. About 20% is expected by construction, so only clear departures from 20% are informative.',
    },
  };

  if (!window.ol) {
    el('map').textContent = 'The map library is unavailable. Use the comparison table below.';
    el('map').style.padding = '110px 20px';
    return { setView() {}, setLevel() {}, select() {}, state };
  }

  const pattern = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const g = c.getContext('2d');
    g.strokeStyle = 'rgba(51,65,85,.5)';
    g.lineWidth = 1;
    g.beginPath();
    for (const o of [-8, 0, 8]) { g.moveTo(o - 1, 9); g.lineTo(o + 9, -1); }
    g.stroke();
    return g.createPattern(c, 'repeat');
  })();
  const format = new ol.format.GeoJSON({ featureProjection: 'EPSG:3857' });
  const sources = {};
  function sourceFor(level) {
    if (!sources[level]) {
      sources[level] = new ol.source.Vector({
        features: d.rows.filter((r) => r.level === level).map((r) => {
          const f = new ol.Feature({ geometry: format.readGeometry(r.geometry), row: r });
          f.setId(r.id);
          return f;
        }),
        attributions: 'CHIRPS v3, Climate Hazards Center UCSB',
      });
    }
    return sources[level];
  }

  function style(f, resolution) {
    const r = f.get('row'), view = VIEWS[state.view], native = r.level === 'Native';
    const fill = view.color(r), excluded = fill === T.NO_DATA;
    const lines = el('boundaries').checked;
    const width = state.level === 'Tabia' ? .5 : native ? .3 : 1.1;
    const strong = state.view !== 'anomaly' && state.view !== 'recurrence' && T.isSupported(r);
    const out = [new ol.style.Style({
      fill: new ol.style.Fill({ color: excluded ? 'rgba(255,255,255,.35)' : fill }),
      stroke: new ol.style.Stroke({
        color: strong ? '#0f172a' : excluded ? '#94a3b8' : lines ? (native ? 'rgba(71,85,105,.45)' : '#64748b') : fill,
        width: strong ? 2.2 : lines ? width : .6,
        lineDash: excluded ? [4, 4] : undefined,
      }),
      zIndex: excluded ? 0 : strong ? 3 : 1,
    })];
    if (view.hatch(r)) out.push(new ol.style.Style({ fill: new ol.style.Fill({ color: pattern }), zIndex: 2 }));
    if (el('labels').checked && !native && !excluded && (state.level === 'Woreda' || resolution < 90)) {
      out.push(new ol.style.Style({
        geometry: (feature) => { const g = feature.getGeometry(); return g.getType() === 'MultiPolygon' ? g.getInteriorPoints() : g.getInteriorPoint(); },
        text: new ol.style.Text({
          text: resolution < 220 && r.name_ti ? `${r.name_ti}\n${r.name}` : r.name,
          font: '600 11px "Segoe UI", "Noto Sans Ethiopic", sans-serif',
          fill: new ol.style.Fill({ color: '#0f172a' }),
          stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,.92)', width: 3 }),
        }),
        zIndex: 5,
      }));
    }
    return out;
  }

  const base = new ol.layer.Tile({ source: new ol.source.OSM({ attributions: '© OpenStreetMap contributors' }), opacity: .55 });
  const layer = new ol.layer.Vector({ style, declutter: true, opacity: .93 });
  const highlight = new ol.layer.Vector({
    source: new ol.source.Vector(),
    style: (f) => (f.get('hover')
      ? new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#0ea5e9', width: 2.5 }) })
      : [new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#fff', width: 6 }) }), new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#0f172a', width: 3 }) })]),
  });
  const map = new ol.Map({
    target: 'map', layers: [base, layer, highlight],
    controls: [new ol.control.Zoom(), new ol.control.ScaleLine(), new ol.control.Attribution({ collapsible: true, collapsed: true }),
      new ol.control.FullScreen({ source: el('map-stage'), tipLabel: 'Full-screen map' })],
    interactions: ol.interaction.defaults.defaults({ onFocusOnly: false }),
    view: new ol.View({ center: [0, 0], zoom: 3, maxZoom: 14 }),
  });
  const fit = (extent, maxZoom, duration = 250) => map.getView().fit(extent, { padding: [92, 24, 40, 24], maxZoom, duration });

  const hit = (pixel) => map.forEachFeatureAtPixel(pixel, (f) => f, { layerFilter: (l) => l === layer });
  function mark() {
    const source = highlight.getSource();
    source.clear();
    const f = state.selected && sourceFor(state.level).getFeatureById(state.selected.id);
    if (f && state.selected.level === state.level) source.addFeature(new ol.Feature(f.getGeometry()));
  }
  let hovered = null;
  function hover(f) {
    if (f === hovered) return;
    hovered = f;
    const source = highlight.getSource();
    source.getFeatures().filter((x) => x.get('hover')).forEach((x) => source.removeFeature(x));
    if (f) source.addFeature(new ol.Feature({ geometry: f.getGeometry(), hover: true }));
    if (!f) return;
    const r = f.get('row');
    const lines = T.isExcluded(r) ? ['Excluded from analysis', (r.reason || '').split(';')[0]] : VIEWS[state.view].tip(r);
    el('map-tip').replaceChildren(h('strong', null, T.fullName(r)), h('b', null, lines[0]), ...lines.slice(1).map((t) => h('span', null, t)));
  }
  map.on('pointermove', (e) => {
    if (e.dragging) return;
    const f = hit(e.pixel), tip = el('map-tip');
    hover(f || null);
    tip.hidden = !f;
    map.getTargetElement().style.cursor = f ? 'pointer' : '';
    if (f) {
      const [w, hgt] = map.getSize();
      tip.style.left = Math.max(4, Math.min(e.pixel[0] + 14, w - tip.offsetWidth - 6)) + 'px';
      tip.style.top = (e.pixel[1] + 18 + tip.offsetHeight > hgt ? e.pixel[1] - tip.offsetHeight - 12 : e.pixel[1] + 18) + 'px';
    }
  });
  map.getViewport().addEventListener('pointerleave', () => { hover(null); el('map-tip').hidden = true; });
  map.on('singleclick', (e) => { const f = hit(e.pixel); if (f) onSelect(f.get('row'), false); });

  const ramp = (colors, breaks, unit, ends) => [
    h('div', { class: 'ramp' }, colors.map((c) => h('i', { style: `background:${c}` }))),
    breaks && h('div', { class: 'ramp-ticks' }, breaks.map((b, i) => h('span', { style: `left:${(100 * (i + 1)) / colors.length}%` }, T.signed(b) + unit))),
    ends && h('div', { class: 'ramp-ends' }, h('span', null, ends[0]), h('span', null, ends[1])),
  ];
  const key = (color, text, cls) => h('span', null, h('i', { class: cls, style: `background-color:${color}` }), text);
  function legend() {
    const c = d.summary.counts[state.level], excluded = c.excluded ? key('#fff', 'Excluded') : null;
    const parts = {
      anomaly: () => [h('h4', null, `Kiremt ${d.end} rainfall `, h('small', null, '% departure from 1991–2020 mean')),
        ...ramp(T.DEPARTURE.colors, T.DEPARTURE.breaks, '', ['Drier than normal', 'Wetter than normal']), excluded && h('div', { class: 'keys' }, excluded)],
      trend: () => [h('h4', null, `Sen’s slope 1991–${d.end} `, h('small', null, 'mm per decade')),
        h('span', { class: 'row-label' }, `Descriptive only, not supported (${c.assessed - c.drying - c.wetting})`), ...ramp(T.SLOPE.descriptive, T.SLOPE.breaks, ''),
        h('span', { class: 'row-label' }, `Statistically supported, dark outline (${c.drying + c.wetting})`), ...ramp(T.SLOPE.supported),
        h('div', { class: 'keys' }, key(T.EVIDENCE.withheld, 'Inference withheld', 'hatched'), excluded)],
      confidence: () => [h('h4', null, 'Trend evidence ', h('small', null, 'adjusted q ≤ 0.05')),
        h('div', { class: 'keys' }, key(T.EVIDENCE.Drying, `Supported drying (${c.drying})`, 'supported'), key(T.EVIDENCE.Wetting, `Supported wetting (${c.wetting})`, 'supported'),
          key(T.EVIDENCE[T.CLEAR], `No supported trend (${c.eligible - c.drying - c.wetting})`), key(T.EVIDENCE.withheld, `Inference withheld (${c.withheld})`, 'hatched'), excluded)],
      recurrence: () => [h('h4', null, `Dry seasons 1991–${d.end} `, h('small', null, '% of seasons')),
        h('div', { class: 'ramp' }, T.RECURRENCE.colors.map((x) => h('i', { style: `background:${x}` }))),
        h('div', { class: 'ramp-ticks' }, T.RECURRENCE.breaks.map((b, i) => h('span', { style: `left:${20 * (i + 1)}%` }, b + '%'))), excluded && h('div', { class: 'keys' }, excluded)],
    };
    el('legend').replaceChildren(...parts[state.view]().filter(Boolean));
    el('view-note').textContent = VIEWS[state.view].note();
  }

  const redraw = () => { layer.changed(); legend(); };
  for (const id of ['boundaries', 'labels']) el(id).onchange = () => layer.changed();
  el('basemap').onchange = (e) => base.setVisible(e.target.checked);
  el('reset').onclick = () => fit(sourceFor('Native').getExtent());
  new ResizeObserver(() => map.updateSize()).observe(el('map-stage'));

  return {
    state, map,
    setView(view) { state.view = view; hover(null); redraw(); },
    setLevel(level) { state.level = level; hover(null); layer.setSource(sourceFor(level)); mark(); redraw(); },
    select(row, zoom) {
      state.selected = row;
      mark();
      const f = row && zoom && sourceFor(row.level).getFeatureById(row.id);
      if (f) fit(f.getGeometry().getExtent(), row.level === 'Woreda' ? 9.5 : 11);
    },
    home: () => fit(sourceFor('Native').getExtent(), undefined, 0),
  };
};
