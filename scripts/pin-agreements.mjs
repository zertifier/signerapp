// Pins the data-space agreements the app shows and signs against (D17 of docs/RESTORE-SPEC.md, F7).
//
//   node scripts/pin-agreements.mjs            write src/generated/agreements.json
//   node scripts/pin-agreements.mjs --check    exit 1 if the committed file differs from a fresh run
//   options: --docx <path>  --out <path>  --expect <sha256 of the docx>
//
// EMPOWER-X: the published Participation Agreement (agreements/*.docx here, a copy of the file the
// EMPOWER-X website serves at https://empower-x.io/agreements/; the app's own site,
// signerapp.zertifier.com, does not serve it yet: docs/DEPLOY.md, "Files from the EMPOWER-X website"). Its paragraphs are extracted here from
// word/document.xml (ZIP read with node:zlib, no dependency) and its sha256 is the hash of the
// docx bytes; at run time src/services/agreements.js fetches /agreements/<file>, re-hashes it and
// refuses to sign on a mismatch. A new agreement version means: replace the docx, re-run this
// script, commit the JSON and re-configure the space on-chain (§10.1 H12, H5).
//
// REGENAG-X: no published agreement yet. Josep's inline text from b4290ec (commit 186fe93 in this
// repository: src/context/AppContext.jsx, DATA_SPACES[1].terms) is kept verbatim, marked unpublished; its
// sha256 is the SHA-256 of the exact UTF-8 text shown (`text`; `paragraphs` is `text` split on
// "\n\n", so `paragraphs.join('\n\n') === text`). The text is read from git when the commit is
// reachable, otherwise the committed JSON's text is kept (and re-hashed).
//
// The output is deterministic (no timestamps), so --check can detect drift.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const APP_DIR = path.resolve(HERE, '..');
export const REPO_DIR = APP_DIR;
export const DEFAULT_DOCX = path.join(REPO_DIR, 'agreements/Participation_Agreement_EMPOWER-X_EN.docx');
export const DEFAULT_OUT = path.join(APP_DIR, 'src/generated/agreements.json');
// Josep's source as received: b4290ec in the EMPOWER-X website repository, where the app lived in
// signerapp/; 186fe93 in this repository, with the app at the root.
export const B4_COMMIT = '186fe93';
export const B4_CONTEXT_PATH = 'src/context/AppContext.jsx';
export const REGENAG_NOTICE = 'Not yet backed by a published agreement';

const MAX_DOCX_BYTES = 4 * 1024 * 1024;
const MAX_ENTRY_BYTES = 16 * 1024 * 1024;

export const sha256Hex = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// ---------------------------------------------------------------- ZIP (stored / deflate only)

/**
 * Reads the entries of a ZIP archive. Refuses encrypted entries, ZIP64, unknown compression
 * methods, size mismatches and CRC errors.
 * @param {Uint8Array} bytes
 * @returns {Map<string, Buffer>}
 */
export function readZip(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const EOCD = 0x06054b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error('zip: ZIP64 not supported');
  if (cdOffset + cdSize > eocd) throw new Error('zip: central directory out of range');

  const entries = new Map();
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: bad central directory entry');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 1) throw new Error(`zip: ${name} is encrypted`);
    if (size > MAX_ENTRY_BYTES) throw new Error(`zip: ${name} too large`);
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`zip: bad local header for ${name}`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + compSize > buf.length) throw new Error(`zip: ${name} out of range`);
    const raw = buf.subarray(start, start + compSize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
    else throw new Error(`zip: ${name} uses unsupported method ${method}`);
    if (data.length !== size) throw new Error(`zip: ${name} size mismatch`);
    if (zlib.crc32(data) !== crc) throw new Error(`zip: ${name} CRC mismatch`);
    entries.set(name, data);
  }
  return entries;
}

// ---------------------------------------------------------------- WordprocessingML

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeXml(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

const attr = (xml, tag, name = 'w:val') => {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*?\\s${name}="([^"]*)"`));
  return m ? decodeXml(m[1]) : null;
};

/** Numbering definitions of word/numbering.xml: numId → {levels: {ilvl: {fmt, text, start}}}. */
export function parseNumbering(xml) {
  const abstract = {};
  for (const m of (xml || '').matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const levels = {};
    for (const l of m[2].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      levels[l[1]] = {
        fmt: attr(l[2], 'w:numFmt') || 'decimal',
        text: attr(l[2], 'w:lvlText') ?? '',
        start: Number(attr(l[2], 'w:start') ?? 1)
      };
    }
    abstract[m[1]] = levels;
  }
  const nums = {};
  for (const m of (xml || '').matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const base = abstract[attr(m[2], 'w:abstractNumId')] || {};
    const levels = structuredClone(base);
    for (const o of m[2].matchAll(/<w:lvlOverride\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const start = attr(o[2], 'w:startOverride');
      if (start !== null && levels[o[1]]) levels[o[1]].start = Number(start);
    }
    nums[m[1]] = { levels };
  }
  return nums;
}

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function roman(n) {
  let out = '';
  for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v; }
  return out;
}
function letters(n) {
  let out = '';
  while (n > 0) { n--; out = String.fromCharCode(97 + (n % 26)) + out; n = Math.floor(n / 26); }
  return out;
}
function formatNumber(n, fmt) {
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    default: return String(n);
  }
}

