// Node module hooks for test/f1-slice.test.mjs: lets node import src/context/slices/gaiax.js as
// Vite does (extensionless relative imports, JSON imports) and replaces 'react' with the tiny
// hook runner in ./fake-react.mjs, so the slice runs without a DOM or a renderer.
const FAKE_REACT = new URL('./fake-react.mjs', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === 'react') return { url: FAKE_REACT, shortCircuit: true };
  const relative = specifier.startsWith('./') || specifier.startsWith('../');
  if (relative && !/\.[cm]?js$|\.json$/.test(specifier)) {
    try {
      return await next(`${specifier}.js`, context);
    } catch {
      return next(specifier, context);
    }
  }
  if (specifier.endsWith('.json')) {
    return next(specifier, { ...context, importAttributes: { ...context.importAttributes, type: 'json' } });
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { ...context.importAttributes, type: 'json' } });
  return next(url, context);
}
