import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import vm from 'node:vm'
for(const variant of (existsSync(new URL('../../html/pdf-region-resize.js',import.meta.url))?['html','vue']:['vue'])){
 const source=await readFile(new URL(variant==='html'?'../../html/pdf-region-resize.js':'../src/modules/pdf/pdf-region-resize.js',import.meta.url),'utf8')
 const a=source.indexOf('    const resizedFrame='),b=source.indexOf('    const clampedFrame=',a)
 const {resizedFrame}=vm.runInNewContext(source.slice(a,b)+';({resizedFrame})')
 test(`${variant}: dragging to the page right edge leaves 10 CSS pixels at multiple scales`,()=>{
  for(const scale of [.8,1,1.5,2]){
   const info={scale,frame:{width:100,height:20},element:{closest:()=>({getBoundingClientRect:()=>({left:0,right:1000,top:0,bottom:1200})})}}
   const g={m:[1,0,0,1],origin:{x:100,y:100}}
   const {frame}=resizedFrame(info,g,'x',2000,0)
   assert.ok(Math.abs(1000-(100+frame.width*scale)-10)<.001)
   assert.equal(frame.x,undefined);assert.equal(frame.height,20)
  }
 })
}
