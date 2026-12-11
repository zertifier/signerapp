import React, { useState, useEffect } from 'react';
import { useApp } from './context/AppContext';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import KeysView from './components/KeysView';
import CertificateManagementView from './components/CertificateManagementView';
import DidCredentialsView from './components/DidCredentialsView';
import DidVerifierView from './components/DidVerifierView';
import SmartContractView from './components/SmartContractView';
import TokensView from './components/TokensView';
import ServiceOfferingView from './components/ServiceOfferingView';
import DataProviderView from './components/DataProviderView';
import DataSpaceAdhesionView from './components/DataSpaceAdhesionView';
import DaoGovernanceView from './components/DaoGovernanceView';
import HowToView from './components/HowToView';
import LandingPage from './components/LandingPage';
import { Wallet, ShieldAlert, Award, ArrowRight, RefreshCw } from 'lucide-react';

function App() {
  const { isWalletConnected, isPendingSignature, setIsPendingSignature, connectWallet, connectWithPasskey, errorDetails, setErrorDetails, theme, toggleTheme, isVerifyingCredentialsOnStartup } = useApp();
  const [currentView, setCurrentView] = useState('howto');

  // Catch unhandled runtime errors globally for real-time debugging
  useEffect(() => {
    const handleError = (event) => {
      setErrorDetails({
        message: event.message,
        filename: event.filename ? event.filename.split('/').pop() : 'inline',
        lineno: event.lineno,
        colno: event.colno,
        error: event.error ? event.error.stack : 'No stack trace available'
      });
    };
    
    const handleRejection = (event) => {
      setErrorDetails({
        message: event.reason ? event.reason.message : 'Promesa rechazada no controlada',
        filename: 'promise_rejection',
        error: event.reason && event.reason.stack ? event.reason.stack : 'No stack trace available'
      });
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, [setErrorDetails]);

  // Debug Panel overlay
  if (errorDetails) {
    return (
      <div className="login-screen" style={{ flexDirection: 'column', gap: '1.5rem' }}>
        <div className="glass-panel" style={{ maxWidth: '800px', width: '90%', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', borderBottom: '1px solid rgba(239, 68, 68, 0.2)', paddingBottom: '1rem', marginBottom: '1rem' }}>
            <span style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#ef4444', boxShadow: '0 0 10px #ef4444' }}></span>
            <h2 style={{ fontFamily: 'var(--font-display)', color: '#f87171' }}>System Runtime Error</h2>
          </div>
          
          <p style={{ fontSize: '0.9rem', marginBottom: '1rem', color: 'hsl(var(--color-text-secondary))' }}>
            An unhandled system exception has been intercepted in the web application. Please capture a screenshot of this error screen to help resolve it:
          </p>

          <div style={{ backgroundColor: 'var(--bg-code-panel)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-code-panel)', display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
            <div><strong>Message:</strong> <span style={{ color: '#f87171' }}>{errorDetails.message}</span></div>
            {errorDetails.filename && <div><strong>File:</strong> <span className="mono-display">{errorDetails.filename}</span></div>}
            {errorDetails.lineno && <div><strong>Line:</strong> {errorDetails.lineno} : {errorDetails.colno}</div>}
          </div>

          <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))', fontWeight: '600', display: 'block', marginBottom: '0.5rem' }}>System Execution Stack Trace</span>
          <pre style={{ backgroundColor: 'var(--bg-mono)', padding: '1rem', borderRadius: '8px', fontSize: '0.75rem', overflowX: 'auto', maxHeight: '300px', color: 'var(--color-code-panel)', border: '1px solid var(--border-code-panel)' }} className="mono-display">
            {errorDetails.error}
          </pre>

          <div style={{ display: 'flex', gap: '1rem', marginTop: '1.5rem', justifyContent: 'flex-end' }}>
            <button onClick={() => setErrorDetails(null)} className="btn-secondary" style={{ borderColor: 'rgba(255, 255, 255, 0.1)' }}>
              Ignore & Continue
            </button>
            <button onClick={() => window.location.reload()} className="btn-primary" style={{ background: '#7c3aed' }}>
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Render Verification Loader
  if (isVerifyingCredentialsOnStartup) {
    return (
      <div className="login-screen" style={{ flexDirection: 'column', gap: '1.5rem', justifyContent: 'center', alignItems: 'center' }}>
        <div className="glass-panel" style={{ maxWidth: '500px', width: '90%', textAlign: 'center', padding: '3rem 2rem' }}>
          <div className="pulse-glow" style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'rgba(139, 92, 246, 0.1)',
            border: '1px solid rgba(139, 92, 246, 0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 1.5rem',
          }}>
            <RefreshCw style={{ color: 'hsl(var(--color-primary))', animation: 'spin 1.5s linear infinite' }} size={32} />
          </div>
          <h2 style={{ fontFamily: 'var(--font-display)', marginBottom: 0, fontWeight: '800' }}>Verifying Identity and restoring data</h2>
        </div>
      </div>
    );
  }

  // Render Authentication / Login Screen
  if (!isWalletConnected && !isPendingSignature) {
    return (
      <LandingPage connectWallet={connectWallet} connectWithPasskey={connectWithPasskey} />
    );
  }

  // Render Application Dashboard (blurred with centered modal if pending signature)
  return (
    <div style={{ position: 'relative', width: '100%', minHeight: '100vh' }}>
      <div
        className="app-container"
        style={
          isPendingSignature
            ? {
                filter: 'blur(8px)',
                WebkitFilter: 'blur(8px)',
                pointerEvents: 'none',
                userSelect: 'none',
                transition: 'filter 0.25s ease'
              }
            : { transition: 'filter 0.25s ease' }
        }
      >
        {/* Sidebar Navigation */}
        <Sidebar currentView={currentView} setCurrentView={setCurrentView} />

        {/* Main Content Area */}
        <main className="main-content">
          <Header />
          {currentView === 'keys'         && <KeysView setCurrentView={setCurrentView} />}
          {currentView === 'certificate'  && <CertificateManagementView setCurrentView={setCurrentView} />}
          {currentView === 'did'          && <DidCredentialsView setCurrentView={setCurrentView} />}
          {currentView === 'verifier'     && <DidVerifierView />}
          {currentView === 'service'      && <ServiceOfferingView />}
          {(currentView === 'adhesion' || currentView.startsWith('empower-x-') || currentView.startsWith('regenag-x-')) && (
            <DataSpaceAdhesionView 
              initialSpaceId={currentView.startsWith('empower-x-') ? 'empower-x' : currentView.startsWith('regenag-x-') ? 'regenag-x' : undefined}
              initialTab={currentView.endsWith('-adhesion') ? 'participant' : currentView.endsWith('-governance') ? 'governance' : undefined}
              setCurrentView={setCurrentView}
            />
          )}
          {currentView === 'dao'          && <DaoGovernanceView />}
          {currentView === 'howto'        && <HowToView setCurrentView={setCurrentView} />}
          {currentView === 'contract'     && <SmartContractView />}
          {currentView === 'tokens'       && <TokensView />}
          {currentView === 'dataprovider' && <DataProviderView />}
        </main>
      </div>

      {/* Pending Signature Overlay */}
      {isPendingSignature && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(15, 23, 42, 0.35)',
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem'
          }}
        >
          <div
            className="glass-panel"
            style={{
              maxWidth: '440px',
              width: '100%',
              padding: '2.25rem 2rem',
              borderRadius: '20px',
              textAlign: 'center',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'rgba(59, 130, 246, 0.1)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative'
              }}
            >
              <RefreshCw
                size={30}
                style={{
                  color: 'hsl(var(--color-primary))',
                  animation: 'spin 1.5s linear infinite'
                }}
              />
            </div>

            <div>
              <h2
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.35rem',
                  fontWeight: '800',
                  color: 'hsl(var(--color-text-primary))',
                  marginBottom: '0.4rem'
                }}
              >
                Pending signature acceptance
              </h2>
              <p
                style={{
                  fontSize: '0.88rem',
                  color: 'hsl(var(--color-text-secondary))',
                  lineHeight: 1.5,
                  margin: 0
                }}
              >
                Please check your MetaMask wallet and accept the signature request to unlock your identity.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsPendingSignature(false)}
              className="btn-secondary"
              style={{
                marginTop: '0.5rem',
                padding: '0.45rem 1.25rem',
                fontSize: '0.8rem',
                borderRadius: '10px'
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  brandIcon: {
    width: '64px',
    height: '64px',
    borderRadius: '16px',
    background: 'rgba(139, 92, 246, 0.1)',
    border: '1px solid rgba(139, 92, 246, 0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 1.5rem',
  },
  loginTitle: {
    fontSize: '2.5rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    letterSpacing: '-0.03em',
    marginBottom: '0.5rem',
  },
  loginSubtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '0.95rem',
    lineHeight: '1.45',
    marginBottom: '2rem',
    padding: '0 1rem',
  },
  infoCard: {
    backgroundColor: 'rgba(6, 182, 212, 0.05)',
    border: '1px solid rgba(6, 182, 212, 0.15)',
    borderRadius: '12px',
    padding: '1rem',
    textAlign: 'left',
    display: 'flex',
    gap: '0.75rem',
    marginBottom: '2rem',
  },
  infoText: {
    fontSize: '0.82rem',
    lineHeight: '1.5',
    color: 'hsl(var(--color-text-secondary))',
  },
  btnColumn: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  loginBtn: {
    width: '100%',
    height: '50px',
    justifyContent: 'center',
    fontSize: '1rem',
  },
  simBtn: {
    width: '100%',
    height: '46px',
    justifyContent: 'center',
    fontSize: '0.9rem',
    borderColor: 'var(--border-color)',
  },
  loginFooter: {
    marginTop: '2.5rem',
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
    borderTop: '1px solid var(--border-color)',
    paddingTop: '1rem',
  },
};

export default App;
