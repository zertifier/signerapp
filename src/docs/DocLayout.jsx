import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { inlineTokens } from '../changelog/parse.js';

// The frame of the public pages (/specs and /changelog): no wallet, no login, no backend calls.
const DOC_PAGES = [
  { href: '/specs', label: 'Technical specifications' },
  { href: '/changelog', label: 'Changelog' },
];

/** Inline Markdown (bold, code, links) as React elements. */
export function Inline({ text }) {
  return inlineTokens(text).map((t, i) => {
    if (t.type === 'bold') return <strong key={i}>{t.text}</strong>;
    if (t.type === 'code') return <code key={i} className="doc-code">{t.text}</code>;
    if (t.type === 'link') {
      const external = t.href.startsWith('https://');
      return (
        <a key={i} href={t.href} className="doc-link" {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
          {t.text}
        </a>
      );
    }
    return <React.Fragment key={i}>{t.text}</React.Fragment>;
  });
}

export default function DocLayout({ current, children }) {
  return (
    <div className="doc-page">
      <style>{`
        .doc-page { min-height: 100vh; background: var(--bg); color: var(--text); font-family: var(--font-sans); font-size: 14px; }
        .doc-wrap { width: 100%; max-width: 760px; margin: 0 auto; padding: 0 1.5rem; }
        .doc-top { display: flex; align-items: center; gap: 1rem; padding-top: 1rem; padding-bottom: 1rem; flex-wrap: wrap; }
        .doc-brand { display: flex; align-items: center; gap: 0.6rem; min-width: 0; color: var(--text); text-decoration: none; margin-right: auto; }
        .doc-brand img { width: 24px; height: 24px; object-fit: contain; display: block; flex-shrink: 0; }
        :root:not([data-theme="light"]) .doc-brand img { filter: invert(1); }
        .doc-brand-name { font-size: 15px; font-weight: 600; }
        .doc-nav { display: flex; align-items: center; gap: 0.25rem; }
        .doc-nav a { padding: 0.4rem 0.6rem; border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 13px; font-weight: 500; text-decoration: none; white-space: nowrap; }
        .doc-nav a:hover { color: var(--text); background: var(--surface-hover); }
        .doc-nav a[aria-current="page"] { color: var(--text); background: var(--surface-subtle); }
        .doc-back { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 36px; padding: 0 0.85rem; border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 13px; font-weight: 500; text-decoration: none; white-space: nowrap; }
        .doc-back:hover { color: var(--text); background: var(--surface-hover); }
        .doc-page a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .doc-head { padding: 2rem 0 1.5rem; border-bottom: 1px solid var(--border); }
        .doc-head h1 { margin: 0; font-size: 28px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.2; }
        .doc-head p { margin: 0.6rem 0 0; font-size: 15px; line-height: 1.55; color: var(--text-secondary); }
        .doc-code { font-family: var(--font-mono); font-size: 12.5px; padding: 0.05rem 0.3rem; border-radius: 4px; background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text); overflow-wrap: anywhere; }
        .doc-link { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }
        .doc-link:hover { color: var(--accent-hover); }
        .doc-footer { padding: 1.5rem 0 2rem; text-align: center; font-size: 13px; color: var(--text-muted); }
        @media (max-width: 640px) {
          .doc-head h1 { font-size: 24px; }
          .doc-nav { order: 3; width: 100%; }
          .doc-back { min-height: 40px; }
        }
      `}</style>

      <header className="doc-wrap doc-top">
        <a className="doc-brand" href="/">
          <img src="/zertifier-z.png" alt="" />
          <span className="doc-brand-name">SignerApp</span>
        </a>
        <nav className="doc-nav" aria-label="Documentation">
          {DOC_PAGES.map((p) => (
            <a key={p.href} href={p.href} aria-current={p.href === current ? 'page' : undefined}>{p.label}</a>
          ))}
        </nav>
        <a className="doc-back" href="/">
          <ArrowLeft size={14} aria-hidden="true" />
          Open SignerApp
        </a>
      </header>

      <main className="doc-wrap">{children}</main>

      <footer className="doc-wrap doc-footer">
        <p>© 2026 SignerApp Platform by Zertifier</p>
      </footer>
    </div>
  );
}
