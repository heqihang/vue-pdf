import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../src/modules/pdf/pdf-session.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('  const settleHistoryPage='),source.indexOf('export const PDFSession'));
const {settleHistoryPage,afterHistoryPaint}=new Function(helpers+';return {settleHistoryPage,afterHistoryPaint};')();
const scope={setTimeout,clearTimeout,requestAnimationFrame:()=>17,cancelAnimationFrame(){}};
function fixture(view){
 let releases=0;const queue={};view.renderingQueue=queue;view.pdfPage={};
 const app={pdfDoc:{},pdfViewer:{currentPageNumber:1,getPageView:()=>view},smartMerge:{enableMergeFrameScheduler:()=>()=>{releases++;}}};
 return {app,queue,releases:()=>releases};
}
const options={timeout:30,interval:1};
test('history resumes paused rendering and restores the rendering queue',async()=>{
 const view={renderingState:2,textLayer:{renderingDone:false},resume(){this.renderingState=3;this.textLayer.renderingDone=true;}};
 const f=fixture(view);await settleHistoryPage(f.app,scope,options);
 assert.equal(view.renderingQueue,f.queue);assert.equal(f.releases(),1);
});
test('history restarts a view reset while its previous draw was pending',async()=>{
 let draws=0;const view={renderingState:1,textLayer:{renderingDone:false},draw(){draws++;this.renderingState=3;this.textLayer.renderingDone=true;return Promise.resolve();}};
 const f=fixture(view);setTimeout(()=>{view.renderingState=0;},3);
 await settleHistoryPage(f.app,scope,options);assert.equal(draws,1);
});
test('a cancelled text layer is rebuilt once instead of waiting forever',async()=>{
 let resets=0;const view={renderingState:3,textLayer:{renderingDone:false},reset(){resets++;this.renderingState=0;},draw(){this.renderingState=3;this.textLayer.renderingDone=true;return Promise.resolve();}};
 const f=fixture(view);await settleHistoryPage(f.app,scope,options);assert.equal(resets,1);assert.equal(view.renderingQueue,f.queue);
});
test('history follows the current view when PDF.js replaces the old one',async()=>{
 const old={renderingState:1},next={pdfPage:{},renderingState:3,textLayer:{renderingDone:true},renderingQueue:{new:true}};
 const f=fixture(old);setTimeout(()=>{f.app.pdfViewer.getPageView=()=>next;},3);
 await settleHistoryPage(f.app,scope,options);assert.equal(old.renderingQueue,f.queue);assert.deepEqual(next.renderingQueue,{new:true});
});
test('unrecoverable rendering rejects with cleanup instead of locking history',async()=>{
 let resets=0;const view={renderingState:3,textLayer:{renderingDone:false},reset(){resets++;this.renderingState=0;},draw(){this.renderingState=3;return Promise.resolve();}};
 const f=fixture(view);await assert.rejects(settleHistoryPage(f.app,scope,options),/渲染未能完成/);
 assert.equal(resets,1);assert.equal(view.renderingQueue,f.queue);assert.equal(f.releases(),1);
});
test('draw errors propagate and release rendering ownership',async()=>{
 const view={renderingState:0,draw(){this.renderingState=1;return Promise.reject(new Error('broken canvas'));}};
 const f=fixture(view);await assert.rejects(settleHistoryPage(f.app,scope,options),/broken canvas/);assert.equal(f.releases(),1);
});
test('switching documents aborts history readiness',async()=>{
 const f=fixture({renderingState:1});setTimeout(()=>{f.app.pdfDoc={};},3);
 await assert.rejects(settleHistoryPage(f.app,scope,options),/PDF 已切换/);assert.equal(f.releases(),1);
});
test('hidden tabs do not depend on an animation frame to release loading',async()=>{
 let cancelled;await afterHistoryPaint({...scope,cancelAnimationFrame:id=>{cancelled=id;}});assert.equal(cancelled,17);
});

import vm from 'node:vm';
import {Window} from 'happy-dom';
test('failed readiness rolls geometry back without consuming undo/redo and removes loading',async()=>{
 const window=new Window(),document=window.document;
 document.body.innerHTML='<div class="toolbar"><button id="undoBtn"><b class="history-count"></b></button><button id="redoBtn"><b class="history-count"></b></button><button id="saveMergeBtn"></button><button id="restoreMergeBtn"></button><input id="mergeSessionInput"></div><div id="viewer"></div>';
 const scope={window,document,setTimeout,clearTimeout,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window)};
 const context={window,document,setTimeout,clearTimeout,console};
 vm.runInNewContext(source.replace(/export const PDFSession\s*=/,'window.PDFSession='),context);
 let value={value:{x:12},edited:true},fail=true;
 const view={pdfPage:{},renderingState:3,textLayer:{renderingDone:true},renderingQueue:{}};
 const app={scope,pdfDoc:{},viewerContainer:document.querySelector('#viewer'),smartMerge:{running:false,enableMergeFrameScheduler:()=>()=>{}},jsonFileInput:document.createElement('input'),downloadBtn:document.createElement('button'),
 pdfViewer:{currentPageNumber:1,getPageView:()=>view},pageTextLayerRefreshTasks:new Map(),importedTexts:new Map(),fontSettings:{enabled:false},overflowApi:{scan(){}},setStatus(){},
 regionResize:{keyboardPending:false,dragging:false},regionEditor:{editing:false,size:0,whenGeometrySettled:async()=>{},geometrySnapshot:()=>value,
 restoreGeometries:async changes=>{value=changes[0].snapshot;view.renderingState=fail?0:3;},refresh(){}}};
 view.draw=()=>{view.renderingState=1;return Promise.reject(new Error('canvas failure'));};
 const session=window.PDFSession.create(app),before={value:{x:10},edited:true},after=value;
 const counts=()=>['undoBtn','redoBtn'].map(id=>document.querySelector('#'+id+' .history-count').textContent);
 try{
  session.recordGeometry('p1-1','移动区域',before,after);assert.deepEqual(counts(),['1','0']);
  await assert.rejects(session.undo(),/canvas failure/);
  assert.equal(value,after);assert.deepEqual(counts(),['1','0']);assert.equal(session.busy,false);
  assert.equal(document.querySelector('.history-loading').hidden,true);assert.equal(app.viewerContainer.hasAttribute('inert'),false);
  fail=false;await session.undo();assert.equal(value,before);assert.deepEqual(counts(),['0','1']);
  await session.redo();assert.equal(value,after);assert.deepEqual(counts(),['1','0']);
 }finally{await window.happyDOM.close();}
});
