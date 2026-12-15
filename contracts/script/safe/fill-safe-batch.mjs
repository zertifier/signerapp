#!/usr/bin/env node
// Fills script/safe/h5-setup.template.json (Safe Transaction Builder batch for human step H5) with
// the deployed addresses and writes contracts/deployments/safe-h5-<chainId>.json, ready to import
// in the Safe's Transaction Builder. Nothing is signed or sent here. Owner: F6.
//
//   cd signerapp/contracts
//   SAFE=0x… AUTHORITY=0x… AUTHORITY_DID=did:web:<authority domain>:.well-known:danube:<org>:<sub> node script/safe/fill-safe-batch.mjs [chainId=100]
//
// Addresses come from deployments/<chainId>.json (written by script/Deploy.s.sol); the REGENAG-X
// agreement hash from ../src/generated/agreements.json (F7) unless REGENAG_X_AGREEMENT_SHA256 is set.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCredentialsDid } from '../../../src/services/crypto.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CONTRACTS = path.resolve(here, '../..');
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HEX32 = /^0x[0-9a-f]{64}$/;

export function fill(template, values) {
  const text = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`missing value for ${name}`);
    return values[name];
  });
  return JSON.parse(text);
}

export function valuesFrom({ chainId, deployment, env, agreements }) {
  const need = (name, value, re) => {
    if (typeof value !== 'string' || !re.test(value)) throw new Error(`${name} is missing or invalid: ${value}`);
    return value;
  };
  const regenSha = env.REGENAG_X_AGREEMENT_SHA256 ?? (agreements?.spaces?.['regenag-x']?.sha256 ? `0x${agreements.spaces['regenag-x'].sha256}` : undefined);
  return {
    CHAIN_ID: String(chainId),
    SAFE: need('SAFE', env.SAFE, ADDRESS),
    AUTHORITY: need('AUTHORITY', env.AUTHORITY, ADDRESS),
    // The Authority's own credential set DID (OD2): did:web:<domain>:.well-known:danube:<org>:<sub>.
    // buildApprovalVc signs approvals only as such a DID, so any other form could never approve.
    AUTHORITY_DID: need('AUTHORITY_DID', env.AUTHORITY_DID, { test: (v) => parseCredentialsDid(v) !== null }),
    DATA_SPACE_REGISTRY: need('dataSpaceRegistry', deployment.dataSpaceRegistry, ADDRESS),
    DATA_SPACE_DAO: need('dataSpaceDao', deployment.dataSpaceDao, ADDRESS),
    REGENAG_X_AGREEMENT_SHA256: need('REGENAG_X_AGREEMENT_SHA256', regenSha?.toLowerCase(), HEX32)
  };
}

function main() {
  const chainId = Number(process.argv[2] ?? 100);
  const deployment = JSON.parse(fs.readFileSync(path.join(CONTRACTS, 'deployments', `${chainId}.json`), 'utf8'));
  const agreementsFile = path.join(CONTRACTS, '../src/generated/agreements.json');
  const agreements = fs.existsSync(agreementsFile) ? JSON.parse(fs.readFileSync(agreementsFile, 'utf8')) : null;
  const template = fs.readFileSync(path.join(here, 'h5-setup.template.json'), 'utf8');
  const batch = fill(template, valuesFrom({ chainId, deployment, env: process.env, agreements }));
  const out = path.join(CONTRACTS, 'deployments', `safe-h5-${chainId}.json`);
  fs.writeFileSync(out, `${JSON.stringify(batch, null, 2)}\n`);
  console.log(`fill-safe-batch: wrote ${path.relative(process.cwd(), out)} (${batch.transactions.length} transactions)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
