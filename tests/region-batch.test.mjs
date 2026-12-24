import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { PDFRegionEditor } from '../src/modules/pdf/pdf-region-editor.js'

async function fixture(failPreview = false, moved = true, pending = false,unchangedTarget=false,unchangedSource=false,approve=true) {
  const browser = new Window(), document = browser.document
  globalThis.getComputedStyle = browser.getComputedStyle.bind(browser)
  document.body.innerHTML = '<div id="container" class="show-span-boundaries"><div id="viewer"><div class="page" data-page-number="1"><span data-id="p1-1" data-span-boundary="1" style="font-size:20px">Full…</span></div></div></div>'
  const viewerDiv = document.getElementById('viewer'), source = viewerDiv.querySelector('span')
  source.getBoundingClientRect=()=>({left:20,top:40,right:220,bottom:100,width:200,height:60})
  source.closest('.page').getBoundingClientRect=()=>({left:0,top:0,right:1200,bottom:1600,width:1200,height:1600})
  const model = (id, x, top, width) => ({id, text:'Same complete content', x, top, width, height:30, fontSize:10, lineHeight:12, baselineOffset:8, singleLine:false, family:'original-font', color:'rgb(0,0,255)'})
  const layouts = [new Map([['p1-1',model('p1-1',10,20,100)]]), new Map([['p2-1',model('p2-1',200,300,90)],['p2-2',model('p2-2',350,400,80)]])]
  const rows = [[{id:'p1-1',page:1,text:'Same complete content'}],[{id:'p2-1',page:2,text:'Same \n complete content'},{id:'p2-2',page:2,text:'Same complete content extra'},{id:'p2-3',page:2,text:'Different complete content'}]]
  const view = {viewport:{scale:2},canvas:{width:100},textLayer:{renderingDone:true},div:source.closest('.page')}
  const history=[],invalidated=[],painted=[]
  let status='',failOnce=failPreview
  const app = {
    scope:{window:browser,document,setTimeout,clearTimeout,MutationObserver:browser.MutationObserver},
    viewerDiv,viewerContainer:document.getElementById('container'),jsonFileInput:document.createElement('input'),
    pdfDoc:{numPages:2,getPage:async()=>({view:[0,0,600,800],rotate:0})},getPageTextContent:async()=>({items:[{str:"Original",transform:[10,0,0,10,10,780],width:100,height:10}]}),mergeApi:{unmergeLocked:true},mergeRecords:[],smartMerge:{running:false},regionResize:{selectionChanged(){},reset(){}},
    importedTexts:new Map([['p1-1','Same complete content']]),overflowApi:{getLayout:()=>null,scan(){}},
    pdfViewer:{getPageView:index=>index===0?view:{viewport:{scale:2},...(failPreview?{canvas:{width:100},textLayer:{renderingDone:true}}:{})}},getPageScale:()=>2,
    getPlainReplacementLayouts:async p=>layouts[p-1],buildJsonSegmentsForPage:async p=>rows[p-1].map(row=>({...row,replaced:row.id==='p1-1'?!unchangedSource:row.id==='p2-1'?!unchangedTarget:false})),
    prepareImportedReplacementLayouts:async()=>{},yieldPdfUi:async()=>{},
    invalidateImportedBackground:p=>invalidated.push(p),applyImportedTexts:()=>{},
    refreshImportedPageBackgrounds:async p=>{painted.push(p);if(failOnce){failOnce=false;throw new Error('Preview failed')}},
    setStatus:text=>{status=text},sessionApi:{recordGeometry(){},begin:()=>{const before=structuredClone(app.regionEditor.snapshot());return commit=>{if(commit)history.push({before,after:structuredClone(app.regionEditor.snapshot())})}}},
  }
  app.regionEditor=PDFRegionEditor.create(app)
  const dialog=document.querySelector('.pdf-region-dialog'),until=async f=>{for(let n=0;n<200;n++){if(f())return;await new Promise(r=>setTimeout(r,5))}throw new Error('Operation did not settle')}
  assert.equal(dialog.querySelector('[data-batch]'),null)
  const value={fontSize:12,lineHeight:15,letterSpacing:0,wordSpacing:0,positionBaseline:9.6,frame:{x:14,top:26,width:120,height:40,offsetX:4,offsetY:6,singleLine:false}}
  if(moved)app.regionEditor.set('p1-1',value)
  let pendingPaint
  if(pending){
    const current=await app.regionEditor.resolve(source)
    pendingPaint=app.regionEditor.resize(current,value.frame)
  }
  const invoke=async()=>{
    const previewBefore=structuredClone(app.regionEditor.snapshot())
    source.dispatchEvent(new browser.MouseEvent('contextmenu',{bubbles:true,clientX:50,clientY:50}))
    const menu=document.querySelector('.pdf-region-context-menu');assert.equal(menu.hidden,false)
    assert.equal(menu.querySelectorAll('button:not([hidden])').length,1);assert.equal(menu.querySelector('button').textContent,'将所选区域应用到相同组合')
    menu.querySelector('button').click()
    await until(()=>{
      const review=document.querySelector('.pdf-batch-review');
      if(review.open){assert.deepEqual(app.regionEditor.snapshot(),previewBefore,'preview must not modify targets');review.querySelector(approve&&!review.querySelector('[data-confirm]').disabled?'[data-confirm]':'[data-cancel]').click();return false}
      return document.querySelector('[data-region-batch-loading]').hidden
    })
  }
  await invoke()
  await pendingPaint
  return {app,browser,history,invalidated,painted,status,dialog,layouts,source,invoke}
}

