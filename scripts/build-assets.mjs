import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
await mkdir('public',{recursive:true});
const page=await readFile('src/page.html','utf8');
await writeFile('lib/page.generated.js','export default '+JSON.stringify(page)+';\n');
await copyFile('src/styles.css','public/styles.css');
await build({entryPoints:['src/client.js'],outfile:'public/client.js',bundle:true,minify:true,format:'iife',target:'es2020'});
