// Fails the build if the app would load third-party code, still contains removed features, or
// names an upstream that must stay on the server. The production CSP (script-src 'self',
// connect-src 'self') would block such code anyway; this keeps anyone from "fixing" the resulting
// breakage by loosening the CSP. §4.6 of docs/RESTORE-SPEC.md.
//
//   node scripts/check-dist.mjs [distDir]
//
// Lists:
//   FORBIDDEN_IN_BUNDLE    every chunk, stylesheet and built page (index.html, changelog.html)
//   FORBIDDEN_IN_APP_CODE  the app's own chunks: everything except vendor-* (vite.config.js puts
//                          node_modules there; ethers' provider code contains "personal_sign" even
//                          when unused)
//   ONCE_IN_APP_CODE       Josep's login signature (owner's decision 2026-12-14, D7): "Hello Gaia-x"
//                          and "personal_sign" may each appear once in the whole bundle, both in the
//                          same app chunk (src/vault/chainKey.js); never in vendor-*, stylesheets or
//                          index.html, never twice
//   STORAGE_KEYS           localStorage names of removed features, banned as string literals only:
//                          the /^…/ patterns that delete them (removeLegacyStorage) stay allowed
//   dynamic bans           every URL origin and e-mail address in the server configuration
//                          (server/api/server-config.json and config.d/*.json, public and
//                          private parts): those hosts are reached through the relay only (I7).
//                          Each origin's host name is banned on its own too (as a bare name, so
//                          wss://host, //host and 'https://' + 'host' are caught), unless it is a
//                          host the bundle may name (OWN_ORIGINS, endpoints.json)
//   dynamic path bans      a server-configuration URL whose origin is allowed only because
//                          endpoints.json names it (a Danube dispatcher's origin, say, which also
//                          hosts that operator's Basic Functions node and registry) is banned at
//                          origin + path level (no query, no trailing slash): the bundle may name the
//                          endpoints.json endpoint, never the server-only URLs beside it. An
//                          occurrence that is the start of an endpoints.json endpoint is allowed
//   REQUIRED_IN_BUNDLE     strings the bundle must hold (the relay paths, the pinned EMPOWER-X
//                          agreement sha256): always checked since wave 3 (§4.6); only the fixture
//                          tests of this checker turn it off (requireStrings: false)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SERVER_CONFIG_DIR = path.resolve(HERE, '../server/api');
export const DEFAULT_ENDPOINTS_FILE = path.resolve(HERE, '../endpoints.json');

// Strings that only appear if a removed, unsafe feature or a false claim came back.
export const FORBIDDEN_IN_BUNDLE = [
  'WalletSignature(',          // the vault that kept private keys in localStorage
  'rpc.gnosischain.com',       // chain access goes through /signerapp/api/rpc only
  'https://mydid.info',        // certificates sent to a third party without asking; the opt-in
  '//mydid.info/',             //   card (D23) names the site in text, never as a URL
  'connect.trezor.io',         // third-party script injected at runtime
  'cdn.tailwindcss.com',
  'zertifier_governance',      // governance approvals signed with a key shipped in the bundle
  '/api/fetch-web-credentials',
  '/api/verify-did-certification',
  '/api/proxy-notary',
  'register on the Blockchain', // claims about features that do not exist (§11.2)
  '100% safe',
  'Zero Private Keys',
  'Non-Exportable Silicon',
  'Hardware Enclave',
  'never leave the HSM',
  'Smart Contract Vault',
  'Zero-Touch',
  'uploader.zdevutils.com',    // the export used to name one uploader; sets are published at /.well-known/danube/<org>/<sub>/
  '0x541a',                    // the Chiado "simulated storage" contract of b4 (no code there)
  'simulateFtp',               // scripted FTP log
  'Math.random().toString(16)', // made-up addresses and hashes
  'ipfs.io/ipfs/Qm',           // made-up CIDs
  ['josep', 'zertifier.com'].join('@'), // a personal address once hard-coded as the gas-request recipient (assembled so the tree does not carry it)
  // Forgery paths F1-F7 (§11.1): their string literals.
  'rands-2023',
  'Simulated address',
  'bafybeic',
  'trezor-login:',
  'did:web:zertifier.com:v2:1',
  ':docs:danube:',             // Josep's docs/ folder: since OD2 the same layout lives under .well-known/
  '0 errors (Conformant)',
  'Approved locally',
  'wizard.lab.gaia-x.eu/api'
];

