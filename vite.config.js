import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import endpoints from './endpoints.json' with { type: 'json' }
import { signerappApiPlugin } from './dev/signerapp-api.mjs'

// Served at the root of its own site, https://signerapp.zertifier.com/ (signerapp/Dockerfile,
// docker-compose.signerapp.yml), next to its PHP backend at /signerapp/api/*.
// In `npm run dev` the same backend runs as Vite middleware (dev/signerapp-api.mjs, a router over
// dev/api/*.mjs for the endpoints added in the restore).
export default defineConfig({
  base: '/',
  plugins: [react(), signerappApiPlugin({ endpoints })],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    rolldownOptions: {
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
