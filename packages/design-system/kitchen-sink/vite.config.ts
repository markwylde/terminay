import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
	root: fileURLToPath(new URL('.', import.meta.url)),
	base: './',
	plugins: [react()],
	server: { port: 5199, fs: { allow: ['..', '../../..'] } },
	build: {
		outDir: '../dist-kitchen-sink',
		emptyOutDir: true,
		reportCompressedSize: false,
	},
});
