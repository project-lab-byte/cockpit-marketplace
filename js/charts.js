// Biblioteca de gráficos SVG minimalista (sem dependências).
// Especificação visual: barras <= 24px, ponta arredondada 4px, linhas 2px,
// grade hairline recessiva, gap de 2px entre segmentos, tooltip em toda marca.

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
};

export const fmtInt = (v) => (v == null ? '–' : Math.round(v).toLocaleString('pt-BR'));
export const fmtPct = (v, d = 1) => (v == null || isNaN(v) ? '–' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%');
export const fmtNum = (v, d = 1) => (v == null || isNaN(v) ? '–' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const fmtCompact = (v) => (Math.abs(v) >= 10000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil' : fmtInt(v));
export const fmtHours = (h) => {
  if (h == null || isNaN(h)) return '–';
  if (h < 1) return Math.round(h * 60) + ' min';
  if (h < 48) return fmtNum(h, 1) + ' h';
  return fmtNum(h / 24, 1) + ' dias';
};

// ---------- tooltip ----------
let tip;
function tooltip() {
  if (!tip) { tip = document.createElement('div'); tip.className = 'tooltip'; document.body.appendChild(tip); }
  return tip;
}
export function showTip(evt, html) {
  const t = tooltip();
  t.innerHTML = html;
  t.style.display = 'block';
  const pad = 14, w = t.offsetWidth, h = t.offsetHeight;
  let x = evt.clientX + pad, y = evt.clientY + pad;
  if (x + w > innerWidth - 8) x = evt.clientX - w - pad;
  if (y + h > innerHeight - 8) y = evt.clientY - h - pad;
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
export const hideTip = () => { if (tip) tip.style.display = 'none'; };
const bindTip = (node, html) => {
  node.addEventListener('mousemove', (e) => showTip(e, typeof html === 'function' ? html() : html));
  node.addEventListener('mouseleave', hideTip);
};

export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(+v.toFixed(10));
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

// Retângulo com topo arredondado (4px) e base reta.
function barPath(x, y, w, h, r = 4, roundTop = true) {
  if (h <= 0) return '';
  r = Math.min(r, w / 2, h);
  if (!roundTop || r <= 0) return `M${x},${y + h}V${y}H${x + w}V${y + h}Z`;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function hbarPath(x, y, w, h, r = 4) {
  if (w <= 0) return '';
  r = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

function frame(container, height) {
  container.innerHTML = '';
  const width = Math.max(260, container.clientWidth);
  const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'img' }, container);
  return { svg, width, height };
}

/**
 * Colunas (simples ou empilhadas).
 * opts: { categories, series:[{key,label,color,values}], stacked, height, yFormat,
 *         tooltip(i)->html, refs:[{values|value, label, cls}], xLabel(i)->[l1,l2], onClick(i), highlight(i) }
 */
export function columnChart(container, opts) {
  const { categories, series, stacked = true, height = 280, yFormat = fmtCompact } = opts;
  const { svg, width } = frame(container, height);
  const m = { t: 16, r: 12, b: opts.xLabel2 ? 44 : 30, l: 48 };
  const iw = width - m.l - m.r, ih = height - m.t - m.b;
  const n = categories.length;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const tot = stacked ? series.reduce((s, se) => s + (se.values[i] || 0), 0) : Math.max(...series.map((se) => se.values[i] || 0));
    max = Math.max(max, tot);
  }
  (opts.refs || []).forEach((rf) => { const vs = rf.values || [rf.value]; vs.forEach((v) => { if (v > max) max = v; }); });
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const y = (v) => m.t + ih - (v / top) * ih;
  const g = el('g', {}, svg);
  ticks.forEach((t) => {
    el('line', { x1: m.l, x2: width - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'axis' : 'grid' }, g);
    el('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, g).textContent = yFormat(t);
  });
  const band = iw / Math.max(1, n);
  const groupW = Math.min(stacked ? 24 : 24 * series.length + 2 * (series.length - 1), band * 0.7);
  const barW = stacked ? groupW : (groupW - 2 * (series.length - 1)) / series.length;
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor(iw / 46)));
  for (let i = 0; i < n; i++) {
    const cx = m.l + band * i + band / 2;
    const hit = el('rect', { x: m.l + band * i, y: m.t, width: band, height: ih, class: 'hit' + (opts.onClick ? ' clickable' : '') }, g);
    if (opts.highlight && opts.highlight(i)) el('rect', { x: m.l + band * i + 1, y: m.t, width: band - 2, height: ih, class: 'band-hl' }, g);
    if (stacked) {
      let acc = 0;
      const visible = series.filter((se) => (se.values[i] || 0) > 0);
      visible.forEach((se, k) => {
        const v = se.values[i] || 0;
        const y0 = y(acc), y1 = y(acc + v);
        const gap = k > 0 ? 2 : 0; // gap de 2px entre segmentos
        const h = y0 - y1 - gap;
        if (h > 0.5) el('path', { d: barPath(cx - barW / 2, y1, barW, h, 4, k === visible.length - 1), fill: se.color, class: 'mark' }, g);
        acc += v;
      });
    } else {
      series.forEach((se, k) => {
        const v = se.values[i] || 0;
        const x = cx - groupW / 2 + k * (barW + 2);
        if (v > 0) el('path', { d: barPath(x, y(v), barW, y(0) - y(v)), fill: se.color, class: 'mark' }, g);
      });
    }
    (opts.refs || []).forEach((rf) => {
      const v = rf.values ? rf.values[i] : null;
      if (v != null && v > 0) el('line', { x1: cx - band * 0.42, x2: cx + band * 0.42, y1: y(v), y2: y(v), class: 'ref ' + (rf.cls || '') }, g);
    });
    if (i % labelEvery === 0 || n <= 14) {
      const lbl = opts.xLabel ? opts.xLabel(i) : categories[i];
      el('text', { x: cx, y: height - m.b + 16, 'text-anchor': 'middle', class: 'tick' }, g).textContent = lbl;
      if (opts.xLabel2) el('text', { x: cx, y: height - m.b + 31, 'text-anchor': 'middle', class: 'tick sub' }, g).textContent = opts.xLabel2(i);
    }
    if (opts.topLabel) {
      const tot = series.reduce((s, se) => s + (se.values[i] || 0), 0);
      if (tot > 0) el('text', { x: cx, y: y(tot) - 6, 'text-anchor': 'middle', class: 'val' }, g).textContent = opts.topLabel(i);
    }
    g.appendChild(hit);
    if (opts.tooltip) bindTip(hit, () => opts.tooltip(i));
    if (opts.onClick) hit.addEventListener('click', () => opts.onClick(i));
  }
  (opts.refs || []).forEach((rf) => {
    if (rf.value != null) {
      el('line', { x1: m.l, x2: width - m.r, y1: y(rf.value), y2: y(rf.value), class: 'ref ' + (rf.cls || '') }, g);
      el('text', { x: width - m.r, y: y(rf.value) - 5, 'text-anchor': 'end', class: 'tick' }, g).textContent = rf.label;
    }
  });
}

/**
 * Linhas com crosshair. opts: { categories, series:[{label,color,values}], height, yMin, yMax, yFormat, target:{value,label}, tooltip(i) }
 */
export function lineChart(container, opts) {
  const { categories, series, height = 220, yFormat = fmtPct } = opts;
  const { svg, width } = frame(container, height);
  const m = { t: 14, r: 16, b: 30, l: 48 };
  const iw = width - m.l - m.r, ih = height - m.t - m.b;
  const n = categories.length;
  const vals = series.flatMap((s) => s.values.filter((v) => v != null));
  let lo = opts.yMin != null ? opts.yMin : Math.min(...vals);
  let hi = opts.yMax != null ? opts.yMax : Math.max(...vals);
  if (opts.target) { lo = Math.min(lo, opts.target.value); hi = Math.max(hi, opts.target.value); }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  const step = (hi - lo) / 4 || 0.1;
  const ticks = [0, 1, 2, 3, 4].map((k) => lo + step * k);
  const y = (v) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const x = (i) => m.l + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));
  const g = el('g', {}, svg);
  ticks.forEach((t, k) => {
    el('line', { x1: m.l, x2: width - m.r, y1: y(t), y2: y(t), class: k === 0 ? 'axis' : 'grid' }, g);
    el('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, g).textContent = yFormat(t, 0);
  });
  if (opts.target) {
    el('line', { x1: m.l, x2: width - m.r, y1: y(opts.target.value), y2: y(opts.target.value), class: 'ref target' }, g);
    el('text', { x: width - m.r, y: y(opts.target.value) - 5, 'text-anchor': 'end', class: 'tick' }, g).textContent = opts.target.label;
  }
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor(iw / 46)));
  categories.forEach((c, i) => {
    if (i % labelEvery === 0) el('text', { x: x(i), y: height - 10, 'text-anchor': 'middle', class: 'tick' }, g).textContent = opts.xLabel ? opts.xLabel(i) : c;
  });
  series.forEach((s) => {
    let d = '', pen = false;
    s.values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += (pen ? 'L' : 'M') + x(i) + ',' + y(v);
      pen = true;
    });
    if (s.area) {
      const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
      if (pts.length > 1) el('path', { d: `M${pts[0][0]},${y(lo)}` + pts.map((p) => `L${p[0]},${p[1]}`).join('') + `L${pts[pts.length - 1][0]},${y(lo)}Z`, fill: s.color, opacity: 0.1 }, g);
    }
    el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, g);
    // marcador no último ponto + rótulo direto
    for (let i = n - 1; i >= 0; i--) if (s.values[i] != null) {
      el('circle', { cx: x(i), cy: y(s.values[i]), r: 4, fill: s.color, class: 'dot' }, g);
      break;
    }
  });
  // crosshair
  const cross = el('line', { y1: m.t, y2: m.t + ih, class: 'crosshair', visibility: 'hidden' }, g);
  const dots = series.map((s) => el('circle', { r: 4, fill: s.color, class: 'dot', visibility: 'hidden' }, g));
  const hit = el('rect', { x: m.l, y: m.t, width: iw, height: ih, class: 'hit' }, g);
  hit.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / iw) * (n - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      const v = s.values[i];
      if (v == null) dots[k].setAttribute('visibility', 'hidden');
      else { dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(v)); dots[k].setAttribute('visibility', 'visible'); }
    });
    showTip(e, opts.tooltip ? opts.tooltip(i) : categories[i]);
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); hideTip(); });
}

