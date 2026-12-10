import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { LOOPBACK_HOST, LOOPBACK_PORT } from '@xbm/shared';
import { hardenedLoopbackServerPlugin } from './src/server/hardened-loopback.ts';

const webPkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(webPkg.version),
  },
  plugins: [react(), tailwindcss(), hardenedLoopbackServerPlugin()],
  resolve: {
    alias: {
      '@xbm/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    host: LOOPBACK_HOST,
    port: LOOPBACK_PORT,
    strictPort: true,
    cors: false,
  },
  preview: {
    host: LOOPBACK_HOST,
    port: LOOPBACK_PORT,
    strictPort: true,
    cors: false,
  },
});
