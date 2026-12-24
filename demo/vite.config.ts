import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type {Plugin} from 'vite';
// Cloud Office conversion runs on the server, so keep Office engines out of the browser bundle.
const readerBuildGuard:Plugin={name:'platform-reader-boundary',apply:'build',generateBundle(_options,bundle){
  for(const row of Object.values(bundle)){
    if(row.type==='chunk'&&Object.keys(row.modules).some(id=>id.includes('/node_modules/@aiden0z/pptx-renderer/')||id.includes('/node_modules/docx-preview/')))this.error('Local Office renderer must not be shipped');
    if(/office-engine.*\.js$/.test(row.fileName))this.error('Local Office engine must not be shipped');
  }
}};
export default defineConfig({
  base: './',
  plugins: [readerBuildGuard, react()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'chrome74',
    cssTarget: 'chrome74',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const packageName = id.split('/node_modules/').pop()?.split('/')[0];
          if (!id.includes('/node_modules/') || id.includes('?inline') || id.includes('/katex/dist/fonts/')) return;
          if (['react', 'react-dom', 'scheduler'].includes(packageName ?? '')) return 'react-vendor';
          if (packageName === 'three') return 'three-vendor';
          if (['motion', 'framer-motion', 'motion-dom', 'motion-utils'].includes(packageName ?? '')) {
            return 'motion-vendor';
          }
          if (packageName === 'lucide-react') return 'lucide-vendor';
          if (packageName === 'react-markdown' || packageName === 'katex' ||
              packageName?.startsWith('remark-') || packageName?.startsWith('rehype-')) {
            return 'markdown-vendor';
          }
        },
      },
    },
  },
  test: {environment: 'jsdom'},
});
