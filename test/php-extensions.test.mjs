// Every PHP extension the server code calls is installed in the container (website/Dockerfile, and
// signerapp/Dockerfile of the SignerApp's own stack, which runs the same PHP).
// Alpine's php83 builds in only the core extensions; ctype was missing, so rpc.php's ctype_xdigit()
// threw and every eth_call / eth_estimateGas answered 500 "internal error" in production (2026-12-15):
// the Keys page could not read or save CredentialsStorage records. Local PHP has ctype built in, so
// the PHP tests could not see it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('../../website/', import.meta.url);
// Built into Alpine's php83 package (no php83-<name> package to add).
const BUILT_IN = new Set(['core', 'date', 'filter', 'hash', 'json', 'pcre', 'random', 'reflection', 'spl', 'standard']);
// Function prefixes of the extensions that are separate Alpine packages.
const PREFIXES = {
  ctype: /\bctype_[a-z]+\s*\(/,
  mbstring: /\bmb_[a-z_]+\s*\(/,
  curl: /\bcurl_[a-z_]+\s*\(/,
  openssl: /\bopenssl_[a-z_0-9]+\s*\(/,
  sodium: /\bsodium_[a-z_0-9]+\s*\(/,
  gmp: /\bgmp_[a-z_]+\s*\(/,
  bcmath: /\bbc(add|sub|mul|div|mod|pow|sqrt|comp|scale|powmod)\s*\(/,
  iconv: /\biconv(_[a-z_]+)?\s*\(/,
  intl: /\b(normalizer_[a-z_]+|idn_to_[a-z0-9]+|grapheme_[a-z_]+)\s*\(/,
  fileinfo: /\b(finfo_[a-z_]+|mime_content_type)\s*\(/,
  posix: /\bposix_[a-z_]+\s*\(/,
  session: /\bsession_[a-z_]+\s*\(/,
  simplexml: /\bsimplexml_[a-z_]+\s*\(/,
  zip: /\bzip_[a-z_]+\s*\(|\bnew\s+\\?ZipArchive\b/
};

// Both images that run the PHP code.
const DOCKERFILES = { 'website/Dockerfile': new URL('Dockerfile', root), 'signerapp/Dockerfile': new URL('../signerapp/Dockerfile', root) };

const phpFiles = ['signerapp-api', 'contact'].flatMap((dir) =>
  fs.readdirSync(new URL(dir + '/', root)).filter((f) => f.endsWith('.php')).map((f) => path.join(dir, f)));

for (const [name, file] of Object.entries(DOCKERFILES)) {
test(`php extensions: each one the PHP code calls is installed in the container (${name})`, () => {
  const docker = fs.readFileSync(file, 'utf8');
  const apk = docker.match(/apk add --no-cache ([^\\\n]+)/);
  assert.ok(apk, 'the Dockerfile installs PHP with apk add');
  const installed = new Set(apk[1].trim().split(/\s+/));
  assert.ok(phpFiles.length > 10, 'PHP sources found');
  const missing = [];
  for (const [ext, re] of Object.entries(PREFIXES)) {
    assert.ok(!BUILT_IN.has(ext));
    const users = phpFiles.filter((f) => re.test(fs.readFileSync(new URL(f, root), 'utf8').replace(/^\s*(\/\/|\*|#).*$/gm, '')));
    if (users.length && !installed.has(`php83-${ext}`)) missing.push(`php83-${ext} (used in ${users.join(', ')})`);
  }
  assert.deepEqual(missing, [], `add these to the apk add line of ${name}`);
});

test(`php extensions: ctype is installed (rpc.php and lib-rlp.php call ctype_xdigit) (${name})`, () => {
  const docker = fs.readFileSync(file, 'utf8');
  assert.match(docker, /apk add --no-cache [^\n]*\bphp83-ctype\b/);
});
}
