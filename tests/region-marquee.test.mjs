import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Window} from 'happy-dom'
import {PDFRegionEditor} from '../src/modules/pdf/pdf-region-editor.js'

function fixture(){
 const window=new Window(),document=window.document
 globalThis.getComputedStyle=window.getComputedStyle.bind(window)
 document.body.innerHTML='<div id="c" class="show-span-boundaries" tabindex="0"><div id="v"><div class="page" data-page-number="1"><span data-id="p1-1" data-span-boundary="1">A</span><span data-id="p1-2" data-span-boundary="1">B</span><span data-id="p1-3" data-span-boundary="1">C</span><span data-id="p1-4" data-span-boundary="1">D</span><span data-id="p1-5" data-span-boundary="1"></span></div><div class="page" data-page-number="2"><span data-id="p2-1" data-span-boundary="1">Other page</span></div></div></div>'
 const page=document.querySelector('.page'),spans=[...page.children],rect=(x,y,w,h)=>({x,y,left:x,top:y,right:x+w,bottom:y+h,width:w,height:h})
 page.getBoundingClientRect=()=>rect(0,0,600,800)
 spans.forEach((span,i)=>span.getBoundingClientRect=()=>rect(20+i*50,30,40,20))
 const app={scope:{window,document,setTimeout,clearTimeout,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),MutationObserver:window.MutationObserver},viewerDiv:document.getElementById('v'),viewerContainer:document.getElementById('c'),jsonFileInput:document.createElement('input'),mergeApi:{unmergeLocked:true},smartMerge:{running:false},pdfDoc:{},overflowApi:{getLayout:()=>null},regionResize:{selectionChanged(){},reset(){}},setStatus(){}}
 app.regionEditor=PDFRegionEditor.create(app)
 const pointer=(target,type,x,y,extra={})=>target.dispatchEvent(new window.PointerEvent(type,{bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,clientX:x,clientY:y,...extra}))
 const drag=async(x1,y1,x2,y2,start=page)=>{pointer(start,'pointerdown',x1,y1);pointer(page,'pointermove',x2,y2);await new Promise(r=>setTimeout(r,25));pointer(page,'pointerup',x2,y2)}
 return {window,document,app,page,spans,pointer,drag}
}

test('鼠标框选同页多个区域并右键空白处保留组合；忽略空区域且不改变排版或产生撤销',async()=>{
 const f=fixture();try{
  await f.drag(15,25,165,55,f.spans[0])
  assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1','p1-2','p1-3'])
  assert.equal(f.document.querySelectorAll('[data-region-selected="1"]').length,3)
  assert.deepEqual(f.app.regionEditor.snapshot(),{overrides:[],edited:[]})
  f.page.dispatchEvent(new f.window.MouseEvent('click',{bubbles:true,clientX:165,clientY:55}))
  assert.equal(f.app.regionEditor.selectedIds.length,3,'synthetic click after drag must not clear the selection')
  f.page.dispatchEvent(new f.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:150,clientY:45}))
  assert.equal(f.document.querySelector('.pdf-region-context-menu').hidden,false)
  assert.equal(f.app.regionEditor.selectedIds.length,3)
  assert.equal(f.document.querySelector('.pdf-region-marquee').hidden,true)
 }finally{await f.window.happyDOM.close()}
})

test('反向框选、Esc取消及指针取消；已有选择在指针取消后还原',async()=>{
 const f=fixture();try{
  await f.drag(230,60,15,25)
  assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1','p1-2','p1-3','p1-4'])
  f.pointer(f.page,'pointerdown',15,25);f.pointer(f.page,'pointermove',65,55)
  await new Promise(r=>setTimeout(r,25));assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1'])
  f.pointer(f.page,'pointercancel',65,55)
  assert.equal(f.app.regionEditor.selectedIds.length,4)
  f.pointer(f.page,'pointerdown',15,25);f.pointer(f.page,'pointermove',115,55)
  f.document.dispatchEvent(new f.window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}))
  f.pointer(f.page,'pointerup',115,55)
  assert.equal(f.app.regionEditor.selectedIds.length,0)
  assert.equal(f.document.querySelector('.pdf-region-marquee').hidden,true)
 }finally{await f.window.happyDOM.close()}
})

