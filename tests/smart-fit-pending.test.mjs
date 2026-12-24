import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,access} from 'node:fs/promises'
import vm from 'node:vm'

for(const variant of ['html','vue']){
 const path=new URL(variant==='html'?'../../html/pdf-region-editor.js':'../src/modules/pdf/pdf-region-editor.js',import.meta.url)
 try{await access(path)}catch{continue}
 const source=await readFile(path,'utf8')
 const a=source.indexOf('    const smartFitRegion='),b=source.indexOf('    const smartFitSelection=',a)
 test(`${variant}: pending preview settles before smart fitting reads geometry, and reacquires the span`,async()=>{
  let pending=true,painted=false,reads=0,resolved
  const page={dataset:{pageNumber:'1933'},hasAttribute:()=>pending}
  const old={closest:()=>page},fresh={closest:()=>page}
  const context={findRegion:()=>++reads===1?old:fresh,editable:()=>true,needsSmartFit:()=>true,
   resolve:async el=>{assert.equal(pending,false);assert.equal(painted,true);resolved=el;return null},
   app:{refreshImportedPageBackgrounds:async number=>{assert.equal(number,1933);await Promise.resolve();pending=false;painted=true}}}
  const fit=vm.runInNewContext(source.slice(a,b)+';smartFitRegion',context)
  await fit('p1933-35',()=>true)
  assert.equal(resolved,fresh);assert.equal(reads,2)
 })
 test(`${variant}: unfinished or cancelled preview does not modify layout`,async()=>{
  for(const valid of [true,false]){
   let resolved=false
   const page={dataset:{pageNumber:'1933'},hasAttribute:()=>true}
   const context={findRegion:()=>({closest:()=>page}),editable:()=>true,needsSmartFit:()=>true,
    resolve:async()=>{resolved=true},app:{refreshImportedPageBackgrounds:async()=>{}}}
   const fit=vm.runInNewContext(source.slice(a,b)+';smartFitRegion',context)
   const result=await fit('p1933-35',()=>valid)
   assert.equal(resolved,false)
   if(valid)assert.match(result.error,/预览尚未就绪/)
  }
 })
 test(`${variant}: multiline choice border is checked against the preceding row before painting`,()=>{
  const start=source.indexOf('        const placement=c=>{',a),end=source.indexOf('        let best=',start)
  const context={origin:{left:100,top:40},scale:1,safeBottom:100,safeRight:300,safeLeft:0,safeTop:0,
   element:{dataset:{choiceRow:'1'}},beforeBox:{left:100,right:180,top:40,bottom:52},
   obstacles:[{left:100,right:250,top:20,bottom:40}],
   overlapExtent:(a,b)=>{const width=Math.min(a.right,b.right)-Math.max(a.left,b.left),height=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);return width>0&&height>0?{width,height}:{width:0,height:0}}}
  const place=vm.runInNewContext(source.slice(start,end)+';placement',context)
  assert.equal(place({width:100,height:30,singleLine:false}),null)
  assert.equal(place({width:100,height:12,singleLine:true}),0)
 })
}
