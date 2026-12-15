import React from 'react';
import { X, Key, ShieldCheck, LogOut, Briefcase, Sun, Moon, FileSignature, Award, HelpCircle, SearchCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';

// Josep's sidebar (b4290ec) with a "Forget this browser" link under Disconnect. SERVICE OFFERING and
// DATA SPACES say SOON next to them and are not clickable (Josep, 2026-12-15: "em poses soon, i ho
// deixes buit, no click"); App.jsx refuses their views too (isSoonView), so no other link opens them.
// DAO, TOKENS, SMART CONTRACT and DATA PROVIDER are not in the menu (Josep, 2026-12-14), as in b4;
// their views stay in App.jsx for links from other screens. The logo is Zertifier's Z (Paco). The logo path follows Vite's base (/signerapp/app/).
// On screens under 1024 px it is a drawer (index.css .app-sidebar): App opens it from the header's
// menu button and closes it on navigation, on the backdrop, on Escape or with the X here.
export default function Sidebar({ currentView, setCurrentView, isNarrow = false, isOpen = false, onClose }) {
  const { logout, forgetBrowserData, theme, toggleTheme } = useApp();

  const menuItems = [
    { id: 'howto',       label: 'HOW TO',                 icon: HelpCircle },
    { id: 'keys',        label: 'KEYS',                   icon: Key },
    { id: 'certificate', label: 'CERTIFICATE',            icon: Award },
    { id: 'did',         label: 'CREDENTIALS',            icon: ShieldCheck },
    { id: 'verifier',    label: 'DID VERIFIER',           icon: SearchCheck },
    { id: 'service',     label: 'SERVICE OFFERING',       icon: Briefcase, soon: true },
    { id: 'adhesion',    label: 'DATA SPACES',            icon: FileSignature, soon: true },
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
      {/* Brand Header */}
      <div style={styles.brand}>
        <img 
          src={`${import.meta.env.BASE_URL}zertifier-z.png`} 
          alt="Zertifier" 
          style={{ width: '40px', height: '40px', objectFit: 'contain', display: 'block' }} 
        />
        <div>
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

      {/* Navigation Menu */}
      <nav style={styles.nav}>
        {menuItems.map((item) => {
          // Render normal items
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
                style={{ ...styles.navBtn, ...styles.soonItem }}
              >
                <Icon size={16} style={{ flexShrink: 0, color: 'hsl(var(--color-text-muted))' }} />
                <span style={styles.navLabel}>{item.label}</span>
                <span style={styles.soonBadge}>SOON</span>
              </button>
            );
          }
          const isActive = currentView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setCurrentView(item.id)}
              style={{
                ...styles.navBtn,
                ...(isActive ? styles.navBtnActive : {}),
              }}
              className={isActive ? 'pulse-glow' : ''}
            >
              <Icon size={16} style={{ flexShrink: 0, ...(isActive ? { color: 'hsl(var(--color-primary))' } : { color: 'hsl(var(--color-text-secondary))' }) }} />
              <span style={isActive ? styles.navLabelActive : styles.navLabel}>{item.label}</span>
              {isActive && <div style={styles.activeIndicator} />}
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer / Disconnect */}
      <div style={styles.footer}>
        <button 
          onClick={toggleTheme} 
          style={{
            ...styles.themeToggleBtn,
            marginBottom: '0.75rem'
          }}
          title={theme === 'dark' ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {theme === 'dark' ? <Sun size={16} style={{ color: '#fbbf24' }} /> : <Moon size={16} style={{ color: '#6366f1' }} />}
          <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
        </button>
        <button onClick={logout} style={styles.logoutBtn}>
          <LogOut size={16} />
          <span>Disconnect</span>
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
    width: '280px',
    height: '100vh',
    position: 'fixed',
    top: 0,
    left: 0,
    backgroundColor: 'hsl(var(--bg-sidebar))',
    borderRight: '1px solid var(--border-color)',
    display: 'flex',
    flexDirection: 'column',
    padding: '1.5rem',
    zIndex: 100,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    marginBottom: '2rem',
    paddingBottom: '1rem',
    borderBottom: '1px solid var(--border-color)',
  },
  brandTitle: {
    fontSize: '1.2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    lineHeight: '1.1',
    letterSpacing: '-0.02em',
  },
  brandSubtitle: {
    fontSize: '0.72rem',
    color: 'hsl(var(--color-text-muted))',
    letterSpacing: '0.01em',
    display: 'block',
    marginTop: '0.15rem',
  },
  walletCard: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '12px',
    padding: '1rem',
    marginBottom: '2rem',
  },
  walletHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '0.5rem',
  },
  walletTitle: {
    fontSize: '0.75rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-secondary))',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  walletAddr: {
    fontSize: '0.85rem',
    marginBottom: '0.50rem',
    padding: '0.35rem 0.5rem',
  },
  badgeRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: '0.5rem',
  },
  statusDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    backgroundColor: '#10b981',
    boxShadow: '0 0 8px #10b981',
  },
  nav: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
  },
  navBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.55rem',
    width: '100%',
    padding: '0.72rem 0.75rem',
    backgroundColor: 'transparent',
    border: '1px solid transparent',
    borderRadius: '10px',
    cursor: 'pointer',
    textAlign: 'left',
    position: 'relative',
  },
  // SOON items (Josep, 2026-12-15): visibly off and not clickable.
  soonItem: {
    cursor: 'not-allowed',
    opacity: 0.55,
  },
  soonBadge: {
    marginLeft: 'auto',
    fontSize: '0.6rem',
    fontWeight: '800',
    letterSpacing: '0.06em',
    padding: '0.1rem 0.4rem',
    borderRadius: '999px',
    border: '1px solid hsl(var(--color-text-muted) / 0.4)',
    color: 'hsl(var(--color-text-muted))',
    flexShrink: 0,
  },
  navBtnActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
    border: '1px solid rgba(139, 92, 246, 0.15)',
  },
  subNavBtnL2: {
    display: 'flex',
    alignItems: 'center',
    width: '100%',
    padding: '0.55rem 0.75rem 0.55rem 1.75rem',
    backgroundColor: 'transparent',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    textAlign: 'left',
    color: 'hsl(var(--color-text-secondary))',
    fontWeight: '600',
    transition: 'all 0.2s ease',
  },
  subNavBtnL2Active: {
    color: 'hsl(var(--color-primary))',
  },
  subNavBtnL3: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    width: '100%',
    padding: '0.45rem 0.75rem 0.45rem 2.5rem',
    backgroundColor: 'transparent',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    textAlign: 'left',
    fontSize: '0.8rem',
    color: 'hsl(var(--color-text-muted))',
    fontWeight: '500',
    transition: 'all 0.15s ease',
  },
  subNavBtnL3Active: {
    backgroundColor: 'rgba(6, 182, 212, 0.05)',
    color: 'hsl(var(--color-primary))',
    fontWeight: '600',
  },
  navLabel: {
    fontSize: '0.78rem',
    fontWeight: '500',
    color: 'hsl(var(--color-text-secondary))',
    whiteSpace: 'nowrap',
  },
  navLabelActive: {
    fontSize: '0.78rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-primary))',
    whiteSpace: 'nowrap',
  },
  activeIndicator: {
    position: 'absolute',
    left: 0,
    top: '25%',
    height: '50%',
    width: '3px',
    backgroundColor: 'hsl(var(--color-primary))',
    borderRadius: '0 4px 4px 0',
  },
  footer: {
    borderTop: '1px solid var(--border-color)',
    paddingTop: '1rem',
  },
  logoutBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.5rem',
    width: '100%',
    padding: '0.75rem',
    backgroundColor: 'rgba(239, 68, 68, 0.05)',
    border: '1px solid rgba(239, 68, 68, 0.15)',
    borderRadius: '10px',
    color: '#f87171',
    fontWeight: '600',
    fontSize: '0.85rem',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  forgetLink: {
    display: 'block',
    width: '100%',
    marginTop: '0.5rem',
    padding: '0.25rem',
    background: 'none',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '0.75rem',
    textDecoration: 'underline',
    cursor: 'pointer',
  },
  themeToggleBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.5rem',
    width: '100%',
    padding: '0.75rem',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    color: 'hsl(var(--color-text-primary))',
    fontWeight: '600',
    fontSize: '0.85rem',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
};