// Never in the app's own chunks (vendor-* excluded).
export const FORBIDDEN_IN_APP_CODE = [
  '"eth_sign"', "'eth_sign'", 'signMessage(',
  // Second line of defence only: app chunks import ethers' exports from vendor-* under minified
  // aliases, so these names rarely survive the build. The guard is the source check in
  // test/forgery-paths.test.mjs (D13).
  'BrowserProvider', 'JsonRpcProvider', 'getDefaultProvider', 'JsonRpcSigner',
  'Math.random', 'keccak256(sig'
];

// Josep's login signature (src/vault/chainKey.js only): at most one occurrence each, in one app chunk.
// "Hello Gaia-x" is counted in every file (bundle, stylesheets, index.html); "personal_sign" in the
// app chunks only (ethers' vendor code names it too).
export const ONCE_IN_APP_CODE = ['Hello Gaia-x', 'personal_sign'];

const occurrences = (text, s) => text.split(s).length - 1;

// Documentation that may quote a ONCE_IN_APP_CODE string as text: the /specs page's entry chunk
// (specs-*.js, vite.config.js) bundles SPECS.md, which describes the login signature. That chunk
// may hold each string as often as SPECS.md itself does, and no more; every other occurrence still
// counts. Source files that do not exist allow nothing.
export const DEFAULT_DOC_SOURCES = [
  { chunk: /^specs-[\w-]+\.js$/, source: path.resolve(HERE, '../SPECS.md') }
];

function docAllowance(file, s, docSources) {
  let n = 0;
  for (const d of docSources) {
    if (d.chunk.test(file) && fs.existsSync(d.source)) n += occurrences(fs.readFileSync(d.source, 'utf8'), s);
  }
  return n;
}

// localStorage keys of removed features, as [key, scope]: banned when they open a string literal.
export const STORAGE_KEYS = [
  ['zetagate_vault_', 'bundle'],
  ['gaia_dao_', 'bundle'],
  ['gaia_adhesion_requests', 'bundle'],
  ['signerapp_vault_', 'app']
];

export const REQUIRED_IN_BUNDLE = [
  '/signerapp/api/rpc',
  '/signerapp/api/config',
  'b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72'
];

// Origins that may stay in the bundle although a config file names them: our own site, and the
// notaries and Clearing Houses of endpoints.json (bundled by design, the relay checks against them).
const OWN_ORIGINS = ['https://empower-x.io', 'https://www.empower-x.io'];

const URL_RE = /\bhttps?:\/\/[A-Za-z0-9.-]+(?::\d+)?/g;
// The same with the path (no query or fragment; quotes, brackets and spaces end it).
const URL_PATH_RE = /\bhttps?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9._~%!$&*+,;=:@/-]*)?/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

function* strings(value) {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const v of value) yield* strings(v);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      yield k;
      yield* strings(v);
    }
  }
}

/** Origins and e-mail addresses in a parsed config document. */
export function bannedStringsOf(doc) {
  const out = new Set();
  for (const s of strings(doc)) {
    for (const m of s.matchAll(URL_RE)) out.add(m[0].toLowerCase());
    for (const m of s.matchAll(EMAIL_RE)) out.add(m[0]);
  }
  return out;
}

/** The endpoint URLs of endpoints.json, as origin + path (lowercase origin, no query, no trailing slash). */
function endpointUrls(endpointsFile) {
  const urls = [];
  if (endpointsFile && fs.existsSync(endpointsFile)) {
    const endpoints = JSON.parse(fs.readFileSync(endpointsFile, 'utf8'));
    for (const e of Object.values(endpoints).flat()) {
      if (e && typeof e.endpoint === 'string') urls.push(originAndPath(e.endpoint));
    }
  }
  return urls;
}

/** "https://Host/a/b/?q" → "https://host/a/b". */
function originAndPath(url) {
  const u = new URL(url);
  return u.origin.toLowerCase() + u.pathname.replace(/\/+$/, '');
}

/** Origins the bundle may contain although a config file names them (lowercase). */
function allowedOrigins(endpointsFile) {
  const allowed = new Set(OWN_ORIGINS);
  for (const e of endpointUrls(endpointsFile)) allowed.add(new URL(e).origin);
  return allowed;
}

/** The server configuration files of `dir` (server-config.json + config.d/*.json), parsed. */
function serverConfigDocs(dir) {
  const main = path.join(dir, 'server-config.json');
  if (!fs.existsSync(main)) throw new Error(`server configuration not found at ${main}: dynamic bans cannot be checked`);
  const files = [main];
  const configD = path.join(dir, 'config.d');
  if (fs.existsSync(configD)) {
    files.push(...fs.readdirSync(configD).filter(f => f.endsWith('.json')).sort().map(f => path.join(configD, f)));
  }
  return files.map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
}

