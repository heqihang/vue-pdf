import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
for(const variant of ['html','vue']){
 let source
 try{source=await readFile(new URL(variant==='html'?'../../html/smart-merge.js':'../src/modules/pdf/smart-merge.js',import.meta.url),'utf8')}catch{continue}
 const a=source.indexOf('    const ensurePageTextLayer ='),b=source.indexOf('    const runSmartMerge =',a)
 const fixture=state=>{
  const events=new Map(),calls={reset:0,draw:0,resume:0},layer={getBoundingClientRect:()=>({width:500,height:700})},queue={},tasks=new Map()
  const view={pdfPage:{},renderingState:state,renderingQueue:queue,textLayer:{renderingDone:state===3},div:{querySelector:()=>layer},reset(){calls.reset++;this.renderingState=0},async draw(){calls.draw++;this.renderingState=3;this.textLayer.renderingDone=true;events.get('textlayerrendered')?.({pageNumber:2})},resume(){calls.resume++;this.renderingState=1}}
  const app={pdfDoc:{},pdfViewer:{getPageView:()=>view},eventBus:{on:(name,fn)=>events.set(name,fn),off:name=>events.delete(name)}}
  const ensure=vm.runInNewContext(source.slice(a,b)+';ensurePageTextLayer',{app,pageTextLayerRefreshTasks:tasks,setTimeout,clearTimeout,console})
  return {ensure,events,calls,layer,view,queue,tasks}
 }
 for(const state of [1,2])test(`${variant}: navigation reuses ${state===1?'running':'paused'} render and restores queue`,async()=>{
  const f=fixture(state),pending=f.ensure(2,{preserveRendering:true});assert.equal(f.calls.reset,0);assert.equal(f.calls.draw,0);assert.equal(f.calls.resume,state===2?1:0)
  f.view.textLayer.renderingDone=true;f.events.get('textlayerrendered')({pageNumber:2});assert.equal(await pending,f.layer);assert.equal(f.view.renderingQueue,f.queue);assert.equal(f.events.size,0)
 })
 test(`${variant}: ready layer skips draw and awaits source-ID refresh; merge mode retains reset`,async()=>{
  const f=fixture(3);let release;f.tasks.set(2,new Promise(resolve=>{release=resolve}));let done=false;const pending=f.ensure(2,{preserveRendering:true}).then(x=>{done=true;return x});await Promise.resolve();assert.equal(done,false);release();assert.equal(await pending,f.layer);assert.equal(f.calls.draw,0)
  const merge=fixture(1);assert.equal(await merge.ensure(2),merge.layer);assert.equal(merge.calls.reset,1);assert.equal(merge.calls.draw,1)
 })
}
