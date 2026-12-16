// Every PHP extension the server code calls is installed in the container that runs it:
// signerapp/Dockerfile (the SignerApp's relay, gas-request and the mail code they include) and
// website/Dockerfile (empower-x.io's contact form and surveys; no SignerApp code since 2026-12-16).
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
  // openssl_*() and the TLS of a stream (SMTP STARTTLS in mail.php and contact-handler.php).
  openssl: /\bopenssl_[a-z_0-9]+\s*\(|\bstream_socket_enable_crypto\s*\(/,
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

// Each image and the PHP files it copies to /srv (and so may run).
const DOCKERFILES = {
  'website/Dockerfile': new URL('Dockerfile', root),
  'signerapp/Dockerfile': new URL('../signerapp/Dockerfile', root)
};
/** The website/ PHP files a Dockerfile COPYs (globs expanded), as paths relative to website/. */
function copiedPhp(docker) {
  const out = new Set();
  for (const line of docker.split('\n').filter(l => /^COPY (?!--from)/.test(l))) {
    for (const src of line.split(/\s+/).slice(1, -1).filter(f => f.startsWith('website/') && f.endsWith('.php'))) {
      const rel = src.slice('website/'.length);
      if (rel.includes('*')) {
        const dir = path.dirname(rel);
        const re = new RegExp(`^${path.basename(rel).replace(/\./g, '\\.').replace(/\*/g, '.*')}$`);
        for (const f of fs.readdirSync(new URL(dir + '/', root)).filter(f => re.test(f))) out.add(path.join(dir, f));
      } else out.add(rel);
    }
  }
  return [...out].sort();
}

for (const [name, file] of Object.entries(DOCKERFILES)) {
test(`php extensions: each one the PHP code calls is installed in the container (${name})`, () => {
  const docker = fs.readFileSync(file, 'utf8');
  const apk = docker.match(/apk add --no-cache ([^\\\n]+)/);
  assert.ok(apk, 'the Dockerfile installs PHP with apk add');
  const installed = new Set(apk[1].trim().split(/\s+/));
  const phpFiles = copiedPhp(docker);
  assert.ok(phpFiles.length >= (name === 'website/Dockerfile' ? 4 : 10), `PHP sources found: ${phpFiles.join(' ')}`);
  const missing = [];
  for (const [ext, re] of Object.entries(PREFIXES)) {
    assert.ok(!BUILT_IN.has(ext));
    const users = phpFiles.filter((f) => re.test(fs.readFileSync(new URL(f, root), 'utf8').replace(/^\s*(\/\/|\*|#).*$/gm, '')));
    if (users.length && !installed.has(`php83-${ext}`)) missing.push(`php83-${ext} (used in ${users.join(', ')})`);
  }
  assert.deepEqual(missing, [], `add these to the apk add line of ${name}`);
});
}

test('php extensions: the SignerApp image installs ctype (rpc.php and lib-rlp.php call ctype_xdigit) and curl (the relays)', () => {
  const docker = fs.readFileSync(DOCKERFILES['signerapp/Dockerfile'], 'utf8');
  assert.match(docker, /apk add --no-cache [^\n]*\bphp83-ctype\b/);
  assert.match(docker, /apk add --no-cache [^\n]*\bphp83-curl\b/);
  assert.ok(copiedPhp(docker).includes('signerapp-api/rpc.php') && copiedPhp(docker).includes('signerapp-api/lib-rlp.php'));
});

test('php extensions: the website image runs only its contact and survey PHP, which needs mbstring and openssl (STARTTLS), nothing of the SignerApp', () => {
  const docker = fs.readFileSync(DOCKERFILES['website/Dockerfile'], 'utf8');
  assert.deepEqual(copiedPhp(docker), ['contact/contact-handler.php', 'contact/mail.php', 'contact/net.php', 'contact/survey-handler.php']);
  assert.equal(docker.match(/apk add --no-cache ([^\\\n]+)/)?.[1].trim(), 'php83-fpm php83-mbstring php83-openssl');
});