/**
 * The server configuration's URLs (origin + path, no query, no trailing slash) whose origin the
 * bundle may name only because endpoints.json names it (not OWN_ORIGINS): Circular Solution's
 * Basic Functions node and registry beside its Compliance Dispatcher, say. A URL with no path, or
 * one that is itself an endpoints.json endpoint, is not banned (the origin allowance means it).
 */
export function dynamicPathBans(dir = DEFAULT_SERVER_CONFIG_DIR, endpointsFile = DEFAULT_ENDPOINTS_FILE) {
  const endpoints = new Set(endpointUrls(endpointsFile));
  const viaEndpoints = new Set([...endpoints].map(e => new URL(e).origin).filter(o => !OWN_ORIGINS.includes(o)));
  const bans = new Set();
  for (const doc of serverConfigDocs(dir)) {
    for (const s of strings(doc)) {
      for (const m of s.matchAll(URL_PATH_RE)) {
        let url;
        try {
          url = originAndPath(m[0].replace(/[.,;:]+$/, ''));
        } catch {
          continue;
        }
        const origin = new URL(url).origin;
        if (viaEndpoints.has(origin) && url !== origin && !endpoints.has(url)) bans.add(url);
      }
    }
  }
  return [...bans].sort();
}

/**
 * Does `text` contain `ban` other than as the start of an endpoints.json endpoint (`allowed`)?
 * "https://x/gxdch" is caught on its own, not inside "https://x/gxdch/compliance-dispatcher/v3/...".
 */
export function containsPathBan(text, ban, allowed = []) {
  // Case-insensitive: a host written in another case (https://CircularSolution.services/...) is the
  // same URL. Over-matching a path in another case only makes the check stricter.
  const t = text.toLowerCase();
  const b = ban.toLowerCase();
  const covers = allowed.map(a => a.toLowerCase()).filter(a => a.startsWith(b) && a !== b);
  for (let i = t.indexOf(b); i !== -1; i = t.indexOf(b, i + 1)) {
    if (!covers.some(a => t.startsWith(a, i))) return true;
  }
  return false;
}

/**
 * The host names of the banned origins, banned as bare names (any scheme, protocol-relative or
 * concatenated), except the host names of allowed origins.
 */
