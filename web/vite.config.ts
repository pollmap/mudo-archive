import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function syncArchiveDataPlugin(): Plugin {
  const sourceDir = path.resolve(__dirname, '../data');
  const targetDir = path.resolve(__dirname, 'public/data');

  const syncJsonFiles = () => {
    if (!fs.existsSync(sourceDir)) {
      return;
    }

    const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
    const jsonFiles = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json'));
    if (jsonFiles.length === 0) {
      return;
    }

    fs.mkdirSync(targetDir, { recursive: true });
    for (const file of jsonFiles) {
      const srcPath = path.join(sourceDir, file.name);
      const destPath = path.join(targetDir, file.name);
      fs.copyFileSync(srcPath, destPath);
    }
  };

  return {
    name: 'mudo-sync-archive-data',
    buildStart() {
      syncJsonFiles();
    },
    configureServer() {
      syncJsonFiles();
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), syncArchiveDataPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
