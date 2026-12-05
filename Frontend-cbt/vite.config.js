import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

// Plugin otomatis membuat version.json setiap kali npm run build
const versionJsonPlugin = () => ({
  name: 'generate-version-json',
  writeBundle(options) {
    const outDir = options.dir || 'dist';
    const versionData = {
      version: String(Date.now()),
      builtAt: new Date().toISOString()
    };
    fs.writeFileSync(
      path.resolve(outDir, 'version.json'),
      JSON.stringify(versionData, null, 2)
    );
  }
});

export default defineConfig({
  plugins: [react(), versionJsonPlugin()],
  // ...pertahankan konfigurasi server/resolve Anda yang sudah ada di bawah ini
});