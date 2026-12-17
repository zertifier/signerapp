import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import endpoints from './endpoints.json' with { type: 'json' }
import { signerappApiPlugin } from './dev/signerapp-api.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

// npm run dev: /changelog and /specs open changelog.html and specs.html, as deploy/nginx.conf
// does in production.
function docPaths() {
  return {
    name: 'signerapp-doc-paths',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const m = /^\/(changelog|specs)\/?(?:\?.*)?$/.exec(req.url ?? '')
        if (m) req.url = `/${m[1]}.html`
        next()
      })
    },
  }
}

// Served at the root of its own site, https://signerapp.zertifier.com/ (Dockerfile,
// docker-compose.yml), next to its PHP backend at /signerapp/api/*.
// In `npm run dev` the same backend runs as Vite middleware (dev/signerapp-api.mjs, a router over
// dev/api/*.mjs for the endpoints added in the restore).
export default defineConfig({
  base: '/',
  plugins: [react(), signerappApiPlugin({ endpoints }), docPaths()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    rolldownOptions: {
      // Three pages: the app (index.html, served at /) and the public documentation pages,
      // changelog.html (CHANGELOG.md) and specs.html (SPECS.md), served at /changelog and /specs by
      // deploy/nginx.conf. scripts/check-dist.mjs knows the specs entry's chunk name (specs-*).
      input: {
        main: path.resolve(HERE, 'index.html'),
        changelog: path.resolve(HERE, 'changelog.html'),
        specs: path.resolve(HERE, 'specs.html'),
      },
      output: {
        // Everything from node_modules goes into vendor-* chunks, so scripts/check-dist.mjs can hold
        // the app's own chunks to stricter rules (FORBIDDEN_IN_APP_CODE) than library code: ethers'
        // provider code contains "personal_sign" even when it is never called.
        codeSplitting: {
          groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/ }],
        },
      },
    },
  },
})
