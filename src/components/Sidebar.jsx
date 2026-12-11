import React from 'react';
import { ShieldCheck, Sun, Moon, Award, HelpCircle, SearchCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function Sidebar({ currentView, setCurrentView }) {
  const { theme, toggleTheme } = useApp();

  const menuItems = [
    { id: 'howto',       label: 'HOW TO',                 icon: HelpCircle },
    { id: 'certificate', label: 'CERTIFICATE',            icon: Award },
    { id: 'did',         label: 'CREDENTIALS',            icon: ShieldCheck },
    { id: 'verifier',    label: 'DID VERIFIER',           icon: SearchCheck },
  ];

  return (
    <aside style={styles.sidebar}>
      {/* Brand Header */}
      <div style={styles.brand}>
        <img 
          src={`${import.meta.env.BASE_URL}gaia-x-logo.png`} 
          alt="Gaia-X Logo" 
          style={{ width: '40px', height: '40px', objectFit: 'contain', display: 'block' }} 
        />
        <div>
          <h2 style={styles.brandTitle}>Gaia-X DANUBE</h2>
          <span style={styles.brandSubtitle}>Verifiable credentials generator</span>
        </div>
      </div>

      {/* Navigation Menu */}
      <nav style={styles.nav}>
        {menuItems.map((item) => {
          const Icon = item.icon;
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

      {/* Sidebar Footer */}
      <div style={styles.footer}>
        <button 
          onClick={toggleTheme} 
          style={styles.themeToggleBtn}
          title={theme === 'dark' ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {theme === 'dark' ? <Sun size={16} style={{ color: '#fbbf24' }} /> : <Moon size={16} style={{ color: '#6366f1' }} />}
          <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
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
  nav: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    flex: 1,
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
  navBtnActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
    border: '1px solid rgba(139, 92, 246, 0.15)',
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
  }
};
