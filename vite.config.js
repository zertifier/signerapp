import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import endpoints from './endpoints.json' with { type: 'json' }
import { signerappApiPlugin } from './dev/signerapp-api.mjs'

// Served at https://empower-x.io/signerapp/app/ next to its PHP backend at /signerapp/api/*.
// In `npm run dev` the same backend runs as Vite middleware (dev/signerapp-api.mjs).
export default defineConfig({
  base: '/signerapp/app/',
  plugins: [react(), signerappApiPlugin({ endpoints })],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
})
