import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Window} from 'happy-dom'
import {PDFBatchPreview} from '../src/modules/pdf/pdf-batch-preview.js'
function fixture(){
 const window=new Window(),document=window.document
 document.body.innerHTML='<div id="v"><div class="page" data-page-number="1"><div class="textLayer"><span data-id="p1-1">Text</span></div></div></div>'
 const page=document.querySelector('.page'),layer=document.querySelector('.textLayer');page.scrollIntoView=()=>{};document.querySelector('span').scrollIntoView=()=>{}
 document.querySelector('span').getBoundingClientRect=()=>({left:50,right:120,top:60,bottom:80,width:70,height:20})
 const app={scope:{window,document},viewerDiv:document.getElementById('v'),pdfDoc:{},pdfViewer:{},smartMerge:{ensurePageTextLayer:async()=>layer},yieldPdfUi:async()=>{}}
 const api=PDFBatchPreview.create(app),dialog=document.querySelector('.pdf-batch-review')
 const reports=[{pageNum:1,ids:['p1-1'],texts:['<img src=x onerror=alert(1)>'],issues:[]},{pageNum:2,ids:[],texts:[],skipped:1,issues:['跳过整组未替换文字的区域。']}]
 return {window,document,app,api,dialog,reports}
}
test('预览展示数量、页码、原因并安全显示文本；定位高亮；取消不提交',async()=>{
 const f=fixture();try{
  const result=f.api.confirm({reports:f.reports,count:1,groups:1})
  assert.match(f.dialog.querySelector('[data-summary]').textContent,/1 个目标区域.*1 页/)
  assert.match(f.dialog.textContent,/整组未替换/);assert.equal(f.dialog.querySelector('img'),null)
  f.dialog.querySelector('[data-jump-page]').click();for(let i=0;i<100&&!f.dialog.querySelector('.batch-review-highlight');i++)await new Promise(r=>setTimeout(r,5))
  assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,1)
  f.dialog.querySelector('[data-cancel]').click();assert.equal(await result,false)
  assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,0)
 }finally{await f.window.happyDOM.close()}
})
test('无目标时点击全部应用只显示提示；Esc关闭；有目标时只在确认后返回提交许可',async()=>{
 const f=fixture();try{
  let result=f.api.confirm({reports:f.reports.slice(1),count:0})
  assert.equal(f.dialog.querySelector('[data-confirm]').disabled,true)
  assert.equal(f.dialog.querySelector('[data-message]').textContent,'没有剩余目标区域可应用。')
  assert.equal(f.dialog.open,true)
  f.dialog.dispatchEvent(new f.window.Event('cancel',{cancelable:true}));assert.equal(await result,false)
  result=f.api.confirm({reports:f.reports,count:1});f.dialog.querySelector('[data-confirm]').click();assert.equal(await result,true)
 }finally{await f.window.happyDOM.close()}
})


test('定位第一个真实目标而不是页面中心；只有视野内目标计入高亮，滚动预览列表不清除高亮',async()=>{
 const f=fixture();try{
  const element=f.document.querySelector('[data-id]'),page=element.closest('.page');let top=1500,scrolled=0,pageScrolled=0
  element.getBoundingClientRect=()=>({left:50,right:120,top,bottom:top+20,width:70,height:20})
  element.scrollIntoView=options=>{assert.equal(options.block,'center');top=100;scrolled++}
  page.scrollIntoView=()=>pageScrolled++
  const result=f.api.confirm({reports:f.reports,count:1})
  f.dialog.querySelector('[data-next]').click()
  for(let i=0;i<100&&!f.dialog.querySelector('.batch-review-highlight');i++)await new Promise(r=>setTimeout(r,5))
  assert.equal(scrolled,1);assert.equal(pageScrolled,0)
  const marker=f.dialog.querySelector('.batch-review-highlight')
  top=110;f.window.dispatchEvent(new f.window.Event('scroll'));await new Promise(r=>setTimeout(r,30))
  assert.equal(f.dialog.querySelector('.batch-review-highlight'),marker,'scrolling reuses the existing highlight node')
  assert.equal(marker.style.top,'108px')
  assert.equal(f.dialog.querySelector('[data-message]').textContent,'')
  f.dialog.querySelector('.batch-review-list').dispatchEvent(new f.window.Event('scroll',{bubbles:true}))
  assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,1)
  top=1500;f.window.dispatchEvent(new f.window.Event('scroll'));await new Promise(r=>setTimeout(r,30))
  assert.equal(f.dialog.querySelectorAll('.batch-review-highlight').length,0)
  assert.match(f.dialog.querySelector('[data-message]').textContent,/0 \/ 1/)
  f.api.cancel();await result
 }finally{await f.window.happyDOM.close()}
})
