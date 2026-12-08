// Tratamento da transação SAP ZSD377 e cruzamento com o WMS pela Remessa.
// Módulo puro (sem DOM): usado no navegador, nos testes e no script de build.
import { norm } from './parser.js';

/** Colunas aproveitadas (lista branca). Nome, CPF/CNPJ, endereço etc. do cliente nunca são lidos. */
const SAP_COLS = {
  'remessa': 'rem',
  'equipe vendas': 'equipe',
  'esc. vendas': 'esc',
  'centro': 'centro',
  'val.total incl.imp.': 'valor',
  'status sap': 'status',
  'dt.remessa': 'dtRem',
  'dt.ov': 'dtOV',
};
export const SAP_FIELDS = ['rem', 'canal', 'esc', 'centro', 'valor', 'status', 'dtRem', 'dtOV'];

/** Escopo combinado com o negócio. */
export const SAP_ESC = ['B152', 'B154', 'B155']; // MARKETPLACE 1, 2 e 3
export const SAP_CENTROS = ['B123', 'B125'];

/** Cabeçalho da ZSD377? (para distinguir do CSV do WMS no upload) */
export const isSapHeader = (header) => {
  const h = header.map(norm);
  return h.includes('remessa') && h.includes('equipe vendas');
};

/** Remessa normalizada: sem espaços, sem ".0" de planilha e sem zeros à esquerda. */
export const remKey = (v) => String(v ?? '').trim().replace(/\.0+$/, '').replace(/^0+/, '');

/** "BMH-Mercado Livre" -> "Mercado Livre"; "BNQ-AMAZON" -> "Amazon". */
export function channelName(equipe) {
  const s = String(equipe || '').trim();
  if (!s) return 'Não identificado';
  let n = s.replace(/^[A-Z0-9]{2,4}\s*-\s*/, '').trim() || s;
  if (n === n.toUpperCase() && /[A-Z]{3}/.test(n)) n = n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return n;
}
/** "B152-MARKETPLACE 1" -> "Marketplace 1". */
export function escName(esc) {
  const m = /MARKETPLACE\s*(\d+)/i.exec(esc || '');
  return m ? 'Marketplace ' + m[1] : String(esc || '').replace(/^B\d{3}\s*-\s*/, '') || '–';
}

/** Número em formato de planilha (1234.5) ou pt-BR (1.234,50). */
export function parseNum(v) {
  const s = String(v ?? '').trim();
  if (!s) return 0;
  const n = s.includes(',') ? +s.replace(/\./g, '').replace(',', '.') : +s;
  return Number.isFinite(n) ? n : 0;
}

/** Data: serial do Excel (46357), dd/mm/aaaa, dd.mm.aaaa ou aaaa-mm-dd -> epoch ms (início do dia, horário local). */
export function excelDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Math.floor(+s);
    if (n < 20000 || n > 80000) return null;
    return new Date(1899, 11, 30 + n).getTime();
  }
  let m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(s);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]).getTime();
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  return null;
}

/**
 * Aplica o escopo (Esc. Vendas B152/B154/B155 e Centro B123/B125) e mantém só as colunas necessárias.
 * Devolve { cols, rows, total, kept } — formato compacto que vai para o IndexedDB e para a base publicada.
 */
export function treatSap(matrix) {
  const header = matrix[0].map((h) => SAP_COLS[norm(h)] || null);
  const missing = ['rem', 'equipe', 'esc', 'centro'].filter((k) => !header.includes(k));
  if (missing.length) throw new Error('a ZSD377 não tem as colunas: ' + missing.join(', ') + '.');
  const rows = [];
  for (let i = 1; i < matrix.length; i++) {
    const r = {};
    header.forEach((k, j) => { if (k) r[k] = String(matrix[i][j] ?? '').trim(); });
    const escCode = (/^(B\d{3})/.exec(r.esc || '') || [])[1];
    if (!SAP_ESC.includes(escCode) || !SAP_CENTROS.includes((r.centro || '').toUpperCase())) continue;
    rows.push([remKey(r.rem), channelName(r.equipe), escName(r.esc), r.centro.toUpperCase(), parseNum(r.valor), r.status || '', excelDate(r.dtRem), excelDate(r.dtOV)]);
  }
  return { cols: SAP_FIELDS, rows, total: matrix.length - 1, kept: rows.length };
}

/** Índice Remessa -> dados comerciais (ignora linhas ainda sem remessa). */
export function sapIndex(sap) {
  const idx = new Map();
  if (!sap?.rows) return idx;
  const pos = Object.fromEntries((sap.cols || SAP_FIELDS).map((k, i) => [k, i]));
  for (const r of sap.rows) {
    const rem = r[pos.rem];
    if (!rem || idx.has(rem)) continue;
    idx.set(rem, { canal: r[pos.canal], esc: r[pos.esc], centro: r[pos.centro], valor: +r[pos.valor] || 0, sapStatus: r[pos.status], dtRem: r[pos.dtRem], dtOV: r[pos.dtOV] });
  }
  return idx;
}

/** Linhas da ZSD377 em objetos (para coberturas e contagens). */
export function sapRecords(sap) {
  if (!sap?.rows) return [];
  const cols = sap.cols || SAP_FIELDS;
  return sap.rows.map((r) => Object.fromEntries(cols.map((k, i) => [k, r[i]])));
}
