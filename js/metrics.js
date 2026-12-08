// Regras de negócio: SLA e-commerce D+2 (48h) contado a partir de "Emitido em".
import { DAY, dayStart } from './parser.js';

export const SLA_DAYS = 2;
export const SLA_TARGET = 0.95; // meta de OTD (on-time dispatch)

const isWeekend = (t) => { const w = new Date(t).getDay(); return w === 0 || w === 6; };
// Soma dias garantindo meia-noite local mesmo em mudanças de fuso/horário de verão.
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };

const bizCache = new Map();
function addBizDays(day, n) {
  const k = day + ':' + n;
  if (bizCache.has(k)) return bizCache.get(k);
  let d = day, c = 0;
  while (c < n) { d = addDays(d, 1); if (!isWeekend(d)) c++; }
  bizCache.set(k, d);
  return d;
}
const diffCache = new Map();
function bizDiff(a, b) {
  if (b <= a) return 0;
  const k = a + ':' + b;
  if (diffCache.has(k)) return diffCache.get(k);
  let d = a, c = 0;
  while (d < b) { d = addDays(d, 1); if (!isWeekend(d)) c++; }
  diffCache.set(k, c);
  return c;
}
export const calDiff = (a, b) => Math.max(0, Math.round((b - a) / DAY));

/**
 * Estados de SLA por pedido:
 *  ok        expedido até o fim do dia D+2
 *  late      expedido após D+2
 *  open      em aberto, ainda dentro do prazo
 *  overdue   em aberto e prazo vencido (backlog atrasado)
 *  cancel    cancelado (fora dos indicadores de SLA)
 *  noemi     sem data de emissão (não mensurável)
 */
export function applySla(rows, rule, now) {
  const biz = rule === 'uteis';
  for (const r of rows) {
    if (r.status === 'CANCELADO') { r.state = 'cancel'; r.deadline = null; r.dn = null; continue; }
    if (r.emiDay == null) { r.state = 'noemi'; r.deadline = null; r.dn = null; continue; }
    const dueDay = biz ? addBizDays(r.emiDay, SLA_DAYS) : addDays(r.emiDay, SLA_DAYS);
    r.dueDay = dueDay;
    r.deadline = addDays(dueDay, 1) - 1; // 23:59:59.999 do dia D+2
    if (r.exp != null) {
      const expDay = dayStart(r.exp);
      r.dn = biz ? bizDiff(r.emiDay, expDay) : calDiff(r.emiDay, expDay);
      r.state = r.exp <= r.deadline ? 'ok' : 'late';
      r.age = null;
    } else {
      r.dn = null;
      r.state = now <= r.deadline ? 'open' : 'overdue';
      const today = dayStart(now);
      r.age = biz ? bizDiff(r.emiDay, today) : calDiff(r.emiDay, today);
    }
  }
}

export function refNow(rows) {
  let m = 0;
  for (const r of rows) for (const k of ['cad', 'ondaEm', 'sep', 'conf', 'fat', 'exp']) if (r[k] != null && r[k] > m) m = r[k];
  return m || Date.now();
}

export function median(arr) {
  if (!arr.length) return null;
  const a = Float64Array.from(arr).sort();
  const h = a.length >> 1;
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}
export function quantile(arr, q) {
  if (!arr.length) return null;
  const a = Float64Array.from(arr).sort();
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
}
export const mean = (arr) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);

export function groupBy(rows, keyFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    let g = m.get(k);
    if (!g) m.set(k, (g = []));
    g.push(r);
  }
  return m;
}

/** Indicadores-base de um conjunto de pedidos (cancelados já incluídos para a taxa). */
export function summarize(rows) {
  const s = { total: rows.length, cancel: 0, valid: 0, ok: 0, late: 0, open: 0, overdue: 0, noemi: 0, shipped: 0, uni: 0, vol: 0, corte: 0, dn: [], leadH: [] };
  for (const r of rows) {
    s[r.state]++;
    if (r.state === 'cancel' || r.state === 'noemi') continue;
    s.valid++;
    s.uni += r.uni; s.vol += r.vol;
    if (r.status.includes('CORTE')) s.corte++;
    if (r.exp != null) {
      s.shipped++;
      s.dn.push(r.dn);
      if (r.cad != null && r.exp >= r.cad) s.leadH.push((r.exp - r.cad) / 3600000);
    }
  }
  s.measured = s.ok + s.late + s.overdue; // pedidos cujo resultado de SLA já está definido
  s.otd = s.measured ? s.ok / s.measured : null;
  s.backlog = s.open + s.overdue;
  s.cancelRate = s.total - s.noemi ? s.cancel / (s.total - s.noemi) : null;
  s.corteRate = s.valid ? s.corte / s.valid : null;
  s.dnAvg = mean(s.dn);
  s.leadMed = median(s.leadH);
  return s;
}

export const STAGES = [
  ['cad', 'ondaEm', 'Cadastro → Onda'],
  ['ondaEm', 'sep', 'Onda → Separação'],
  ['sep', 'conf', 'Separação → Conferência'],
  ['conf', 'fat', 'Conferência → Faturamento'],
  ['fat', 'exp', 'Faturamento → Expedição'],
];

export function stageTimes(rows) {
  return STAGES.map(([a, b, label]) => {
    const v = [];
    for (const r of rows) if (r[a] != null && r[b] != null && r[b] >= r[a]) v.push((r[b] - r[a]) / 3600000);
    return { label, n: v.length, med: median(v), p90: quantile(v, 0.9), avg: mean(v) };
  });
}

/** Etapa atual de um pedido em aberto (pipeline). */
export function pipelineStage(r) {
  if (r.exp != null) return 'Expedido';
  if (r.fat != null) return 'Faturado / aguardando coleta';
  if (r.conf != null) return 'Conferido / faturamento';
  if (r.sep != null) return 'Separado / conferência';
  if (r.ondaEm != null) return 'Em onda / separação';
  return 'Importado / sem onda';
}
export const PIPELINE_ORDER = ['Importado / sem onda', 'Em onda / separação', 'Separado / conferência', 'Conferido / faturamento', 'Faturado / aguardando coleta'];

export { addDays, isWeekend };
