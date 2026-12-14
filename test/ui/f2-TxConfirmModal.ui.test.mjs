// F2: TxConfirmModal shows every I9 field before anything is sent, and the "public and permanent"
// notice whenever data is written. Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as ui from './.out/entry.js';

const { components, textOf } = ui;
const h = React.createElement;
const mod = components['common/TxConfirmModal.jsx'];

const details = {
  chainId: 100,
  chainName: 'Gnosis',
  from: '0x1111111111111111111111111111111111111111',
  accountKind: 'extension',
  contractName: 'CredentialsStorage',
  to: '0x0289b43Ca55247BE0DB4205F0dF20EE628357617',
  fn: 'setKey',
  args: [{ name: 'encType', value: 'ZX-RC-SCRYPT-A256GCM-v2' }, { name: 'payload', value: '{"v":"signerapp-envelope-2"}' }],
  value: '0',
  valueEther: '0.0',
  gasLimit: '120000',
  feeEther: '0.00036',
  maxFeeEther: '0.00048',
  writesData: true
};

const render = (d) => textOf(renderToStaticMarkup(h(mod.default, { details: d, onConfirm: () => {}, onCancel: () => {} })));

test('TxConfirmModal shows chain, from, contract name and address, function, arguments, value and fee (I9)', () => {
  const text = render(details);
  assert.match(text, /Confirm transaction/);
  assert.match(text, /Gnosis \(chain 100\)/);
  assert.match(text, new RegExp(details.from));
  assert.match(text, /CredentialsStorage/);
  assert.match(text, new RegExp(details.to));
  assert.match(text, /setKey/);
  assert.match(text, /encType ZX-RC-SCRYPT-A256GCM-v2/);
  assert.match(text, /payload \{"v":"signerapp-envelope-2"\}/);
  assert.match(text, /Value 0/);
  assert.match(text, /≈ 0\.00036 xDAI/);
  assert.match(text, /at most 0\.00048 xDAI, gas limit 120000/);
  assert.match(text, /Cancel/);
  assert.match(text, /Confirm and send/);
});

test('data written → "public and permanent" notice; a plain transfer has none and shows its xDAI value', () => {
  assert.match(render(details), /It is public and permanent/);
  const transfer = render({ ...details, contractName: 'xDAI transfer', fn: 'transfer', args: [], value: '1500000000000000000', valueEther: '1.5', writesData: false });
  assert.doesNotMatch(transfer, /public and permanent/);
  assert.match(transfer, /Value 1\.5 xDAI/);
});

test('decoded arguments show the app\'s description beside them; undecoded data shows its selector and length', () => {
  const decoded = render({ ...details, decoded: true, selector: '0x12345678', dataBytes: 100, args: [{ name: 'amount', value: '1500000', described: '1.5 USDC' }] });
  assert.match(decoded, /Arguments \(decoded from the transaction data\)/);
  assert.match(decoded, /amount 1500000 \(1\.5 USDC\)/);
  assert.doesNotMatch(decoded, /not decoded/);
  const raw = render({ ...details, decoded: false, selector: '0x12345678', dataBytes: 100 });
  assert.match(raw, /selector 0x12345678, 100 bytes/);
  assert.match(raw, /not decoded/);
});

test('no details → nothing rendered; the host renders nothing until runTx asks', () => {
  assert.equal(renderToStaticMarkup(h(mod.default, { details: null })), '');
  assert.equal(renderToStaticMarkup(h(mod.TxConfirmHost)), '');
});
