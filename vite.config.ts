import * as path from "path";
import { defineConfig, type PluginOption } from 'vite';
import reactBabel from '@vitejs/plugin-react';
import reactSwc from '@vitejs/plugin-react-swc';
import tsconfigPaths from 'vite-tsconfig-paths';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import tailwindcss from "@tailwindcss/vite";
import { visualizer } from 'rollup-plugin-visualizer';
import devConfig from './env.dev';
import mainConfig from './env.main';
import devTestConfig from './env.dev-test';
import testConfig from './env.test';
import { VitePWA } from 'vite-plugin-pwa';
import labConfig from './env.lab';
import { LAB_HOST, LAB_PORT, labPlugin } from './lab/plugin';

export default defineConfig(({ mode, command, isPreview }) => {
  const isLab = mode === 'lab';
  if (isLab && (command !== 'serve' || isPreview)) throw new Error('Lab is development-only; no lab build or preview');
  const isDevelopment = mode === 'dev' || mode === 'dev-test' || isLab;
  // Default: compiler on in non-dev builds only. Can be overridden via REACT_COMPILER=true/false.
  const reactCompilerEnabled = process.env.REACT_COMPILER
    ? process.env.REACT_COMPILER === 'true'
    : !isDevelopment;
  // Keep SWC in normal dev, but allow opting into Babel+compiler in dev via REACT_COMPILER=true.
  const useSwc = isDevelopment && !reactCompilerEnabled;
  const reactPlugin = useSwc
    ? reactSwc()
    : reactBabel({
      babel: {
        plugins: reactCompilerEnabled
          ? [['babel-plugin-react-compiler', { target: '19' }]]
          : [],
      },
    });
  const minify = !isDevelopment;
  const tsconfigPath = isDevelopment ? './tsconfig.dev.json' : './tsconfig.prod.json';
  let envConfig;
  switch (mode) {
    case 'lab':
      envConfig = labConfig;
      break;
    case 'dev':
      envConfig = devConfig;
      break;
    case 'dev-test':
      envConfig = devTestConfig;
      break;
    case 'test':
      envConfig = testConfig;
      break;
    case 'main':
    case 'production':
    case 'development':
      envConfig = mainConfig;
      break;
    default:
      throw new Error(`Unknown Vite mode: ${mode}`);
  }

  const processedEnvConfig = Object.fromEntries(
    Object.entries(envConfig).map(([key, value]) => {
      return [key, JSON.stringify(value)];
    })
  );
  // Workers do not have `window`, but `globalThis` is valid in both page and worker contexts.
  processedEnvConfig['global'] = 'globalThis';

  // Define base plugins
  const plugins: PluginOption[] = [
    tailwindcss(),
    reactPlugin,
    tsconfigPaths({ projects: [tsconfigPath] }),
    viteStaticCopy({
      targets: [
        {
          src: 'CNAME',
          dest: '.'
        }
      ]
    }),
    VitePWA({
      disable: isLab,
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
      manifest: {
        name: envConfig['process.env.APPLICATION'] + ' Web Interface',
        short_name: envConfig['process.env.APPLICATION'],
        description: 'Discord bot web interface', // Replace with actual description
        background_color: '#1d293d',
        theme_color: '#1d293d',
        display: 'minimal-ui',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/reset\.html$/],
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,woff2,webmanifest}'],
      }
    })
  ];

  if (isLab) plugins.push(labPlugin());

  // Conditionally add visualizer for 'main' mode
  if (mode === 'main') {
    plugins.push(
      visualizer({
        filename: 'dist/stats.html', // Output path relative to 'dist'
        open: true, // Auto-open the report after build
        gzipSize: true, // Show gzipped sizes
      })
    );
  }

  return {
    define: processedEnvConfig,
    plugins: plugins, // Use the conditionally populated plugins array
    base: envConfig['process.env.BASE_PATH'],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      modulePreload: {
        polyfill: true,
        resolveDependencies: (filename, deps, { hostId, hostType }) => {
          return deps;
        },
      },
      reportCompressedSize: true,
      cssMinify: 'lightningcss',
      cssCodeSplit: true,
      sourcemap: isDevelopment,
      emptyOutDir: true,
      outDir: 'dist', // Ensure outDir is explicitly 'dist' if visualizer uses it
      terserOptions: {
        compress: {
          drop_console: minify,
          drop_debugger: minify,
          passes: 2,
        },
        format: {
          comments: false,
        }
      },
      minify: minify ? 'esbuild' : false, // Use 'terser' for minification when enabled
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            const normalizedId = id.replace(/\\/g, '/');

            // Keep generated command metadata isolated so it does not inflate broad shared chunks.
            if (normalizedId.includes('/src/lib/commands.ts')) {
              return 'command-meta';
            }

            // Group command parsing helpers separately from general UI chunks.
            if (normalizedId.includes('/src/utils/Command.ts')) {
              return 'command-utils';
            }
          },
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-router-dom'],
    },
    chunkSizeWarningLimit: 600,
    esbuild: {
      target: 'es2020',
      drop: mode === 'main' ? ['console', 'debugger'] : [],
      legalComments: 'none',
    },
    server: isLab ? {
        host: LAB_HOST,
        port: LAB_PORT,
        strictPort: true,
        hmr: true,
    } : {
        host: '0.0.0.0',
        port: 5173,
        hmr: true,
    },
  }
});