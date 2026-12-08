import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractionTime, freshness, ago } from '../js/publish.js';
import { anonymizeMatrix } from '../js/parser.js';

test('horário de extração vem do número no nome do arquivo', () => {
  assert.equal(extractionTime('Exportacao_1796049121711.csv', 5), 1796049121711);
  assert.equal(extractionTime('Cockpit Marketplace.csv', 5), 5);
});

test('selo: verde até 2 h, amarelo até 4 h, vermelho acima', () => {
  const now = 1_800_000_000_000, h = 3600000;
  assert.equal(freshness(now - 1.5 * h, now), 'good');
  assert.equal(freshness(now - 3 * h, now), 'warn');
  assert.equal(freshness(now - 5 * h, now), 'bad');
  assert.equal(ago(now - 90 * 60000, now), 'há 1 h 30 min');
});

test('lista branca descarta destinatário e colunas desconhecidas', () => {
  const m = anonymizeMatrix([['Pedido de Venda', 'Destinatário', 'CPF', 'Canal de Venda'], ['1', 'FULANO', '123', 'MARKETPLACE']]);
  assert.deepEqual(m, [['Pedido de Venda', 'Canal de Venda'], ['1', 'MARKETPLACE']]);
});
