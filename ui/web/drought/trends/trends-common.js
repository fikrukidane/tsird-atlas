/* Shared evidence helpers. Statistics come from the API; none are computed here. */
window.TsirdTrends = (() => {
  const CLEAR = 'No clear trend detected';
  // Diverging brown to teal, colour-vision safe. Dry is always brown.
  const DEPARTURE = {
    breaks: [-50, -40, -30, -20, -10, 10, 20, 30],
    colors: ['#543005', '#8c510a', '#bf812d', '#d9ae5f', '#ecd6a3', '#dfe3e8', '#a6dbd3', '#5fb8ac', '#23857c'],
  };
  const SLOPE = {
    breaks: [-20, 0, 20],
    descriptive: ['#dcc29a', '#f1e6d3', '#d9ece9', '#a9d3cd'],
    supported: ['#8c510a', '#bf812d', '#35978f', '#01665e'],
  };
  const RECURRENCE = { breaks: [15, 20, 25, 30], colors: ['#fff3d6', '#fed98e', '#fe9929', '#d95f0e', '#8c2d04'] };
  const EVIDENCE = { Drying: '#bf812d', Wetting: '#35978f', [CLEAR]: '#d5dde7', withheld: '#eef1f5' };
  const NO_DATA = '#ffffff';
  const step = (scale, value) => scale.breaks.filter((b) => value >= b).length;

  const minus = (s) => s.replace('-', '−');
  const num = (v, digits = 0) => (v == null ? '—' : minus(v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })).replace(/^−(0(\.0+)?)$/, '$1'));
  const signed = (v, digits = 0) => { const s = num(v, digits); return v > 0 && Number(v.toFixed(digits)) !== 0 ? '+' + s : s; };
  const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const rankText = (rank, n) => (rank === 1 ? `Driest of ${n}` : rank === n ? `Wettest of ${n}` : `${ordinal(rank)} driest of ${n}`);

  const isExcluded = (r) => !r.history;
  const isWithheld = (r) => !isExcluded(r) && r.q == null;
  const isSupported = (r) => r.status === 'Drying' || r.status === 'Wetting';
  const evidence = (r) => (isExcluded(r) ? 'Excluded from analysis' : isWithheld(r) ? 'Inference withheld' : isSupported(r) ? `Supported ${r.status.toLowerCase()}` : 'No supported trend');
  const dryShare = (r) => (r.dry == null || !r.n ? null : (100 * r.dry) / r.n);

  // Tiny DOM builder; every value is set as text, never parsed as HTML.
  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'style') node.style.cssText = value;
      else if (key.startsWith('on')) node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter((c) => c != null && c !== false));
    return node;
  }

  const name = (r) => r.level === 'Native' ? `Grid cell ${r.id}` : r.name || `Unnamed record ${r.id}`;
  const fullName = (r) => [name(r), r.level === 'Native' ? '' : r.name_ti].filter(Boolean).join(' · ');
  const levelName = (r) => ({ Native: '~5 km CHIRPS cell', Region: 'Study area' }[r.level] || r.level) + (r.parent ? ` in ${r.parent}` : '');

  function download(filename, content, type) {
    const link = h('a', { download: filename, href: content.startsWith('data:') ? content : URL.createObjectURL(new Blob([content], { type })) });
    document.body.append(link);
    link.click();
    link.remove();
    if (!content.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }
  // Text cells are quoted, with a guard against spreadsheet formula execution.
  const csvCell = (v) => (v == null ? '' : typeof v === 'number' ? String(v) : '"' + String(v).replace(/^\s*[=+@-]/, "'$&").replaceAll('"', '""') + '"');
  function csv(d, columns, rows) {
    const notes = ['status', 'source', 'baseline', 'method', 'boundary', 'fingerprint'];
    const values = ['PUBLIC REVIEW – EXPERIMENTAL; SCIENTIFIC REVIEW PENDING', 'CHIRPS v3 final; Kiremt June-September', '1991-2020 mean', d.method, d.boundary, d.key];
    return '\ufeff' + [[...columns, ...notes], ...rows.map((r) => [...r, ...values])].map((r) => r.map(csvCell).join(',')).join('\r\n');
  }
  const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'record';

  return { CLEAR, DEPARTURE, SLOPE, RECURRENCE, EVIDENCE, NO_DATA, step, num, signed, ordinal, rankText, isExcluded, isWithheld, isSupported, evidence, dryShare, h, name, fullName, levelName, download, csv, slug };
})();