/** Barras horizontais. items: [{label, value, color, display, tooltip}] */
export function hbarChart(container, items, opts = {}) {
  container.innerHTML = '';
  const max = opts.max || Math.max(1e-9, ...items.map((d) => d.value || 0));
  const wrap = document.createElement('div');
  wrap.className = 'hbars';
  items.forEach((d) => {
    const row = document.createElement('div');
    row.className = 'hbar-row' + (opts.onClick ? ' clickable' : '');
    row.innerHTML = `<div class="hbar-label" title="${d.label}">${d.label}</div>
      <div class="hbar-track"><svg width="100%" height="14"><path fill="${d.color || 'var(--series-1)'}"/></svg></div>
      <div class="hbar-val">${d.display != null ? d.display : fmtInt(d.value)}</div>`;
    wrap.appendChild(row);
    const svg = row.querySelector('svg');
    requestAnimationFrame(() => {
      const w = svg.clientWidth || 200;
      row.querySelector('path').setAttribute('d', hbarPath(0, 0, Math.max(d.value > 0 ? 2 : 0, (w * (d.value || 0)) / max), 14));
    });
    if (d.tooltip) bindTip(row, d.tooltip);
    if (opts.onClick) row.addEventListener('click', () => opts.onClick(d));
  });
  container.appendChild(wrap);
}

