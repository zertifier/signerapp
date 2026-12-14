// Server-side rendering of app components for the UI tests (no browser): react-dom/server, the
// real AppProvider (every slice as it is in src/context/slices/) and, inside it, a test
// AppContext.Provider that overrides any context field a test sets.
//
//   const html = renderWithApp(<KeysView />, { isWalletConnected: true, hasGaiaKey: true });
//
// Effects do not run in SSR: what is checked is the first render for the given context.
import { useContext } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppContext, AppProvider } from '../../src/context/AppContext.jsx';

/** A Web Storage stand-in: Node's own localStorage needs --localstorage-file. */
function memoryStorage() {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: (k) => { data.delete(String(k)); },
    clear: () => data.clear()
  };
}

export function installBrowserGlobals() {
  for (const name of ['localStorage', 'sessionStorage']) {
    let usable;
    try {
      usable = typeof globalThis[name]?.getItem === 'function';
    } catch {
      usable = false;
    }
    if (!usable) Object.defineProperty(globalThis, name, { value: memoryStorage(), configurable: true, writable: true });
  }
}

function WithOverrides({ overrides, children }) {
  const value = useContext(AppContext);
  return <AppContext.Provider value={{ ...value, ...overrides }}>{children}</AppContext.Provider>;
}

/** HTML of `element` rendered inside the app's providers, with `overrides` on the context value. */
export function renderWithApp(element, overrides = {}) {
  installBrowserGlobals();
  return renderToStaticMarkup(
    <AppProvider>
      <WithOverrides overrides={overrides}>{element}</WithOverrides>
    </AppProvider>
  );
}

/** The text of rendered HTML: tags removed, entities decoded, whitespace collapsed. */
export function textOf(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
