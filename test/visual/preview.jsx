// Dev-only layout preview, served by `npm run dev` at /signerapp/app/test/visual/preview.html and
// never part of the production build (vite builds index.html only). It renders the real <App/> as
// if a wallet were connected, so screens behind the login can be checked at phone width without
// creating a wallet. Query parameters:
//   ?nav=KEYS      click the sidebar entry with this label after mount (e.g. DAO, "SMART CONTRACT")
//   ?drawer=open   then open the mobile menu
//   ?landing=1     show the landing page instead (logged out)
//   ?ctx={"hasGaiaKey":true}   extra context values merged over the logged-in ones (URL-encoded JSON)
//   ?click=text:Advanced;#some-id;text:Open   then click these one by one (CSS selector, or text:<exact
//                  visible text of a button/link/tab>), 400 ms apart, to reach tabs and modals
// Nothing here signs or holds a key: the context only says "connected" with a dummy public address.
import React, { useContext, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/fonts.js';
import '../../src/index.css';
import '../../src/tailwind.css';
import App from '../../src/App.jsx';
import { AppContext, AppProvider } from '../../src/context/AppContext';

const params = new URLSearchParams(location.search);
const LOGGED_IN = {
  isWalletConnected: true,
  isVerifyingCredentialsOnStartup: false,
  isPendingSignature: false,
  walletAddress: '0x1111111111111111111111111111111111111111',
  walletType: 'keystore',
};

function parseCtx() {
  try {
    return JSON.parse(params.get('ctx') || '{}');
  } catch {
    return {};
  }
}

function WithOverrides({ children }) {
  const value = useContext(AppContext);
  const extra = parseCtx();
  const overrides = params.get('landing') ? { isWalletConnected: false, ...extra } : { ...LOGGED_IN, ...extra };
  return <AppContext.Provider value={{ ...value, ...overrides }}>{children}</AppContext.Provider>;
}

function Driver() {
  useEffect(() => {
    const nav = params.get('nav');
    const t = setTimeout(() => {
      if (nav) {
        const want = nav.trim().toUpperCase();
        const btn = [...document.querySelectorAll('#app-sidebar button')]
          .find((b) => b.textContent.trim().toUpperCase() === want);
        btn?.click();
      }
      if (params.get('drawer') === 'open') document.querySelector('.nav-toggle')?.click();
      const steps = (params.get('click') || '').split(';').map((x) => x.trim()).filter(Boolean);
      const find = (step) => {
        if (!step.startsWith('text:')) return document.querySelector(step);
        const want = step.slice(5).trim();
        return [...document.querySelectorAll('button, a, [role="tab"], label, summary')]
          .find((el) => el.textContent.trim() === want)
          ?? [...document.querySelectorAll('button, a, [role="tab"], label, summary')]
            .find((el) => el.textContent.trim().includes(want));
      };
      const run = (i) => {
        if (i >= steps.length) { document.body.dataset.previewReady = '1'; return; }
        const el = find(steps[i]);
        if (el) el.click(); else console.warn('preview: nothing to click for', steps[i]);
        setTimeout(() => run(i + 1), 400);
      };
      setTimeout(() => run(0), steps.length ? 300 : 0);
    }, 300);
    return () => clearTimeout(t);
  }, []);
  return null;
}

createRoot(document.getElementById('root')).render(
  <AppProvider>
    <WithOverrides>
      <App />
      <Driver />
    </WithOverrides>
  </AppProvider>,
);
