import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Window} from 'happy-dom'
import {PDFRegionEditor} from '../src/modules/pdf/pdf-region-editor.js'
const code=(await readFile(new URL('../src/modules/pdf/pdf-region-group-move.js',import.meta.url),'utf8')).replace(/^import .*\n/gm,'').replace('export const PDFRegionGroupMove=','const PDFRegionGroupMove=')
const group=new Function(code+';return PDFRegionGroupMove')()
test('整体移动使用共同的边界约束，所有成员位移一致，不因单独截停改变相对位置',()=>{
 const entries=[{g:{rect:{left:10,right:60,top:20,bottom:40}}},{g:{rect:{left:80,right:150,top:70,bottom:100}}}]
 const page={left:0,right:200,top:0,bottom:160}
 assert.deepEqual(group.clamp(entries,100,100,page),{x:49.5,y:59.5})
 assert.deepEqual(group.clamp(entries,-100,-100,page),{x:-9.5,y:-19.5})
 assert.deepEqual(group.clamp(entries,12,5,page),{x:12,y:5})
})
function fixture(){
 const browser=new Window(),document=browser.document
 globalThis.getComputedStyle=browser.getComputedStyle.bind(browser)
 document.body.innerHTML='<div id="c" class="show-span-boundaries"><div id="v"></div></div>'
 const changes=[0,1,2].map(i=>{const current={id:`p1-${i+1}`,pageNum:1,scale:1,frame:{x:10+i*80,top:20+i*30,width:50+i*5,height:24,offsetX:0,offsetY:0,singleLine:i===0},style:{fontSize:10+i*3,lineHeight:14+i*4,letterSpacing:i,wordSpacing:0,positionBaseline:8+i}};return {current,frame:{...current.frame,x:current.frame.x+12,top:current.frame.top+7,offsetX:12,offsetY:7,width:999}}})
 const history=[],app={scope:{window:browser,document,setTimeout,clearTimeout,MutationObserver:browser.MutationObserver},viewerDiv:document.getElementById('v'),viewerContainer:document.getElementById('c'),jsonFileInput:document.createElement('input'),pdfDoc:{},mergeApi:{unmergeLocked:true},smartMerge:{running:false},overflowApi:{scan(){}},pdfViewer:{getPageView:()=>({})},regionResize:{},invalidateImportedBackground(){},yieldPdfUi:async()=>{},prepareImportedReplacementLayouts:async()=>{},applyImportedTexts(){},refreshImportedPageBackgrounds:async()=>{},setStatus(){},sessionApi:{recordGeometry:(...args)=>history.push(args)}}
 for(const entry of changes)entry.current.doc=app.pdfDoc
 const api=PDFRegionEditor.create(app)
 return {browser,app,api,changes,history}
}
test('整组提交保留各自字号、行距及宽高，所有成员写入同一次几何历史并支持还原',async()=>{
 const f=fixture();try{
  const work=f.api.moveGroup(f.changes);await f.api.whenGeometrySettled(true);await work
  assert.equal(f.history.length,3)
  for(const {current}of f.changes){
   const value=f.api.get(current.id)
   assert.equal(value.fontSize,current.style.fontSize);assert.equal(value.lineHeight,current.style.lineHeight)
   assert.equal(value.frame.width,current.frame.width);assert.equal(value.frame.height,current.frame.height)
   assert.equal(value.frame.singleLine,current.frame.singleLine);assert.equal(value.frame.x,current.frame.x+12);assert.equal(value.frame.top,current.frame.top+7)
  }
  const after=f.api.snapshot()
  await f.api.restoreGeometries(f.history.map(([id,,before])=>({id,snapshot:before})));assert.equal(f.api.size,0)
  await f.api.restoreGeometries(f.history.map(([id,,,after])=>({id,snapshot:after})));assert.deepEqual(f.api.snapshot(),after)
 }finally{await f.browser.happyDOM.close()}
})
test('任一成员失效或预览只读时整组拒绝，不产生部分位移及历史',async()=>{
 const f=fixture();try{
  f.changes[1].current.doc={}
  await assert.rejects(f.api.moveGroup(f.changes),/同一页/);assert.equal(f.api.size,0);assert.equal(f.history.length,0)
  f.changes[1].current.doc=f.app.pdfDoc;f.app.viewerContainer.classList.remove('show-span-boundaries')
  await assert.rejects(f.api.moveGroup(f.changes),/可编辑/);assert.equal(f.api.size,0)
 }finally{await f.browser.happyDOM.close()}
})
