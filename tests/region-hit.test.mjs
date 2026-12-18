import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PDFRegionHit} from '../src/modules/pdf/pdf-region-hit.js'
const element={dataset:{},getBoundingClientRect:()=>({left:100,right:400,top:100,bottom:120,width:300,height:20})}
const css={width:'300px',height:'20px',transform:'none',getPropertyValue:name=>name==='--span-boundary-width'?'20%':''}
test('透明布局盒的中心在框选范围外时，完整可见文本边框仍能选中',()=>{
 const rect=PDFRegionHit.rect(element,css)
 assert.equal(rect.left,100);assert.equal(rect.right,160);assert.equal(rect.top,98)
 assert.equal(PDFRegionHit.intersects(rect,{left:90,right:180,top:95,bottom:125}),true)
 assert.equal(PDFRegionHit.intersects(rect,{left:159.5,right:180,top:95,bottom:125}),false)
})
test('自定义框沿用完整尺寸；旋转文本按变换后的可见边框命中',()=>{
 assert.equal(PDFRegionHit.rect({...element,dataset:{regionCustom:'1'}},css).width,300)
 const rotated={...element,getBoundingClientRect:()=>({left:100,right:120,top:100,bottom:400,width:20,height:300})}
 const rect=PDFRegionHit.rect(rotated,{...css,transform:'matrix(0,1,-1,0,0,0)'})
 assert.equal(rect.height,60);assert.equal(PDFRegionHit.intersects(rect,{left:95,right:125,top:95,bottom:170}),true)
})

test('透明区和边框右侧不接受点击',()=>{
 const rect=PDFRegionHit.rect(element,css)
 assert.equal(PDFRegionHit.contains(rect,159,110),true)
 assert.equal(PDFRegionHit.contains(rect,160.1,110),false)
})
