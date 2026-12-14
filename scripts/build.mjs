import {readFile,mkdir,writeFile,cp,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});
const assets={};
for (const file of ['page.html','styles.css','client.js']) assets[file]=await readFile('src/'+file,'utf8');
await writeFile('dist/server/index.js','const ASSETS = '+JSON.stringify(assets)+';\n'+await readFile('src/worker.js','utf8'));
try { await mkdir('dist/.openai',{recursive:true}); await cp('.openai/hosting.json','dist/.openai/hosting.json'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
await cp('drizzle','dist/drizzle',{recursive:true});
