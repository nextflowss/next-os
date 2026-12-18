import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {nativeStaffPackagedFiles,nativePublicLegalFiles} from '../native-staff-ui.mjs';
const here=p=>fileURLToPath(new URL(p,import.meta.url));
const root=here('.');
const repo=here('../../../');
export default defineConfig({
 root,publicDir:false,base:'/nextos-ui/',css:{postcss:repo},
 plugins:[react(),{name:'reject-legacy-sdk',enforce:'pre',
  resolveId(id){if(/^@base44\//.test(id))throw new Error('SDK legado fora da compilação nativa: '+id);},
  generateBundle(_options,bundle){
   const modules=Object.values(bundle).flatMap(item=>item.type==='chunk'?Object.keys(item.modules):[]);
   if(modules.some(id=>/\/node_modules\/@base44\//.test(id)||id===here('../../../src/api/base44Client.js')||id===here('../../../src/lib/app-params.js')))
    throw new Error('Módulo legado incluído na compilação nativa.');
   if(!modules.includes(here('./native-client.mjs')))throw new Error('Adaptador nativo ausente.');
   // Include only reviewed static files; do not copy the legacy root worker or the public tree.
   for(const {file,source} of [...nativeStaffPackagedFiles,...nativePublicLegalFiles])this.emitFile({type:'asset',fileName:file,source:readFileSync(join(repo,source))});
  }
 }],
 resolve:{alias:[
  {find:/^@\/api\/base44Client(?:\.js)?$/,replacement:here('./native-client.mjs')},
  {find:/^@\/lib\/app-params(?:\.js)?$/,replacement:here('./native-app-params.mjs')},
  {find:'@',replacement:here('../../../src/')}
 ]},
 build:{outDir:'dist',emptyOutDir:true}
});
