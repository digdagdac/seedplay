// Inline-SVG chart primitives for the single-file HTML report (no external requests).
// Palette roles come from CSS custom properties defined in html.js (light + dark).
import { maxOf, minOf } from '../metrics/stats.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jsonForScript = v => JSON.stringify(v).replace(/</g, '\\u003c');

export function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) { const d = Math.abs(min) || 1; min -= d / 2; max += d / 2; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e9) / 1e9);
  return out;
}

export const fmtNum = v => {
  if (v == null || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(1) + 'k';
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
};
export const fmtPct = v => (v == null || !Number.isFinite(v) ? '–' : `${(v * 100).toFixed(1)}%`);

let chartSeq = 0;

/**
 * Line chart, one y-axis. series: [{ name, slot (1..8), points: [{x, y}], band?: [{x, lo, hi}], dashed? }]
 * Hover: crosshair + tooltip listing every series at the nearest x (wired by the page script).
 */
export function lineChart({ title, subtitle = '', series, xLabel = 'turn', yFormat = 'num', yMin, yMax, height = 220 }) {
  const id = `c${++chartSeq}`;
  const W = 640, H = height, L = 52, R = 14, T = 12, B = 30;
  const xs = series.flatMap(s => s.points.map(p => p.x));
  const ys = series.flatMap(s => [...s.points.map(p => p.y), ...(s.band || []).flatMap(b => [b.lo, b.hi])]).filter(Number.isFinite);
  if (!xs.length || !ys.length) return `<figure class="chart"><figcaption><b>${esc(title)}</b></figcaption><p class="muted">no data</p></figure>`;
  const x0 = minOf(xs), x1 = maxOf(xs);
  const yt = niceTicks(yMin ?? minOf(ys), yMax ?? maxOf(ys), 4);
  const y0 = yt[0], y1 = yt.at(-1);
  const sx = x => L + (x1 === x0 ? 0.5 : (x - x0) / (x1 - x0)) * (W - L - R);
  const sy = y => T + (1 - (y - y0) / (y1 - y0 || 1)) * (H - T - B);
  const fmt = yFormat === 'pct' ? fmtPct : fmtNum;
  const xt = niceTicks(x0, x1, 8).filter(v => v >= x0 && v <= x1 && Number.isInteger(v));
  let g = '';
  for (const v of yt) g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}"/><text class="tick" x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  for (const v of xt) g += `<text class="tick" x="${sx(v)}" y="${H - B + 16}" text-anchor="middle">${v}</text>`;
  g += `<line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`;
  g += `<text class="tick" x="${W - R}" y="${H - 2}" text-anchor="end">${esc(xLabel)}</text>`;
  for (const s of series) {
    if (s.band && s.band.length > 1) {
      const top = s.band.map(b => `${sx(b.x)},${sy(b.hi)}`).join(' ');
      const bot = [...s.band].reverse().map(b => `${sx(b.x)},${sy(b.lo)}`).join(' ');
      g += `<polygon class="band" style="fill:var(--s${s.slot})" points="${top} ${bot}"/>`;
    }
  }
  for (const s of series) {
    const pts = s.points.filter(p => Number.isFinite(p.y));
    if (!pts.length) continue;
    g += `<polyline class="line${s.dashed ? ' dashed' : ''}" style="stroke:var(--s${s.slot})" points="${pts.map(p => `${sx(p.x)},${sy(p.y)}`).join(' ')}"/>`;
  }
  g += `<line class="xhair" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>`;
  const data = { x0, x1, L, R, W, fmt: yFormat, series: series.map(s => ({ name: s.name, slot: s.slot, dashed: !!s.dashed, pts: s.points.map(p => [p.x, p.y]), band: s.band ? s.band.map(b => [b.x, b.lo, b.hi]) : null })) };
  const legend = series.length > 1 ? `<div class="legend">${series.map(s => `<span><i class="sw${s.dashed ? ' dash' : ''}" style="--c:var(--s${s.slot})"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<figure class="chart" id="${id}"><figcaption><b>${esc(title)}</b>${subtitle ? ` <span class="muted">${esc(subtitle)}</span>` : ''}</figcaption>${legend}
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" data-chart="${id}">${g}<rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></svg>
<script type="application/json" data-for="${id}">${jsonForScript(data)}</script></figure>`;
}

/** Horizontal bars, one per row; value labels in text ink. rows: [{ name, slot, value, note? }] */
export function barChart({ title, subtitle = '', rows, format = 'num' }) {
  const fmt = format === 'pct' ? fmtPct : fmtNum;
  const max = maxOf(rows.map(r => Math.abs(r.value ?? 0)), 1e-9);
  const rowH = 26, W = 900, L = 150, R = 300, H = rows.length * rowH + 8;
  let g = '';
  rows.forEach((r, i) => {
    const y = 4 + i * rowH, w = Math.max(0, ((r.value ?? 0) / max) * (W - L - R));
    g += `<text class="lbl" x="${L - 8}" y="${y + 16}" text-anchor="end">${esc(r.name)}</text>`;
    g += `<rect class="bar" x="${L}" y="${y + 4}" width="${w}" height="16" rx="4" style="fill:var(--s${r.slot})"><title>${esc(r.name)}: ${fmt(r.value)}${r.note ? ` (${esc(r.note)})` : ''}</title></rect>`;
    g += `<text class="val" x="${L + w + 6}" y="${y + 16}">${fmt(r.value)}${r.note ? ` · ${esc(r.note)}` : ''}</text>`;
  });
  return `<figure class="chart bars"><figcaption><b>${esc(title)}</b>${subtitle ? ` <span class="muted">${esc(subtitle)}</span>` : ''}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${g}</svg></figure>`;
}

/** Table whose numeric cells are shaded on a one-hue sequential scale (0..1 → light..dark). */
export function heatTable({ caption, columns, rows, format = 'pct' }) {
  const fmt = format === 'pct' ? fmtPct : fmtNum;
  const head = `<tr><th></th>${columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr>`;
  const body = rows.map(r => `<tr><th>${esc(r.name)}</th>${r.values.map(v => {
    const t = v == null || !Number.isFinite(v) ? 0 : Math.max(0, Math.min(1, format === 'pct' ? v : v));
    return `<td style="background:color-mix(in srgb, var(--seq) ${Math.round(t * 55)}%, transparent)">${fmt(v)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="heat">${caption ? `<caption>${esc(caption)}</caption>` : ''}<thead>${head}</thead><tbody>${body}</tbody></table>`;
}

/** Page script: crosshair + tooltip for line charts. Kept tiny; no external code. */
export const HOVER_SCRIPT = `
(() => {
  const tip = document.createElement('div'); tip.className = 'tip'; document.body.appendChild(tip);
  const fmt = (f, v) => v == null || !isFinite(v) ? '–' : f === 'pct' ? (v * 100).toFixed(1) + '%' : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2);
  document.querySelectorAll('svg[data-chart]').forEach(svg => {
    const data = JSON.parse(document.querySelector('script[data-for="' + svg.dataset.chart + '"]').textContent);
    const hair = svg.querySelector('.xhair'), hit = svg.querySelector('.hit');
    const xs = [...new Set(data.series.flatMap(s => s.pts.map(p => p[0])))].sort((a, b) => a - b);
    const move = e => {
      const box = svg.getBoundingClientRect(), vx = (e.clientX - box.left) / box.width * data.W;
      const t = Math.min(1, Math.max(0, (vx - data.L) / (data.W - data.L - data.R)));
      const xv = data.x0 + t * (data.x1 - data.x0);
      const x = xs.reduce((a, b) => Math.abs(b - xv) < Math.abs(a - xv) ? b : a, xs[0]);
      const px = data.L + (data.x1 === data.x0 ? .5 : (x - data.x0) / (data.x1 - data.x0)) * (data.W - data.L - data.R);
      hair.setAttribute('x1', px); hair.setAttribute('x2', px); hair.setAttribute('visibility', 'visible');
      const rows = data.series.map(s => { const p = s.pts.find(q => q[0] === x), b = s.band && s.band.find(q => q[0] === x);
        return '<div><i class="sw' + (s.dashed ? ' dash' : '') + '" style="--c:var(--s' + s.slot + ')"></i>' + s.name.replace(/[&<>]/g, '') + ': <b>' + fmt(data.fmt, p && p[1]) + '</b>' + (b ? ' <span class="muted">(' + fmt(data.fmt, b[1]) + '–' + fmt(data.fmt, b[2]) + ')</span>' : '') + '</div>'; }).join('');
      tip.innerHTML = '<div class="muted">turn ' + x + '</div>' + rows; tip.style.display = 'block';
      const tw = tip.offsetWidth; tip.style.left = Math.min(window.innerWidth - tw - 8, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
    };
    hit.addEventListener('mousemove', move);
    hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; hair.setAttribute('visibility', 'hidden'); });
  });
})();`;
