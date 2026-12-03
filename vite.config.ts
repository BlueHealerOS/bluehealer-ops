import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Content Security Policy for the whole app (Engineering context, section 8). Added to built pages only: the dev server
 * injects inline scripts for hot reload, which this policy would block. The Microsoft hosts are the sign-in and Graph
 * endpoints the app already uses; there are no third-party script or font origins.
 * The company SharePoint host is allowed for connections only: Graph answers a file read with a redirect to it, and a browser
 * checks the redirect target against this policy. A production-build test showed every file read blocked without it.
 * It is one exact host, not a wildcard, and it is not allowed as a script, frame or image source.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com https://bluehealer.sharepoint.com",
  "frame-src https://login.microsoftonline.com",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

const csp = (): Plugin => ({
  name: 'bh-csp',
  apply: 'build',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`) },
});

/** The commit this build was made from. Shown with a request and used to start a new build with an empty browser cache. */
const appVersion = (() => { try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'; } catch { return 'dev'; } })();

export default defineConfig({
  base: '/bluehealer-ops/',
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [react(), tailwindcss(), csp()],
  build: { sourcemap: false },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
