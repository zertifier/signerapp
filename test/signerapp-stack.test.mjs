// The SignerApp's own Portainer stack (docker-compose.signerapp.yml, signerapp/Dockerfile,
// signerapp/deploy/nginx.conf): a website of its own on its own domain,
// https://signerapp.zertifier.com (SIGNERAPP_HOSTS), whose / is the app, with its relay at
// /signerapp/api/* and www -> the domain. It is the only image that serves the SignerApp: the
// website image (empower-x.io) carries no copy of the app, its relay, pools or zones any more, and
// redirects its /signerapp* addresses to the new domain. No network access.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const COMPOSE = read('../../docker-compose.signerapp.yml');
const SITE_COMPOSE = read('../../docker-compose.yml');
const DOCKER = read('../Dockerfile');
const SITE_DOCKER = read('../../website/Dockerfile');
const NGINX = read('../deploy/nginx.conf');
const SITE_NGINX = read('../../website/deploy/nginx.conf');

/** Lines of a compose file that are not comments, without trailing spaces. */
const yaml = (text) => text.split('\n').filter(l => !/^\s*#/.test(l)).map(l => l.replace(/\s+$/, ''));
/** The `KEY: value` line of the environment block, or undefined. */
const envLine = (text, key) => yaml(text).find(l => new RegExp(`^ {6}${key}:`).test(l));

/** The printf'd lines of a Dockerfile from `'<first>'` up to the line that redirects them into `target`. */
function printed(docker, first, target) {
  const lines = docker.split('\n');
  const from = lines.findIndex(l => l.trim() === `'${first}' \\`);
  const to = lines.findIndex((l, i) => i > from && l.trim().startsWith(`> ${target}`));
  assert.ok(from >= 0 && to > from, `printf block ${first} … > ${target}`);
  return lines.slice(from, to).map(l => /^\s*'(.*)' \\$/.exec(l)?.[1]);
}
const pools = (docker) => printed(docker, '[global]', '/etc/php83/php-fpm.d/');
/** One pool's lines (from its [name] to the next section). */
function pool(docker, name) {
  const all = pools(docker);
  const at = all.indexOf(`[${name}]`);
  assert.ok(at >= 0, `pool [${name}]`);
  const next = all.findIndex((l, i) => i > at && /^\[/.test(l));
  return all.slice(at, next < 0 ? undefined : next);
}
/** A Dockerfile's build stage: its lines from `FROM ... AS <name>` to the next FROM, comments dropped. */
function stage(docker, name) {
  const lines = docker.split('\n');
  const from = lines.findIndex(l => new RegExp(`^FROM \\S+ AS ${name}$`).test(l));
  const to = lines.findIndex((l, i) => i > from && /^FROM /.test(l));
  assert.ok(from >= 0, `stage ${name}`);
  return lines.slice(from, to).filter(l => l && !l.startsWith('#'));
}
const finalFrom = (docker) => docker.split('\n').filter(l => /^FROM /.test(l)).at(-1);
const copies = (docker, dest) => docker.split('\n').filter(l => /^COPY /.test(l) && l.endsWith(` ${dest}`));
const copiedFiles = (docker, dest) => copies(docker, dest).flatMap(l => l.split(/\s+/).slice(1, -1)).sort();

/** nginx text without comments, whitespace collapsed. */
const strip = (conf) => conf.replace(/#[^\n]*/g, '').replace(/\s+/g, ' ');
/** The balanced-brace block that starts with `head` (head included), or null. */
function block(conf, head) {
  const at = conf.indexOf(head);
  if (at < 0) return null;
  let depth = 0;
  for (let j = conf.indexOf('{', at); j < conf.length; j++) {
    if (conf[j] === '{') depth++;
    else if (conf[j] === '}' && --depth === 0) return conf.slice(at, j + 1);
  }
  return null;
}
const apiHeads = (conf) => [...strip(conf).matchAll(/location = \/signerapp\/api\/[\w-]+ \{/g)].map(m => m[0]).sort();
const directives = (conf, re) => [...strip(conf).matchAll(re)].map(m => m[0].trim()).sort();
/** add_header name -> value at the server level (from server_name _ to its first location). */
function serverHeaders(conf) {
  const s = strip(conf);
  const at = s.indexOf('server_name _;');
  const level = s.slice(at, s.indexOf(' location ', at));
  return Object.fromEntries([...level.matchAll(/add_header ([\w-]+) (\S+|"[^"]*") always;/g)].map(m => [m[1], m[2]]));
}

// ---- docker-compose.signerapp.yml --------------------------------------------------------------
test('stack: one service built from signerapp/Dockerfile at the repo root, rebuilt on every deploy, restart always', () => {
  const y = yaml(COMPOSE).join('\n');
  assert.match(y, /^services:\n {2}signerapp:\n/m);
  assert.equal((y.match(/^ {2}\w[\w-]*:$/gm) || []).filter(l => l !== '  docker_default:').length, 1, 'one service');
  assert.match(y, /^ {4}restart: always$/m);
  assert.match(y, /^ {4}pull_policy: build$/m);
  assert.match(y, /^ {4}build:\n {6}context: \.\n {6}dockerfile: signerapp\/Dockerfile\n {6}no_cache: true$/m);
  assert.doesNotMatch(y, /^ {4}(ports|image|volumes):/m, 'no published port, no image to pull; no volume (the website stack has none either)');
  assert.doesNotMatch(SITE_COMPOSE.replace(/#[^\n]*/g, ''), /^\s+volumes:/m, 'the website stack mounts no /srv/signerapp-config either');
});

const HOSTS_REQUIRED = '${SIGNERAPP_HOSTS:?set SIGNERAPP_HOSTS to the SignerApp domain and its www, e.g. signerapp.zertifier.com,www.signerapp.zertifier.com}';

test('stack: its own domain: nginx-proxy and acme-companion both take the names from SIGNERAPP_HOSTS (required), port 80, no path routing', () => {
  assert.equal(envLine(COMPOSE, 'VIRTUAL_HOST'), `      VIRTUAL_HOST: ${HOSTS_REQUIRED}`);
  assert.equal(envLine(COMPOSE, 'LETSENCRYPT_HOST'), `      LETSENCRYPT_HOST: ${HOSTS_REQUIRED}`);
  assert.equal(envLine(COMPOSE, 'LETSENCRYPT_EMAIL'), envLine(SITE_COMPOSE, 'LETSENCRYPT_EMAIL'));
  assert.equal(envLine(COMPOSE, 'LETSENCRYPT_EMAIL'), '      LETSENCRYPT_EMAIL: ${LETSENCRYPT_EMAIL:-}');
  assert.equal(envLine(COMPOSE, 'VIRTUAL_PORT'), '      VIRTUAL_PORT: 80');
  // The whole host is this container's: no path routing, no rewritten URI, no other site's name.
  for (const key of ['VIRTUAL_PATH', 'VIRTUAL_DEST', 'SITE_URL']) assert.equal(envLine(COMPOSE, key), undefined, key);
  assert.doesNotMatch(COMPOSE, /VIRTUAL_PATH|empower-x\.io|regenag/i, 'nothing of the cancelled path routing, no other site named');
});

test('stack: on the external docker_default network, declared as docker-compose.yml declares it', () => {
  const tail = (text) => yaml(text).join('\n').match(/^networks:\n(?: {2}.*\n?)*/m)?.[0].trim();
  assert.equal(tail(COMPOSE), tail(SITE_COMPOSE));
  assert.equal(tail(COMPOSE), 'networks:\n  docker_default:\n    external: true');
  assert.match(yaml(COMPOSE).join('\n'), /^ {4}networks:\n {6}- docker_default$/m);
});

test('stack: TRUSTED_PROXIES, CONTACT_FROM and SMTP_* exactly as docker-compose.yml passes them; UPLOADER_API_KEY and GAS_REQUEST_* are this stack\'s alone', () => {
  for (const key of ['TRUSTED_PROXIES', 'CONTACT_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_STARTTLS', 'SMTP_TIMEOUT']) {
    assert.ok(envLine(SITE_COMPOSE, key), `docker-compose.yml has ${key}`);
    assert.equal(envLine(COMPOSE, key), envLine(SITE_COMPOSE, key), key);
  }
  // The uploader key went with the SignerApp: optional here, gone from the website stack.
  assert.equal(envLine(COMPOSE, 'UPLOADER_API_KEY'), '      UPLOADER_API_KEY: ${UPLOADER_API_KEY:-}');
  assert.doesNotMatch(SITE_COMPOSE, /UPLOADER_API_KEY:|GAS_REQUEST_/, 'docker-compose.yml passes no SignerApp variable');
  assert.equal(envLine(COMPOSE, 'GAS_REQUEST_TO'), '      GAS_REQUEST_TO: ${GAS_REQUEST_TO:-}');
  assert.equal(envLine(COMPOSE, 'GAS_REQUEST_FROM'), '      GAS_REQUEST_FROM: ${GAS_REQUEST_FROM:-}');
  // The ranges nginx believes X-Forwarded-For from are the TRUSTED_PROXIES default.
  const ranges = /TRUSTED_PROXIES:-([^}]+)\}/.exec(envLine(COMPOSE, 'TRUSTED_PROXIES'))[1].split(',');
  assert.deepEqual([...NGINX.matchAll(/^set_real_ip_from (\S+);$/gm)].map(m => m[1]), ranges);
});

test('stack: every variable a pool passes is set by the stack, and gas-request.php gets every variable it and mail.php read', () => {
  const passed = (name) => pool(DOCKER, name).map(l => /^env\[(\w+)\] = \$(\w+)$/.exec(l)).filter(Boolean)
    .map(([, k, v]) => { assert.equal(k, v, `${name}: env[${k}] = $${k}`); return k; });
  for (const key of [...passed('www'), ...passed('signerapp')]) assert.ok(envLine(COMPOSE, key), `the stack sets ${key}`);
  const reads = ['gas-request.php', 'mail.php', 'net.php']
    .flatMap(f => [...read(`../../website/contact/${f}`).matchAll(/\benv\('(\w+)'/g)].map(m => m[1]));
  assert.ok(reads.includes('GAS_REQUEST_TO') && reads.includes('SMTP_PASSWORD'));
  assert.deepEqual([...new Set(reads)].filter(k => !passed('www').includes(k)), [], 'the [www] pool clears its environment: pass these');
  assert.ok(!passed('www').includes('UPLOADER_API_KEY'), 'the gas-request pool never gets the uploader key');
});

test('stack: the compose file documents DNS and the per-domain vhost.d file that lifts nginx-proxy\'s 60 s to 90 s', () => {
  assert.match(COMPOSE, /signerapp\.zertifier\.com is a CNAME to zertifier\.com \(in zertifier\.com's DNS, at cdmon\),\n#\s+which resolves to the server, 2\.57\.128\.182/);
  assert.doesNotMatch(COMPOSE, /A records/);
  assert.match(COMPOSE, /^# {3}\/etc\/nginx\/vhost\.d\/<domain>_location {8}here \/etc\/nginx\/vhost\.d\/signerapp\.zertifier\.com_location$/m);
  assert.match(COMPOSE, /^# {3}proxy_read_timeout 90s;$/m);
  assert.match(COMPOSE, /^# {3}proxy_send_timeout 90s;$/m);
  assert.doesNotMatch(COMPOSE, /sha1|[0-9a-f]{40}/, 'a per-host file, not a per-path one');
  const docs = read('../docs/DEPLOY.md');
  assert.ok(docs.includes('/etc/nginx/vhost.d/signerapp.zertifier.com_location') && docs.includes('proxy_read_timeout 90s;'), 'DEPLOY.md documents the same file');
  assert.ok(docs.includes('docker-compose.signerapp.yml') && docs.includes('2.57.128.182') && docs.includes('SIGNERAPP_HOSTS'), 'DEPLOY.md: compose path, DNS, hosts');
});

// ---- signerapp/Dockerfile ------------------------------------------------------------------------
test('image: the app is built by a signer stage and is the web root; the website image builds no SignerApp', () => {
  assert.deepEqual(stage(DOCKER, 'signer'), [
    'FROM node:22-alpine AS signer',
    'WORKDIR /src/signerapp',
    'COPY signerapp/package.json signerapp/package-lock.json ./',
    'RUN npm ci --ignore-scripts --no-audit --no-fund',
    'COPY signerapp/ ./',
    'COPY website/signerapp-api/server-config.json /src/website/signerapp-api/',
    'COPY website/signerapp-api/config.d /src/website/signerapp-api/config.d',
    'RUN npm run build'
  ]);
  assert.equal(finalFrom(DOCKER), finalFrom(SITE_DOCKER), 'the same nginx base as the website');
  assert.equal(finalFrom(DOCKER), 'FROM nginx:1.30-alpine');
  assert.deepEqual(DOCKER.split('\n').filter(l => /^FROM /.test(l)), ['FROM node:22-alpine AS signer', 'FROM nginx:1.30-alpine'], 'no website build stage');
  // nginx:alpine's own index.html and 50x.html are removed before the app becomes the web root.
  assert.ok(DOCKER.includes('RUN rm -rf /usr/share/nginx/html/*\nCOPY --from=signer /src/signerapp/dist /usr/share/nginx/html\n'));
  assert.doesNotMatch(DOCKER, /signerapp\/app/, 'nothing at the old /signerapp/app/');
  assert.doesNotMatch(DOCKER, /website\/build\.mjs|website\/dist|contact-handler|survey-handler|surveys\.json|--from=build/);
  // The website image: no signer stage, no app, no relay.
  assert.deepEqual(SITE_DOCKER.split('\n').filter(l => /^FROM /.test(l)), ['FROM node:22-alpine AS build', 'FROM nginx:1.30-alpine']);
  assert.doesNotMatch(SITE_DOCKER, /--from=signer|signerapp\/dist|\/srv\/signerapp-api|\/srv\/signerapp-config|gas-request\.php|\[signerapp\]|UPLOADER_API_KEY|php83-(ctype|curl)/);
});

test('image: same php.ini as the website; the [signerapp] pool and the [www] pool for gas-request only', () => {
  const apk = (d) => /^RUN apk upgrade --no-cache \\\n && apk add --no-cache ([^\\\n]+) \\$/m.exec(d)?.[1];
  assert.equal(apk(DOCKER), 'php83-fpm php83-ctype php83-mbstring php83-openssl php83-curl');
  assert.equal(apk(SITE_DOCKER), 'php83-fpm php83-mbstring php83-openssl', 'the website: only what the contact and survey handlers call');
  assert.deepEqual(printed(DOCKER, 'display_errors = Off', '/etc/php83/conf.d/99-empowerx.ini'),
    printed(SITE_DOCKER, 'display_errors = Off', '/etc/php83/conf.d/99-empowerx.ini'));
  assert.deepEqual(pool(DOCKER, 'signerapp'), [
    '[signerapp]', 'user = nginx', 'group = nginx', 'listen = 127.0.0.1:9001', 'clear_env = yes',
    'env[TRUSTED_PROXIES] = $TRUSTED_PROXIES', 'env[UPLOADER_API_KEY] = $UPLOADER_API_KEY',
    'catch_workers_output = yes', 'decorate_workers_output = no', 'pm = ondemand', 'pm.max_children = 8',
    'request_terminate_timeout = 90s', 'php_admin_value[post_max_size] = 1M'
  ]);
  assert.deepEqual(pools(DOCKER).slice(0, 2), pools(SITE_DOCKER).slice(0, 2), '[global]: errors to the container log');
  // [signerapp] last, as the harness appends its own lines to the last pool.
  assert.deepEqual(pools(DOCKER).filter(l => /^\[/.test(l)), ['[global]', '[www]', '[signerapp]']);
  assert.deepEqual(pools(SITE_DOCKER).filter(l => /^\[/.test(l)), ['[global]', '[www]'], 'the website keeps only its contact pool');
  const www = pool(DOCKER, 'www');
  const siteWww = pool(SITE_DOCKER, 'www');
  // Same name (it replaces Alpine's default www pool on 9000), port, user and workers as the
  // website's contact pool; it clears the environment instead of keeping it.
  for (const l of ['[www]', 'user = nginx', 'group = nginx', 'listen = 127.0.0.1:9000', 'pm = ondemand', 'pm.max_children = 5']) {
    assert.ok(www.includes(l) && siteWww.includes(l), l);
  }
  assert.ok(www.includes('clear_env = yes'));
  assert.ok(siteWww.includes('clear_env = no'), 'the website pool keeps SMTP_* and CONTACT_*');
  assert.ok(DOCKER.includes("printf '%s\\n' '#!/bin/sh' 'php-fpm83 --daemonize' > /docker-entrypoint.d/40-php-fpm.sh"));
});

test('image: /srv/signerapp-api holds the relay; /srv/contact holds gas-request.php and what it includes, nothing else', () => {
  assert.deepEqual(copies(DOCKER, '/srv/signerapp-api/'),
    ['COPY website/signerapp-api/*.php website/signerapp-api/*.json website/contact/net.php signerapp/endpoints.json /srv/signerapp-api/']);
  assert.deepEqual(copies(DOCKER, '/srv/signerapp-api/config.d'), ['COPY website/signerapp-api/config.d /srv/signerapp-api/config.d']);
  // The require closure of gas-request.php.
  const need = new Set();
  const walk = (f) => {
    if (need.has(f)) return;
    need.add(f);
    for (const m of read(`../../website/contact/${f}`).matchAll(/^\s*(?:require|include)(?:_once)?\s+__DIR__\s*\.\s*'\/([^']+)'/gm)) walk(m[1]);
  };
  walk('gas-request.php');
  assert.deepEqual(copiedFiles(DOCKER, '/srv/contact/'), [...need].map(f => `website/contact/${f}`).sort());
  assert.match(DOCKER, /^RUN mkdir -p \/srv\/signerapp-config$/m);
  assert.match(DOCKER, /^COPY signerapp\/deploy\/nginx\.conf \/etc\/nginx\/conf\.d\/default\.conf$/m);
  assert.match(DOCKER, /^EXPOSE 80$/m);
  // nginx, the app at /, then PHP-FPM through the signerapp pool, for any Host (no Host header given).
  assert.match(DOCKER, /^HEALTHCHECK .* CMD wget -qO- http:\/\/127\.0\.0\.1\/healthz > \/dev\/null && wget -qO- http:\/\/127\.0\.0\.1\/ > \/dev\/null && wget -qO- http:\/\/127\.0\.0\.1\/signerapp\/api\/config > \/dev\/null \|\| exit 1$/m);
  assert.ok(apiHeads(NGINX).includes('location = /signerapp/api/config {'), 'the healthcheck\'s last request is a PHP route');
  assert.ok(!DOCKER.includes('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'), 'the test switch is the harness\'s alone (I13)');
  // The website image copies only its own contact files.
  assert.deepEqual(copiedFiles(SITE_DOCKER, '/srv/contact/'),
    ['website/contact/contact-handler.php', 'website/contact/mail.php', 'website/contact/net.php', 'website/contact/survey-handler.php', 'website/content/surveys.json']);
});

test('image: .dockerignore sends the new files to the build and keeps the harness output out', () => {
  const ignore = read('../../.dockerignore');
  assert.match(ignore, /^!signerapp\/\*\*$/m);
  assert.match(ignore, /^signerapp\/test\/harness\/run-signerapp$/m);
  assert.doesNotMatch(ignore, /^signerapp\/deploy/m);
});

// ---- signerapp/deploy/nginx.conf -----------------------------------------------------------------
test('nginx: the twelve location = /signerapp/api/<x> are here alone; the website answers /signerapp/api/* with a JSON 404', () => {
  assert.deepEqual(apiHeads(NGINX), ['compliance', 'config', 'gas-request', 'mydid', 'notary', 'probe', 'publish', 'publish-uploader', 'resolve', 'rpc', 'vat', 'verify']
    .map(r => `location = /signerapp/api/${r} {`));
  assert.deepEqual(apiHeads(SITE_NGINX), [], 'no relay route on empower-x.io');
  const notFound = 'location ^~ /signerapp/api/ { default_type application/json; return 404 \'{"error":"not found"}\\n\'; }';
  assert.equal(block(strip(NGINX), 'location ^~ /signerapp/api/ {'), notFound);
  assert.equal(block(strip(SITE_NGINX), 'location ^~ /signerapp/api/ {'), notFound);
  assert.ok(block(strip(NGINX), 'location @signerapi_busy {'));
  assert.equal(block(strip(SITE_NGINX), 'location @signerapi_busy {'), null);
  assert.doesNotMatch(SITE_NGINX, /fastcgi_pass 127\.0\.0\.1:9001|\/srv\/signerapp-api|gas-request/);
  assert.equal(block(strip(NGINX), 'location = /healthz {'), block(strip(SITE_NGINX), 'location = /healthz {'));
});

test('nginx: the app is at / (index.html and its built files, app headers, no fallback); the old addresses redirect to /', () => {
  const s = strip(NGINX);
  const appHeaders = (head) => {
    const b = block(s, head);
    assert.ok(b, head);
    return Object.fromEntries([...b.matchAll(/add_header ([\w-]+) (\S+|"[^"]*") always;/g)].map(m => [m[1], m[2]]));
  };
  const root = appHeaders('location = / {');
  assert.deepEqual(appHeaders('location / {'), root, 'every built file gets the same headers as /');
  assert.equal(root['Content-Security-Policy'], `"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"`);
  assert.equal(root['X-Frame-Options'], '"DENY"');
  assert.equal(root['Cross-Origin-Opener-Policy'], '"same-origin"');
  assert.equal(root['Cache-Control'], '$empx_cache');
  assert.ok(block(s, 'location = / {').endsWith(' try_files /index.html =404; }'));
  // A path that is not a built file is a 404: no $uri/ (directories) and no index.html fallback.
  assert.ok(block(s, 'location / {').endsWith(' try_files $uri =404; }'));
  assert.equal((s.match(/try_files [^;]*index\.html/g) || []).length, 1, 'only / serves index.html');
  // The old addresses: the information page and /signerapp/app/ (where the app was until 2026-12-16).
  assert.match(s, /location = \/signerapp\/app \{ return 301 \/; \}/);
  assert.match(s, /location \^~ \/signerapp\/app\/ \{ return 301 \/; \}/);
  const re = new RegExp(/location ~ (\S+) \{ return 301 \/; \}/.exec(s)[1]);
  for (const p of ['/signerapp', '/signerapp/', '/signerapp.html']) assert.ok(re.test(p), p);
  for (const p of ['/signerappx', '/signerapp/x', '/signerapp.htm', '/ca/signerapp']) assert.ok(!re.test(p), p);
  assert.doesNotMatch(s, /signerapp\/app\/assets|location \^~ \/assets\//, 'no separate assets location is needed');
  // Relative redirects: they keep the domain and https behind nginx-proxy.
  assert.match(s, /absolute_redirect off;/);
});

test('nginx (website): every old address of the app on empower-x.io leads to https://signerapp.zertifier.com/; nothing of the app is left', () => {
  const s = strip(SITE_NGINX);
  assert.match(s, /location = \/signerapp\/app \{ return 301 https:\/\/signerapp\.zertifier\.com\/; \}/);
  assert.match(s, /location \^~ \/signerapp\/app\/ \{ return 301 https:\/\/signerapp\.zertifier\.com\/; \}/);
  const re = new RegExp(/location ~ (\S+) \{ return 301 https:\/\/signerapp\.zertifier\.com\/; \}/.exec(s)[1]);
  for (const p of ['/signerapp', '/signerapp/', '/signerapp.html', '/ca/signerapp', '/es/signerapp/', '/ca/signerapp.html', '/es/signerapp.html']) assert.ok(re.test(p), p);
  for (const p of ['/signerappx', '/signerapp/x', '/fr/signerapp', '/join']) assert.ok(!re.test(p), p);
  assert.doesNotMatch(s, /publickey-credentials-create=\(self\)|Cross-Origin-Opener-Policy|signerapi|gasreq|empx_visitor|empx_retry_after|Retry-After/,
    'no app headers, no API zones or maps');
  assert.doesNotMatch(s, /signerapp\.io/);
  // The site keeps its own pages, contact form, surveys and machine-readable files.
  for (const head of ['location = /contact-handler.php {', 'location = /survey-handler.php {', 'location / {', 'location = /rulebook/v1.0 {']) assert.ok(block(s, head), head);
});

test('nginx: a www redirect for any domain, then one default server with nothing but the SignerApp and its policy files (/ is the app, everything else 404)', () => {
  const s = strip(NGINX);
  assert.equal((s.match(/\bserver \{/g) || []).length, 2);
  // www.<domain> -> https://<domain>, path and query kept; the domain comes from the Host, never written here.
  assert.ok(s.includes('server { listen 80; listen [::]:80; server_name ~^www\\.(?<apex>[a-z0-9.-]+)$; server_tokens off; return 301 https://$apex$request_uri; }'));
  assert.ok(s.indexOf('server_name ~^www') < s.indexOf('server_name _;'), 'the main server is the last block (smoke/expect.mjs reads it to the end)');
  const re = /^www\.(?<apex>[a-z0-9.-]+)$/;
  assert.equal(re.exec('www.signerapp.zertifier.com')?.groups.apex, 'signerapp.zertifier.com');
  assert.equal(re.exec('signerapp.zertifier.com'), null);
  assert.match(s, /listen 80 default_server; listen \[::\]:80 default_server; server_name _; root \/usr\/share\/nginx\/html;/);
  assert.doesNotMatch(s, /empower-x\.io|regenag|contact-handler|survey-handler|rulebook|agreements|error_page 404/);
  for (const d of ['server_tokens off;', 'gzip on;', 'charset utf-8;']) assert.ok(s.includes(d), d);
  assert.deepEqual(directives(NGINX, /gzip_[a-z_]+ [^;]+;/g), directives(SITE_NGINX, /gzip_[a-z_]+ [^;]+;/g));
});

test('nginx: the server-level headers are the website\'s (CSP and CORS header included) plus Retry-After for the API; CORS * for the policy files alone', () => {
  // Retry-After (on nginx's own JSON 429 of the API) is this image's alone: the website has no API.
  const { 'Retry-After': retry, ...rest } = serverHeaders(NGINX);
  assert.equal(retry, '$empx_retry_after');
  assert.deepEqual(rest, serverHeaders(SITE_NGINX));
  assert.equal(serverHeaders(NGINX)['Access-Control-Allow-Origin'], '$empx_cors');
  const cors = (conf) => {
    const body = block(conf, 'map $uri $empx_cors {');
    assert.ok(body, 'map $uri $empx_cors');
    const rules = [...body.matchAll(/^\s*(~\S+|default)\s+"([^"]*)";/gm)];
    return (uri) => (rules.find(([, k]) => k !== 'default' && new RegExp(k.slice(1)).test(uri)) ?? rules.find(([, k]) => k === 'default'))[2];
  };
  const here = cors(NGINX);
  const site = cors(SITE_NGINX);
  for (const uri of ['/policies/open', '/files/policies/policy-mapping.json']) {
    assert.equal(here(uri), '*', uri);
    assert.equal(here(uri), site(uri), uri);
  }
  for (const uri of ['/signerapp/api/config', '/', '/index.html', '/assets/x.js', '/zertifier-z.png', '/healthz', '/files/rulebook/rulebook-index.json']) {
    assert.equal(here(uri), '', uri);
  }
});

// The app's links and fetches that are not /signerapp/...: the EMPOWER-X policy files, served
// here at the website's paths from the same repository directory the website build copies.
test('nginx + image: every policy file the Data Provider page links and the Service Offering designer fetches is served, as on empower-x.io', () => {
  const view = read('../src/components/DataProviderView.jsx');
  const list = /const POLICY_LINKS = \[([\s\S]*?)\];/.exec(view)?.[1];
  assert.ok(list, 'POLICY_LINKS in DataProviderView.jsx');
  const hrefs = [...list.matchAll(/href: '([^']+)'/g)].map(m => m[1]);
  assert.equal(hrefs.length, 5);
  const so = read('../src/context/slices/serviceOffering.js');
  assert.match(so, /fetchImpl\(`\/policies\/\$\{name\}`/, 'the designer fetches /policies/<name>');
  const names = ['open', 'participants', 'restricted', 'compute-to-data'];
  for (const n of names) assert.ok(so.includes(`'${n}'`), `serviceOffering.js names the template ${n}`);
  const policyLoc = 'location ~ ^/policies/(open|participants|restricted|compute-to-data)$ {';
  assert.equal(block(strip(NGINX), policyLoc), block(strip(SITE_NGINX), policyLoc), 'the /policies/<name> location is the website\'s');
  assert.ok(block(strip(NGINX), 'location ^~ /files/policies/ {').includes('try_files $uri =404;'));
  const policyRe = new RegExp(/location ~ (\S+) \{/.exec(policyLoc)[1]);
  const dir = new URL('../../CONTEXT/empowerx-machine-readable/policies/', import.meta.url);
  for (const href of [...hrefs, ...names.map(n => `/policies/${n}`)]) {
    const m = policyRe.exec(href);
    const file = m ? `${m[1]}.odrl.json` : /^\/files\/policies\/([\w.-]+)$/.exec(href)?.[1];
    assert.ok(file, `${href} is served by a policy location`);
    assert.ok(fs.existsSync(new URL(file, dir)), `${href}: CONTEXT/empowerx-machine-readable/policies/${file}`);
  }
  // The image copies that directory where both locations read it; the website build copies the same one.
  assert.match(DOCKER, /^COPY CONTEXT\/empowerx-machine-readable\/policies \/usr\/share\/nginx\/html\/files\/policies$/m);
  assert.match(read('../../.dockerignore'), /^!CONTEXT\/empowerx-machine-readable\/\*\*$/m);
  assert.match(read('../../website/build.mjs'), /copyDir\(DATA, path\.join\(OUT, 'files'\), isPublic\)/);
  assert.match(read('harness/harness.sh'), /cp -R "\$ROOT\/CONTEXT\/empowerx-machine-readable\/policies" "\$RUN\/html\/files\/policies"/);
});

test('nginx: the real-IP settings are the website\'s; the limit_conn zones and maps of the API are here alone; $empx_cache per path', () => {
  for (const re of [/set_real_ip_from [^;]+;/g, /real_ip_[a-z_]+ [^;]+;/g]) {
    assert.deepEqual(directives(NGINX, re), directives(SITE_NGINX, re), String(re));
  }
  assert.deepEqual(directives(NGINX, /limit_conn_zone [^;]+;/g), [
    'limit_conn_zone $empx_visitor zone=gasreq:1m;', 'limit_conn_zone $empx_visitor zone=signerapi:1m;',
    'limit_conn_zone $empx_visitor zone=signerapi_relay:1m;', 'limit_conn_zone $server_name zone=gasreq_all:256k;',
    'limit_conn_zone $server_name zone=signerapi_all:256k;', 'limit_conn_zone $server_name zone=signerapi_relay_all:256k;'
  ]);
  assert.deepEqual(directives(SITE_NGINX, /limit_conn_zone [^;]+;/g), [], 'the website has no API to limit');
  for (const head of ['map $binary_remote_addr $empx_visitor {', 'map "$status|$sent_http_retry_after" $empx_retry_after {']) {
    assert.ok(block(strip(NGINX), head), head);
    assert.equal(block(strip(SITE_NGINX), head), null, head);
  }
  // $empx_cache: what each answer of this container gets.
  const rules = (conf, head) => {
    const body = block(conf, head);
    assert.ok(body, head);
    return [...body.matchAll(/^\s*(~\S+|default)\s+"([^"]*)";/gm)].map(([, k, v]) => [k === 'default' ? null : new RegExp(k.slice(1)), v]);
  };
  const here = rules(NGINX, 'map "$uri|$sent_http_content_type|$sent_http_cache_control" $empx_cache {');
  const value = (r, key) => (r.find(([re]) => re && re.test(key)) ?? r.find(([re]) => !re))[1];
  for (const [key, want] of [
    ['/signerapp/api/config|application/json|max-age=60', ''], ['/signerapp/api/config|application/json|', 'no-store'],
    ['/signerapp/api/rpc|application/json|', 'no-store'], ['/signerapp/api/gas-request|application/json; charset=utf-8|', 'no-store'],
    ['/assets/index-abc.js|application/javascript|', 'public, max-age=31536000, immutable'], ['/assets/index-abc.css|text/css|', 'public, max-age=31536000, immutable'],
    ['/assets/missing-0000.js|text/html|', 'no-cache'], ['/assets/|text/html|', 'no-cache'],
    ['/index.html|text/html|', 'no-cache'], ['/|text/html|', 'no-cache'], ['/manifest.json|application/json|', 'public, max-age=600'],
    ['/favicon.svg|image/svg+xml|', 'public, max-age=3600'], ['/zertifier-z.png|image/png|', 'public, max-age=3600'],
    ['/signerapp|text/html|', 'no-cache'], ['/x|text/html|', 'no-cache'],
    ['/policies/open|application/json|', 'public, max-age=600'], ['/files/policies/policy-mapping.json|application/json|', 'public, max-age=600']
  ]) assert.equal(value(here, key), want, key);
  // The website: its old API path stays uncacheable, its own entries unchanged.
  const site = rules(SITE_NGINX, 'map "$uri|$sent_http_content_type" $empx_cache {');
  for (const [key, want] of [
    ['/signerapp/api/config|application/json', 'no-store'], ['/contact-handler.php|application/json', 'no-store'],
    ['/survey-handler.php|application/json', 'no-store'], ['/join.html|text/html', 'no-cache'], ['/files/x.ttl|text/turtle', 'public, max-age=600'],
    ['/files/rulebook/rulebook-index.json|application/json', 'public, max-age=600'], ['/img/x.png|image/png', 'public, max-age=3600']
  ]) assert.equal(value(site, key), want, key);
});

// ---- harness ----------------------------------------------------------------------------------
test('harness: HARNESS_IMAGE=signerapp assembles the SignerApp image from signerapp/Dockerfile and its nginx.conf; the website mode the website alone', () => {
  const sh = read('harness/harness.sh');
  assert.match(sh, /signerapp\) RUN=\$HERE\/run-signerapp ;;/);
  assert.match(sh, /write_nginx_conf "\$ROOT\/signerapp\/deploy\/nginx\.conf"/);
  assert.match(sh, /write_nginx_conf "\$ROOT\/website\/deploy\/nginx\.conf"/);
  assert.match(sh, /D=\$ROOT\/signerapp\/Dockerfile/);
  assert.match(sh, /cp "\$W\/contact\/gas-request\.php" "\$W\/contact\/mail\.php" "\$W\/contact\/net\.php" "\$RUN\/srv\/contact\/"/);
  // The app is the web root, as in signerapp/Dockerfile.
  assert.match(sh, /cp -R "\$ROOT\/signerapp\/dist\/\." "\$RUN\/html\/"/);
  assert.doesNotMatch(sh, /html\/signerapp\/app/);
  // The website mode copies only the website (no relay, no gas-request, no [signerapp] pool).
  const site = sh.slice(sh.indexOf('assemble() {'), sh.indexOf('write_nginx_conf() {'));
  assert.doesNotMatch(site, /signerapp-api|gas-request|\[signerapp\]|signerapp\/dist|write_chain_config/);
  assert.match(read('../../.gitignore'), /^run-signerapp\/$/m);
  // Its smoke checks the new design: / and www redirects, no path routing.
  const smoke = read('harness/smoke.mjs');
  assert.ok(smoke.includes("'www.example.test', 'https://example.test/x?y=1'"));
  assert.doesNotMatch(smoke + sh, /regenag|VIRTUAL_PATH/);
});

test('.env.example documents SIGNERAPP_HOSTS (commented out) and nothing of the cancelled path routing', () => {
  const env = read('../../.env.example');
  assert.match(env, /^# SIGNERAPP_HOSTS=signerapp\.zertifier\.com,www\.signerapp\.zertifier\.com$/m);
  assert.doesNotMatch(env, /^SIGNERAPP_HOSTS=/m, 'no value: the stack must name its own domain');
  assert.doesNotMatch(env, /VIRTUAL_PATH|regenag/i);
});

test('the website links the SignerApp at https://signerapp.zertifier.com/, and no tracked file names the wrongly guessed .io domain', () => {
  assert.match(read('../../website/src/lib.mjs'), /^export const SIGNERAPP = 'https:\/\/signerapp\.zertifier\.com\/';$/m);
  const wrong = ['signerapp', 'io'].join('.');
  const r = spawnSync('git', ['grep', '-l', '-F', wrong], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' });
  assert.equal(r.status, 1, `files naming ${wrong}: ${r.stdout}`);
});
