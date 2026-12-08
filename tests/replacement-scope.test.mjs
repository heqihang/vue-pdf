import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Window} from 'happy-dom'
import {PDFJson} from '../src/modules/pdf/pdf-json.js'

async function fixture(links=false){
 const browser=new Window(),document=browser.document
 const native=['原文','DLT','A','B'].map((str,i)=>({str,transform:[12,0,0,12,10+i*40,700],width:30,height:12,fontName:'font'}))
 const record={pageNum:1,dataId:'p1-m1',sourceIndices:[3,4],mergedText:'Merged translation',_initialText:'A B'}
 const app={scope:{window:browser,document},exportJsonBtn:document.createElement('button'),importJsonBtn:document.createElement('button'),jsonFileInput:document.createElement('input'),mergeRecords:[record],
  pdfDoc:{getPage:async()=>({getAnnotations:async()=>links?[{id:'link',subtype:'Link',rect:[0,699,40,715]}]:[]})},getPageTextContent:async()=>({items:native,styles:{}}),getPageSourceAppearances:async()=>new Map(),
  getMergeSourceIndices:r=>r.sourceIndices,ensureMergeDataId:r=>r.dataId,joinMergedTextParts:parts=>parts.join(' '),getDominantSourceItem:items=>items[0]}
 const api=PDFJson.create(app)
 api.importedTexts.set('p1-1','English');api.importedTexts.set('p1-2','DLT');api.importedTexts.set('p1-m1','Merged translation')
 return {browser,record,api}
}

test('只将实际文字变化标记为替换，JSON包含原值及仅改样式均不算；合并区域保留原始基准',async()=>{
 const f=await fixture()
 try{
  const rows=await f.api.buildJsonSegmentsForPage(1,{replacementState:true})
  assert.deepEqual(rows.map(r=>[r.id,r.replaced]),[['p1-1',true],['p1-2',false],['p1-m1',true]])
  assert.deepEqual((await f.api.buildJsonSegmentsForPage(1,{onlyReplaced:true})).map(r=>r.id),['p1-1','p1-m1'])
  const exported=await f.api.buildJsonSegmentsForPage(1)
  assert.ok(exported.every(r=>!('replaced' in r)&&!('_originalText' in r)))
  f.api.importedTexts.set('p1-1','原文');f.api.importedTexts.set('p1-m1','A B')
  assert.equal((await f.api.buildJsonSegmentsForPage(1,{onlyReplaced:true})).length,0)
  f.api.importedTexts.set('p1-1','')
  assert.deepEqual((await f.api.buildJsonSegmentsForPage(1,{onlyReplaced:true})).map(r=>r.id),['p1-1'])
 }finally{await f.browser.happyDOM.close()}
})

test('旧恢复记录没有_initialText时从原PDF源片段恢复基准',async()=>{
 const f=await fixture()
 try{
  delete f.record._initialText
  const row=(await f.api.buildJsonSegmentsForPage(1,{replacementState:true})).find(r=>r.id==='p1-m1')
  assert.equal(row.replaced,true)
 }finally{await f.browser.happyDOM.close()}
})

test('链接别名替换归属到对应正文区域，保持去重与替换标记一致',async()=>{
 const f=await fixture(true)
 try{
  f.api.importedTexts.set('p1-1','原文');f.api.importedTexts.set('p1-a-link','Linked translation')
  const rows=await f.api.buildJsonSegmentsForPage(1,{replacementState:true})
  assert.equal(rows.filter(r=>r.text==='Linked translation').length,1)
  assert.equal(rows.find(r=>r.id==='p1-1').replaced,true)
  f.api.importedTexts.set('p1-a-link','原文')
  assert.equal((await f.api.buildJsonSegmentsForPage(1,{replacementState:true})).find(r=>r.id==='p1-1').replaced,false)
 }finally{await f.browser.happyDOM.close()}
})
