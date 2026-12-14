import { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { withCompat } from './compat';
import { useConfigSlice } from './slices/config';
import { useSessionSlice } from './slices/session';
import { useVaultSlice } from './slices/vault';
import { useGaiaxSlice } from './slices/gaiax';
import { useGaiaxExtrasSlice } from './slices/gaiaxExtras';
import { usePersistenceSlice } from './slices/persistence';
import { useChainSlice } from './slices/chain';
import { useServiceOfferingSlice } from './slices/serviceOffering';
import { useChainAutoLoad } from './slices/chainAutoLoad';

// The app's state is built from slices (src/context/slices/*.js), one owner each, called here in a
// fixed order (§3.2 of docs/RESTORE-SPEC.md). compat.js turns them into the context value: HEAD's
// names plus Josep's names from b4. No slice may put a private key or CryptoKey in the value (I8):
// signing goes through vault.getSigner() (a Signer).
// eslint-disable-next-line react-refresh/only-export-components -- the test renderer provides its own value
export const AppContext = createContext(null);

// eslint-disable-next-line react-refresh/only-export-components -- the hook every component uses
export const useApp = () => {
  const context = useContext(AppContext);
  return context || {};
};

// Shell state: theme and the runtime error panel. The landing page is the only way in (D1, J15).
function useUiState() {
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);
  const [errorDetails, setErrorDetails] = useState(null);
  return useMemo(() => ({
    theme,
    toggleTheme: () => setTheme(prev => (prev === 'dark' ? 'light' : 'dark')),
    errorDetails, setErrorDetails
  }), [theme, errorDetails]);
}

export const AppProvider = ({ children }) => {
  const ui = useUiState();
  const config = useConfigSlice();
  const session = useSessionSlice({ config });
  const vault = useVaultSlice({ session });
  const gaiax = useGaiaxSlice({ session, vault });
  // Josep's login auto-load of his CredentialsStorage key and certificate (owner's decision, D7).
  useChainAutoLoad({ session, vault, gaiax });
  const extras = useGaiaxExtrasSlice({ gaiax, session });
  const persist = usePersistenceSlice({ session, gaiax, extras });
  const chain = useChainSlice({ config, session });
  const so = useServiceOfferingSlice({ gaiax, chain, persist, session });
  const value = useMemo(
    () => withCompat({ ui, config, session, vault, gaiax, extras, persist, chain, so }),
    [ui, config, session, vault, gaiax, extras, persist, chain, so]
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
