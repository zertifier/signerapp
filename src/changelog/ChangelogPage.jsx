import React from 'react';
import { parseChangelog, formatDate } from './parse.js';
import DocLayout, { Inline } from '../docs/DocLayout.jsx';

export default function ChangelogPage({ markdown }) {
  const { title, intro, releases } = parseChangelog(markdown);

  return (
    <DocLayout current="/changelog">
      <style>{`
        .cl-release { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 1.5rem; padding: 1.75rem 0; border-bottom: 1px solid var(--border); }
        .cl-date { margin: 0; font-size: 14px; font-weight: 600; color: var(--text); line-height: 1.5; }
        .cl-date time { position: sticky; top: 1rem; }
        .cl-group + .cl-group { margin-top: 1.1rem; }
        .cl-kind { display: inline-block; margin: 0 0 0.5rem; padding: 0.1rem 0.5rem; border: 1px solid var(--border); border-radius: 999px; font-size: 12px; font-weight: 500; color: var(--text-muted); }
        .cl-kind-Added { color: var(--success-text); border-color: var(--success-border); background: var(--success-bg); }
        .cl-kind-Fixed { color: var(--accent); border-color: hsl(217 91% 60% / 0.35); background: var(--accent-subtle); }
        .cl-kind-Security { color: var(--warning-text); border-color: var(--warning-border); background: var(--warning-bg); }
        .cl-items { margin: 0; padding-left: 1.1rem; }
        .cl-items li { margin: 0.35rem 0; line-height: 1.55; color: var(--text-secondary); }
        .cl-items li::marker { color: var(--text-muted); }
        .cl-items strong { color: var(--text); font-weight: 600; }
        @media (max-width: 640px) {
          .cl-release { grid-template-columns: minmax(0, 1fr); gap: 0.6rem; padding: 1.4rem 0; }
          .cl-date time { position: static; }
        }
      `}</style>

      <div className="doc-head">
        <h1>{title || 'Changelog'}</h1>
        {intro.map((line, i) => <p key={i}><Inline text={line} /></p>)}
      </div>

      {releases.map((r) => (
        <section key={r.date} className="cl-release" aria-labelledby={`d-${r.date}`}>
          <h2 className="cl-date" id={`d-${r.date}`}>
            <time dateTime={r.date}>{formatDate(r.date)}</time>
          </h2>
          <div>
            {r.groups.map((g) => (
              <div key={g.kind} className="cl-group">
                <h3 className={`cl-kind cl-kind-${g.kind}`}>{g.kind}</h3>
                <ul className="cl-items">
                  {g.items.map((item, i) => <li key={i}><Inline text={item} /></li>)}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
    </DocLayout>
  );
}
