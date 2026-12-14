// A minimal hook runner standing in for 'react' in test/f1-slice.test.mjs (see slice-loader.mjs).
// renderHook(fn) calls fn with useState/useMemo/useCallback/useEffect slots kept between calls;
// a setState re-runs fn, as a re-render would. Effects run after each render when their deps change.
let current = null;

function slot(init) {
  const h = current;
  const i = h.index++;
  if (!(i in h.slots)) h.slots[i] = init();
  return [h.slots, i];
}

const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

export function useState(initial) {
  const h = current;
  const [slots, i] = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
  const cell = slots[i];
  cell.set ??= (next) => {
    cell.value = typeof next === 'function' ? next(cell.value) : next;
    h.render();
  };
  return [cell.value, cell.set];
}

export function useMemo(factory, deps) {
  const [slots, i] = slot(() => ({ deps: null, value: undefined }));
  const cell = slots[i];
  if (depsChanged(cell.deps, deps)) {
    cell.value = factory();
    cell.deps = deps;
  }
  return cell.value;
}

export const useCallback = (fn, deps) => useMemo(() => fn, deps);

export function useEffect(effect, deps) {
  const h = current;
  const [slots, i] = slot(() => ({ deps: null }));
  const cell = slots[i];
  if (depsChanged(cell.deps, deps)) {
    cell.deps = deps;
    h.effects.push(effect);
  }
}

export const useRef = (value) => useMemo(() => ({ current: value }), []);

export function renderHook(fn) {
  const h = { slots: [], index: 0, effects: [], result: undefined, rendering: false, pending: false };
  h.render = () => {
    if (h.rendering) {
      h.pending = true;
      return;
    }
    do {
      h.pending = false;
      h.rendering = true;
      const prev = current;
      current = h;
      h.index = 0;
      try {
        h.result = fn();
      } finally {
        current = prev;
        h.rendering = false;
      }
      const effects = h.effects.splice(0);
      for (const e of effects) e();
    } while (h.pending);
  };
  h.render();
  return { get current() { return h.result; }, rerender: () => h.render() };
}

export default { useState, useMemo, useCallback, useEffect, useRef };