/** Text of one <w:p> body: runs' <w:t>, tabs, breaks; deleted text (w:delText) is not shown. */
function paragraphText(body) {
  let out = '';
  for (const m of body.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)\b[^>]*\/>/g)) {
    if (m[1] !== undefined) out += decodeXml(m[1]);
    else if (m[2] === 'tab') out += '\t';
    else if (m[2] === 'noBreakHyphen') out += '-';
    else out += '\n';
  }
  return out.replace(/[ \t]+$/gm, '').trim();
}

function styleOf(pStyle, isList) {
  if (isList) return 'list';
  if (!pStyle) return 'body';
  if (pStyle === 'Title') return 'title';
  const h = pStyle.match(/^Heading(\d)$/);
  return h ? `heading${h[1]}` : 'body';
}

/**
 * Paragraphs of a docx (non-empty ones), list markers rendered from numbering.xml.
 * @param {Uint8Array} docxBytes
 * @returns {{ title: string|null, paragraphs: string[], paragraphStyles: string[] }}
 */
export function extractDocx(docxBytes) {
  const zip = readZip(docxBytes);
  const doc = zip.get('word/document.xml');
  if (!doc) throw new Error('docx: word/document.xml missing');
  const xml = doc.toString('utf8');
  const numbering = parseNumbering(zip.get('word/numbering.xml')?.toString('utf8'));
  const core = zip.get('docProps/core.xml')?.toString('utf8') || '';
  const coreTitle = core.match(/<dc:title>([\s\S]*?)<\/dc:title>/);

  const counters = {};
  const paragraphs = [];
  const paragraphStyles = [];
  // <w:p> and <w:p ...> but not <w:pPr>/<w:pStyle>/<w:pict>; self-closing paragraphs are empty.
  for (const m of xml.matchAll(/<w:p(?=[\s>/])[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const body = m[1] || '';
    const pPr = (body.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/) || [])[1] || '';
    const pStyle = attr(pPr, 'w:pStyle');
    const numId = attr(pPr, 'w:numId');
    const ilvl = Number(attr(pPr, 'w:ilvl') ?? 0);
    let text = paragraphText(body);
    if (!text) continue;
    const def = numId !== null && numId !== '0' ? numbering[numId] : null;
    if (def) {
      const c = (counters[numId] ||= []);
      for (let l = 0; l < ilvl; l++) if (c[l] === undefined) c[l] = def.levels[l]?.start ?? 1;
      c[ilvl] = c[ilvl] === undefined ? (def.levels[ilvl]?.start ?? 1) : c[ilvl] + 1;
      c.length = ilvl + 1; // a deeper level restarts after a shallower one
      const lvl = def.levels[ilvl] || { fmt: 'bullet', text: '•' };
      const marker = lvl.fmt === 'bullet'
        ? (lvl.text.trim() || '•')
        : lvl.text.replace(/%(\d)/g, (_, k) => formatNumber(c[Number(k) - 1] ?? 1, def.levels[Number(k) - 1]?.fmt || 'decimal'));
      if (marker) text = `${marker} ${text}`;
    }
    paragraphs.push(text);
    paragraphStyles.push(styleOf(pStyle, Boolean(def)));
  }
  const firstTitle = paragraphs[paragraphStyles.indexOf('title')];
  return { title: (coreTitle && decodeXml(coreTitle[1]).trim()) || firstTitle || null, paragraphs, paragraphStyles };
}

// ---------------------------------------------------------------- REGENAG-X text from b4

/** DATA_SPACES[id='regenag-x'].terms of b4's AppContext.jsx, verbatim (template literal, no escapes). */
export function regenagTermsFromSource(source) {
  const at = source.indexOf("id: 'regenag-x'");
  if (at < 0) throw new Error("b4 source: id 'regenag-x' not found");
  const open = source.indexOf('terms: `', at);
  if (open < 0) throw new Error('b4 source: regenag-x terms not found');
  const start = open + 'terms: `'.length;
  const end = source.indexOf('`', start);
  if (end < 0) throw new Error('b4 source: unterminated terms');
  const text = source.slice(start, end);
  // A raw slice equals the cooked template only without escapes or substitutions.
  if (text.includes('\\') || text.includes('${')) throw new Error('b4 source: terms contain escapes; refusing to guess');
  return text;
}

/** The REGENAG-X text from git (B4_COMMIT), or null when git or the commit is unavailable. */
export function regenagTermsFromGit(repoDir = REPO_DIR) {
  try {
    const source = execFileSync('git', ['-C', repoDir, 'show', `${B4_COMMIT}:${B4_CONTEXT_PATH}`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024
    });
    return regenagTermsFromSource(source);
  } catch (err) {
    if (/^b4 source:/.test(err.message)) throw err;
    return null;
  }
}

// ---------------------------------------------------------------- output

/**
 * The agreements.json document.
 * @param {{ docxBytes: Uint8Array, docxName: string, regenagText: string }} input
 */
export function buildPinned({ docxBytes, docxName, regenagText }) {
  if (docxBytes.length > MAX_DOCX_BYTES) throw new Error('docx too large');
  if (!/^[A-Za-z0-9._-]+\.docx$/.test(docxName)) throw new Error(`unexpected docx file name: ${docxName}`);
  if (typeof regenagText !== 'string' || !regenagText.trim()) throw new Error('REGENAG-X text missing');
  const empower = extractDocx(docxBytes);
  if (!empower.paragraphs.length) throw new Error('docx: no text extracted');
  const regenagFirstLine = regenagText.split('\n', 1)[0].trim();
  return {
    v: 1,
    generatedBy: 'scripts/pin-agreements.mjs',
    spaces: {
      'empower-x': {
        space: 'empower-x',
        name: 'EMPOWER-X',
        title: empower.title,
        url: `/agreements/${docxName}`,
        sha256: sha256Hex(docxBytes),
        bytes: docxBytes.length,
        hashOf: 'docx',
        published: true,
        paragraphs: empower.paragraphs,
        paragraphStyles: empower.paragraphStyles
      },
      'regenag-x': {
        space: 'regenag-x',
        name: 'REGENAG-X',
        title: regenagFirstLine,
        url: null,
        sha256: sha256Hex(Buffer.from(regenagText, 'utf8')),
        hashOf: 'text',
        published: false,
        notice: REGENAG_NOTICE,
        source: `${B4_COMMIT}:${B4_CONTEXT_PATH} DATA_SPACES[regenag-x].terms`,
        text: regenagText,
        paragraphs: regenagText.split('\n\n')
      }
    }
  };
}

export const serialize = (doc) => JSON.stringify(doc, null, 2) + '\n';

function parseArgs(argv) {
  const opts = { docx: DEFAULT_DOCX, out: DEFAULT_OUT, check: false, expect: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--docx') opts.docx = path.resolve(argv[++i]);
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--expect') opts.expect = String(argv[++i]).toLowerCase();
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function main(argv) {
  const opts = parseArgs(argv);
  const docxBytes = fs.readFileSync(opts.docx);
  const existing = fs.existsSync(opts.out) ? fs.readFileSync(opts.out, 'utf8') : null;
  let regenagText = regenagTermsFromGit();
  if (regenagText === null) {
    regenagText = existing ? JSON.parse(existing).spaces?.['regenag-x']?.text : null;
    if (!regenagText) throw new Error(`REGENAG-X text: neither git ${B4_COMMIT} nor ${opts.out} is available`);
    console.warn(`git ${B4_COMMIT} unavailable: keeping the REGENAG-X text of ${path.relative(process.cwd(), opts.out)}`);
  }
  const doc = buildPinned({ docxBytes, docxName: path.basename(opts.docx), regenagText });
  if (opts.expect && doc.spaces['empower-x'].sha256 !== opts.expect) {
    throw new Error(`docx sha256 ${doc.spaces['empower-x'].sha256} differs from --expect ${opts.expect}`);
  }
  const text = serialize(doc);
  const rel = path.relative(process.cwd(), opts.out);
  if (opts.check) {
    if (existing !== text) {
      console.error(`${rel} is out of date: run node scripts/pin-agreements.mjs`);
      process.exit(1);
    }
    console.log(`${rel} is up to date (EMPOWER-X ${doc.spaces['empower-x'].sha256})`);
    return;
  }
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, text);
  console.log(`wrote ${rel}: EMPOWER-X sha256 ${doc.spaces['empower-x'].sha256} (${doc.spaces['empower-x'].paragraphs.length} paragraphs), REGENAG-X sha256 ${doc.spaces['regenag-x'].sha256} (unpublished)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`pin-agreements: ${err.message}`);
    process.exit(1);
  }
}
