// Monta data/dataset.json (uso local) a partir da extração CSV do Senior WMS e, se houver, da ZSD377 do SAP.
// Marketplace = remessa presente na ZSD377 tratada ou Canal de Venda = MARKETPLACE; sem dados pessoais.
// Uso: node scripts/build-data.mjs [wms.csv] [zsd377.xlsx|.csv]
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseCSV, normalize, anonymizeMatrix, scopeWms, isWmsHeader, MARKETPLACE } from '../js/parser.js';
import { treatSap, sapIndex, isSapHeader, remKey } from '../js/sap.js';
import { readXlsx, isZip } from '../js/xlsx.js';

const decode = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); } };
const load = async (f) => { const b = readFileSync(f); const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return isZip(ab) ? readXlsx(ab) : parseCSV(decode(b)); };

const candidates = process.argv.slice(2);
if (!candidates.length) {
  for (const dir of ['data/raw', '.']) if (existsSync(dir)) readdirSync(dir).filter((f) => /\.(csv|xlsx)$/i.test(f)).forEach((f) => candidates.push(join(dir, f)));
}
candidates.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs); // mais recentes primeiro

let wms = null, sap = null;
for (const f of candidates) {
  const m = await load(f);
  if (!m.length) continue;
  if (!wms && isWmsHeader(m[0])) wms = { f, m };
  else if (!sap && isSapHeader(m[0])) sap = { f, t: treatSap(m) };
}
if (!wms) { console.error('Nenhuma extração do WMS encontrada (data/raw/*.csv).'); process.exit(1); }

const sc = scopeWms(anonymizeMatrix(wms.m));
const idx = sapIndex(sap?.t);
const recs = normalize(sc.matrix);
const matrix = [sc.matrix[0]];
recs.forEach((r, i) => { if (idx.has(remKey(r.pedido)) || r.canal === MARKETPLACE) matrix.push(sc.matrix[i + 1]); });
const meta = { file: basename(wms.f), builtAt: new Date().toISOString(), rows: matrix.length - 1, totalRows: sc.total };
if (sap) Object.assign(meta, { sapFile: basename(sap.f), sapTotalRows: sap.t.total, sapExtractedAt: statSync(sap.f).mtimeMs });
writeFileSync('data/dataset.json', JSON.stringify({ meta, matrix, sap: sap ? { cols: sap.t.cols, rows: sap.t.rows } : null }));
console.log(`OK: ${meta.rows} pedidos marketplace de ${sc.total} linhas do WMS${sap ? ` · ZSD377 com ${sap.t.kept} linhas` : ' · sem ZSD377'} -> data/dataset.json (${(statSync('data/dataset.json').size / 1e6).toFixed(1)} MB)`);
