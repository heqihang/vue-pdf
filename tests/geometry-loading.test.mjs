import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {PDFRegionEditor} from '../src/modules/pdf/pdf-region-editor.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const until=async predicate=>{for(let i=0;i<100&&!predicate();i++)await new Promise(resolve=>setTimeout(resolve,5));assert.ok(predicate());};
function fixture(){
 const window=new Window(),document=window.document;globalThis.getComputedStyle=window.getComputedStyle.bind(window);
 document.body.innerHTML='<div class="toolbar"></div><div id="c" class="show-span-boundaries"><div id="v"></div></div>';
 const gates=[],app={scope:{window,document,setTimeout,clearTimeout,MutationObserver:window.MutationObserver},viewerDiv:document.querySelector('#v'),viewerContainer:document.querySelector('#c'),jsonFileInput:document.createElement('input'),pdfDoc:{},mergeApi:{unmergeLocked:true},smartMerge:{running:false},overflowApi:{scan(){}},pdfViewer:{getPageView:()=>({})},regionResize:{},invalidateImportedBackground(){},yieldPdfUi:async()=>{},prepareImportedReplacementLayouts:async()=>{},applyImportedTexts(){},
 refreshImportedPageBackgrounds(){const gate=deferred();gates.push(gate);return gate.promise;},setStatus(){},sessionApi:{recordGeometry(){}}};
 const api=PDFRegionEditor.create(app),current={id:'p1-1',pageNum:1,doc:app.pdfDoc,frame:{x:10,top:20,width:100,height:20,singleLine:false},style:{fontSize:12,lineHeight:15,letterSpacing:0,wordSpacing:0},base:{baselineOffset:10}};
 return {window,api,app,current,gates,loading:document.querySelector('.region-geometry-loading')};
}
test('移动/拉伸共用loading，防抖期间不遮挡，等待真实渲染完成才淡出',async()=>{
 const f=fixture();try{
  const work=f.api.move(f.current,{...f.current.frame,x:11});assert.equal(f.loading.hidden,true);
  const settle=f.api.whenGeometrySettled(true);await until(()=>f.gates.length===1);
  assert.equal(f.loading.hidden,false);assert.equal(f.loading.dataset.active,'1');
  let finished=false;work.then(()=>{finished=true;});await new Promise(r=>setTimeout(r,10));assert.equal(finished,false);
  f.gates[0].resolve();await Promise.all([work,settle]);assert.equal(f.loading.dataset.active,undefined);await until(()=>f.loading.hidden);
  const resize=f.api.resize(f.current,{...f.current.frame,width:120});const paint=f.api.whenGeometrySettled(true);await until(()=>f.gates.length===2);
  assert.equal(f.loading.dataset.active,'1');f.gates[1].resolve();await Promise.all([resize,paint]);await until(()=>f.loading.hidden);
 }finally{f.api.reset();await f.window.happyDOM.close();}
});
test('渲染失败及切换文件会清除loading，旧任务不能隐藏新任务的loading',async()=>{
 const f=fixture();try{
  const first=f.api.moveGroup([{current:f.current,frame:{...f.current.frame,x:12}}]);const flush=f.api.whenGeometrySettled(true);await until(()=>f.gates.length===1);
  f.api.reset();assert.equal(f.loading.hidden,true);await first;
  const second=f.api.resize(f.current,{...f.current.frame,width:130});const failure=assert.rejects(second,/render failed/);const next=f.api.whenGeometrySettled(true);const nextFailure=assert.rejects(next,/render failed/);await until(()=>f.gates.length===2);
  assert.equal(f.loading.dataset.active,'1');f.gates[0].resolve();await flush;assert.equal(f.loading.dataset.active,'1');
  f.gates[1].reject(new Error('render failed'));await Promise.all([failure,nextFailure]);await until(()=>f.loading.hidden);
 }finally{f.api.reset();await f.window.happyDOM.close();}
});
