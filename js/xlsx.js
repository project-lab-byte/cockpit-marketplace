// Leitor mínimo de .xlsx (primeira planilha) sem dependências.
// Um .xlsx é um ZIP de XMLs: lemos o diretório central, descompactamos com
// DecompressionStream('deflate-raw') (navegadores atuais e Node 18+) e extraímos as células.
// Datas chegam como número serial do Excel; quem consome converte (ver excelDate).

const td = new TextDecoder('utf-8');

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Lista as entradas do ZIP: nome -> função que devolve o conteúdo (Uint8Array). */
export function unzipIndex(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('arquivo .xlsx inválido (não é um ZIP).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('arquivo .xlsx corrompido.');
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, async () => {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRaw(data);
      throw new Error('compressão não suportada no .xlsx (método ' + method + ').');
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1));
  return ENT[e] ?? m;
});
const texts = (xml) => { let s = ''; for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) s += m[1] || ''; return unxml(s); };

function colIndex(ref) {
  let n = 0;
  for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); }
  return n - 1;
}

/** Converte a primeira planilha em matriz [cabeçalho, ...linhas] de strings. */
export async function readXlsx(buf) {
  const zip = unzipIndex(buf);
  const read = async (name) => (zip.has(name) ? td.decode(await zip.get(name)()) : null);
  // primeira planilha segundo o workbook (com fallback para sheet1.xml)
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = await read('xl/workbook.xml');
  const rels = await read('xl/_rels/workbook.xml.rels');
  const rid = wb && /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
  if (rid && rels) {
    const target = new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]
      || new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels)?.[1];
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  }
  if (!zip.has(sheetPath)) sheetPath = [...zip.keys()].find((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k));
  if (!sheetPath) throw new Error('nenhuma planilha encontrada no .xlsx.');
  const sst = [];
  const ss = await read('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) sst.push(texts(m[1]));
  const xml = await read(sheetPath);
  const rows = [];
  for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = [];
    let next = 0;
    for (const cm of (rm[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const j = ref ? colIndex(ref) : next;
      next = j + 1;
      const t = /\bt="(\w+)"/.exec(attrs)?.[1];
      const body = cm[2] || '';
      let v = '';
      if (t === 'inlineStr') v = texts(body);
      else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (raw != null) v = t === 's' ? sst[+raw] ?? '' : unxml(raw);
      }
      while (row.length < j) row.push('');
      row[j] = v;
    }
    rows.push(row);
  }
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => { while (r.length < width) r.push(''); return r; });
}

/** É um ZIP (xlsx)? */
export const isZip = (buf) => { const u = new Uint8Array(buf, 0, 4); return u[0] === 0x50 && u[1] === 0x4b && u[2] === 3 && u[3] === 4; };
