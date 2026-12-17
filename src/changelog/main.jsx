// The public /changelog page (changelog.html): no wallet, no login, no backend calls. It shows
// CHANGELOG.md from the repository root, bundled at build time.
import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../fonts.js';
import '../index.css';
import ChangelogPage from './ChangelogPage.jsx';
import changelog from '../../CHANGELOG.md?raw';

// The app's theme (AppContext keeps it in localStorage), light by default.
let theme = 'light';
try { theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'; } catch { /* storage blocked */ }
document.documentElement.setAttribute('data-theme', theme);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ChangelogPage markdown={changelog} />
  </StrictMode>,
);
