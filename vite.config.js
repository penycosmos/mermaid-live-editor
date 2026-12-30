import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import devtoolsJson from 'vite-plugin-devtools-json';

/**
 * HMR creates state inconsistencies, so we always reload the page.
 * @type {import('vite').PluginOption} PluginOption
 */
const alwaysFullReload = {
  name: 'always-full-reload',
  handleHotUpdate({ server }) {
    server.ws.send({ type: 'full-reload' });
    return [];
  }
};

export default defineConfig({
  plugins: [tailwindcss(), sveltekit(), alwaysFullReload, devtoolsJson()],
  envPrefix: 'MERMAID_',
  server: {
    port: 3000,
    host: true,
    allowedHosts: ['.trycloudflare.com']
  },
  preview: { port: 3000, host: true },
  // 在 Vite 的资源管线里处理本地 Worker URL，避免预打包把 ?url 当作文件名。
  optimizeDeps: {
    exclude: ['elkjs/lib/elk.bundled.js'],
    include: ['elkjs/lib/elk-api.js', 'elkjs/lib/elk.bundled']
  },
  // Vitest otherwise resolves Svelte's server build, where $effect is a no-op.
  resolve: {
    ...(process.env.VITEST && { conditions: ['browser'] }),
    // Mermaid 12 默认使用在主线程模拟 Worker 的 ELK 入口。
    alias: {
      'elkjs/lib/elk.bundled.js': fileURLToPath(new URL('./src/lib/util/elk.ts', import.meta.url))
    }
  },
  test: {
    environment: 'jsdom',
    // in-source testing
    includeSource: ['src/**/*.{js,ts,svelte}'],
    // Ignore E2E tests
    exclude: [
      'tests/**/*',
      '**/node_modules/**',
      '**/dist/**',
      '**/.{idea,git,cache,output,temp}/**',
      '**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*'
    ],
    setupFiles: ['./src/tests/setup.ts'],
    coverage: {
      exclude: ['src/mocks', '.svelte-kit', 'src/**/*.test.ts'],
      reporter: ['text', 'json', 'html', 'lcov']
    }
  }
});
