import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';

const mermaidStubPath = fileURLToPath(new URL('./lib/empty-mermaid-stub.ts', import.meta.url));

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    resolve: {
      alias: {
        mermaid: mermaidStubPath,
      },
    },
  }),
  zip: { name: 'virallens' },
  manifest: {
    name: 'ViralLens', version: '0.1.0',
    description: 'AI 社媒研究与跨平台内容创作助手',
    homepage_url: 'https://github.com/homxuwang/ViralLens',
    permissions: ['sidePanel', 'activeTab', 'storage', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    action: { default_title: '打开 ViralLens' },
  },
});
