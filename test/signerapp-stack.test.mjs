// The SignerApp's own Portainer stack (docker-compose.signerapp.yml, signerapp/Dockerfile,
// signerapp/deploy/nginx.conf): a website of its own on its own domain (SIGNERAPP_HOSTS), serving
// exactly what the website image serves under /signerapp, plus / -> the app and www -> the domain.
// While empower-x.io/signerapp/app/ keeps its copy, every SignerApp line of the website image must
// have its twin here: pools, PHP settings, extensions, the files of /srv, every /signerapp/api
// location, the app location and the zones and maps they use. No network access.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

const HOSTS_REQUIRED = '${SIGNERAPP_HOSTS:?set SIGNERAPP_HOSTS to the SignerApp domain and its www, e.g. signerapp.io,www.signerapp.io}';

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

test('stack: TRUSTED_PROXIES, UPLOADER_API_KEY, CONTACT_FROM and SMTP_* exactly as docker-compose.yml passes them; GAS_REQUEST_* optional', () => {
  for (const key of ['TRUSTED_PROXIES', 'UPLOADER_API_KEY', 'CONTACT_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_STARTTLS', 'SMTP_TIMEOUT']) {
    assert.ok(envLine(SITE_COMPOSE, key), `docker-compose.yml has ${key}`);
    assert.equal(envLine(COMPOSE, key), envLine(SITE_COMPOSE, key), key);
  }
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
  assert.match(COMPOSE, /A records for the domain and for www\.<domain> pointing to the server, 2\.57\.128\.182/);
  assert.match(COMPOSE, /^# {3}\/etc\/nginx\/vhost\.d\/<domain>_location {8}e\.g\. \/etc\/nginx\/vhost\.d\/signerapp\.io_location$/m);
  assert.match(COMPOSE, /^# {3}proxy_read_timeout 90s;$/m);
  assert.match(COMPOSE, /^# {3}proxy_send_timeout 90s;$/m);
  assert.doesNotMatch(COMPOSE, /sha1|[0-9a-f]{40}/, 'a per-host file, not a per-path one');
  const docs = read('../docs/DEPLOY.md');
  assert.ok(docs.includes('/etc/nginx/vhost.d/signerapp.io_location') && docs.includes('proxy_read_timeout 90s;'), 'DEPLOY.md documents the same file');
  assert.ok(docs.includes('docker-compose.signerapp.yml') && docs.includes('2.57.128.182') && docs.includes('SIGNERAPP_HOSTS'), 'DEPLOY.md: compose path, DNS, hosts');
});

// ---- signerapp/Dockerfile ------------------------------------------------------------------------
test('image: the app is built exactly as website/Dockerfile builds it, on the same nginx base', () => {
  assert.deepEqual(stage(DOCKER, 'signer'), stage(SITE_DOCKER, 'signer'));
  assert.equal(finalFrom(DOCKER), finalFrom(SITE_DOCKER));
  assert.equal(finalFrom(DOCKER), 'FROM nginx:1.30-alpine');
  assert.deepEqual(DOCKER.split('\n').filter(l => /^FROM /.test(l)), ['FROM node:22-alpine AS signer', 'FROM nginx:1.30-alpine'], 'no website build stage');
  assert.ok(DOCKER.includes('COPY --from=signer /src/signerapp/dist /usr/share/nginx/html/signerapp/app\n'));
  assert.doesNotMatch(DOCKER, /website\/build\.mjs|website\/dist|contact-handler|survey-handler|surveys\.json|--from=build/);
});

test('image: same apk packages, same php.ini, the [signerapp] pool line for line, the [www] pool for gas-request only', () => {
  const apk = (d) => /^RUN apk upgrade --no-cache \\\n && apk add --no-cache ([^\\\n]+) \\$/m.exec(d)?.[1];
  assert.ok(apk(DOCKER));
  assert.equal(apk(DOCKER), apk(SITE_DOCKER));
  assert.deepEqual(printed(DOCKER, 'display_errors = Off', '/etc/php83/conf.d/99-empowerx.ini'),
    printed(SITE_DOCKER, 'display_errors = Off', '/etc/php83/conf.d/99-empowerx.ini'));
  assert.deepEqual(pool(DOCKER, 'signerapp'), pool(SITE_DOCKER, 'signerapp'));
  assert.deepEqual(pools(DOCKER).slice(0, 2), pools(SITE_DOCKER).slice(0, 2), '[global]: errors to the container log');
  // [signerapp] last, as the harness appends its own lines to the last pool.
  assert.deepEqual(pools(DOCKER).filter(l => /^\[/.test(l)), ['[global]', '[www]', '[signerapp]']);
  const www = pool(DOCKER, 'www');
  const siteWww = pool(SITE_DOCKER, 'www');
  // Same name (it replaces Alpine's default www pool on 9000), port, user and workers as the
  // website's contact pool; it clears the environment instead of keeping it.
  for (const l of ['[www]', 'user = nginx', 'group = nginx', 'listen = 127.0.0.1:9000', 'pm = ondemand', 'pm.max_children = 5']) {
    assert.ok(www.includes(l) && siteWww.includes(l), l);
  }
  assert.ok(www.includes('clear_env = yes'));
  assert.ok(DOCKER.includes("printf '%s\\n' '#!/bin/sh' 'php-fpm83 --daemonize' > /docker-entrypoint.d/40-php-fpm.sh"));
});

test('image: /srv/signerapp-api as in website/Dockerfile; /srv/contact holds gas-request.php and what it includes, nothing else', () => {
  assert.deepEqual(copies(DOCKER, '/srv/signerapp-api/'), copies(SITE_DOCKER, '/srv/signerapp-api/'));
  assert.deepEqual(copies(DOCKER, '/srv/signerapp-api/config.d'), copies(SITE_DOCKER, '/srv/signerapp-api/config.d'));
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
  // nginx, then PHP-FPM through the signerapp pool, for any Host (no Host header given).
  assert.match(DOCKER, /^HEALTHCHECK .* CMD wget -qO- http:\/\/127\.0\.0\.1\/healthz > \/dev\/null && wget -qO- http:\/\/127\.0\.0\.1\/signerapp\/api\/config > \/dev\/null \|\| exit 1$/m);
  assert.ok(apiHeads(NGINX).includes('location = /signerapp/api/config {'), 'the healthcheck\'s second request is a PHP route');
  assert.ok(!DOCKER.includes('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'), 'the test switch is the harness\'s alone (I13)');
});

test('image: .dockerignore sends the new files to the build and keeps the harness output out', () => {
  const ignore = read('../../.dockerignore');
  assert.match(ignore, /^!signerapp\/\*\*$/m);
  assert.match(ignore, /^signerapp\/test\/harness\/run-signerapp$/m);
  assert.doesNotMatch(ignore, /^signerapp\/deploy/m);
});

// ---- signerapp/deploy/nginx.conf -----------------------------------------------------------------
test('nginx: every location = /signerapp/api/<x> of the website has an identical block here, and no other', () => {
  const heads = apiHeads(SITE_NGINX);
  assert.ok(heads.length >= 12);
  assert.deepEqual(apiHeads(NGINX), heads);
  for (const head of heads) assert.equal(block(strip(NGINX), head), block(strip(SITE_NGINX), head), head);
  for (const head of ['location ^~ /signerapp/api/ {', 'location @signerapi_busy {', 'location = /healthz {']) {
    assert.ok(block(strip(NGINX), head), head);
    assert.equal(block(strip(NGINX), head), block(strip(SITE_NGINX), head), head);
  }
});

test('nginx: the app location (its headers, fallback and assets sub-location) is identical; the redirects lead to it', () => {
  const head = 'location ^~ /signerapp/app/ {';
  assert.ok(block(strip(NGINX), head));
  assert.equal(block(strip(NGINX), head), block(strip(SITE_NGINX), head));
  assert.match(strip(NGINX), /location = \/signerapp\/app \{ return 301 \/signerapp\/app\/; \}/);
  // /signerapp, /signerapp/ and /signerapp.html (the /ca/ and /es/ forms were website pages).
  const re = new RegExp(/location ~ (\S+) \{ return 301 \/signerapp\/app\/; \}/.exec(strip(NGINX))[1]);
  for (const p of ['/signerapp', '/signerapp/', '/signerapp.html']) assert.ok(re.test(p), p);
  for (const p of ['/signerappx', '/signerapp/x', '/signerapp.htm', '/ca/signerapp']) assert.ok(!re.test(p), p);
  // Relative redirects: they keep the domain and https behind nginx-proxy.
  assert.match(strip(NGINX), /absolute_redirect off;/);
});

test('nginx: a www redirect for any domain, then one default server with nothing but the SignerApp and its policy files (/ opens the app, everything else 404)', () => {
  const s = strip(NGINX);
  assert.equal((s.match(/\bserver \{/g) || []).length, 2);
  // www.<domain> -> https://<domain>, path and query kept; the domain comes from the Host, never written here.
  assert.ok(s.includes('server { listen 80; listen [::]:80; server_name ~^www\\.(?<apex>[a-z0-9.-]+)$; server_tokens off; return 301 https://$apex$request_uri; }'));
  assert.ok(s.indexOf('server_name ~^www') < s.indexOf('server_name _;'), 'the main server is the last block (smoke/expect.mjs reads it to the end)');
  const re = /^www\.(?<apex>[a-z0-9.-]+)$/;
  assert.equal(re.exec('www.signerapp.io')?.groups.apex, 'signerapp.io');
  assert.equal(re.exec('signerapp.io'), null);
  assert.match(s, /listen 80 default_server; listen \[::\]:80 default_server; server_name _; root \/usr\/share\/nginx\/html;/);
  assert.match(s, /location = \/ \{ return 301 \/signerapp\/app\/; \}/);
  assert.match(s, /location \/ \{ return 404; \}/);
  assert.doesNotMatch(s, /empower-x\.io|regenag|contact-handler|survey-handler|rulebook|agreements|error_page 404/);
  for (const d of ['server_tokens off;', 'gzip on;', 'charset utf-8;']) assert.ok(s.includes(d), d);
  assert.deepEqual(directives(NGINX, /gzip_[a-z_]+ [^;]+;/g), directives(SITE_NGINX, /gzip_[a-z_]+ [^;]+;/g));
});

test('nginx: the server-level headers are the website\'s (CSP and CORS header included); CORS * for the policy files alone', () => {
  assert.deepEqual(serverHeaders(NGINX), serverHeaders(SITE_NGINX));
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
  for (const uri of ['/signerapp/api/config', '/signerapp/app/', '/signerapp/app/assets/x.js', '/', '/healthz', '/files/rulebook/rulebook-index.json']) {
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

test('nginx: the real-IP settings, limit_conn zones and maps the API uses are the website\'s', () => {
  for (const re of [/set_real_ip_from [^;]+;/g, /real_ip_[a-z_]+ [^;]+;/g, /limit_conn_zone [^;]+;/g]) {
    assert.deepEqual(directives(NGINX, re), directives(SITE_NGINX, re), String(re));
  }
  for (const head of ['map $binary_remote_addr $empx_visitor {', 'map "$status|$sent_http_retry_after" $empx_retry_after {']) {
    assert.equal(block(strip(NGINX), head), block(strip(SITE_NGINX), head), head);
  }
  // $empx_cache: the same answer for everything this container serves.
  const rules = (conf) => {
    const body = block(conf, 'map "$uri|$sent_http_content_type|$sent_http_cache_control" $empx_cache {');
    return [...body.matchAll(/^\s*(~\S+|default)\s+"([^"]*)";/gm)].map(([, k, v]) => [k === 'default' ? null : new RegExp(k.slice(1)), v]);
  };
  const value = (conf, key) => (rules(conf).find(([re]) => re && re.test(key)) ?? rules(conf).find(([re]) => !re))[1];
  for (const key of ['/signerapp/api/config|application/json|max-age=60', '/signerapp/api/config|application/json|', '/signerapp/api/rpc|application/json|',
    '/signerapp/api/gas-request|application/json; charset=utf-8|', '/signerapp/app/assets/index-abc.js|application/javascript|',
    '/signerapp/app/index.html|text/html|', '/signerapp/app/manifest.json|application/json|', '/signerapp/app/favicon.svg|image/svg+xml|',
    '/signerapp|text/html|', '/x|text/html|', '/policies/open|application/json|', '/files/policies/policy-mapping.json|application/json|']) {
    assert.equal(value(NGINX, key), value(SITE_NGINX, key), key);
  }
});

// ---- harness ----------------------------------------------------------------------------------
test('harness: HARNESS_IMAGE=signerapp assembles the SignerApp image from signerapp/Dockerfile and its nginx.conf', () => {
  const sh = read('harness/harness.sh');
  assert.match(sh, /signerapp\) RUN=\$HERE\/run-signerapp ;;/);
  assert.match(sh, /write_nginx_conf "\$ROOT\/signerapp\/deploy\/nginx\.conf"/);
  assert.match(sh, /write_nginx_conf "\$ROOT\/website\/deploy\/nginx\.conf"/);
  assert.match(sh, /D=\$ROOT\/signerapp\/Dockerfile/);
  assert.match(sh, /cp "\$W\/contact\/gas-request\.php" "\$W\/contact\/mail\.php" "\$W\/contact\/net\.php" "\$RUN\/srv\/contact\/"/);
  assert.match(read('../../.gitignore'), /^run-signerapp\/$/m);
  // Its smoke checks the new design: / and www redirects, no path routing.
  const smoke = read('harness/smoke.mjs');
  assert.ok(smoke.includes("'www.example.test', 'https://example.test/signerapp/app/x?y=1'"));
  assert.doesNotMatch(smoke + sh, /regenag|VIRTUAL_PATH/);
});

test('.env.example documents SIGNERAPP_HOSTS (commented out) and nothing of the cancelled path routing', () => {
  const env = read('../../.env.example');
  assert.match(env, /^# SIGNERAPP_HOSTS=signerapp\.io,www\.signerapp\.io$/m);
  assert.doesNotMatch(env, /^SIGNERAPP_HOSTS=/m, 'no value: the stack must name its own domain');
  assert.doesNotMatch(env, /VIRTUAL_PATH|regenag/i);
});
