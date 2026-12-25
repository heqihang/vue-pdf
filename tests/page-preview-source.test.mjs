import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as PDFLib from 'pdf-lib'
for(const variant of ['html','vue']){
 let source
 try{source=await readFile(new URL(variant==='html'?'../../html/pdf-content.js':'../src/modules/pdf/pdf-content.js',import.meta.url),'utf8')}catch{continue}
 const start=source.indexOf('const previewSourceDocuments='),end=source.indexOf('const getOriginalSourceBoxes',start)
 test(`${variant}: concurrent page previews parse once and copy independent pages; full export and document switch remain fresh`,async()=>{
  const original=await PDFLib.PDFDocument.create();for(let n=1;n<=6;n++)original.addPage([400+n,600+n]);const bytes=await original.save()
  let loads=0;const library={...PDFLib,PDFDocument:{load:async(...args)=>{loads++;return PDFLib.PDFDocument.load(...args)},create:()=>PDFLib.PDFDocument.create()}}
  const app={pdfDoc:{numPages:6},pdfBuffer:bytes}
  const load=new Function('app','PDFLib',source.slice(start,end)+';return loadEditablePdf')(app,library)
  const docs=await Promise.all([1,2,3].map(pageNum=>load({pageNum})))
  assert.equal(loads,1)
  for(let n=0;n<3;n++){assert.equal(docs[n].getPageCount(),1);assert.equal(docs[n].getPage(0).getWidth(),401+n)}
  docs[1].getPage(0).setWidth(50)
  assert.equal((await load({pageNum:2})).getPage(0).getWidth(),402);assert.equal(loads,1)
  const full=await load();assert.equal(loads,2);assert.equal(full.getPageCount(),6);assert.equal(full.getPage(1).getWidth(),402)
  app.pdfDoc={numPages:6};await load({pageNum:3});assert.equal(loads,3)
 })
}
for(const variant of ['html','vue']){
 let content,source
 try{content=await readFile(new URL(variant==='html'?'../../html/pdf-content.js':'../src/modules/pdf/pdf-content.js',import.meta.url),'utf8');source=await readFile(new URL(variant==='html'?'../../html/pdf-export.js':'../src/modules/pdf/pdf-export.js',import.meta.url),'utf8')}catch{continue}
 test(`${variant}: edited single-page preview maps original page 3 correctly and full export retains all pages`,async()=>{
  const original=await PDFLib.PDFDocument.create();for(let n=1;n<=6;n++)original.addPage([400+n,600+n]);const bytes=await original.save()
  const edit={pageNum:3,dataId:'p3-1',originalText:'A',newText:'B',item:{},replacementLayout:{}}
  const app={pdfDoc:{numPages:6},pdfBuffer:bytes,prepareImportedFonts:async()=>{},prepareImportedReplacementLayouts:async()=>{},collectPlainImportedEdits:async()=>[edit],mergeApi:{mergeRecords:[]},fontSettings:{enabled:false,snapshot:()=>({})},regionEditor:{snapshot:()=>({}),has:()=>false},getPlainImportedEditBounds:()=>({x:20,y:20,width:30,height:20}),removeUnderlyingPdfText:()=>1,moveReplacementClosingRules(){},getDirectoryLeaderEdits:async()=>[],yieldPdfUi:async()=>{}}
  let a=content.indexOf('const previewSourceDocuments='),b=content.indexOf('const getOriginalSourceBoxes',a)
  app.loadEditablePdf=new Function('app','PDFLib',content.slice(a,b)+';return loadEditablePdf')(app,PDFLib)
  a=source.indexOf('const previewRevisions='),b=source.indexOf("app.downloadBtn.addEventListener",a)
  const draw=async(doc,pages,row)=>{assert.equal(pages[row.pageNum-1].getWidth(),403);pages[row.pageNum-1].drawRectangle({x:20,y:20,width:10,height:10});return 'vector'}
  const generate=new Function('app','PDFLib','drawPlainImportedEdit','setPdfOpenFirstPage',source.slice(a,b)+';return generateEditedPdf')(app,PDFLib,draw,()=>{})
  const result=await generate({preview:true,pageNum:3}),preview=await PDFLib.PDFDocument.load(result.bytes)
  assert.equal(preview.getPageCount(),1);assert.equal(preview.getPage(0).getWidth(),403);assert.equal(result.previewPage,3);assert.deepEqual(result.changedPages,[3]);assert.equal(result.vectorTextCount,1)
  const full=await PDFLib.PDFDocument.load((await generate()).bytes);assert.equal(full.getPageCount(),6);assert.equal(full.getPage(2).getWidth(),403)
 })
}
