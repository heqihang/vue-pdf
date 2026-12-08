import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Window} from 'happy-dom'
import {PDFRegionEditor} from '../src/modules/pdf/pdf-region-editor.js'

test('含替换文字的组合内未改字成员也跟随；整组未替换仍跳过，右键未改字成员也有效',async()=>{
 const browser=new Window(),document=browser.document
 globalThis.getComputedStyle=browser.getComputedStyle.bind(browser)
 document.body.innerHTML='<div id="c" class="show-span-boundaries"><div id="v"><div class="page" data-page-number="1"></div></div></div>'
 const names=['First','Fixed token','Third','Last'],items=p=>Array.from({length:p===1?4:8},(_,i)=>({str:names[i%4],transform:[12,0,0,12,10+(i%4)*40+(p===2?200:0),800-(20+(p===2?100:0)+Math.floor(i/4)*100)],width:25,height:12,fontName:'f'}))
 const rows=p=>items(p).map((item,i)=>({id:`p${p}-${i+1}`,page:p,text:i===0?(p===1?'Translated first':'Other replacement'):item.str,replaced:i===0}))
 const layouts=p=>new Map(items(p).map((item,i)=>[`p${p}-${i+1}`,{x:item.transform[4],top:800-item.transform[5],width:25,height:30,fontSize:12,lineHeight:14,baselineOffset:8,singleLine:false,text:item.str}]))
 const view=document.querySelector('.page'),history=[],status=[]
 for(let i=0;i<4;i++){const span=document.createElement('span');span.dataset.id=`p1-${i+1}`;span.dataset.spanBoundary='1';span.textContent=rows(1)[i].text;view.append(span)}
 const app={scope:{window:browser,document,setTimeout,clearTimeout,MutationObserver:browser.MutationObserver},viewerDiv:document.getElementById('v'),viewerContainer:document.getElementById('c'),jsonFileInput:document.createElement('input'),mergeApi:{unmergeLocked:true},mergeRecords:[],smartMerge:{running:false},regionResize:{selectionChanged(){},reset(){}},
  pdfDoc:{numPages:2,getPage:async()=>({view:[0,0,600,800],rotate:0})},getPageTextContent:async p=>({items:items(p)}),getPageScale:()=>1,
  buildJsonSegmentsForPage:async p=>rows(p),getPlainReplacementLayouts:async p=>layouts(p),pdfViewer:{getPageView:()=>({viewport:{scale:1}})},importedTexts:new Map(),overflowApi:{getLayout:()=>null,scan(){}},
  yieldPdfUi:async()=>{},prepareImportedReplacementLayouts:async()=>{},invalidateImportedBackground(){},setStatus:text=>status.push(text),sessionApi:{begin:()=>commit=>{if(commit)history.push(true)}}}
 app.regionEditor=PDFRegionEditor.create(app)
 try{
  const spans=[...view.children]
  spans.forEach((span,i)=>{
   const base=layouts(1).get(span.dataset.id),delta=(i+1)*10
   app.regionEditor.set(span.dataset.id,{fontSize:10+i,lineHeight:12+i,letterSpacing:0,wordSpacing:0,positionBaseline:8,frame:{...base,x:base.x+delta,offsetX:delta,offsetY:0}})
   span.dispatchEvent(new browser.MouseEvent('click',{bubbles:true,ctrlKey:i>0}))
  })
  assert.equal(app.regionEditor.selectedIds.length,4)
  spans[1].dispatchEvent(new browser.MouseEvent('contextmenu',{bubbles:true,clientX:1,clientY:1}))
  document.querySelector('[data-apply-group]').click()
  for(let i=0;i<200&&!document.querySelector('[data-region-batch-loading]').hidden;i++)await new Promise(r=>setTimeout(r,5))
  const after=new Map(app.regionEditor.snapshot().overrides)
  assert.equal(after.size,8);assert.equal(history.length,1)
  for(let i=0;i<4;i++){
   const value=after.get(`p2-${i+1}`),source=after.get(`p1-${i+1}`)
   assert.equal(value.frame.offsetX,source.frame.offsetX);assert.equal(value.fontSize,source.fontSize)
   assert.equal(value.frame.x,items(2)[i].transform[4]+source.frame.offsetX)
   assert.equal(after.has(`p2-${i+5}`),false)
  }
  assert.match(status.at(-1),/2 个含替换文字的组合，共 8 个所选成员/)
  assert.ok(!status.at(-1).includes('已跳过'))
 }finally{await browser.happyDOM.close()}
})
