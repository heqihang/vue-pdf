import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import vm from 'node:vm'

for(const variant of (existsSync(new URL('../../html/pdf-region-editor.js',import.meta.url))?['html','vue']:['vue'])){
 const s=await readFile(new URL(variant==='html'?'../../html/pdf-region-editor.js':'../src/modules/pdf/pdf-region-editor.js',import.meta.url),'utf8')
 const a=s.indexOf('    const chooseSmartFit='),b=s.indexOf('    const overlapExtent=',a)
 const {chooseSmartFit,getSmartFitDimensions}=vm.runInNewContext(s.slice(a,b)+';({chooseSmartFit,getSmartFitDimensions})')
 const style={fontSize:10,lineHeight:12}
 const choose=({frame,origin,maxRight,maxBottom,leftRoom,requiredWidth})=>{
  const scale=1,dimensions=getSmartFitDimensions({frame,origin,scale,obstacles:[],maxRight,maxBottom})
  return chooseSmartFit({frame,style,dimensions,leftRoom,minSize:1,fits:(size,leading,width,height,one,c)=>{
   const left=origin.left-(c.shiftLeft||0),right=left+width
   if(left<1||right>maxRight+.001)return false
   const required=requiredWidth*size/style.fontSize
   return one?width>=required&&height>=size:height>=Math.ceil(required/width)*leading
  }})
 }
 test(`${variant}: smart expansion leaves 10 screen pixels before neighbors`,()=>{
  for(const scale of [1,1.5,2]){
   const origin={left:10,top:20},frame={width:50,height:12}
   const dimensions=getSmartFitDimensions({frame,origin,scale,maxRight:1000,maxBottom:100,obstacles:[{left:300,right:350,top:20,bottom:60}]})
   const width=Math.max(...dimensions.map(d=>d.width))
   assert.ok(Math.abs(300-(origin.left+width*scale)-10)<.001)
  }
 })
 test(`${variant}: right-blocked label extends left before wrapping or shrinking`,()=>{
  const r=choose({frame:{width:70,height:12,singleLine:true},origin:{left:230,top:50},maxRight:300,maxBottom:120,leftRoom:140,requiredWidth:102})
  assert.equal(r.size,10);assert.equal(r.singleLine,true);assert.equal(r.height,12)
  assert.ok(r.width>=102&&r.width<102.1);assert.ok(r.shiftLeft>32&&r.shiftLeft<32.1)
  assert.ok(230-r.shiftLeft+r.width<=300.001)
 })
 test(`${variant}: existing wide cover title moves left into the paper without shrinking`,()=>{
  const r=choose({frame:{width:250,height:36,singleLine:true},origin:{left:400,top:100},maxRight:593,maxBottom:300,leftRoom:398,requiredWidth:240})
  assert.ok(r);assert.equal(r.size,10);assert.equal(r.singleLine,true)
  assert.ok(r.shiftLeft>=57);assert.ok(400-r.shiftLeft+r.width<=593.001)
 })
 test(`${variant}: right expansion stays first and stops at the required width`,()=>{
  const r=choose({frame:{width:50,height:12,singleLine:true},origin:{left:50,top:20},maxRight:250,maxBottom:120,leftRoom:40,requiredWidth:100})
  assert.ok(r.width>=100&&r.width<100.1);assert.equal(r.shiftLeft,undefined);assert.equal(r.size,10)
 })
 test(`${variant}: when an existing frame is too wide, font fallback also respects the right edge`,()=>{
  const r=choose({frame:{width:70,height:12,singleLine:true},origin:{left:10,top:50},maxRight:60,maxBottom:62,leftRoom:0,requiredWidth:100})
  assert.ok(r);assert.ok(r.size<=5.001);assert.ok(r.width<=50.001)
 })
 test(`${variant}: insufficient horizontal room still uses downwards wrapping`,()=>{
  const r=choose({frame:{width:70,height:12,singleLine:true},origin:{left:10,top:50},maxRight:80,maxBottom:100,leftRoom:0,requiredWidth:102})
  assert.equal(r.singleLine,false);assert.equal(r.size,10);assert.ok(r.height>=24)
 })
}
