// The SignerApp's own Portainer stack (docker-compose.yml, Dockerfile, deploy/nginx.conf): a website
// of its own on its own domain, https://signerapp.zertifier.com (SIGNERAPP_HOSTS), whose / is the
// app, with its relay at /signerapp/api/* and www -> the domain. It is the only image that serves
// the SignerApp (the EMPOWER-X website redirects its /signerapp* addresses here; its own checks live
// in its repository). Where the SignerApp keeps a setting of the EMPOWER-X website (the SMTP
// variables, php.ini, gzip, real-IP ranges, server-level headers, /healthz), the values are written
// out here. No network access.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const COMPOSE = read('../docker-compose.yml');
const DOCKER = read('../Dockerfile');
const NGINX = read('../deploy/nginx.conf');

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

// ---- docker-compose.yml ------------------------------------------------------------------------
test('stack: one service built from the Dockerfile at the repo root, rebuilt on every deploy, restart always', () => {
  const y = yaml(COMPOSE).join('\n');
  assert.match(y, /^services:\n {2}signerapp:\n/m);
  assert.equal((y.match(/^ {2}\w[\w-]*:$/gm) || []).filter(l => l !== '  docker_default:').length, 1, 'one service');
  assert.match(y, /^ {4}restart: always$/m);
  assert.match(y, /^ {4}pull_policy: build$/m);
  assert.match(y, /^ {4}build:\n {6}context: \.\n {6}dockerfile: Dockerfile\n {6}no_cache: true$/m);
  assert.doesNotMatch(y, /^ {4}(ports|image|volumes):/m, 'no published port, no image to pull; no volume');
});

const HOSTS_REQUIRED = '${SIGNERAPP_HOSTS:?set SIGNERAPP_HOSTS to the SignerApp domain and its www, e.g. signerapp.zertifier.com,www.signerapp.zertifier.com}';

test('stack: its own domain: nginx-proxy and acme-companion both take the names from SIGNERAPP_HOSTS (required), port 80, no path routing', () => {
  assert.equal(envLine(COMPOSE, 'VIRTUAL_HOST'), `      VIRTUAL_HOST: ${HOSTS_REQUIRED}`);
  assert.equal(envLine(COMPOSE, 'LETSENCRYPT_HOST'), `      LETSENCRYPT_HOST: ${HOSTS_REQUIRED}`);
  assert.equal(envLine(COMPOSE, 'LETSENCRYPT_EMAIL'), '      LETSENCRYPT_EMAIL: ${LETSENCRYPT_EMAIL:-}');
  assert.equal(envLine(COMPOSE, 'VIRTUAL_PORT'), '      VIRTUAL_PORT: 80');
  // The whole host is this container's: no path routing, no rewritten URI, no other site's name.
  for (const key of ['VIRTUAL_PATH', 'VIRTUAL_DEST', 'SITE_URL']) assert.equal(envLine(COMPOSE, key), undefined, key);
  assert.doesNotMatch(COMPOSE, /VIRTUAL_PATH|empower-x\.io|regenag/i, 'nothing of the cancelled path routing, no other site named');
});

test('stack: on the external docker_default network of the shared nginx-proxy', () => {
  const tail = (text) => yaml(text).join('\n').match(/^networks:\n(?: {2}.*\n?)*/m)?.[0].trim();
  assert.equal(tail(COMPOSE), 'networks:\n  docker_default:\n    external: true');
  assert.match(yaml(COMPOSE).join('\n'), /^ {4}networks:\n {6}- docker_default$/m);
});

