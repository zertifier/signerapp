// Fails the build if the app would load third-party code or still contains removed features.
// The production CSP (script-src 'self') would block such code anyway; this keeps anyone from
// "fixing" the resulting breakage by loosening the CSP.
//   node scripts/check-dist.mjs [distDir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Strings that only appear if a removed, unsafe feature came back.
export const FORBIDDEN_IN_BUNDLE = [
  'Hello Gaia-x',              // keys derived from a replayable wallet signature
  'WalletSignature(',          // the vault that kept private keys in localStorage (its key names stay, to delete them)
  'rpc.gnosischain.com',       // on-chain key storage
  'mydid.info',                // certificates sent to a third party without asking
  'connect.trezor.io',         // third-party script injected at runtime
  'cdn.tailwindcss.com',
  'zertifier_governance',      // governance approvals signed with a key shipped in the bundle
  '/api/fetch-web-credentials',
  '/api/verify-did-certification',
  '/api/proxy-notary',
  'register on the Blockchain', // claims about features that do not exist
  '100% safe',
  'Zero Private Keys',
  'uploader.zdevutils.com'     // the export used to name one uploader; sets are now published at /.well-known/
];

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

export function checkDist(distDir) {
  const problems = checkIndexHtml(fs.readFileSync(path.join(distDir, 'index.html'), 'utf8'));
  const assets = path.join(distDir, 'assets');
  for (const file of fs.existsSync(assets) ? fs.readdirSync(assets) : []) {
    if (!/\.(js|css)$/.test(file)) continue;
    const text = fs.readFileSync(path.join(assets, file), 'utf8');
    for (const s of FORBIDDEN_IN_BUNDLE) if (text.includes(s)) problems.push(`${file} contains "${s}"`);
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
  console.log(`${dir}: no inline or third-party scripts, no removed features`);
}
