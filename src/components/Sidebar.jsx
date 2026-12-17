import React from 'react';
import { X, Key, ShieldCheck, LogOut, Briefcase, Sun, Moon, FileSignature, Award, HelpCircle, SearchCheck, History, FileText } from 'lucide-react';
import { useApp } from '../context/AppContext';

// Josep's sidebar (b4290ec) with a "Forget this browser" link under Disconnect. Service offering and
// Data spaces say SOON next to them and are not clickable (Josep, 2026-12-15: "em poses soon, i ho
// deixes buit, no click"); App.jsx refuses their views too (isSoonView), so no other link opens them.
// DAO, TOKENS, SMART CONTRACT and DATA PROVIDER are not in the menu (Josep, 2026-12-14), as in b4;
// their views stay in App.jsx for links from other screens. The logo is Zertifier's Z (Paco). The logo path follows Vite's base ('/').
// On screens under 1024 px it is a drawer (index.css .app-sidebar): App opens it from the header's
// menu button and closes it on navigation, on the backdrop, on Escape or with the X here.
export default function Sidebar({ currentView, setCurrentView, isNarrow = false, isOpen = false, onClose }) {
  const { logout, forgetBrowserData, theme, toggleTheme } = useApp();

  // Sentence-case labels (docs/DESIGN.md); the order is Josep's.
  const menuItems = [
    { id: 'howto',       label: 'How to',                 icon: HelpCircle },
    { id: 'keys',        label: 'Keys',                   icon: Key },
    { id: 'certificate', label: 'Certificate',            icon: Award },
    { id: 'did',         label: 'Credentials',            icon: ShieldCheck },
    { id: 'verifier',    label: 'DID verifier',           icon: SearchCheck },
    { id: 'service',     label: 'Service offering',       icon: Briefcase, soon: true },
    { id: 'adhesion',    label: 'Data spaces',            icon: FileSignature, soon: true },
  ];

  // Disconnects and removes this browser's saved public data (certificate chain, published
  // credentials, drafts, browser-mode Data Spaces requests) for the wallet. Private keys are never in that data.
  const forgetThisBrowser = async () => {
    if (!window.confirm("Remove this browser's saved public data (certificate, credentials, drafts, and the Data Spaces adhesion requests and decisions kept only in this browser: download their .jwt files first if you still need them) and disconnect?")) return;
    await forgetBrowserData();
    logout();
  };

  return (
    <aside
      id="app-sidebar"
      className={`app-sidebar${isOpen ? ' is-open' : ''}`}
      style={styles.sidebar}
      inert={isNarrow && !isOpen ? true : undefined}
      aria-label="Main menu"
    >
      {/* Brand */}
      <div style={styles.brand}>
        <img
          src={`${import.meta.env.BASE_URL}zertifier-z.png`}
          alt="Zertifier"
          className="sidebar-logo"
          style={{ width: '26px', height: '26px', objectFit: 'contain', display: 'block', flexShrink: 0 }}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 style={styles.brandTitle}>Gaia-X DANUBE</h2>
          <span style={styles.brandSubtitle}>Verifiable credentials generator</span>
        </div>
        <button
          type="button"
          className="sidebar-close"
          onClick={onClose}
          aria-label="Close menu"
          title="Close menu"
        >
          <X size={18} />
        </button>
      </div>

      {/* Navigation */}
      <nav style={styles.nav}>
        {menuItems.map((item) => {
          const Icon = item.icon;
          if (item.soon) {
            return (
              <button
                key={item.id}
                type="button"
                disabled
                aria-disabled="true"
                title={`${item.label}: coming soon`}
                data-soon={item.id}
                className="nav-item"
              >
                <Icon size={16} className="nav-icon" />
                <span style={styles.navLabel}>{item.label}</span>
                <span className="pill" style={styles.soonBadge}>SOON</span>
              </button>
            );
          }
          const isActive = currentView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setCurrentView(item.id)}
              className={`nav-item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={16} className="nav-icon" />
              <span style={styles.navLabel}>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Footer: specifications, changelog, theme, disconnect, forget */}
      <div style={styles.footer}>
        {/* New tabs: leaving this one would drop the signing key, which lives only in this page. */}
        <a href="/specs" target="_blank" rel="noopener noreferrer" className="nav-item" style={{ textDecoration: 'none' }}>
          <FileText size={16} className="nav-icon" />
          <span style={styles.navLabel}>Specifications</span>
        </a>
        <a href="/changelog" target="_blank" rel="noopener noreferrer" className="nav-item" style={{ textDecoration: 'none' }}>
          <History size={16} className="nav-icon" />
          <span style={styles.navLabel}>Changelog</span>
        </a>
        <button
          type="button"
          onClick={toggleTheme}
          className="nav-item"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun size={16} className="nav-icon" /> : <Moon size={16} className="nav-icon" />}
          <span style={styles.navLabel}>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
        <button type="button" onClick={logout} className="nav-item">
          <LogOut size={16} className="nav-icon" />
          <span style={styles.navLabel}>Disconnect</span>
        </button>
        <button type="button" onClick={forgetThisBrowser} style={styles.forgetLink}>
          Forget this browser
        </button>
      </div>
    </aside>
  );
}

const styles = {
  sidebar: {
    width: '264px',
    height: '100vh',
    position: 'fixed',
    top: 0,
    left: 0,
    backgroundColor: 'hsl(var(--bg-sidebar))',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    padding: '1.25rem 0.75rem 1rem',
    zIndex: 100,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    padding: '0 0.4rem',
    marginBottom: '1.5rem',
  },
  brandTitle: {
    fontSize: '15px',
    fontWeight: '600',
    fontFamily: 'var(--font-sans)',
    lineHeight: '1.25',
    letterSpacing: '-0.01em',
    whiteSpace: 'nowrap',
  },
  brandSubtitle: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    display: 'block',
    lineHeight: '1.3',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  nav: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
  },
  navLabel: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  // SOON items (Josep, 2026-12-15): visibly off and not clickable (.nav-item:disabled in index.css).
  soonBadge: {
    marginLeft: 'auto',
    fontSize: '10px',
    padding: '0 0.4rem',
    flexShrink: 0,
  },
  footer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    borderTop: '1px solid var(--border)',
    paddingTop: '0.75rem',
  },
  forgetLink: {
    alignSelf: 'flex-start',
    marginTop: '0.35rem',
    padding: '0.25rem 0.65rem',
    background: 'none',
    border: 'none',
    color: 'var(--text-muted)',
    fontSize: '12px',
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
    cursor: 'pointer',
  },
};
