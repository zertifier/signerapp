import React from 'react';
import { parseMarkdown } from '../docs/markdown.js';
import DocLayout, { Inline } from '../docs/DocLayout.jsx';

/** The public /specs page: SPECS.md, with a table of contents from its "## " sections. */
export default function SpecsPage({ markdown }) {
  const { title, blocks } = parseMarkdown(markdown);
  // The paragraphs before the first section are the page's header (version, links).
  const first = blocks.findIndex((b) => b.type === 'h2');
  const head = first < 0 ? blocks : blocks.slice(0, first);
  const body = first < 0 ? [] : blocks.slice(first);
  const sections = body.filter((b) => b.type === 'h2');

  return (
    <DocLayout current="/specs">
      <style>{`
        .sp-toc { padding: 1.25rem 0; border-bottom: 1px solid var(--border); }
        .sp-toc h2 { margin: 0 0 0.5rem; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        .sp-toc ol { margin: 0; padding: 0; list-style: none; columns: 2; column-gap: 2rem; }
        .sp-toc li { margin: 0; padding: 0.15rem 0; break-inside: avoid; }
        .sp-toc a { color: var(--text-secondary); text-decoration: none; font-size: 14px; }
        .sp-toc a:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
        .sp-body { padding-bottom: 1rem; }
        .sp-body h2 { margin: 2rem 0 0.75rem; padding-top: 0.25rem; font-size: 19px; font-weight: 600; letter-spacing: -0.01em; color: var(--text); scroll-margin-top: 1rem; }
        .sp-body h3 { margin: 1.25rem 0 0.4rem; font-size: 15px; font-weight: 600; color: var(--text); scroll-margin-top: 1rem; }
        .sp-body p { margin: 0.5rem 0; line-height: 1.6; color: var(--text-secondary); }
        .sp-body ul { margin: 0.4rem 0; padding-left: 1.1rem; }
        .sp-body li { margin: 0.35rem 0; line-height: 1.6; color: var(--text-secondary); }
        .sp-body li ul { margin: 0.25rem 0; }
        .sp-body li::marker { color: var(--text-muted); }
        .sp-body strong { color: var(--text); font-weight: 600; }
        .sp-anchor { margin-left: 0.4rem; color: var(--text-muted); text-decoration: none; opacity: 0; font-weight: 400; }
        .sp-body h2:hover .sp-anchor, .sp-body h3:hover .sp-anchor, .sp-anchor:focus-visible { opacity: 1; }
        @media (max-width: 640px) { .sp-toc ol { columns: 1; } }
      `}</style>

      <div className="doc-head">
        <h1>{title}</h1>
        {head.map((b, i) => (b.type === 'p' ? <p key={i}><Inline text={b.text} /></p> : null))}
      </div>

      {sections.length > 0 && (
        <nav className="sp-toc" aria-labelledby="sp-toc-title">
          <h2 id="sp-toc-title">Contents</h2>
          <ol>
            {sections.map((s) => <li key={s.id}><a href={`#${s.id}`}><Inline text={s.text} /></a></li>)}
          </ol>
        </nav>
      )}

      <div className="sp-body">
        {body.map((b, i) => {
          if (b.type === 'h2' || b.type === 'h3') {
            const H = b.type;
            return (
              <H key={i} id={b.id}>
                <Inline text={b.text} />
                <a className="sp-anchor" href={`#${b.id}`} aria-label={`Link to ${b.text}`}>#</a>
              </H>
            );
          }
          if (b.type === 'p') return <p key={i}><Inline text={b.text} /></p>;
          return (
            <ul key={i}>
              {b.items.map((it, j) => (
                <li key={j}>
                  <Inline text={it.text} />
                  {it.children.length > 0 && (
                    <ul>{it.children.map((c, k) => <li key={k}><Inline text={c} /></li>)}</ul>
                  )}
                </li>
              ))}
            </ul>
          );
        })}
      </div>
    </DocLayout>
  );
}
