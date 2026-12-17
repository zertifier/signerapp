// A small, strict Markdown reader for the public documentation pages (SPECS.md at /specs). Only
// what those files use, so a construct the page cannot show fails `npm test`
// (test/specs.test.mjs) instead of showing up as raw text:
//
//   # Title                    once, first
//   ## Section / ### Subsection
//   Paragraph lines            consecutive lines form one paragraph
//   - item                     a list; continuation lines indented by two spaces;
//     - nested item            one level of nesting, indented by two spaces
//
// Inline markup is the changelog's (inlineTokens): **bold**, `code`, [text](https://… or /…).
// HTML comments are ignored; HTML, tables, ordered lists and code blocks are refused.
import { inlineTokens } from '../changelog/parse.js';

/** "2. Architecture" → "architecture"; "Keys and wallets" → "keys-and-wallets". */
export function slugify(text) {
  return String(text).toLowerCase().replace(/^\d+\.\s*/, '').replace(/[`*]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * @param {string} text
 * @returns {{ title: string, blocks: object[], errors: string[] }} blocks are
 *   {type:'h2'|'h3', text, id} | {type:'p', text} | {type:'ul', items:{text, children:string[]}[]}
 */
export function parseMarkdown(text) {
  const errors = [];
  const blocks = [];
  let title = '';
  let para = null;   // the open paragraph block
  let list = null;   // the open list block
  let last = null;   // the item a continuation line belongs to: {item} or {item, child index}
  const close = () => { para = null; list = null; last = null; };
  const lines = String(text).replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\s+$/, '');
    let m;
    if (line === '') { close(); return; }
    if ((m = /^# (.+)$/.exec(line))) {
      if (title || blocks.length) errors.push(`line ${n}: only one "# " title, at the top`);
      else title = m[1].trim();
      close();
    } else if ((m = /^(##|###) (.+)$/.exec(line))) {
      const t = m[2].trim();
      blocks.push({ type: m[1] === '##' ? 'h2' : 'h3', text: t, id: slugify(t) });
      close();
    } else if ((m = /^- (.+)$/.exec(line))) {
      if (para) { errors.push(`line ${n}: a list must follow an empty line`); return; }
      if (!list) { list = { type: 'ul', items: [] }; blocks.push(list); }
      list.items.push({ text: m[1].trim(), children: [] });
      last = { item: list.items[list.items.length - 1] };
    } else if ((m = /^ {2}- (.+)$/.exec(line))) {
      if (!list) { errors.push(`line ${n}: a nested item outside a list`); return; }
      const item = list.items[list.items.length - 1];
      item.children.push(m[1].trim());
      last = { item, child: item.children.length - 1 };
    } else if (/^ {2,4}\S/.test(line) && last && !/^\s*(?:-|\d+\.)\s/.test(line)) {
      if (last.child !== undefined) last.item.children[last.child] += ' ' + line.trim();
      else last.item.text += ' ' + line.trim();
    } else if (/^(?:\s*\d+\.\s|\s*[|>]|```|\s*<|\s{2,}-|\s*\*\s)/.test(line)) {
      errors.push(`line ${n}: not part of the format: "${line.trim().slice(0, 60)}"`);
    } else if (/^\S/.test(line)) {
      if (list) { errors.push(`line ${n}: a paragraph must follow an empty line after a list`); return; }
      if (para) para.text += ' ' + line.trim();
      else { para = { type: 'p', text: line.trim() }; blocks.push(para); }
    } else {
      errors.push(`line ${n}: not part of the format: "${line.trim().slice(0, 60)}"`);
    }
  });

  if (!title) errors.push('no "# " title line');
  const ids = new Set();
  const inline = (where, s) => {
    for (const tok of inlineTokens(s)) {
      if (tok.type === 'text' && /\]\(/.test(tok.text)) errors.push(`${where}: a link whose address is neither https://… nor /…`);
    }
    if ((s.match(/`/g) || []).length % 2) errors.push(`${where}: an unclosed \` code mark`);
  };
  blocks.forEach((b, i) => {
    const where = `block ${i + 1}`;
    if (b.type === 'h2' || b.type === 'h3') {
      if (ids.has(b.id)) errors.push(`${where}: two headings give the anchor #${b.id}`);
      ids.add(b.id);
      inline(where, b.text);
    } else if (b.type === 'p') inline(where, b.text);
    else for (const it of b.items) { inline(where, it.text); it.children.forEach(c => inline(where, c)); }
  });
  return { title, blocks, errors };
}
