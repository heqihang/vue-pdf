import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,access} from 'node:fs/promises'
import vm from 'node:vm'
import {Window} from 'happy-dom'
import {PDFRegionHit} from '../src/modules/pdf/pdf-region-hit.js'

const until=async fn=>{for(let n=0;n<200;n++){if(fn())return;await new Promise(r=>setTimeout(r,5))}throw new Error('Navigation did not settle')}
for(const variant of ['html','vue']){
 const file=new URL(variant==='html'?'../../html/pdf-batch-preview.js':'../src/modules/pdf/pdf-batch-preview.js',import.meta.url)
 try{await access(file)}catch{continue}
 const source=await readFile(file,'utf8')
 const fixture=()=>{
  const window=new Window(),document=window.document
  window.PDFRegionHit=PDFRegionHit
  vm.runInNewContext(source.replace(/^import .*;\n/gm,'').replace('export const PDFBatchPreview=','const PDFBatchPreview=')+(variant==='vue'?';window.PDFBatchPreview=PDFBatchPreview;':''),{window,PDFRegionHit})
  document.body.innerHTML='<style>.page[data-pdf-preview-pending] span{visibility:hidden!important}</style><div id="viewer"></div>'
  const viewer=document.querySelector('#viewer'),gates=new Map(),calls=[]
  const bind=span=>{span.getBoundingClientRect=()=>({left:20,right:120,top:60,bottom:80,width:100,height:20});span.scrollIntoView=()=>{}}
  for(let n=1;n<=3;n++){
   const page=document.createElement('div');page.className='page';page.dataset.pageNumber=n;page.dataset.pdfPreviewPending='1'
   page.innerHTML=`<div class="textLayer"><span data-id="p${n}-1">Translated text</span></div>`
   bind(page.querySelector('span'));page.scrollIntoView=()=>{};viewer.append(page)
  }
  const app={scope:{window,document},pdfDoc:{},viewerDiv:viewer,pdfViewer:{},importedTexts:new Map([['p1-1','Translated text']]),
   pageTextLayerRefreshTasks:new Map(),smartMerge:{ensurePageTextLayer:async n=>viewer.querySelector(`[data-page-number="${n}"] .textLayer`)},yieldPdfUi:async()=>{},
   refreshImportedPageBackgrounds:n=>{calls.push(n);return new Promise(resolve=>gates.set(n,()=>{const page=viewer.querySelector(`[data-page-number="${n}"]`),old=page.querySelector('span'),fresh=old.cloneNode(true);bind(fresh);old.replaceWith(fresh);delete page.dataset.pdfPreviewPending;resolve()}))}}
  const api=window.PDFBatchPreview.create(app),dialog=document.querySelector('dialog')
  const reports=[1,2,3].map(pageNum=>({pageNum,ids:[`p${pageNum}-1`]}))
  const result=api.confirm({reports,count:3})
  return {window,document,viewer,app,gates,calls,bind,api,dialog,result}
 }
 for(const action of ['list','next','prev'])test(`${variant}: first ${action} click waits for translated preview then highlights rebuilt target`,async()=>{
  const f=fixture();try{
   f.dialog.querySelector(action==='list'?'[data-jump-page]':`[data-${action}]`).click()
   await until(()=>f.gates.has(1))
   assert.match(f.dialog.querySelector('[data-message]').textContent,/正在定位/)
   assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,0)
   f.gates.get(1)()
   await until(()=>f.dialog.querySelector('.batch-review-highlight'))
   assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,1)
   assert.equal(f.dialog.querySelector('[data-located="true"] [data-jump-page]').textContent,'第 1 页 · 1 个目标区域')
   assert.equal(f.dialog.querySelector('[data-message]').textContent,'')
   // A subsequent async repaint must restore the highlight without a click.
   const page=f.viewer.querySelector('.page');page.dataset.pdfPreviewPending='2';page.querySelector('span').style.visibility='hidden'
   await until(()=>!f.dialog.querySelector('.batch-review-highlight'))
   delete page.dataset.pdfPreviewPending;page.querySelector('span').style.visibility='visible'
   await until(()=>f.dialog.querySelector('.batch-review-highlight'))
   f.api.cancel();assert.equal(await f.result,false)
  }finally{await f.window.happyDOM.close()}
 })
 test(`${variant}: source-ID refresh finishes before translated preview is requested`,async()=>{
  const f=fixture();try{
   let release
   f.app.pageTextLayerRefreshTasks.set(1,new Promise(resolve=>{release=resolve}))
   f.dialog.querySelector('[data-next]').click()
   await new Promise(r=>setTimeout(r,20));assert.equal(f.calls.length,0)
   release();await until(()=>f.gates.has(1));f.gates.get(1)()
   await until(()=>f.dialog.querySelector('.batch-review-highlight'))
   f.api.cancel();await f.result
  }finally{await f.window.happyDOM.close()}
 })
 test(`${variant}: rapid page changes and cancellation discard stale render completions`,async()=>{
  const f=fixture();try{
   const rows=f.dialog.querySelectorAll('[data-jump-page]')
   rows[0].click();await until(()=>f.gates.has(1))
   rows[1].click();await until(()=>f.gates.has(2))
   f.gates.get(2)();await until(()=>f.dialog.querySelector('.batch-review-highlight'))
   f.gates.get(1)();await new Promise(r=>setTimeout(r,40))
   assert.match(f.dialog.querySelector('[data-located="true"]').textContent,/第 2 页/)
   rows[2].click();await until(()=>f.gates.has(3));f.api.cancel();f.gates.get(3)()
   assert.equal(await f.result,false);await new Promise(r=>setTimeout(r,40))
   assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,0)
   assert.equal(f.dialog.querySelector('[data-located="true"]'),null)
  }finally{await f.window.happyDOM.close()}
 })
}
