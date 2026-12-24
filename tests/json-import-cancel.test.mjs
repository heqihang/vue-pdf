import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Window} from 'happy-dom'
import {PDFJson} from '../src/modules/pdf/pdf-json.js'
import {PDFFontSettings} from '../src/modules/pdf/pdf-font-settings.js'
async function fixture(){
 const browser=new Window(),document=browser.document
 document.body.innerHTML='<div class="toolbar"><button id="import"></button></div><div id="v" class="merge-mode"></div>'
 browser.confirm=()=>true
 const scope={window:browser,document},fonts=PDFFontSettings.create(scope)
 fonts.restore({enabled:true,chinese:'sans-serif',other:'nsimsun'})
 let history=21,begins=0,preparations=0,status='';const record={pageNum:1,dataId:'p1-m1',mergedText:'Existing merged text'}
 const app={scope,viewerDiv:document.createElement('div'),pdfDoc:{numPages:1},getPageTextContent:async()=>({items:[{str:'Original'},{str:'Other original'}]}),mergeRecords:[record],mergeMode:true,unmergeMode:false,
  mergeApi:{unmergeLocked:false,mergeSelecting:true,mergeSelectRect:null},exportJsonBtn:document.createElement('button'),importJsonBtn:document.getElementById('import'),jsonFileInput:document.createElement('input'),viewerContainer:document.getElementById('v'),
  smartMerge:{running:false},regionResize:{},regionEditor:{whenGeometrySettled:async()=>{}},fontSettings:fonts,validateFileSize:()=>null,updateUnmergeBtn(){},setStatus:value=>status=value,
  toggleMergeMode(){app.mergeMode=!app.mergeMode},toggleUnmergeMode(){app.unmergeMode=!app.unmergeMode},forEachPageDiv(){},
  prepareImportedFonts:async()=>preparations++,invalidateImportedBackground(){},yieldPdfUi:async()=>{},prepareImportedReplacementLayouts:async()=>{},refreshImportedPageBackgrounds:async()=>{},beginImportedPreviewUpdate(){},
  sessionApi:{whenHistoryIdle:async()=>{},begin:()=>{begins++;return()=>{}},resetHistory:()=>history=0,waitForPage:async()=>{}}}
 const api=PDFJson.create(app);api.importedTexts.set('p1-1','Existing translation')
 globalThis.FileReader=class{readAsText(file){this.result=file.data;queueMicrotask(()=>this.onload?.())}}
 const until=async condition=>{for(let i=0;i<200;i++){if(condition())return;await new Promise(r=>setTimeout(r,5))}throw Error('Import did not settle')}
 const importFile=async(data=JSON.stringify({idScheme:'pdfjs-visible-index-v1',segments:[{id:'p1-1',text:'New translation'},{id:'p1-m1',text:'New merged translation'}]}),expectFont=true)=>{
  Object.defineProperty(app.jsonFileInput,'files',{configurable:true,value:[{data,size:data.length}]})
  app.jsonFileInput.dispatchEvent(new browser.Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,0));await until(()=>expectFont?document.querySelector('[aria-labelledby="pdfFontTitle"]').open:!app.jsonFileInput.dataset.importing)
 }
 const settled=()=>until(()=>!app.jsonFileInput.dataset.importing)
 return {browser,document,app,api,record,fonts,importFile,settled,get history(){return history},get begins(){return begins},get preparations(){return preparations},get status(){return status}}
}
for(const cancel of ['button','Escape','close'])test(`字体确认${cancel}取消：不提前替换，不改字体、合并状态或历史`,async()=>{
 const f=await fixture();try{
  const texts=f.api.importedTexts,before=[...texts],fonts=f.fonts.snapshot()
  await f.importFile();assert.deepEqual([...f.api.importedTexts],before);assert.equal(f.preparations,0);assert.equal(f.begins,0)
  const dialog=f.document.querySelector('[aria-labelledby="pdfFontTitle"]')
  if(cancel==='button')dialog.querySelector('[data-cancel]').click()
  else if(cancel==='Escape')dialog.dispatchEvent(new f.browser.Event('cancel',{cancelable:true}))
  else dialog.close()
  await f.settled()
  assert.equal(f.api.importedTexts,texts);assert.deepEqual([...f.api.importedTexts],before)
  assert.deepEqual(f.fonts.snapshot(),fonts);assert.equal(f.record.mergedText,'Existing merged text')
  assert.equal(f.history,21);assert.equal(f.begins,0);assert.equal(f.preparations,0)
  assert.equal(f.app.mergeMode,true);assert.equal(f.app.mergeApi.mergeSelecting,true);assert.equal(f.app.mergeApi.unmergeLocked,false)
  assert.match(f.status,/已取消 JSON 导入/)
  assert.equal(f.document.querySelector('[data-json-loading]').hidden,true)
 }finally{delete globalThis.FileReader;await f.browser.happyDOM.close()}
})
test('取消后可重新导入同一JSON，确认时才提交全部文本并重置调整历史',async()=>{
 const f=await fixture();try{
  await f.importFile();f.document.querySelector('[aria-labelledby="pdfFontTitle"] [data-cancel]').click();await f.settled()
  await f.importFile();const dialog=f.document.querySelector('[aria-labelledby="pdfFontTitle"]')
  dialog.querySelector('form').dispatchEvent(new f.browser.Event('submit',{cancelable:true}));await f.settled()
  assert.equal(f.api.importedTexts.get('p1-1'),'New translation');assert.equal(f.record.mergedText,'New merged translation')
  assert.equal(f.app.mergeApi.unmergeLocked,true);assert.equal(f.history,0);assert.equal(f.begins,1);assert.equal(f.preparations,1)
  assert.match(f.status,/已导入 JSON/)
 }finally{delete globalThis.FileReader;await f.browser.happyDOM.close()}
})

