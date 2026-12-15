import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';

const here=path=>fileURLToPath(new URL(path,import.meta.url));
const root=here('.'), repo=here('../../../');
const style=here('../../../src/index.css');
export default defineConfig({
 root,publicDir:false,base:'/',css:{postcss:repo},
 plugins:[react(),{
  name:'portal-only-local-assets',enforce:'pre',
  resolveId(id){if(/^@base44\//.test(id))throw Error('Legacy SDK outside the native portal');},
  transform(source,id){if(id===style)return source.replace(/^@import url\('https:\/\/fonts\.googleapis\.com\/[^']+'\);\s*/, '');},
  generateBundle(_options,bundle){
   for(const item of Object.values(bundle))if(item.type==='chunk'&&
    Object.keys(item.modules).some(id=>/\/node_modules\/@base44\/|\/src\/api\/base44Client\.js|\/src\/pages\/CycleClientView\.jsx/.test(id)))
     throw Error('Unexpected legacy portal dependency');
  }
 }],
 build:{emptyOutDir:true}
});
