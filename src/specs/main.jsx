// The public /specs page (specs.html): no wallet, no login, no backend calls. It shows SPECS.md
// from the repository root, bundled at build time.
import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../fonts.js';
import '../index.css';
import SpecsPage from './SpecsPage.jsx';
import specs from '../../SPECS.md?raw';

// The app's theme (AppContext keeps it in localStorage), light by default.
let theme = 'light';
try { theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'; } catch { /* storage blocked */ }
document.documentElement.setAttribute('data-theme', theme);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SpecsPage markdown={specs} />
  </StrictMode>,
);
