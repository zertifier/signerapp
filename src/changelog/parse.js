// Reads CHANGELOG.md (the repository root) for the /changelog page. The format is strict on
// purpose, so a malformed entry fails `npm test` (test/changelog.test.mjs) instead of
// disappearing from the page:
//
//   # Changelog                 one title line
//   free text                   the introduction (shown on the page as is)
//   ## 2026-12-17               one section per day, newest first, each date once
//   ### Added                   a group: Added, Changed, Fixed, Removed or Security
//   - One change.               an item; continuation lines are indented by two spaces
//
// Inline markup inside the introduction and items: **bold**, `code` and [text](url), where url is
// https://… or a path on this site (/…). Anything else is plain text. HTML comments are ignored.

export const KINDS = ['Added', 'Changed', 'Fixed', 'Removed', 'Security'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * @param {string} text the Markdown of CHANGELOG.md
 * @returns {{ title: string, intro: string[], releases: { date: string, groups: { kind: string, items: string[] }[] }[], errors: string[] }}
 */
export function parseChangelog(text) {
  const errors = [];
  const releases = [];
  const intro = [];
  let title = '';
  let release = null;
  let group = null;
  let item = null; // index of the open item in group.items, for continuation lines
  const lines = String(text).replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\s+$/, '');
    if (line === '') { item = null; return; }
    let m;
    if ((m = /^# (.+)$/.exec(line))) {
      if (title || release) errors.push(`line ${n}: only one "# " title, at the top`);
      else title = m[1].trim();
      item = null;
    } else if ((m = /^## (.+)$/.exec(line))) {
      const date = m[1].trim();
      if (!isRealDate(date)) errors.push(`line ${n}: "## ${date}" is not a date written YYYY-MM-DD`);
      if (releases.some(r => r.date === date)) errors.push(`line ${n}: ${date} appears twice; add to the existing section`);
      else if (release && date > release.date) errors.push(`line ${n}: ${date} comes after ${release.date}; newest first`);
      release = { date, groups: [] };
      releases.push(release);
      group = null;
      item = null;
    } else if ((m = /^### (.+)$/.exec(line))) {
      const kind = m[1].trim();
      if (!release) errors.push(`line ${n}: "### ${kind}" before any "## YYYY-MM-DD"`);
      else if (!KINDS.includes(kind)) errors.push(`line ${n}: "### ${kind}" is not one of ${KINDS.join(', ')}`);
      else if (release.groups.some(g => g.kind === kind)) errors.push(`line ${n}: "### ${kind}" twice under ${release.date}`);
      else {
        group = { kind, items: [] };
        release.groups.push(group);
      }
      item = null;
    } else if ((m = /^- (.+)$/.exec(line))) {
      if (!group) { errors.push(`line ${n}: an item outside a "### Added/Changed/…" group`); return; }
      group.items.push(m[1].trim());
      item = group.items.length - 1;
    } else if (/^ {2}\S/.test(line) && group && item !== null) {
      group.items[item] += ' ' + line.trim();
    } else if (!release && title && !/^[#\-\s]/.test(line)) {
      intro.push(line.trim());
    } else {
      errors.push(`line ${n}: not part of the format: "${line.trim().slice(0, 60)}"`);
    }
  });

  if (!title) errors.push('no "# " title line');
  if (!releases.length) errors.push('no "## YYYY-MM-DD" section');
  for (const r of releases) {
    if (!r.groups.length) errors.push(`${r.date} has no "### " group`);
    for (const g of r.groups) if (!g.items.length) errors.push(`${r.date} "### ${g.kind}" has no items`);
  }
  // An unclosed or unknown inline link is a mistake too: it would show its brackets on the page.
  const checkInline = (where, s) => {
    for (const tok of inlineTokens(s)) {
      if (tok.type === 'text' && /\]\(/.test(tok.text)) errors.push(`${where}: a link whose address is neither https://… nor /…`);
    }
    if ((s.match(/`/g) || []).length % 2) errors.push(`${where}: an unclosed \` code mark`);
  };
  intro.forEach((s, i) => checkInline(`introduction line ${i + 1}`, s));
  for (const r of releases) for (const g of r.groups) g.items.forEach((s, i) => checkInline(`${r.date} ${g.kind} item ${i + 1}`, s));

  return { title, intro, releases, errors };
}

const INLINE_RE = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(((?:https:\/\/|\/)[^\s)]*)\)/g;

/**
 * Splits a line into text, bold, code and link tokens. Links keep only https:// and same-site (/…)
 * addresses; anything else stays text.
 * @returns {({type:'text',text:string}|{type:'bold',text:string}|{type:'code',text:string}|{type:'link',text:string,href:string})[]}
 */
export function inlineTokens(s) {
  const out = [];
  let last = 0;
  for (const m of String(s).matchAll(INLINE_RE)) {
    if (m.index > last) out.push({ type: 'text', text: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ type: 'bold', text: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'code', text: m[2] });
    else out.push({ type: 'link', text: m[3], href: m[4] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: 'text', text: s.slice(last) });
  return out;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12-17" → "17 December 2026" (no time zone involved). */
export function formatDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return MONTHS[m - 1] ? `${d} ${MONTHS[m - 1]} ${y}` : iso;
}