test('右键应用到所有相同内容同步完整逻辑同文的字号、行距、相对位移及宽高，整批一步且不堆叠', async()=>{
  const f=await fixture()
  try{
    const overrides=new Map(f.app.regionEditor.snapshot().overrides)
    assert.deepEqual([...overrides.keys()],['p1-1','p2-1'])
    for(const [id,value]of overrides){
      const base=f.layouts[id.startsWith('p1-')?0:1].get(id)
      assert.equal(value.fontSize,12);assert.equal(value.lineHeight,15)
      assert.equal(value.frame.x,base.x+4);assert.equal(value.frame.top,base.top+6)
      assert.equal(value.frame.width,120);assert.equal(value.frame.height,40)
      assert.equal(value.positionBaseline,9.6);assert.equal('fontFamily' in value,false)
    }
    assert.deepEqual(f.invalidated,[2]);assert.deepEqual(f.painted,[])
    assert.equal(f.history.length,1);assert.equal(f.history[0].before.overrides.length,1)
    assert.match(f.status,/1 个内容相同的已替换区域/);assert.equal(f.dialog.open,false)
    // 已撤销源框修改时，再应用到所有相同内容必须读取新状态，不能重复累加之前的位移。
    f.app.regionEditor.remove('p1-1')
    await f.invoke()
    const restored=f.app.regionEditor.get('p2-1')
    assert.equal(restored.frame.x,200);assert.equal(restored.frame.top,300)
    assert.equal(restored.frame.width,100);assert.equal(restored.frame.height,30)
    assert.equal(restored.fontSize,10);assert.equal(restored.lineHeight,12)
  }finally{await f.browser.happyDOM.close()}
})

test('右键应用会先完成1秒防抖内未渲染的拉伸',async()=>{
  const f=await fixture(false,false,true)
  try{
    const value=f.app.regionEditor.get('p2-1')
    assert.equal(value.frame.x,204);assert.equal(value.frame.top,306)
    assert.equal(value.frame.width,120);assert.equal(value.frame.height,40)
    assert.equal(f.history.length,1)
  }finally{await f.browser.happyDOM.close()}
})

test('批量预览失败时还原所有区域且不产生部分成功的历史步骤',async()=>{
  const f=await fixture(true,false)
  try{
    assert.deepEqual(f.app.regionEditor.snapshot(),{overrides:[],edited:[]})
    assert.equal(f.history.length,0);assert.equal(f.dialog.open,false)
    assert.equal(f.app.regionEditor.editing,false)
    assert.equal(f.app.regionEditor.canEdit,true)
  }finally{await f.browser.happyDOM.close()}
})


test('单区域应用跳过未替换的相同文字，字号或位置编辑也不会使其参与',async()=>{
 const f=await fixture(false,true,false,true)
 try{assert.deepEqual(f.app.regionEditor.snapshot().overrides.map(row=>row[0]),['p1-1'])}
 finally{await f.browser.happyDOM.close()}
})

test('未替换的源区域不启动批量应用，不产生历史记录',async()=>{
 const f=await fixture(false,true,false,false,true)
 try{assert.deepEqual(f.app.regionEditor.snapshot().overrides.map(row=>row[0]),['p1-1']);assert.equal(f.history.length,0);assert.match(f.status,/未实际替换文字/)}
 finally{await f.browser.happyDOM.close()}
})


test('取消批量预览不修改任何目标、不产生历史，显示匹配页面和数量',async()=>{
 const f=await fixture(false,true,false,false,false,false)
 try{assert.equal(f.history.length,0);assert.equal(f.app.regionEditor.snapshot().overrides.length,1);assert.match(f.status,/已取消批量应用/)}
 finally{await f.browser.happyDOM.close()}
})
