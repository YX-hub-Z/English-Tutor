import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      external: [
        'ffmpeg-static',
        '@huggingface/transformers',
        'onnxruntime-node',
      ],
    },
  },
});
