import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normEmail, validEmail, passwordIssue, displayName } from '../js/auth.js';

test('só e-mails @mideacarrier.com são aceitos', () => {
  assert.equal(validEmail('ana.souza@mideacarrier.com'), true);
  assert.equal(validEmail('ana.souza@gmail.com'), false);
  assert.equal(validEmail('ana@mideacarrier.com.br'), false);
  assert.equal(validEmail('ana@fake-mideacarrier.com'), false);
});

test('prefixo vira e-mail completo e nome amigável', () => {
  assert.equal(normEmail(' Ana.Souza '), 'ana.souza@mideacarrier.com');
  assert.equal(displayName('ana.souza@mideacarrier.com'), 'Ana Souza');
});

test('regras de senha', () => {
  assert.ok(passwordIssue('abc1'));
  assert.ok(passwordIssue('abcdefgh'));
  assert.equal(passwordIssue('abcd1234'), '');
});
