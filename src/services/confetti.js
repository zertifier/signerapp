// The one confetti cannon of the app. It runs on the main thread: canvas-confetti's default
// instance starts a Worker from a blob: URL, which the app's Content-Security-Policy blocks
// (worker-src falls back to script-src 'self'). Decoration only: it never throws.
import confetti from 'canvas-confetti';

let cannon = null;
const PALETTE = ['#2563eb', '#93c5fd', '#cbd5e1', '#94a3b8'];

export function celebrate(options = {}) {
  try {
    cannon = cannon || confetti.create(null, { useWorker: false, resize: true, disableForReducedMotion: true });
    // A restrained palette (the accent blue and slate neutrals), not the default rainbow.
    cannon({ particleCount: 60, spread: 70, origin: { y: 0.6 }, zIndex: 100000, colors: PALETTE, ...options });
  } catch {
    // decoration only
  }
}
