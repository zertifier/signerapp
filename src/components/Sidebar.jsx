import React, { useState } from 'react';
import { Key, ShieldCheck, LogOut, Wallet, Briefcase, Copy, Check, Sun, Moon, FileSignature, Users, ChevronDown, ChevronRight, Award, HelpCircle, SearchCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function Sidebar({ currentView, setCurrentView }) {
  const { walletAddress, ensName, isMockMode, isPasskeyMode, isKeystoreMode, logout, theme, toggleTheme } = useApp();
  const [isCopied, setIsCopied] = useState(false);

  const [isDataSpacesExpanded, setIsDataSpacesExpanded] = useState(() => {
    return currentView.startsWith('empower-x-') || currentView.startsWith('regenag-x-') || currentView === 'adhesion';
  });
  const [expandedSpace, setExpandedSpace] = useState(() => {
    if (currentView.includes('regenag-x')) return 'regenag-x';
    return 'empower-x'; // default
  });

  const menuItems = [
    { id: 'howto',       label: 'HOW TO',                 icon: HelpCircle },
    { id: 'keys',        label: 'KEYS',                   icon: Key },
    { id: 'certificate', label: 'CERTIFICATE',            icon: Award },
    { id: 'did',         label: 'CREDENTIALS',            icon: ShieldCheck },
    { id: 'verifier',    label: 'DID VERIFIER',           icon: SearchCheck },
    { id: 'service',     label: 'SERVICE OFFERING',       icon: Briefcase },
    { id: 'adhesion',    label: 'DATA SPACES',            icon: FileSignature },
  ];

  const truncateAddress = (addr) => {
    if (!addr) return '';
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  return (
    <aside style={styles.sidebar}>
      {/* Brand Header */}
      <div style={styles.brand}>
        <img 
          src="/gaia-x-logo.png" 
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
          if (item.id === 'adhesion') {
            const isAnySubActive = currentView.startsWith('empower-x-') || currentView.startsWith('regenag-x-') || currentView === 'adhesion';
            return (
              <div key="adhesion-menu-group" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {/* Level 1: DATA SPACES (COMING SOON) */}
                <button
                  onClick={() => {
                    setIsDataSpacesExpanded(!isDataSpacesExpanded);
                    if (!isAnySubActive) {
                      setCurrentView('adhesion');
                    }
                  }}
                  style={{
                    ...styles.navBtn,
                    ...(isAnySubActive ? styles.navBtnActive : {}),
                  }}
                >
                  <FileSignature size={16} style={{ flexShrink: 0, ...(isAnySubActive ? { color: 'hsl(var(--color-primary))' } : { color: 'hsl(var(--color-text-secondary))' }) }} />
                  <span style={isAnySubActive ? styles.navLabelActive : styles.navLabel}>DATA SPACES</span>
                  <span style={{ fontSize: '0.58rem', fontWeight: '800', background: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.3)', padding: '1px 5px', borderRadius: '5px', marginLeft: 'auto', textTransform: 'uppercase', flexShrink: 0, whiteSpace: 'nowrap' }}>
                    SOON
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', color: 'hsl(var(--color-text-muted))', flexShrink: 0 }}>
                    {isDataSpacesExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </div>
                  {isAnySubActive && <div style={styles.activeIndicator} />}
                </button>

                {/* Level 2: Sub-items */}
                {isDataSpacesExpanded && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.1rem' }}>
                    
                    {/* EMPOWER-X Space */}
                    <button
                      onClick={() => setExpandedSpace(expandedSpace === 'empower-x' ? null : 'empower-x')}
                      style={{
                        ...styles.subNavBtnL2,
                        ...(currentView.startsWith('empower-x-') ? styles.subNavBtnL2Active : {})
                      }}
                    >
                      <span className="mono-display" style={{ fontSize: '0.78rem' }}>EMPOWER-X</span>
                      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', color: 'hsl(var(--color-text-muted))' }}>
                        {expandedSpace === 'empower-x' ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </div>
                    </button>

                    {/* Level 3 under EMPOWER-X */}
                    {expandedSpace === 'empower-x' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', margin: '0.1rem 0' }}>
                        <button
                          onClick={() => setCurrentView('empower-x-adhesion')}
                          style={{
                            ...styles.subNavBtnL3,
                            ...(currentView === 'empower-x-adhesion' ? styles.subNavBtnL3Active : {})
                          }}
                        >
                          <FileSignature size={14} style={{ color: currentView === 'empower-x-adhesion' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-muted))' }} />
                          <span>Adhesion</span>
                        </button>
                        <button
                          onClick={() => setCurrentView('empower-x-governance')}
                          style={{
                            ...styles.subNavBtnL3,
                            ...(currentView === 'empower-x-governance' ? styles.subNavBtnL3Active : {})
                          }}
                        >
                          <ShieldCheck size={14} style={{ color: currentView === 'empower-x-governance' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-muted))' }} />
                          <span>Governance</span>
                        </button>
                      </div>
                    )}

                    {/* REGENAG-X Space */}
                    <button
                      onClick={() => setExpandedSpace(expandedSpace === 'regenag-x' ? null : 'regenag-x')}
                      style={{
                        ...styles.subNavBtnL2,
                        ...(currentView.startsWith('regenag-x-') ? styles.subNavBtnL2Active : {})
                      }}
                    >
                      <span className="mono-display" style={{ fontSize: '0.78rem' }}>REGENAG-X</span>
                      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', color: 'hsl(var(--color-text-muted))' }}>
                        {expandedSpace === 'regenag-x' ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </div>
                    </button>

                    {/* Level 3 under REGENAG-X */}
                    {expandedSpace === 'regenag-x' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', margin: '0.1rem 0' }}>
                        <button
                          onClick={() => setCurrentView('regenag-x-adhesion')}
                          style={{
                            ...styles.subNavBtnL3,
                            ...(currentView === 'regenag-x-adhesion' ? styles.subNavBtnL3Active : {})
                          }}
                        >
                          <FileSignature size={14} style={{ color: currentView === 'regenag-x-adhesion' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-muted))' }} />
                          <span>Adhesion</span>
                        </button>
                        <button
                          onClick={() => setCurrentView('regenag-x-governance')}
                          style={{
                            ...styles.subNavBtnL3,
                            ...(currentView === 'regenag-x-governance' ? styles.subNavBtnL3Active : {})
                          }}
                        >
                          <ShieldCheck size={14} style={{ color: currentView === 'regenag-x-governance' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-muted))' }} />
                          <span>Governance</span>
                        </button>
                      </div>
                    )}

                  </div>
                )}
              </div>
            );
          }

          // Render normal items
          const Icon = item.icon;
          const isActive = currentView === item.id;
          const isSoon = item.id === 'service';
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
              {isSoon && (
                <span style={{ fontSize: '0.58rem', fontWeight: '800', background: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.3)', padding: '1px 5px', borderRadius: '5px', marginLeft: 'auto', textTransform: 'uppercase', flexShrink: 0, whiteSpace: 'nowrap' }}>
                  SOON
                </span>
              )}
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