test('无关、空白、越界及重复 ID 的 JSON 不清空既有正文或大纲',async()=>{
 const f=await fixture();try{
  const before=f.api.importedTexts
  for(const segments of [[],[{id:'other',text:'bad'}],[{id:'p1-999',text:'bad'}],[{id:'p1-m999',text:'bad'}],[{id:'p1-1',text:'valid but must not apply'},{id:'p1-m999',text:'bad'}],[{id:'p1-1',text:'A'},{id:'p1-1',text:'B'}]]){
   await f.importFile(JSON.stringify({idScheme:'pdfjs-visible-index-v1',segments}),false)
   assert.equal(f.api.importedTexts,before);assert.equal(before.get('p1-1'),'Existing translation')
   assert.equal(f.begins,0);assert.equal(f.history,21);assert.match(f.status,/导入失败/)
  }
 }finally{delete globalThis.FileReader;await f.browser.happyDOM.close()}
})
test('局部重新导入仅替换指定 ID，其他正文译文保留',async()=>{
 const f=await fixture();try{
  f.api.importedTexts.set('p1-2','Translation to keep')
  await f.importFile(JSON.stringify({idScheme:'pdfjs-visible-index-v1',segments:[{id:'p1-1',text:'Updated translation'}]}))
  f.document.querySelector('[aria-labelledby="pdfFontTitle"] form').dispatchEvent(new f.browser.Event('submit',{cancelable:true}));await f.settled()
  assert.equal(f.api.importedTexts.get('p1-1'),'Updated translation');assert.equal(f.api.importedTexts.get('p1-2'),'Translation to keep')
 }finally{delete globalThis.FileReader;await f.browser.happyDOM.close()}
})

test('已导入后仍可导出 JSON；正文在前、大纲在后，并跨正文和大纲生成精确 rep',async()=>{
 const f=await fixture();try{
  f.app.mergeApi.unmergeLocked=true;f.app.mergeRecords=[];f.app.currentFileName='test.pdf'
  f.app.pdfDoc.getPage=async()=>({getAnnotations:async()=>[]})
  f.app.pdfDoc.getData=async()=>new Uint8Array([1,2,3])
  f.app.outline={snapshotTranslations:()=>[['outline-1','Existing translation']],segments:async()=>[{id:'outline-1',text:'Existing translation',element:'bookmark'}]}
  let output;f.app.downloadBlob=text=>{output=JSON.parse(text)}
  f.app.exportJsonBtn.click()
  for(let i=0;i<200&&!output;i++)await new Promise(r=>setTimeout(r,5))
  assert.ok(output,f.status);assert.equal(output.segments.length,3)
  assert.deepEqual(output.segments.map(r=>r.element),['content','content','bookmark'])
  assert.equal(output.segments[0].rep,'');assert.equal(output.segments[2].rep,'p1-1')
  assert.ok(output.segments.every(r=>!('isOutline'in r)&&!('needtranslate'in r)))
 }finally{delete globalThis.FileReader;await f.browser.happyDOM.close()}
})
