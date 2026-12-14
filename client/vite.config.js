import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Must match the first CLIENT_URL in server/.env (used for links in emails).
    // strictPort fails loudly instead of silently moving to another port.
    port: 5174,
    strictPort: true,
  },
});
