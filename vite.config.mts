import { defineConfig } from 'vitest/config';
import { ONLINE } from './src/maker';

export default defineConfig(({ command }) => { const build = command === 'build'; return {
  base: './',
  // The game may only talk to its own leaderboard, wherever that is.
  plugins: [{ name: 'leaderboard', transformIndexHtml: (html) => html.replace(' ws:;', build ? ';' : ' ws:;').replace("connect-src 'self'", `connect-src 'self'${ONLINE ? ` ${ONLINE}` : ''}`) }],
  build: { target: 'esnext', chunkSizeWarningLimit: 3000 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
}; });
