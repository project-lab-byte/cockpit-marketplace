import test from 'node:test';
import assert from 'node:assert/strict';
import { readXlsx } from '../js/xlsx.js';
import { treatSap, sapIndex, channelName, escName, remKey, excelDate, parseNum, isSapHeader } from '../js/sap.js';
import { scopeWms, isWmsHeader, parseCSV } from '../js/parser.js';

// ZIP "stored" (sem compressão) mínimo, suficiente para um .xlsx de teste
function zipStored(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), d = enc.encode(text);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint32(18, d.length, true); lh.setUint32(22, d.length, true); lh.setUint16(26, n.length, true);
    parts.push(new Uint8Array(lh.buffer), n, d);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint32(20, d.length, true); ch.setUint32(24, d.length, true); ch.setUint16(28, n.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), n);
    off += 30 + n.length + d.length;
  }
  const csize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, csize, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0; all.forEach((a) => { out.set(a, p); p += a.length; });
  return out.buffer;
}

const HEAD = ['Status SAP', 'Equipe Vendas', 'Esc. Vendas', 'Centro', 'Nome do Cliente', 'Remessa', 'Val.total incl.imp.', 'Dt.Remessa'];
const sheetXml = (rows) => `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => {
  const ref = String.fromCharCode(65 + j) + (i + 1);
  return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v.replace(/&/g, '&amp;')}</t></is></c>`;
}).join('')}</row>`).join('')}</sheetData></worksheet>`;

test('lê .xlsx (inline strings, números) e aplica o escopo da ZSD377', async () => {
  const rows = [
    HEAD,
    ['Pedido em Trânsito', 'BMH-Mercado Livre', 'B155-MARKETPLACE 3', 'B125', 'FULANO', 8007000001, 2971.5, 46357],
    ['Pagamento Aprovado', 'BNQ-AMAZON', 'B154-MARKETPLACE 2', 'B123', 'CICLANO', 8007000002, 100, 46358],
    ['Entregue', 'BMA-MIDEA STORE', 'B151-MIDEA STORE', 'B125', 'X', 8007000003, 50, 46357], // fora: Esc. Vendas
    ['Entregue', 'BME-Magazine Luiza', 'B152-MARKETPLACE 1', 'B127', 'Y', 8007000004, 50, 46357], // fora: Centro
  ];
  const buf = zipStored({ 'xl/worksheets/sheet1.xml': sheetXml(rows) });
  const m = await readXlsx(buf);
  assert.deepEqual(m[0], HEAD);
  assert.ok(isSapHeader(m[0]));
  assert.ok(!isWmsHeader(m[0]));
  const t = treatSap(m);
  assert.equal(t.total, 4);
  assert.equal(t.kept, 2);
  assert.ok(!JSON.stringify(t).includes('FULANO'), 'nome do cliente não pode ser guardado');
  const idx = sapIndex(t);
  const a = idx.get('8007000001');
  assert.equal(a.canal, 'Mercado Livre');
  assert.equal(a.esc, 'Marketplace 3');
  assert.equal(a.valor, 2971.5);
  assert.equal(new Date(a.dtRem).toDateString(), new Date(2026, 11, 1).toDateString());
  assert.equal(idx.get('8007000002').canal, 'Amazon');
});

test('normalizações da ZSD377', () => {
  assert.equal(channelName('BWI-Banco Itaú'), 'Banco Itaú');
  assert.equal(channelName('BNQ-AMAZON'), 'Amazon');
  assert.equal(escName('B152-MARKETPLACE 1'), 'Marketplace 1');
  assert.equal(remKey(' 008007123.0 '), '8007123');
  assert.equal(parseNum('1.234,50'), 1234.5);
  assert.equal(parseNum('1234.5'), 1234.5);
  assert.equal(new Date(excelDate('07/12/2026')).getDate(), 7);
  assert.equal(excelDate(''), null);
});

test('escopo do WMS guarda MARKETPLACE e as operações B123_B110/B124_B110', () => {
  const H = 'Pedido de Venda,Classificação Tipo Pedido,Canal de Venda,Emitido em';
  const m = parseCSV([H, '1,B124_B110 - MIDEA,,01/12/2026', '2,B180_B412 - GARANTIA,,01/12/2026', '3,B158_B114 - X,MARKETPLACE,01/12/2026', '4,B123_B110 - MIDEA,,01/12/2026'].join('\n'));
  assert.ok(isWmsHeader(m[0]));
  const s = scopeWms(m);
  assert.equal(s.total, 4);
  assert.deepEqual(s.matrix.slice(1).map((r) => r[0]), ['1', '3', '4']);
});
