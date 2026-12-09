import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {buildStyles} from '../tools/build-styles.mjs';
globalThis.Hooks={once(){}};
const {loadActiveSystemStyles}=await import('../scripts/lichsoma-system-loader.js');
const ROOT='https://foundry.test/modules/lichsoma-speaker-selector/';
function page(extra=[]){
 const links=[];
 const head={insertBefore(link,before){const old=links.indexOf(link);if(old!==-1)links.splice(old,1);const i=links.indexOf(before);links.splice(i===-1?links.length:i,0,link);link.parentNode=this;},appendChild(link){this.insertBefore(link,null);}};
 const make=href=>({href:href.startsWith('http')?href:'https://foundry.test/'+href,dataset:{},get nextSibling(){return links[links.indexOf(this)+1]??null;},remove(){links.splice(links.indexOf(this),1);}});
 for(const file of ['styles/lichsoma-chat-styles.css','styles/lichsoma-chat-sender-edit.css','styles/lichsoma-chat-editor.css',...extra])head.appendChild(make(ROOT+file));
 globalThis.document={head,styleSheets:[],createElement:()=>{const link=make('');Object.defineProperty(link,'href',{get(){return this._href;},set(href){this._href=new URL(href,'https://foundry.test/').href;}});return link;},querySelectorAll:()=>links};
 return links;
}
test('all live/export CSS outputs are reproducible and have no runtime include requests',async()=>{
 const result=await buildStyles({check:true});assert.equal(result.length,4);
 for(const {file} of result){const css=await fs.readFile(new URL('../'+file,import.meta.url),'utf8');assert.doesNotMatch(css,/@include|@import/);}
});
test('a fresh OP page loads its adapter stylesheet without any DX3rd stylesheet',()=>{
 const links=page();loadActiveSystemStyles('lichsoma-ordem');loadActiveSystemStyles('lichsoma-ordem');
 assert.equal(links.filter(l=>l.href.includes('/systems/lichsoma-ordem/')).length,1);
 assert.equal(links.some(l=>l.href.includes('/dx3rd/')),false);
 assert.ok(links.findIndex(l=>l.href.endsWith('systems/lichsoma-ordem/chat.css'))<links.findIndex(l=>l.href.endsWith('lichsoma-chat-sender-edit.css')));
});
test('DX3rd loads its optional card patches once after common/theme UI layers',()=>{
 const links=page();loadActiveSystemStyles('dx3rd-fvtt');loadActiveSystemStyles('dx3rd-fvtt');
 assert.equal(links.filter(l=>l.href.includes('/dx3rd/')).length,2);
 assert.ok(links.findIndex(l=>l.href.endsWith('light-cards.css'))>links.findIndex(l=>l.href.endsWith('lichsoma-chat-editor.css')));
 assert.ok(links.findIndex(l=>l.href.endsWith('dx3rd/chat.css'))<links.findIndex(l=>l.href.endsWith('lichsoma-chat-sender-edit.css')));
});
test('cached legacy manifests do not leave the DX3rd patch mounted in other systems',()=>{
 const links=page(['styles/systems/dx3rd/light-cards.css']);loadActiveSystemStyles('pf2e');
 assert.equal(links.some(l=>l.href.endsWith('light-cards.css')),false);
 assert.equal(links.filter(l=>l.href.endsWith('pf2e/chat.css')).length,1);
});
test('an existing manifest link is reused without duplicating the DX3rd patch',()=>{
 const links=page(['styles/systems/dx3rd/light-cards.css']);loadActiveSystemStyles('dx3rd-fvtt');
 assert.equal(links.filter(l=>l.href.endsWith('light-cards.css')).length,1);
});
test('unrecognized systems do not load another system stylesheet',()=>{
 const links=page();loadActiveSystemStyles('unknown');assert.equal(links.length,3);
});
function manifestSheet(files){
 const sheet={cssRules:files.map(file=>({href:'modules/lichsoma-speaker-selector/'+file,layerName:'modules'})),insertRule(text,index){const href=JSON.parse(text.match(/@import ("[^"]+")/)[1]);this.cssRules.splice(index,0,{href,layerName:'modules'});this.lastInserted={text,index};},deleteRule(index){this.cssRules.splice(index,1);}};
 document.styleSheets=[sheet];return sheet;
}
test('FVTT 14 layered imports retain their layer and module-relative order',()=>{
 page();const sheet=manifestSheet(['styles/lichsoma-chat-styles.css','styles/lichsoma-chat-editor.css']);
 loadActiveSystemStyles('dx3rd-fvtt');loadActiveSystemStyles('dx3rd-fvtt');
 assert.match(sheet.lastInserted.text,/light-cards\.css" layer\(modules\);$/);assert.equal(sheet.lastInserted.index,2);
 assert.equal(sheet.cssRules.filter(r=>r.href.endsWith('light-cards.css')).length,1);
});
test('legacy layered imports are removed without removing other module rules',()=>{
 page();const sheet=manifestSheet(['styles/lichsoma-chat-styles.css','styles/systems/dx3rd/light-cards.css','styles/lichsoma-chat-editor.css']);
 loadActiveSystemStyles('lichsoma-ordem');assert.deepEqual(sheet.cssRules.map(r=>r.href.split('/').at(-1)),['lichsoma-chat-styles.css','lichsoma-chat-editor.css']);
});
test('the manifest no longer advertises a foreign-system stylesheet',async()=>{
 const manifest=JSON.parse(await fs.readFile(new URL('../module.json',import.meta.url),'utf8'));
 assert.equal(manifest.styles.some(path=>path.includes('/systems/')),false);
});
test('module CSS names transition properties explicitly, including saved D&D cards',async()=>{
 const root=new URL('../styles/',import.meta.url);
 async function scan(dir){for(const entry of await fs.readdir(dir,{withFileTypes:true})){const file=new URL(entry.name+(entry.isDirectory()?'/':''),dir);if(entry.isDirectory())await scan(file);else if(entry.name.endsWith('.css')){
  const css=(await fs.readFile(file,'utf8')).replace(/\/\*[\s\S]*?\*\//g,'');
  for(const match of css.matchAll(/\btransition:\s*([^;]+);/g))assert.doesNotMatch(match[1],/(?:^|,)\s*(?:all\b|[\d.]+m?s\b)/,file.pathname);
 }}}
 await scan(root);
});
