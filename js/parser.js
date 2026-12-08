// Leitura e normalização da extração do Senior WMS.
// Módulo puro (sem DOM): usado no navegador e no script Node de build.

export const DAY = 86400000;

// Colunas reconhecidas -> chave interna. Comparação sem acento / caixa.
const COLS = {
  'depositante': 'dep',
  'pedido de venda': 'pedido',
  'nota fiscal': 'nf',
  'classificacao tipo pedido': 'cls',
  'canal de venda': 'canal',
  'destinatario': 'dest',
  'onda': 'onda',
  'status': 'status',
  'transportadora': 'transp',
  'carga': 'carga',
  'qtde uni': 'uni',
  'qtde sku': 'sku',
  'qtde volume': 'vol',
  'cadastrada em': 'cad',
  'emitido em': 'emi',
  'onda gerada em': 'ondaEm',
  'separado em': 'sep',
  'conferido em': 'conf',
  'faturado em': 'fat',
  'expedido em': 'exp',
};

export const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').trim().toLowerCase();

/** Parser CSV (RFC 4180) com detecção de separador ( , ou ; ). */
export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.slice(0, text.indexOf('\n'));
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/** "dd/mm/aaaa hh:mm:ss" -> epoch ms (horário local) ou null. */
export function parseDate(s) {
  if (!s) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s.trim());
  if (!m) return null;
  return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
}

export const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Segmento de negócio a partir do sufixo da classificação (Bxxx_B110 ...). */
export function segmentOf(cls) {
  const m = /_(B\d{3})/.exec(cls || '');
  const code = m ? m[1] : '';
  if (code === 'B110' || code === 'B149') return 'E-commerce';
  if (code === 'B412' || code === 'B413') return 'Garantia';
  if (code === 'B130' || code === 'B114') return 'Peças & Lojas';
  if (code === 'B416') return 'Blue Service';
  if (code === 'B137') return 'Avaria / Rejeito';
  return 'Sem classificação';
}

/** Recebe matriz [cabeçalho, ...linhas] e devolve registros normalizados. */
export function normalize(matrix) {
  const header = matrix[0].map((h) => COLS[norm(h)] || null);
  const missing = ['pedido', 'cls', 'canal', 'status', 'emi', 'exp'].filter((k) => !header.includes(k));
  if (missing.length) throw new Error('Colunas obrigatórias ausentes na extração: ' + missing.join(', '));
  const out = [];
  for (let i = 1; i < matrix.length; i++) {
    const src = matrix[i];
    const r = {};
    header.forEach((k, j) => { if (k) r[k] = (src[j] || '').trim(); });
    const cls = r.cls || '';
    const op = (/^(B\d{3}_B\d{3})/.exec(cls) || [])[1] || 'Sem classificação';
    const emi = parseDate(r.emi);
    out.push({
      pedido: r.pedido || '',
      nf: r.nf || '',
      cls: cls || 'Sem classificação',
      op,
      seg: segmentOf(cls),
      canal: (r.canal || '').toUpperCase() || 'NÃO INFORMADO',
      status: (r.status || '').toUpperCase(),
      transp: (r.transp || '').replace(/\.$/, '') || 'Sem transportadora',
      carga: r.carga || '',
      uni: +r.uni || 0,
      sku: +r.sku || 0,
      vol: +r.vol || 0,
      cad: parseDate(r.cad),
      emi,
      emiDay: emi == null ? null : dayStart(emi),
      ondaEm: parseDate(r.ondaEm),
      sep: parseDate(r.sep),
      conf: parseDate(r.conf),
      fat: parseDate(r.fat),
      exp: parseDate(r.exp),
    });
  }
  return out;
}

/**
 * Privacidade (lista branca): mantém só as colunas que o painel usa e descarta o Destinatário.
 * Qualquer coluna nova que o WMS passe a exportar também é descartada.
 */
export function anonymizeMatrix(matrix) {
  const keep = matrix[0].map((h, j) => ({ j, k: COLS[norm(h)] })).filter((c) => c.k && c.k !== 'dest').map((c) => c.j);
  return matrix.map((r) => keep.map((j) => r[j]));
}

export const MARKETPLACE = 'MARKETPLACE';

/**
 * Escopo do painel: somente pedidos com "Canal de Venda" = MARKETPLACE.
 * Aplicado na carga (antes de salvar), então os demais canais nunca chegam ao painel.
 */
export function onlyMarketplace(matrix) {
  const idx = matrix[0].findIndex((h) => COLS[norm(h)] === 'canal');
  if (idx < 0) throw new Error('A extração não tem a coluna "Canal de Venda".');
  const body = matrix.slice(1).filter((r) => (r[idx] || '').trim().toUpperCase() === MARKETPLACE);
  return { matrix: [matrix[0], ...body], total: matrix.length - 1, kept: body.length };
}

/** Operações (classificação) dos centros marketplace B123 e B125 no WMS. */
export const MKP_OPS = ['B123_B110', 'B124_B110'];

/**
 * Escopo guardado na carga do WMS: pedidos com Canal de Venda = MARKETPLACE e todos os pedidos das
 * operações B123_B110 / B124_B110 (no WMS o canal vem vazio na maioria deles). O que é marketplace
 * de fato é decidido depois, no cruzamento com a ZSD377 pela Remessa.
 */
export function scopeWms(matrix) {
  const iCanal = matrix[0].findIndex((h) => COLS[norm(h)] === 'canal');
  const iCls = matrix[0].findIndex((h) => COLS[norm(h)] === 'cls');
  if (iCanal < 0) throw new Error('A extração não tem a coluna "Canal de Venda".');
  const body = matrix.slice(1).filter((r) => (r[iCanal] || '').trim().toUpperCase() === MARKETPLACE
    || MKP_OPS.includes((/^(B\d{3}_B\d{3})/.exec((r[iCls] || '').trim()) || [])[1]));
  return { matrix: [matrix[0], ...body], total: matrix.length - 1, kept: body.length };
}

/** É o cabeçalho da extração do WMS? */
export const isWmsHeader = (header) => header.some((h) => COLS[norm(h)] === 'pedido') && header.some((h) => COLS[norm(h)] === 'emi');
