import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { parseChangelog, inlineTokens, formatDate } from './parse.js';

function Inline({ text }) {
  return inlineTokens(text).map((t, i) => {
    if (t.type === 'bold') return <strong key={i}>{t.text}</strong>;
    if (t.type === 'code') return <code key={i} className="cl-code">{t.text}</code>;
    if (t.type === 'link') {
      const external = t.href.startsWith('https://');
      return (
        <a key={i} href={t.href} className="cl-link" {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
          {t.text}
        </a>
      );
    }
    return <React.Fragment key={i}>{t.text}</React.Fragment>;
  });
}

export default function ChangelogPage({ markdown }) {
  const { title, intro, releases } = parseChangelog(markdown);

  return (
    <div className="cl-page">
      <style>{`
        .cl-page { min-height: 100vh; background: var(--bg); color: var(--text); font-family: var(--font-sans); font-size: 14px; }
        .cl-wrap { width: 100%; max-width: 760px; margin: 0 auto; padding: 0 1.5rem; }
        .cl-top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-top: 1rem; padding-bottom: 1rem; }
        .cl-brand { display: flex; align-items: center; gap: 0.6rem; min-width: 0; color: var(--text); text-decoration: none; }
        .cl-brand img { width: 24px; height: 24px; object-fit: contain; display: block; flex-shrink: 0; }
        :root:not([data-theme="light"]) .cl-brand img { filter: invert(1); }
        .cl-brand-name { font-size: 15px; font-weight: 600; }
        .cl-back { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 36px; padding: 0 0.85rem; border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 13px; font-weight: 500; text-decoration: none; white-space: nowrap; }
        .cl-back:hover { color: var(--text); background: var(--surface-hover); }
        .cl-back:focus-visible, .cl-link:focus-visible, .cl-brand:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .cl-head { padding: 2rem 0 1.5rem; border-bottom: 1px solid var(--border); }
        .cl-head h1 { margin: 0; font-size: 28px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.2; }
        .cl-head p { margin: 0.6rem 0 0; font-size: 15px; line-height: 1.55; color: var(--text-secondary); }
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
        .cl-code { font-family: var(--font-mono); font-size: 12.5px; padding: 0.05rem 0.3rem; border-radius: 4px; background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text); overflow-wrap: anywhere; }
        .cl-link { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
        .cl-link:hover { color: var(--accent-hover); }
        .cl-footer { padding: 1.5rem 0 2rem; text-align: center; font-size: 13px; color: var(--text-muted); }
        @media (max-width: 640px) {
          .cl-release { grid-template-columns: minmax(0, 1fr); gap: 0.6rem; padding: 1.4rem 0; }
          .cl-date time { position: static; }
          .cl-head h1 { font-size: 24px; }
          .cl-back { min-height: 40px; }
        }
      `}</style>

      <header className="cl-wrap cl-top">
        <a className="cl-brand" href="/">
          <img src="/zertifier-z.png" alt="" />
          <span className="cl-brand-name">SignerApp</span>
        </a>
        <a className="cl-back" href="/">
          <ArrowLeft size={14} aria-hidden="true" />
          Open SignerApp
        </a>
      </header>

      <main className="cl-wrap">
        <div className="cl-head">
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
      </main>

      <footer className="cl-wrap cl-footer">
        <p>© 2026 SignerApp Platform by Zertifier</p>
      </footer>
    </div>
  );
}
