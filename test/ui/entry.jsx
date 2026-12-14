// Entry of the UI tests' SSR build (npm run test:ui → test/ui/.out/entry.js). Nobody edits this
// file after wave 0: every component under src/components/ is in `components`, keyed by its path
// relative to src/components/ (e.g. 'KeysView.jsx', 'common/TxConfirmModal.jsx').
import App from '../../src/App.jsx';
import { AppContext, AppProvider } from '../../src/context/AppContext.jsx';
import { renderWithApp, textOf, installBrowserGlobals } from './renderWithApp.jsx';

const modules = import.meta.glob('../../src/components/**/*.jsx', { eager: true });

export const components = Object.fromEntries(
  Object.entries(modules).map(([path, mod]) => [path.replace('../../src/components/', ''), mod])
);

export { withCompat } from '../../src/context/compat.js';
export { App, AppContext, AppProvider, renderWithApp, textOf, installBrowserGlobals };
