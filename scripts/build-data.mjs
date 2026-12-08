// Converte a extração CSV do Senior WMS em data/dataset.json:
// somente Canal de Venda = MARKETPLACE e sem dados pessoais.
// Uso: node scripts/build-data.mjs [caminho/do/arquivo.csv]
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseCSV, normalize, anonymizeMatrix, onlyMarketplace } from '../js/parser.js';

let src = process.argv[2];
if (!src) {
  const dir = 'data/raw';
  const csvs = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.csv')).map((f) => join(dir, f));
  if (!csvs.length) { console.error('Nenhum CSV em data/raw/'); process.exit(1); }
  src = csvs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}
const buf = readFileSync(src);
let text;
try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
const mk = onlyMarketplace(anonymizeMatrix(parseCSV(text)));
const matrix = mk.matrix;
const rows = normalize(matrix); // valida colunas obrigatórias
const meta = { file: basename(src), builtAt: new Date().toISOString(), rows: rows.length, totalRows: mk.total };
writeFileSync('data/dataset.json', JSON.stringify({ meta, matrix }));
console.log(`OK: ${rows.length} pedidos MARKETPLACE de ${mk.total} linhas -> data/dataset.json (${(statSync('data/dataset.json').size / 1e6).toFixed(1)} MB)`);