/** Mapa de calor (sequencial, um só matiz). */
export function heatmap(container, { rows, cols, values, format = fmtInt, tooltip }) {
  container.innerHTML = '';
  const max = Math.max(1, ...values.flat());
  const grid = document.createElement('div');
  grid.className = 'heatmap';
  grid.style.gridTemplateColumns = `56px repeat(${cols.length}, minmax(0, 1fr))`;
  grid.appendChild(document.createElement('div'));
  cols.forEach((c, j) => {
    const h = document.createElement('div');
    h.className = 'hm-col';
    h.textContent = j % 2 === 0 ? c : '';
    grid.appendChild(h);
  });
  rows.forEach((r, i) => {
    const lab = document.createElement('div');
    lab.className = 'hm-row';
    lab.textContent = r;
    grid.appendChild(lab);
    cols.forEach((c, j) => {
      const v = values[i][j];
      const cell = document.createElement('div');
      cell.className = 'hm-cell';
      const t = v / max;
      cell.style.background = v ? `color-mix(in oklab, var(--seq-hi) ${Math.round(8 + t * 92)}%, var(--seq-lo))` : 'var(--hm-empty)';
      bindTip(cell, tooltip ? tooltip(i, j, v) : `${r} ${c}: ${format(v)}`);
      grid.appendChild(cell);
    });
  });
  container.appendChild(grid);
}

/** Mini-sparkline para os cartões de KPI. */
export function sparkline(container, values, color = 'var(--series-1)') {
  container.innerHTML = '';
  const w = container.clientWidth || 120, h = 28;
  const vs = values.filter((v) => v != null);
  if (vs.length < 2) return;
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const svg = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}` }, container);
  let d = '', pen = false;
  values.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    const x = (w - 6) * (i / (values.length - 1)) + 3;
    const y = h - 4 - ((v - lo) / (hi - lo || 1)) * (h - 8);
    d += (pen ? 'L' : 'M') + x + ',' + y;
    pen = true;
  });
  el('path', { d, fill: 'none', stroke: 'var(--spark)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, svg);
  const li = values.length - 1;
  if (values[li] != null) el('circle', { cx: w - 3, cy: h - 4 - ((values[li] - lo) / (hi - lo || 1)) * (h - 8), r: 3, fill: color }, svg);
}
