import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';

const here=(p)=>fileURLToPath(new URL(p,import.meta.url));
const isLegacy=(id)=>/^@base44\//.test(id)||/\/node_modules\/@base44\//.test(id)||
 /\/src\/(?:api\/base44Client|lib\/app-params|services\/billing\/nextos-legacy-public-sales)\.[^/]+$/.test(id);
export default defineConfig({
 root:here('.'),publicDir:false,base:'/nextos-sales/',css:{postcss:here('../../../')},
 plugins:[react(),{
  name:'native-sales-no-base44',enforce:'pre',
  resolveId(id){if(/^@base44\//.test(id)||/^@\/api\/base44Client(?:\.js)?$/.test(id))throw Error('SDK legado ausente na venda nativa');},
  generateBundle(_options,bundle){
   const modules=Object.values(bundle).flatMap(item=>item.type==='chunk'?Object.keys(item.modules):[]);
   if(modules.some(isLegacy)||!modules.includes(here('./native-sales-client.mjs')))throw Error('Bundle comercial nativo inválido');
   for(const name of ['privacidade.html','termos.html']){
    this.emitFile({type:'asset',fileName:name,source:readFileSync(here('../../../public/next-os/'+name))});
   }
  }
 }],
 resolve:{alias:{'@':here('../../../src/')}},
 build:{outDir:'dist',emptyOutDir:true},
});