test('stack: TRUSTED_PROXIES, CONTACT_FROM and SMTP_* as the EMPOWER-X website stack passes them; UPLOADER_API_KEY and GAS_REQUEST_* optional', () => {
  // The same lines as the empower-x-web stack's docker-compose.yml: one mail account and the same
  // proxy ranges for both stacks.
  for (const [key, value] of [
    ['TRUSTED_PROXIES', '${TRUSTED_PROXIES:-10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8}'],
    ['CONTACT_FROM', '${CONTACT_FROM:-no-reply@zertifier.com}'],
    ['SMTP_HOST', '${SMTP_HOST:-smtp.gmail.com}'],
    ['SMTP_PORT', '${SMTP_PORT:-587}'],
    ['SMTP_USERNAME', '${SMTP_USERNAME:?set SMTP_USERNAME in the Portainer stack}'],
    ['SMTP_PASSWORD', '${SMTP_PASSWORD:?set SMTP_PASSWORD to the Gmail app password}'],
    ['SMTP_STARTTLS', '${SMTP_STARTTLS:-true}'],
    ['SMTP_TIMEOUT', '${SMTP_TIMEOUT:-15}']
  ]) assert.equal(envLine(COMPOSE, key), `      ${key}: ${value}`, key);
  assert.equal(envLine(COMPOSE, 'UPLOADER_API_KEY'), '      UPLOADER_API_KEY: ${UPLOADER_API_KEY:-}');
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
    .flatMap(f => [...read(`../server/contact/${f}`).matchAll(/\benv\('(\w+)'/g)].map(m => m[1]));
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
  assert.ok(docs.includes('https://github.com/zertifier/signerapp') && docs.includes('docker-compose.yml') && docs.includes('2.57.128.182') && docs.includes('SIGNERAPP_HOSTS'), 'DEPLOY.md: repository, compose path, DNS, hosts');
});

// ---- Dockerfile ----------------------------------------------------------------------------------
test('image: the app is built by a signer stage and is the web root', () => {
  assert.deepEqual(stage(DOCKER, 'signer'), [
    'FROM node:22-alpine AS signer',
    'WORKDIR /src/signerapp',
    'COPY package.json package-lock.json ./',
    'RUN npm ci --ignore-scripts --no-audit --no-fund',
    'COPY . ./',
    'RUN npm run build'
  ]);
  assert.equal(finalFrom(DOCKER), 'FROM nginx:1.30-alpine', 'the same nginx base as the EMPOWER-X website');
  assert.deepEqual(DOCKER.split('\n').filter(l => /^FROM /.test(l)), ['FROM node:22-alpine AS signer', 'FROM nginx:1.30-alpine'], 'no website build stage');
  // nginx:alpine's own index.html and 50x.html are removed before the app becomes the web root.
  assert.ok(DOCKER.includes('RUN rm -rf /usr/share/nginx/html/*\nCOPY --from=signer /src/signerapp/dist /usr/share/nginx/html\n'));
  assert.doesNotMatch(DOCKER, /signerapp\/app/, 'nothing at the old /signerapp/app/');
  assert.doesNotMatch(DOCKER, /website\/|contact-handler|survey-handler|surveys\.json|--from=build/, 'nothing of the EMPOWER-X website');
});

test('image: the website\'s php.ini; the [signerapp] pool and the [www] pool for gas-request only', () => {
  const apk = (d) => /^RUN apk upgrade --no-cache \\\n && apk add --no-cache ([^\\\n]+) \\$/m.exec(d)?.[1];
  assert.equal(apk(DOCKER), 'php83-fpm php83-ctype php83-mbstring php83-openssl php83-curl');
  assert.deepEqual(printed(DOCKER, 'display_errors = Off', '/etc/php83/conf.d/99-empowerx.ini'),
    ['display_errors = Off', 'log_errors = On', 'error_log = /dev/stderr', 'expose_php = Off', 'file_uploads = Off', 'post_max_size = 320K']);
  assert.deepEqual(pool(DOCKER, 'signerapp'), [
    '[signerapp]', 'user = nginx', 'group = nginx', 'listen = 127.0.0.1:9001', 'clear_env = yes',
    'env[TRUSTED_PROXIES] = $TRUSTED_PROXIES', 'env[UPLOADER_API_KEY] = $UPLOADER_API_KEY',
    'catch_workers_output = yes', 'decorate_workers_output = no', 'pm = ondemand', 'pm.max_children = 8',
    'request_terminate_timeout = 90s', 'php_admin_value[post_max_size] = 1M'
  ]);
  assert.deepEqual(pools(DOCKER).slice(0, 2), ['[global]', 'error_log = /proc/self/fd/2'], '[global]: errors to the container log');
  // [signerapp] last, as the harness appends its own lines to the last pool.
  assert.deepEqual(pools(DOCKER).filter(l => /^\[/.test(l)), ['[global]', '[www]', '[signerapp]']);
  const www = pool(DOCKER, 'www');
  // The name of Alpine's default www pool on 9000 (these lines replace its settings); it clears
  // the environment and gets only the mail settings.
  for (const l of ['[www]', 'user = nginx', 'group = nginx', 'listen = 127.0.0.1:9000', 'pm = ondemand', 'pm.max_children = 5']) {
    assert.ok(www.includes(l), l);
  }
  assert.ok(www.includes('clear_env = yes'));
  assert.ok(DOCKER.includes("printf '%s\\n' '#!/bin/sh' 'php-fpm83 --daemonize' > /docker-entrypoint.d/40-php-fpm.sh"));
});

test('image: /srv/signerapp-api holds the relay; /srv/contact holds gas-request.php and what it includes, nothing else', () => {
  assert.deepEqual(copies(DOCKER, '/srv/signerapp-api/'),
    ['COPY server/api/*.php server/api/*.json server/contact/net.php endpoints.json /srv/signerapp-api/']);
  assert.deepEqual(copies(DOCKER, '/srv/signerapp-api/config.d'), ['COPY server/api/config.d /srv/signerapp-api/config.d']);
  // The require closure of gas-request.php.
  const need = new Set();
  const walk = (f) => {
    if (need.has(f)) return;
    need.add(f);
    for (const m of read(`../server/contact/${f}`).matchAll(/^\s*(?:require|include)(?:_once)?\s+__DIR__\s*\.\s*'\/([^']+)'/gm)) walk(m[1]);
  };
  walk('gas-request.php');
  assert.deepEqual(copiedFiles(DOCKER, '/srv/contact/'), [...need].map(f => `server/contact/${f}`).sort());
  assert.match(DOCKER, /^RUN mkdir -p \/srv\/signerapp-config$/m);
  assert.match(DOCKER, /^COPY deploy\/nginx\.conf \/etc\/nginx\/conf\.d\/default\.conf$/m);
  assert.match(DOCKER, /^EXPOSE 80$/m);
  // nginx, the app at /, then PHP-FPM through the signerapp pool, for any Host (no Host header given).
  assert.match(DOCKER, /^HEALTHCHECK .* CMD wget -qO- http:\/\/127\.0\.0\.1\/healthz > \/dev\/null && wget -qO- http:\/\/127\.0\.0\.1\/ > \/dev\/null && wget -qO- http:\/\/127\.0\.0\.1\/signerapp\/api\/config > \/dev\/null \|\| exit 1$/m);
  assert.ok(apiHeads(NGINX).includes('location = /signerapp/api/config {'), 'the healthcheck\'s last request is a PHP route');
  assert.ok(!DOCKER.includes('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'), 'the test switch is the harness\'s alone (I13)');
  // Everything the final stage copies from the build context exists in the repository.
  for (const src of DOCKER.split('\n').filter(l => /^COPY (?!--from)/.test(l)).flatMap(l => l.split(/\s+/).slice(1, -1))) {
    if (src === '.' || src.includes('*')) continue;
    assert.ok(fs.existsSync(new URL(`../${src}`, import.meta.url)), `COPY ${src}`);
  }
});

test('image: .dockerignore keeps dependencies, builds, tests and the harness output out of the build context', () => {
  const ignore = read('../.dockerignore').split('\n').filter(l => l && !l.startsWith('#'));
  for (const p of ['.git', 'node_modules', 'dist', 'test', 'contracts/lib', '**/.env*']) assert.ok(ignore.includes(p), p);
  // What the build needs is never ignored.
  for (const p of ['src', 'public', 'server', 'policies', 'deploy', 'scripts', 'dev', 'endpoints.json', 'package.json', 'package-lock.json', 'index.html', 'vite.config.js']) {
    assert.ok(!ignore.some(i => i === p || i === `${p}/` || i.startsWith(`${p}/`) || i === '*'), p);
  }
  assert.ok(!ignore.some(l => l.startsWith('!')), 'no re-included path');
});

// ---- deploy/nginx.conf -------------------------------------------------------------------------
test('nginx: the twelve location = /signerapp/api/<x>, anything else under /signerapp/api/ a JSON 404', () => {
  assert.deepEqual(apiHeads(NGINX), ['compliance', 'config', 'gas-request', 'mydid', 'notary', 'probe', 'publish', 'publish-uploader', 'resolve', 'rpc', 'vat', 'verify']
    .map(r => `location = /signerapp/api/${r} {`));
  const notFound = 'location ^~ /signerapp/api/ { default_type application/json; return 404 \'{"error":"not found"}\\n\'; }';
  assert.equal(block(strip(NGINX), 'location ^~ /signerapp/api/ {'), notFound);
  assert.ok(block(strip(NGINX), 'location @signerapi_busy {'));
  assert.equal(block(strip(NGINX), 'location = /healthz {'), 'location = /healthz { access_log off; default_type text/plain; return 200 "ok\\n"; }');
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
  // The public documentation pages: /changelog and /specs serve their page with the app's headers,
  // the same path with a trailing slash redirects.
  for (const page of ['changelog', 'specs']) {
    assert.deepEqual(appHeaders(`location = /${page} {`), root, `/${page} gets the same headers as /`);
    assert.ok(block(s, `location = /${page} {`).endsWith(` try_files /${page}.html =404; }`));
    assert.ok(s.includes(`location = /${page}/ { return 301 /${page}; }`), `/${page}/ redirects`);
  }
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
  assert.deepEqual(directives(NGINX, /gzip_[a-z_]+ [^;]+;/g), ['gzip_comp_level 6;', 'gzip_min_length 1024;',
    'gzip_types text/css application/javascript text/javascript application/json application/ld+json text/turtle text/markdown text/yaml image/svg+xml application/xml;']);
});

test('nginx: the server-level headers are the EMPOWER-X website\'s (CSP and CORS header included) plus Retry-After for the API; CORS * for the policy files alone', () => {
  // Retry-After (on nginx's own JSON 429 of the API) is this image's alone: the website has no API.
  const { 'Retry-After': retry, ...rest } = serverHeaders(NGINX);
  assert.equal(retry, '$empx_retry_after');
  assert.deepEqual(rest, {
    'Cache-Control': '$empx_cache',
    'Access-Control-Allow-Origin': '$empx_cors',
    'X-Content-Type-Options': '"nosniff"',
    'Referrer-Policy': '"strict-origin-when-cross-origin"',
    'X-Frame-Options': '"SAMEORIGIN"',
    'Permissions-Policy': '"camera=(), microphone=(), geolocation=(), publickey-credentials-create=(), publickey-credentials-get=()"',
    'Content-Security-Policy': `"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-src https://www.youtube-nocookie.com; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self' mailto:"`
  });
  assert.equal(serverHeaders(NGINX)['Access-Control-Allow-Origin'], '$empx_cors');
  const cors = (conf) => {
    const body = block(conf, 'map $uri $empx_cors {');
    assert.ok(body, 'map $uri $empx_cors');
    const rules = [...body.matchAll(/^\s*(~\S+|default)\s+"([^"]*)";/gm)];
    return (uri) => (rules.find(([, k]) => k !== 'default' && new RegExp(k.slice(1)).test(uri)) ?? rules.find(([, k]) => k === 'default'))[2];
  };
  const here = cors(NGINX);
  for (const uri of ['/policies/open', '/files/policies/policy-mapping.json']) assert.equal(here(uri), '*', uri);
  for (const uri of ['/signerapp/api/config', '/', '/index.html', '/assets/x.js', '/zertifier-z.png', '/healthz', '/files/rulebook/rulebook-index.json']) {
    assert.equal(here(uri), '', uri);
  }
});

// The app's links and fetches that are not /signerapp/...: the EMPOWER-X policy files (policies/),
// served here at the paths empower-x.io serves them.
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
  assert.equal(block(strip(NGINX), policyLoc), `${policyLoc} default_type application/ld+json; try_files /files/policies/$1.odrl.json =404; }`, 'the /policies/<name> location is the website\'s');
  assert.ok(block(strip(NGINX), 'location ^~ /files/policies/ {').includes('try_files $uri =404;'));
  const policyRe = new RegExp(/location ~ (\S+) \{/.exec(policyLoc)[1]);
  const dir = new URL('../policies/', import.meta.url);
  for (const href of [...hrefs, ...names.map(n => `/policies/${n}`)]) {
    const m = policyRe.exec(href);
    const file = m ? `${m[1]}.odrl.json` : /^\/files\/policies\/([\w.-]+)$/.exec(href)?.[1];
    assert.ok(file, `${href} is served by a policy location`);
    assert.ok(fs.existsSync(new URL(file, dir)), `${href}: policies/${file}`);
  }
  // The image copies that directory where both locations read it, and so does the harness.
  assert.match(DOCKER, /^COPY policies \/usr\/share\/nginx\/html\/files\/policies$/m);
  assert.match(read('harness/harness.sh'), /cp -R "\$ROOT\/policies" "\$RUN\/html\/files\/policies"/);
});

test('nginx: the real-IP settings are the EMPOWER-X website\'s; the limit_conn zones and maps of the API; $empx_cache per path', () => {
  assert.deepEqual(directives(NGINX, /set_real_ip_from [^;]+;/g),
    ['set_real_ip_from 10.0.0.0/8;', 'set_real_ip_from 127.0.0.0/8;', 'set_real_ip_from 172.16.0.0/12;', 'set_real_ip_from 192.168.0.0/16;']);
  assert.deepEqual(directives(NGINX, /real_ip_[a-z_]+ [^;]+;/g), ['real_ip_from 10.0.0.0/8;', 'real_ip_from 127.0.0.0/8;', 'real_ip_from 172.16.0.0/12;',
    'real_ip_from 192.168.0.0/16;', 'real_ip_header X-Forwarded-For;', 'real_ip_recursive on;']);
  assert.deepEqual(directives(NGINX, /limit_conn_zone [^;]+;/g), [
    'limit_conn_zone $empx_visitor zone=gasreq:1m;', 'limit_conn_zone $empx_visitor zone=signerapi:1m;',
    'limit_conn_zone $empx_visitor zone=signerapi_relay:1m;', 'limit_conn_zone $server_name zone=gasreq_all:256k;',
    'limit_conn_zone $server_name zone=signerapi_all:256k;', 'limit_conn_zone $server_name zone=signerapi_relay_all:256k;'
  ]);
  for (const head of ['map $binary_remote_addr $empx_visitor {', 'map "$status|$sent_http_retry_after" $empx_retry_after {']) {
    assert.ok(block(strip(NGINX), head), head);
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
});

// ---- harness ----------------------------------------------------------------------------------
test('harness: assembles the image from the Dockerfile and deploy/nginx.conf', () => {
  const sh = read('harness/harness.sh');
  assert.match(sh, /^RUN=\$HERE\/run-signerapp$/m);
  assert.match(sh, /write_nginx_conf "\$ROOT\/deploy\/nginx\.conf"/);
  assert.match(sh, /D=\$ROOT\/Dockerfile/);
  assert.match(sh, /cp "\$S\/contact\/gas-request\.php" "\$S\/contact\/mail\.php" "\$S\/contact\/net\.php" "\$RUN\/srv\/contact\/"/);
  // The app is the web root, as in the Dockerfile.
  assert.match(sh, /cp -R "\$ROOT\/dist\/\." "\$RUN\/html\/"/);
  assert.doesNotMatch(sh, /html\/signerapp\/app|HARNESS_IMAGE|website/);
  assert.match(read('harness/.gitignore'), /^run-signerapp\/$/m);
  // Its smoke checks the design: / and www redirects, no path routing.
  const smoke = read('harness/smoke.mjs');
  assert.ok(smoke.includes("'www.example.test', 'https://example.test/x?y=1'"));
  assert.doesNotMatch(smoke + sh, /regenag|VIRTUAL_PATH/);
});

test('.env.example documents SIGNERAPP_HOSTS (commented out) and nothing of the cancelled path routing', () => {
  const env = read('../.env.example');
  assert.match(env, /^# SIGNERAPP_HOSTS=signerapp\.zertifier\.com,www\.signerapp\.zertifier\.com$/m);
  assert.doesNotMatch(env, /^SIGNERAPP_HOSTS=/m, 'no value: the stack must name its own domain');
  assert.doesNotMatch(env, /VIRTUAL_PATH|regenag/i);
});

test('no tracked file names the wrongly guessed .io domain', () => {
  const wrong = ['signerapp', 'io'].join('.');
  const r = spawnSync('git', ['grep', '-l', '-F', wrong], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(r.status, 1, `files naming ${wrong}: ${r.stdout}`);
});
