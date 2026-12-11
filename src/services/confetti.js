// The one confetti cannon of the app. It runs on the main thread: canvas-confetti's default
// instance starts a Worker from a blob: URL, which the app's Content-Security-Policy blocks
// (worker-src falls back to script-src 'self'). Decoration only: it never throws.
import confetti from 'canvas-confetti';

let cannon = null;

export function celebrate(options = {}) {
  try {
    cannon = cannon || confetti.create(null, { useWorker: false, resize: true, disableForReducedMotion: true });
    cannon({ particleCount: 110, spread: 80, origin: { y: 0.6 }, zIndex: 100000, ...options });
  } catch {
    // decoration only
  }
}
