import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {createServer, defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const DEFAULT_PUBLIC_APP_URL = 'https://tripledger.trip-portal.workers.dev';

function resolveBundledAssetUrls(html: string, distDir: string): string {
  const assetsDir = path.resolve(distDir, 'assets');
  if (!fs.existsSync(assetsDir)) {
    return html;
  }
  const builtFiles = fs.readdirSync(assetsDir);
  return html.replace(/\/src\/assets\/images\/([a-zA-Z0-9._-]+)\.([a-zA-Z0-9]+)/g, (match, base, ext) => {
    const hashed = builtFiles.find(
      (file) => file.startsWith(`${base}-`) && file.endsWith(`.${ext}`),
    );
    return hashed ? `/assets/${hashed}` : match;
  });
}

export default defineConfig(() => {
  const configuredAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: null,
        manifest: false,
        includeAssets: [
          'manifest.webmanifest',
          'icon.svg',
          'og-share.jpg',
          'apple-touch-icon.png',
          'robots.txt',
          'sitemap.xml',
          'privacy.html',
          'terms.html',
          'sw-share-target.js',
        ],
        workbox: {
          importScripts: ['/sw-share-target.js'],
          globPatterns: ['**/*.{js,css,ico,png,jpg,webp,svg,woff,woff2}'],
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({request, url}) =>
                request.mode === 'navigate' &&
                !/^\/(robots\.txt|sitemap\.xml|privacy\.html|terms\.html|google[a-z0-9]+\.html)$/i.test(
                  url.pathname,
                ),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'tripledger-html-shell',
                networkTimeoutSeconds: 3,
                cacheableResponse: {statuses: [200]},
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
              },
            },
          ],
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
      {
        name: 'prerender-welcome-html',
        apply: 'build',
        enforce: 'post',
        async closeBundle(error?: Error): Promise<void> {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const indexHtmlPath = path.resolve(distDir, 'index.html');
          if (!fs.existsSync(indexHtmlPath)) {
            return;
          }

          const ssrServer = await createServer({
            configFile: false,
            plugins: [react()],
            resolve: {
              alias: {
                '@': path.resolve(__dirname, '.'),
              },
            },
            server: {
              middlewareMode: true,
              hmr: false,
            },
            appType: 'custom',
            logLevel: 'silent',
          });

          try {
            const [React, ReactDOMServer, onboardingMod] = await Promise.all([
              import('react'),
              import('react-dom/server'),
              ssrServer.ssrLoadModule('/src/components/OnboardingSetup.tsx'),
            ]);

            const OnboardingSetup = onboardingMod.OnboardingSetup;
            if (typeof OnboardingSetup !== 'function') {
              throw new Error('Failed to load OnboardingSetup for prerendering.');
            }

            const rendered = ReactDOMServer.renderToStaticMarkup(
              React.createElement(OnboardingSetup, {
                savedTrips: [],
                cloudTrips: [],
                pendingInvites: [],
                loadingCloud: false,
                theme: 'light',
                googleSession: { user: null, ready: true, isSignedIn: false },
                onGoogleSignIn: async () => {},
                onGoogleSignOut: async () => {},
                onPublishSavedTripToCloud: async () => {},
                onAcceptInvite: async () => {},
                onDeclineInvite: async () => {},
                onEnterLobby: async () => null,
                onRefreshCloud: async () => {},
                onToggleTheme: () => {},
                onOpenTrip: () => {},
                onDeleteSavedTrip: async () => {},
                onCreateTrip: async () => {},
                onImportTrip: () => {},
                onOpenHelp: () => {},
              }),
            );

            const renderedWithBuiltAssets = resolveBundledAssetUrls(
              rendered,
              distDir,
            );
            const html = fs.readFileSync(indexHtmlPath, 'utf8');
            if (!html.includes('<div id="root"></div>')) {
              throw new Error(
                'Expected <div id="root"></div> mount point in dist/index.html',
              );
            }

            fs.writeFileSync(
              indexHtmlPath,
              html.replace(
                '<div id="root"></div>',
                `<div id="root">${renderedWithBuiltAssets}</div>`,
              ),
              'utf8',
            );
          } finally {
            await ssrServer.close();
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
