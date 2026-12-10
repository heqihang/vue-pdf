import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {Window} from 'happy-dom';
const load=async(file,name,context)=>{
 const code=(await readFile(new URL('../src/modules/pdf/'+file,import.meta.url),'utf8')).replace(/^import .*\n/gm,'').replace(new RegExp('export const '+name+'\\s*='),'window.'+name+'=');
 vm.runInNewContext(code,context);return context.window[name];
};
test('PDF预览重新排版及命中缓存后，同步文字层截断标记；放得下后取消红框',async()=>{
 const window=new Window(),document=window.document,scope={window,document,setTimeout,clearTimeout,MutationObserver:window.MutationObserver};
 const context={window,document,MutationObserver:window.MutationObserver,setTimeout,clearTimeout,getComputedStyle:window.getComputedStyle.bind(window),PDFLib:{}};
 document.body.innerHTML='<div id="root"><div class="page" data-page-number="1"><div class="textLayer"><span data-id="p1-m1" class="is-merged">A complete sentence</span></div><canvas></canvas></div></div>';
 const root=document.querySelector('#root'),page=document.querySelector('.page'),element=document.querySelector('span'),canvas=document.querySelector('canvas');canvas.width=100;canvas.height=50;
 window.HTMLCanvasElement.prototype.getContext=()=>({save(){},restore(){},setTransform(){},clearRect(){},drawImage(){}});
 const api=(await load('pdf-overflow.js','PDFOverflow',context)).create(root,scope);
 const complete={lines:['A complete sentence'],width:100,height:30,incomplete:false,truncated:false,clipped:false};
 const truncated={...complete,lines:['A complete...'],incomplete:true,truncated:true};
 let latest=truncated,current=complete,generated=0,painted=0,applied=0,decorated=0;
 const doc={getPage:async()=>({render(){painted++;return {promise:Promise.resolve()};}})};
 context.pdfjsLib={AnnotationMode:{ENABLE_FORMS:1},getDocument:()=>({promise:Promise.resolve(doc),destroy:async()=>{}})};
 const view={canvas,textLayer:{renderingDone:true},viewport:{width:100,height:50,scale:1,rotation:0,clone(){return {...this};}}};
 const app={scope,pdfDoc:{},pdfResourceBase:'',pdfViewer:{currentPageNumber:1,getPageView:()=>view},forEachPageDiv:(number,fn)=>fn(page),
 smartMerge:{enableMergeFrameScheduler:()=>()=>{}},regionEditor:{refresh(){decorated++;}},overflowApi:api,
 generateEditedPdf:async()=>{generated++;current=latest;return {bytes:new Uint8Array([1]),changedPages:[1]};},
 applyImportedTexts:(number,options)=>{assert.equal(number,1);assert.equal(options.deferBackground,true);applied++;element.textContent=current.lines.join('\n');api.mark(element,current);},
 plainReplacementLayoutCache:new Map(),replacementMetricFonts:new Map()};
 const content=(await load('pdf-content.js','PDFContent',context)).create(app);
 try{
  api.mark(element,complete);assert.equal(element.dataset.textOverflow,undefined);
  await content.refreshImportedPageBackgrounds(1);
  assert.equal(element.textContent,'A complete...');assert.equal(element.dataset.textOverflow,'1');assert.equal(api.getLayout(element),current);
  assert.equal(generated,1);assert.equal(painted,1);
  // A recreated DOM element may still be decorated from the old layout, even
  // though the replacement canvas is already current and cached.
  api.mark(element,complete);await content.refreshImportedPageBackgrounds(1);
  assert.equal(element.dataset.textOverflow,'1');assert.equal(generated,1);assert.equal(painted,1);assert.equal(applied,2);assert.equal(decorated,2);
  latest=complete;content.invalidateImportedBackground(1);await content.refreshImportedPageBackgrounds(1);
  assert.equal(element.dataset.textOverflow,undefined);assert.equal(element.textContent,'A complete sentence');
  api.mark(element,complete);assert.equal(element.dataset.textOverflow,undefined);
  api.mark(element,null);element.dataset.sourceAppearance='1';page.dataset.pdfPreview='1';api.scan(page);assert.equal(element.dataset.textOverflow,undefined);
 }finally{api.destroy();await window.happyDOM.close();}
});
