import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseCSV, parseDate, segmentOf } from '../js/parser.js';
import { applySla, summarize } from '../js/metrics.js';

const H = 'Pedido de Venda,Nota Fiscal,Classificação Tipo Pedido,Canal de Venda,Destinatário,Status,Transportadora,Qtde Uni,Qtde SKU,Qtde Volume,Cadastrada em,Emitido em,Onda Gerada em,Separado em,Conferido em,Faturado em,Expedido em';
const row = (p, status, emi, exp, cls = 'B124_B110 - MIDEA') => `${p},1,${cls},,FULANO,${status},X,1,1,1,${emi} 08:00:00,${emi} 00:00:00,,,,,${exp || ''}`;
const now = parseDate('07/12/2026 18:00:00');

function build(lines, rule = 'corridos') {
  const rows = normalize(parseCSV([H, ...lines].join('\n')));
  applySla(rows, rule, now);
  return rows;
}

test('SLA D+2 corridos: fim do dia D+2 é no prazo', () => {
  const [a, b, c] = build([
    row(1, 'EXPEDIDO', '01/12/2026', '03/12/2026 23:59:00'),
    row(2, 'EXPEDIDO', '01/12/2026', '04/12/2026 00:10:00'),
    row(3, 'EXPEDIDO', '01/12/2026', '01/12/2026 10:00:00'),
  ]);
  assert.equal(a.state, 'ok'); assert.equal(a.dn, 2);
  assert.equal(b.state, 'late'); assert.equal(b.dn, 3);
  assert.equal(c.state, 'ok'); assert.equal(c.dn, 0);
});

test('em aberto: no prazo vs atrasado, cancelado e sem emissão', () => {
  const r = build([
    row(1, 'IMPORTADO', '06/12/2026'),
    row(2, 'IMPORTADO', '04/12/2026'),
    row(3, 'CANCELADO', '04/12/2026'),
    `4,1,B124_B110 - MIDEA,,X,EXPEDIDO,X,1,1,1,01/12/2026 08:00:00,,,,,,02/12/2026 10:00:00`,
  ]);
  assert.deepEqual(r.map((x) => x.state), ['open', 'overdue', 'cancel', 'noemi']);
  const s = summarize(r);
  assert.equal(s.valid, 2); assert.equal(s.backlog, 2); assert.equal(s.otd, 0);
});

test('dias úteis: emitido sexta vence terça', () => {
  const [a, b] = build([
    row(1, 'EXPEDIDO', '04/12/2026', '07/12/2026 10:00:00'), // sex -> seg
    row(2, 'IMPORTADO', '04/12/2026'),
  ], 'uteis');
  assert.equal(new Date(a.dueDay).getDate(), 8);
  assert.equal(a.state, 'ok'); assert.equal(a.dn, 1);
  assert.equal(b.state, 'open');
});

test('segmentos e anonimização de campos', () => {
  assert.equal(segmentOf('B123_B149 - EMB. ALT. LIVRE'), 'E-commerce');
  assert.equal(segmentOf('B180_B412 - GARANTIA PEÇAS'), 'Garantia');
  const [r] = build([row(1, 'EXPEDIDO', '01/12/2026', '02/12/2026 10:00:00')]);
  assert.equal(r.dest, undefined);
  assert.equal(r.op, 'B124_B110');
});

test('carga mantém somente Canal de Venda = MARKETPLACE', async () => {
  const { onlyMarketplace } = await import('../js/parser.js');
  const csv = [H, row(1, 'EXPEDIDO', '01/12/2026', '02/12/2026 10:00:00'), row(2, 'IMPORTADO', '01/12/2026')].join('\n')
    .replace('\n1,1,B124_B110 - MIDEA,,', '\n1,1,B124_B110 - MIDEA,marketplace,');
  const out = onlyMarketplace(parseCSV(csv));
  assert.equal(out.total, 2);
  assert.equal(out.kept, 1);
  assert.equal(normalize(out.matrix)[0].pedido, '1');
});
