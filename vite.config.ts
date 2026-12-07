import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const DEFAULT_PUBLIC_APP_URL = 'https://tripledger.trip-portal.workers.dev';

export default defineConfig(() => {
  const configuredAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        manifest: false,
        includeAssets: [
          'icon.svg',
          'og-share.jpg',
          'apple-touch-icon.png',
          'robots.txt',
          'sitemap.xml',
        ],
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,jpg,webp,svg,woff,woff2}'],
          navigateFallbackDenylist: [
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
            /^\/google[a-z0-9]+\.html$/i,
          ],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
      {
        name: 'resolve-social-app-url',
        transformIndexHtml(html: string): string {
          if (!configuredAppUrl) {
            return html;
          }
          return html.split(DEFAULT_PUBLIC_APP_URL).join(configuredAppUrl);
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
