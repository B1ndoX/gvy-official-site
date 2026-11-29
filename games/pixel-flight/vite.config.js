import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  base: '/games/pixel-flight/',
  plugins:[tailwindcss()],
  server:{host:'127.0.0.1',port:8031,strictPort:true},
  preview:{host:'127.0.0.1',port:8031,strictPort:true},
  build:{assetsInlineLimit:0,target:'es2022'},
});
