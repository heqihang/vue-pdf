import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {Window} from 'happy-dom';
for(const variant of ['html','vue']){
 const dir=variant==='html'?'../../html/':'../src/modules/pdf/';let content,fonts,outline;
 try{[content,fonts,outline]=await Promise.all(['pdf-content.js','pdf-fonts.js','pdf-outline.js'].map(f=>readFile(new URL(dir+f,import.meta.url),'utf8')))}catch{continue}
 for(const failOld of [false,true])test(`${variant}: a stale ${failOld?'failed':'successful'} text read cannot erase or contaminate the next PDF cache`,async()=>{
  let release;const old={getPage:async()=>({getTextContent:()=>new Promise((resolve,reject)=>{release=failOld?()=>reject(Error('old read failed')):()=>resolve({items:[{str:'Old',fontName:'old',transform:[1,0,0,1,1,1]}],styles:{}})})})};
  const fresh={getPage:async()=>({getTextContent:async()=>({items:[{str:'New',fontName:'new',transform:[1,0,0,1,5,5]}],styles:{}})})};
  const app={pdfDoc:old,getPlainImportedEditBounds:({item})=>({x:item.transform[4],width:20})},texts=new Map(),covers=new Map();
  const a=content.indexOf('const getPageTextContent ='),b=content.indexOf('const findTextContentItemForSpan',a);const get=new Function('app','pageTextContentCache','pageSourceCoverCache',content.slice(a,b)+';return getPageTextContent')(app,texts,covers);
  const pending=get(1);await Promise.resolve();app.pdfDoc=fresh;texts.clear();covers.clear();const current=await get(1);assert.equal(current.items[0].str,'New');const task=texts.get(1),boxes=covers.get(1);release();assert.equal(await pending,null);assert.equal(texts.get(1),task);assert.equal(covers.get(1),boxes);assert.equal(covers.get(1).get(1).x,5);
 });
 test(`${variant}: font corpus after partial JSON import avoids scanning 1933 untouched pages`,async()=>{
  const reads=[],app={pdfDoc:{numPages:1933},importedTexts:new Map([['p1-1','Translated']]),mergeRecords:[],fontSettings:{enabled:true},regionEditor:{size:0,pages:()=>new Set()},getPageTextContent:async n=>{reads.push(n);return{items:[{str:'Edited source'}]}}};
  const a=fonts.indexOf('let replacementSubsetCorpus='),b=fonts.indexOf('const policyCssFaces',a);const prepare=new Function('app',fonts.slice(a,b)+';return prepareReplacementSubsetCorpus')(app);
  await prepare();assert.deepEqual(reads,[]);app.regionEditor={size:2,pages:()=>new Set([5,1933])};await prepare();assert.deepEqual(reads,[5,1933]);
 });
 test(`${variant}: bookmark IDs and empty titles are validated before commit; restoration updates rendered labels`,async()=>{
  const w=new Window(),document=w.document;document.body.innerHTML='<button id="toggle"></button><aside id="panel"><div class="pdf-outline-content"></div><div class="pdf-outline-error"></div></aside><div id="viewer"></div>';
  const code=outline.replace('export const createPdfOutline','const createPdfOutline'),factory=new Function(code+';return createPdfOutline')();const api=factory({document,toggle:document.getElementById('toggle'),panel:document.getElementById('panel'),viewer:document.getElementById('viewer')});
  try{
   api.setDocument({numPages:1,getOutline:async()=>[{title:'Original',items:[]}]},{},1);await api.segments();
   assert.deepEqual([...await api.prepareTranslations([{id:'outline-1',text:'Translation'}])],[['outline-1','Translation']]);
   await assert.rejects(api.prepareTranslations([{id:'outline-999',text:'Wrong'}]),/大纲 ID/);await assert.rejects(api.prepareTranslations([{id:'outline-1',text:''}]),/不能为空/);
   api.applyTranslations(new Map([['outline-1','Translation']]));assert.equal((await api.segments())[0].text,'Translation');api.restoreTranslations([]);assert.equal((await api.segments())[0].text,'Original');assert.equal(document.querySelector('.pdf-outline-label').textContent,'Original');
  }finally{await w.happyDOM.close()}
 });
}
