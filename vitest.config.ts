/**
 * Test projects (001 T006, pulled forward by Worked All 004 T008):
 *   pure    — adif, ham, dxcc, testing (Node)
 *   ops     — organiser tooling (Node)
 *   workers — auth and http in workerd with D1 (`test/schema.sql` applied per test)
 *   web     — React plumbing in jsdom
 * Windows: run from an upper-case drive path (L:\...); a lower-case one breaks the workers pool.
 */
import { fileURLToPath } from 'node:url';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'pure',
          include: ['src/{adif,ham,dxcc,testing,random,branding,email,qr,image,flags,qrz}/**/*.test.ts', 'test/**/*.test.ts'],
          environment: 'node',
        },
      },
      // ops tests start local Wrangler databases: 5 s isn't enough on a busy machine (Worked All 013).
      { test: { name: 'ops', include: ['src/ops/**/*.test.ts'], environment: 'node', testTimeout: 60_000, hookTimeout: 60_000 } },
      {
        plugins: [cloudflareTest({ wrangler: { configPath: './test/wrangler.test.jsonc' } })],
        test: { name: 'workers', include: ['src/{auth,http,imports}/**/*.test.ts'], setupFiles: [here('./test/workers-setup.ts')] },
      },
      {
        plugins: [react()],
        // Node's own (experimental) web storage would shadow jsdom's window.localStorage.
        test: { name: 'web', include: ['src/web/**/*.test.{ts,tsx}'], environment: 'jsdom', execArgv: ['--no-experimental-webstorage'] },
      },
      // Worked All 020: speed in workerd, opt-in with `npm run bench` (`npm test` names the projects above).
      {
        plugins: [cloudflareTest({ wrangler: { configPath: './test/wrangler.test.jsonc' } })],
        test: { name: 'bench', include: ['bench/**/*.bench-test.ts'], testTimeout: 120_000 },
      },
    ],
  },
});
