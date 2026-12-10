import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {Window} from 'happy-dom'
const groupCode=(await readFile(new URL('../src/modules/pdf/pdf-region-group-move.js',import.meta.url),'utf8')).replace(/^import .*\n/gm,'').replace('export const PDFRegionGroupMove=','const PDFRegionGroupMove=')
const group=new Function(groupCode+';return PDFRegionGroupMove')()
test('多选方向键移动所有成员，Shift加速，Ctrl仅调整当前框；连续键的边框预览跟随',async()=>{
 const window=new Window(),document=window.document
 const scope={window,document,setTimeout,clearTimeout,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),MutationObserver:window.MutationObserver}
 document.body.innerHTML='<div id="v" tabindex="0"><div class="page" data-page-number="1"></div></div>'
 const viewer=document.getElementById('v'),page=document.querySelector('.page'),doc={},models=new Map(),nodes=[],calls=[],waiters=[]
 page.getBoundingClientRect=()=>({left:0,right:400,top:0,bottom:600,width:400,height:600})
 for(let i=0;i<4;i++){
  const element=document.createElement('span'),id=`p1-${i+1}`;element.dataset.id=id;element.dataset.regionSelected='1';element.dataset.regionLines='1';element.textContent='Text';page.append(element);nodes.push(element)
  const x=20+i*70;element.getBoundingClientRect=()=>({left:x,right:x+50,top:30,bottom:50,width:50,height:20})
  models.set(id,{id,pageNum:1,doc,element,scale:1,frame:{x,top:30,width:50,height:20,offsetX:0,offsetY:0,singleLine:true},base:{fontSize:12,baselineOffset:9},style:{fontSize:12,lineHeight:15,letterSpacing:0,wordSpacing:0,positionBaseline:9}})
 }
 const app={scope,pdfDoc:doc,viewerDiv:viewer,viewerContainer:viewer,jsonFileInput:document.createElement('input'),smartMerge:{running:false},getPageScale:()=>1,pdfViewer:{getPageView:()=>({viewport:{transform:[1,0,0,-1,0,0]}})},setStatus(){}}
 app.regionEditor={canEdit:true,editing:false,selectedIds:nodes.map(node=>node.dataset.id),selected:nodes[3],find:()=>null,
  resolve:async element=>models.get(element.dataset.id),resolveSelection:async()=>app.regionEditor.selectedIds.map(id=>models.get(id)),whenGeometrySettled:async()=>{},
  transformMany(info,steps){calls.push({id:info.id,steps});models.set(info.id,{...info,frame:steps.at(-1).frame});return new Promise(resolve=>waiters.push(resolve))}}
 window.PDFRegionGroupMove=group
 const context={window,document,getComputedStyle:window.getComputedStyle.bind(window),MutationObserver:window.MutationObserver,requestAnimationFrame:scope.requestAnimationFrame,cancelAnimationFrame:scope.cancelAnimationFrame,setTimeout,clearTimeout}
 let code=await readFile(new URL('../src/modules/pdf/pdf-region-resize.js',import.meta.url),'utf8')
 code=code.replace(/^import .*\n/gm,'').replace('export const PDFRegionResize =','window.PDFRegionResize =')
 context.PDFRegionGroupMove=group;vm.runInNewContext(code,context)
 app.regionResize=window.PDFRegionResize.create(app)
 const key=async(name,extra={})=>{viewer.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:name,...extra}));for(let i=0;i<100&&app.regionResize.keyboardPending;i++)await new Promise(r=>setTimeout(r,5))}
 try{
  await key('ArrowRight');assert.equal(calls.length,4)
  for(let i=0;i<4;i++)assert.equal(models.get(`p1-${i+1}`).frame.x,21+i*70)
  assert.equal(document.querySelectorAll('.region-keyboard-outline:not([hidden])').length,4)
  await key('ArrowDown',{shiftKey:true});for(const info of models.values())assert.equal(info.frame.top,40)
  await key('ArrowRight',{ctrlKey:true});for(let i=0;i<4;i++)assert.equal(models.get(`p1-${i+1}`).frame.width,i===3?51:50)
  await key('ArrowLeft');for(let i=0;i<4;i++){const info=models.get(`p1-${i+1}`);assert.equal(info.frame.x,20+i*70);assert.equal(info.style.fontSize,12)}
  for(const resolve of waiters)resolve();await new Promise(r=>setTimeout(r,10))
  assert.equal(document.querySelectorAll('.region-keyboard-outline:not([hidden])').length,0)
 }finally{app.regionResize.reset();await window.happyDOM.close()}
})