test('JSON导入前、预览模式及移动拉伸手柄不触发框选，小范围点击仍正常单选',async()=>{
 const f=fixture();try{
  f.app.mergeApi.unmergeLocked=false;await f.drag(15,25,230,60);assert.equal(f.app.regionEditor.selectedIds.length,0)
  f.app.mergeApi.unmergeLocked=true;f.app.viewerContainer.classList.remove('show-span-boundaries')
  await f.drag(15,25,230,60);assert.equal(f.app.regionEditor.selectedIds.length,0)
  f.app.viewerContainer.classList.add('show-span-boundaries')
  const handle=f.document.createElement('div');handle.className='region-resize-handle';f.page.append(handle)
  await f.drag(15,25,230,60,handle);assert.equal(f.app.regionEditor.selectedIds.length,0)
  await f.drag(20,30,22,31,f.spans[0])
  f.spans[0].dispatchEvent(new f.window.MouseEvent('click',{bubbles:true,clientX:30,clientY:40}))
  assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1'])
 }finally{await f.window.happyDOM.close()}
})

test('选框只更新受影响区域；查找选中项限定当前页，DOM重绘后仍按稳定ID找回',async()=>{
 const f=fixture();try{
  const other=f.document.querySelector('[data-id="p2-1"]');let unrelatedWrites=0,globalScans=0
  const set=other.setAttribute.bind(other),query=f.app.viewerDiv.querySelectorAll.bind(f.app.viewerDiv)
  other.setAttribute=(...args)=>{unrelatedWrites++;return set(...args)}
  f.app.viewerDiv.querySelectorAll=(...args)=>{globalScans++;return query(...args)}
  f.app.regionEditor.select(f.spans[0]);f.app.regionEditor.select(f.spans[1])
  for(let i=0;i<20;i++)assert.equal(f.app.regionEditor.selected,f.spans[1])
  assert.equal(unrelatedWrites,0);assert.equal(globalScans,0)
  assert.equal(f.spans[0].dataset.regionSelected,undefined);assert.equal(f.spans[1].dataset.regionSelected,'1')
  const replacement=f.spans[1].cloneNode(true);replacement.dataset.id+='-replacement';f.spans[1].replaceWith(replacement)
  assert.equal(f.app.regionEditor.selected,replacement)
  f.app.regionEditor.select(null);assert.equal(replacement.dataset.regionSelected,undefined)
 }finally{await f.window.happyDOM.close()}
})


test('普通点击不预先测量整页框选候选；仅实际拖动时读取几何位置',async()=>{
 const f=fixture();try{
  let measurements=0
  for(const span of f.spans){const get=span.getBoundingClientRect;span.getBoundingClientRect=()=>{measurements++;return get()}}
  f.pointer(f.spans[0],'pointerdown',20,30);f.pointer(f.spans[0],'pointerup',20,30)
  f.spans[0].dispatchEvent(new f.window.MouseEvent('click',{bubbles:true,clientX:30,clientY:40}))
  assert.ok(measurements<=1,`only the clicked region may be measured, got ${measurements}`);assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1'])
  await f.drag(15,25,165,55);assert.ok(measurements>0)
  assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1','p1-2','p1-3'])
 }finally{await f.window.happyDOM.close()}
})

test('框选四项时，末项蓝框窄于透明布局盒也完整选中',async()=>{
 const f=fixture();try{
  const last=f.spans[3];last.style.width='400px';last.style.height='20px';last.style.setProperty('--span-boundary-width','10%')
  last.getBoundingClientRect=()=>({left:170,right:570,top:30,bottom:50,width:400,height:20})
  await f.drag(15,25,230,55)
  assert.deepEqual(f.app.regionEditor.selectedIds,['p1-1','p1-2','p1-3','p1-4'])
 }finally{await f.window.happyDOM.close()}
})
