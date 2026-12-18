import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';

const here=path=>fileURLToPath(new URL(path,import.meta.url));
const client=here('./native-institutional-client.mjs');
const forbidden=id=>/^@base44\//.test(id)||/\/node_modules\/@base44\//.test(id)||
 /\/src\/(?:api\/base44Client|lib\/(?:app-params|AuthContext)|pages\/(?:Contato|Quiz)|services\/clientes\/public-lead\.service|pages\/os\/)/.test(id);
export default defineConfig({
 root:here('.'),publicDir:false,base:'/nextos-site/',css:{postcss:here('../../../')},
 plugins:[react(),{
  name:'institutional-read-only',enforce:'pre',
  resolveId(id){if(forbidden(id))throw Error('Dependência não institucional no build');},
  generateBundle(_options,bundle){
   const modules=Object.values(bundle).flatMap(file=>file.type==='chunk'?Object.keys(file.modules):[]);
   if(!modules.includes(client)||modules.some(forbidden))throw Error('Bundle institucional inválido');
   for(const fileName of ['next-logo-white.webp','next-logo-black.webp'])
    this.emitFile({type:'asset',fileName,source:readFileSync(here('../../../public/'+fileName))});
  },
 }],
 resolve:{alias:[{find:/^@\/api\/base44Client(?:\.js)?$/,replacement:client},{find:'@',replacement:here('../../../src/')}]},
 build:{outDir:'dist',emptyOutDir:true},
});
