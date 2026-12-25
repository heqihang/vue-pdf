import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {Window} from 'happy-dom'
import {PDFRegionEditor} from '../src/modules/pdf/pdf-region-editor.js'
import {PDFRegionHit} from '../src/modules/pdf/pdf-region-hit.js'
import {PDFRegionGroup} from '../src/modules/pdf/pdf-region-group.js'
import {PDFBatchPreview} from '../src/modules/pdf/pdf-batch-preview.js'
const until=async fn=>{for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,2))}throw Error('Navigation timeout')}
for(const variant of ['html','vue']){
 let htmlSource
 if(variant==='html'){try{htmlSource=await readFile(new URL('../../html/pdf-region-editor.js',import.meta.url),'utf8')}catch{continue}}
 const fixture=(count=1933,reds=1)=>{
  const window=new Window(),document=window.document,scope={window,document,setTimeout,clearTimeout,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),MutationObserver:window.MutationObserver}
  globalThis.getComputedStyle=window.getComputedStyle.bind(window)
  Object.assign(window,{PDFRegionHit,PDFRegionGroup,PDFBatchPreview})
  let factory=PDFRegionEditor
  if(htmlSource){vm.runInNewContext(htmlSource,{...scope,getComputedStyle:globalThis.getComputedStyle});factory=window.PDFRegionEditor}
  document.body.innerHTML='<div id="c" class="show-span-boundaries" tabindex="0"><div id="v"></div></div>'
  const viewer=document.getElementById('v'),pages=[],ensured=[],boundaryScopes=[],scrolled=[]
  for(let n=1;n<=count;n++){
   const page=document.createElement('div');page.className='page';page.dataset.pageNumber=n;pages.push(page);viewer.append(page)
   if(n>3)continue
   page.innerHTML='<div class="textLayer"></div>'
   for(let i=1;i<=reds;i++){
    const span=document.createElement('span');span.dataset.id=`p${n}-${i}`;span.dataset.textOverflow='1';span.textContent='Overflow';span.style.cssText='width:50px;height:20px'
    span.getBoundingClientRect=()=>({left:20,right:70,top:n*100+i*25,bottom:n*100+i*25+20,width:50,height:20})
    span.scrollIntoView=()=>scrolled.push(span.dataset.id);page.firstChild.append(span)
   }
  }
  const app={scope,pdfDoc:{numPages:count},viewerDiv:viewer,viewerContainer:document.getElementById('c'),jsonFileInput:document.createElement('input'),mergeApi:{unmergeLocked:true},overflowApi:{getLayout:()=>null,scan(){}},regionResize:{selectionChanged(){},reset(){}},setStatus(){},pdfViewer:{currentPageNumber:1,getPageView:i=>({div:pages[i]})},boundaries:{refresh:page=>boundaryScopes.push(page)},smartMerge:{running:false,ensurePageTextLayer:async(n,options)=>{ensured.push({n,options});return pages[n-1].firstChild}}}
  window.PDFTool={boundaries:app.boundaries};app.regionEditor=factory.create(app)
  const key=(key,repeat=false)=>app.viewerContainer.dispatchEvent(new window.KeyboardEvent('keydown',{key,repeat,bubbles:true,cancelable:true}))
  app.regionEditor.select(pages[0].querySelector('span'))
  return {window,document,app,pages,ensured,boundaryScopes,scrolled,key}
 }
 test(`${variant}: ] crosses pages 1→2→3 in a 1933-page viewer without global scans`,async()=>{
  const f=fixture();try{
   f.key(']');await until(()=>f.app.regionEditor.selectedIds[0]==='p2-1');f.key(']');await until(()=>f.app.regionEditor.selectedIds[0]==='p3-1')
   assert.deepEqual(f.boundaryScopes.map(page=>Number(page.dataset.pageNumber)),[1,2,2,3]);assert(f.ensured.every(call=>call.options?.preserveRendering));assert.deepEqual(f.scrolled,['p2-1','p3-1'])
   f.key('[');await until(()=>f.app.regionEditor.selectedIds[0]==='p2-1')
  }finally{await f.window.happyDOM.close()}
 })
 test(`${variant}: selection waits for pending translated preview and rebuilt nodes`,async()=>{
  const f=fixture();try{
   let release;f.pages[1].dataset.pdfPreviewPending='1';f.pages[1].querySelector('span').style.visibility='hidden'
   f.app.refreshImportedPageBackgrounds=n=>new Promise(resolve=>{release=()=>{const old=f.pages[n-1].querySelector('span'),fresh=old.cloneNode(true);fresh.style.visibility='visible';fresh.getBoundingClientRect=old.getBoundingClientRect;fresh.scrollIntoView=old.scrollIntoView;old.replaceWith(fresh);delete f.pages[n-1].dataset.pdfPreviewPending;resolve()}})
   f.key(']');await until(()=>release);assert.equal(f.app.regionEditor.selectedIds[0],'p1-1');release();await until(()=>f.app.regionEditor.selectedIds[0]==='p2-1');assert.equal(f.app.regionEditor.selected,f.pages[1].querySelector('span'))
  }finally{await f.window.happyDOM.close()}
 })
 test(`${variant}: held-key backlog is bounded; taps preserved; Escape cancels stale work`,async()=>{
  const f=fixture(3,8);try{
   let release;f.app.regionResize.whenKeyboardSettled=()=>new Promise(resolve=>{release=resolve})
   f.key(']');for(let i=0;i<100;i++)f.key(']',true)
   await until(()=>release);f.app.regionResize.whenKeyboardSettled=async()=>{};release();await until(()=>f.scrolled.length===2);assert.equal(f.app.regionEditor.selectedIds[0],'p1-3')
   f.key(']');f.key(']');f.key(']');await until(()=>f.app.regionEditor.selectedIds[0]==='p1-6')
   release=null;f.app.regionResize.whenKeyboardSettled=()=>new Promise(resolve=>{release=resolve});f.key(']');await until(()=>release);f.key('Escape');release();await new Promise(r=>setTimeout(r,10));assert.equal(f.app.regionEditor.selectedIds.length,0)
  }finally{await f.window.happyDOM.close()}
 })
}
