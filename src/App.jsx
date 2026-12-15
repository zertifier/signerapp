import React, { useState, useEffect, useCallback } from 'react';
import { isSoonView } from './navigation/soonViews.js';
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
import { TxConfirmHost } from './components/common/TxConfirmModal.jsx';
import { SESSION_SIGNATURE_ACTION } from './wallet/login';
import { RefreshCw, AlertTriangle } from 'lucide-react';

// View ids (Josep's, from b4): howto, keys, certificate, did, verifier, service, adhesion,
// empower-x-adhesion, empower-x-governance, regenag-x-adhesion, regenag-x-governance, dao,
// tokens, contract, dataprovider. The sidebar opens every one of them (D29).
const NARROW_QUERY = '(max-width: 1023px)';

/** True below 1024 px wide, where the sidebar becomes a drawer (index.css has the same breakpoint). */
function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function App() {
  const {
    isWalletConnected, isPendingSignature, pendingAction, setIsPendingSignature, connectWallet,
    errorDetails, setErrorDetails, isVerifyingCredentialsOnStartup
  } = useApp();
  const [currentView, setCurrentViewRaw] = useState('howto');
  // SOON views (Josep, 2026-12-15): Service Offering and each data space's Adhesion and Governance
  // are marked SOON in the sidebar and stay empty: no link anywhere opens them.
  const setCurrentView = useCallback((view) => { if (!isSoonView(view)) setCurrentViewRaw(view); }, []);
  // Phones and tablets: the sidebar is a drawer opened from the header's menu button.
  const [navOpenRequested, setIsNavOpen] = useState(false);
  const isNarrow = useNarrowScreen();
  const isNavOpen = isNarrow && navOpenRequested; // widening the window closes the drawer
  const goTo = (view) => { setCurrentView(view); setIsNavOpen(false); };

  useEffect(() => {
    if (!isNavOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setIsNavOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNavOpen]);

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
        <div className="card" style={{ maxWidth: '800px', width: '90%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <AlertTriangle size={18} className="text-err" style={{ flexShrink: 0 }} />
            <h2 className="card-title">System Runtime Error</h2>
          </div>

          <p className="hint" style={{ marginBottom: '1rem' }}>
            An unhandled error stopped the app. Please send a screenshot of this screen to help resolve it.
          </p>

          <div style={{ backgroundColor: 'var(--surface-subtle)', padding: '0.75rem 1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '0.35rem', marginBottom: '1rem', fontSize: '13px' }}>
            <div><strong>Message:</strong> <span className="text-err">{errorDetails.message}</span></div>
            {errorDetails.filename && <div><strong>File:</strong> <span className="mono-id">{errorDetails.filename}</span></div>}
            {errorDetails.lineno && <div><strong>Line:</strong> {errorDetails.lineno} : {errorDetails.colno}</div>}
          </div>

          <details className="details">
            <summary>System Execution Stack Trace</summary>
            <pre className="mono-id" style={{ backgroundColor: 'var(--surface-subtle)', padding: '0.75rem 1rem', borderRadius: 'var(--radius-sm)', fontSize: '12px', overflowX: 'auto', maxHeight: '300px', border: '1px solid var(--border)', whiteSpace: 'pre' }}>
              {errorDetails.error}
            </pre>
          </details>

          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.25rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button onClick={() => setErrorDetails(null)} className="btn-secondary">
              Ignore & Continue
            </button>
            <button onClick={() => window.location.reload()} className="btn-primary">
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Render Verification Loader (public data of this wallet being restored and re-verified, D25)
  if (isVerifyingCredentialsOnStartup) {
    return (
      <div className="login-screen" style={{ flexDirection: 'column', gap: '1.5rem', justifyContent: 'center', alignItems: 'center' }}>
        <div className="card" style={{ maxWidth: '420px', width: '90%', textAlign: 'center', padding: '2rem 1.5rem' }}>
          <RefreshCw style={{ color: 'var(--text-muted)', animation: 'spin 1.5s linear infinite', margin: '0 auto 1rem', display: 'block' }} size={24} />
          <h2 className="card-title" style={{ marginBottom: 0 }}>Verifying Identity and restoring data</h2>
        </div>
      </div>
    );
  }

  // Render Authentication / Login Screen (the landing page is the login gate, D1)
  if (!isWalletConnected && !isPendingSignature) {
    return <LandingPage connectWallet={connectWallet} />;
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
        <Sidebar
          currentView={currentView}
          setCurrentView={goTo}
          isNarrow={isNarrow}
          isOpen={isNavOpen}
          onClose={() => setIsNavOpen(false)}
        />
        <div
          className={`sidebar-backdrop${isNavOpen ? ' is-open' : ''}`}
          onClick={() => setIsNavOpen(false)}
          aria-hidden="true"
        />

        {/* Main Content Area */}
        <main className="main-content">
          <Header onOpenNav={() => setIsNavOpen(true)} isNavOpen={isNavOpen} />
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
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem'
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: '420px',
              width: '100%',
              padding: '1.75rem 1.5rem',
              textAlign: 'center',
              boxShadow: 'var(--shadow-md)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.75rem'
            }}
          >
            <RefreshCw
              size={24}
              style={{
                color: 'var(--text-muted)',
                animation: 'spin 1.5s linear infinite'
              }}
            />

            <div>
              <h2 className="card-title" style={{ marginBottom: '0.35rem' }}>
                Pending signature acceptance
              </h2>
              <p className="hint" style={{ fontSize: '14px', margin: 0 }}>
                {pendingAction === SESSION_SIGNATURE_ACTION
                  ? 'Please check your MetaMask wallet and accept the signature request to unlock your identity.' // his login text (b4290ec App.jsx)
                  : `Please check your wallet and accept the request: ${pendingAction || 'the pending request'}`}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsPendingSignature(false)}
              className="btn-secondary btn-sm"
              style={{ marginTop: '0.25rem' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Transaction confirmation (F2 §1, I9): every on-chain write is shown here before the wallet signs */}
      <TxConfirmHost />
    </div>
  );
}

export default App;
