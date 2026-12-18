import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
// This test build owns no production routes and loads no Base44 plugins.
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),base:'/',build:{emptyOutDir:true}});