export function dynamicHostBans(dir = DEFAULT_SERVER_CONFIG_DIR, endpointsFile = DEFAULT_ENDPOINTS_FILE) {
  const allowedHosts = new Set([...allowedOrigins(endpointsFile)].map(o => new URL(o).hostname));
  const hosts = new Set();
  for (const s of dynamicBans(dir, endpointsFile)) {
    if (!/^https?:\/\//.test(s)) continue;
    const host = new URL(s).hostname;
    if (!allowedHosts.has(host)) hosts.add(host);
  }
  return [...hosts].sort();
}

/** Does `text` name `host` as a whole host name (not as part of a longer one)? */
export function namesHost(text, host) {
  const esc = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![A-Za-z0-9.-])${esc}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`, 'i').test(text);
}

/**
 * The dynamic bans of the server configuration in `dir` (server-config.json + config.d/*.json).
 * Throws when server-config.json is missing: without it the bans cannot be checked.
 */
export function dynamicBans(dir = DEFAULT_SERVER_CONFIG_DIR, endpointsFile = DEFAULT_ENDPOINTS_FILE) {
  const banned = new Set();
  for (const doc of serverConfigDocs(dir)) {
    for (const s of bannedStringsOf(doc)) banned.add(s);
  }
  const allowed = allowedOrigins(endpointsFile);
  return [...banned].filter(s => !allowed.has(s)).sort();
}

/** Problems in an index.html: inline scripts, and scripts, styles or icons from other origins. */
export function checkIndexHtml(html) {
  const problems = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc\s*=/.test(m[1])) problems.push('inline <script>');
    else if (/\bsrc\s*=\s*["']?(https?:)?\/\//i.test(m[1])) problems.push(`external script: ${m[1].trim()}`);
  }
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi)) {
    problems.push(`external URL: ${m[1]}`);
  }
  if (/\son[a-z]+\s*=/i.test(html)) problems.push('inline event handler');
  return [...new Set(problems)];
}

const usesStorageKey = (text, key) => ['"', "'", '`'].some(q => text.includes(q + key));

/**
 * @param {string} distDir
 * @param {{ serverConfigDir?: string, endpointsFile?: string, requireStrings?: boolean, docSources?: {chunk: RegExp, source: string}[] }} [options]
 *   requireStrings defaults to true: a build without REQUIRED_IN_BUNDLE is not deployable.
 * @returns {string[]} problems; empty when the build may be deployed
 */
export function checkDist(distDir, options = {}) {
  const {
    serverConfigDir = DEFAULT_SERVER_CONFIG_DIR,
    endpointsFile = DEFAULT_ENDPOINTS_FILE,
    requireStrings = true,
    docSources = DEFAULT_DOC_SOURCES
  } = options;
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  // Every built page (index.html, and changelog.html for /changelog) gets the index.html checks.
  const pages = [['index.html', indexHtml]];
  for (const file of fs.readdirSync(distDir).sort()) {
    if (file !== 'index.html' && /\.html$/.test(file)) pages.push([file, fs.readFileSync(path.join(distDir, file), 'utf8')]);
  }
  const problems = pages.flatMap(([file, html]) => checkIndexHtml(html).map(p => (file === 'index.html' ? p : `${file}: ${p}`)));
  let dynamic = [];
  let hosts = [];
  let pathBans = [];
  const allowedUrls = endpointUrls(endpointsFile);
  try {
    dynamic = dynamicBans(serverConfigDir, endpointsFile);
    hosts = dynamicHostBans(serverConfigDir, endpointsFile);
    pathBans = dynamicPathBans(serverConfigDir, endpointsFile);
  } catch (err) {
    problems.push(err.message);
  }

  const assets = path.join(distDir, 'assets');
  const files = pages.map(([file, html]) => [file, html, false]);
  for (const file of fs.existsSync(assets) ? fs.readdirSync(assets).sort() : []) {
    if (!/\.(js|css)$/.test(file)) continue;
    files.push([file, fs.readFileSync(path.join(assets, file), 'utf8'), /\.js$/.test(file) && !file.startsWith('vendor-')]);
  }
  let all = '';
  const onceSeen = new Map(ONCE_IN_APP_CODE.map((s) => [s, []])); // string → [file, ...] (one per occurrence)
  for (const [file, text, appCode] of files) {
    all += text;
    for (const s of ONCE_IN_APP_CODE) {
      if (s === 'personal_sign' && !appCode) continue;
      for (let k = occurrences(text, s) - docAllowance(file, s, docSources); k > 0; k--) onceSeen.get(s).push({ file, appCode });
    }
    for (const s of FORBIDDEN_IN_BUNDLE) if (text.includes(s)) problems.push(`${file} contains "${s}"`);
    for (const s of dynamic) if (text.includes(s)) problems.push(`${file} contains "${s}" (named in the server configuration: relay it)`);
    for (const h of hosts) if (namesHost(text, h)) problems.push(`${file} names the host "${h}" (named in the server configuration: relay it)`);
    for (const u of pathBans) {
      if (containsPathBan(text, u, allowedUrls)) problems.push(`${file} contains "${u}" (a server-only URL beside an endpoints.json endpoint: relay it)`);
    }
    for (const [key, scope] of STORAGE_KEYS) {
      if ((scope === 'bundle' || appCode) && usesStorageKey(text, key)) problems.push(`${file} uses the storage key "${key}"`);
    }
    if (appCode) for (const s of FORBIDDEN_IN_APP_CODE) if (text.includes(s)) problems.push(`${file} (app code) contains "${s}"`);
  }
  for (const [s, seen] of onceSeen) {
    if (seen.length > 1) problems.push(`"${s}" appears ${seen.length} times (${[...new Set(seen.map((x) => x.file))].join(', ')}): only src/vault/chainKey.js may name it, once`);
    for (const x of seen) if (!x.appCode) problems.push(`${x.file} contains "${s}" (only the app chunk of src/vault/chainKey.js may)`);
  }
  const homes = ONCE_IN_APP_CODE.map((s) => onceSeen.get(s)[0]?.file).filter(Boolean);
  if (homes.length === 2 && homes[0] !== homes[1]) problems.push(`"Hello Gaia-x" and "personal_sign" are in different chunks (${homes.join(', ')}): both belong to src/vault/chainKey.js`);
  if (requireStrings) {
    for (const s of REQUIRED_IN_BUNDLE) if (!all.includes(s)) problems.push(`the bundle lacks "${s}"`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] || 'dist';
  const problems = checkDist(dir);
  if (problems.length) {
    console.error(`${dir} is not safe to deploy:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`${dir}: no inline or third-party scripts, no removed features, no server-only upstreams`);
}
