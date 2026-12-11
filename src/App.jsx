import React, { useState, useEffect } from 'react';
import { useApp } from './context/AppContext';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import CertificateManagementView from './components/CertificateManagementView';
import DidCredentialsView from './components/DidCredentialsView';
import DidVerifierView from './components/DidVerifierView';
import HowToView from './components/HowToView';

function App() {
  const { errorDetails, setErrorDetails } = useApp();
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

  // No login: the signer works with a certificate and its private key, loaded for this tab only.
  return (
    <div className="app-container">
      <Sidebar currentView={currentView} setCurrentView={setCurrentView} />
      <main className="main-content">
        <Header />
        {currentView === 'certificate' && <CertificateManagementView setCurrentView={setCurrentView} />}
        {currentView === 'did'         && <DidCredentialsView setCurrentView={setCurrentView} />}
        {currentView === 'verifier'    && <DidVerifierView />}
        {currentView === 'howto'       && <HowToView setCurrentView={setCurrentView} />}
      </main>
    </div>
  );
}

export default App;
