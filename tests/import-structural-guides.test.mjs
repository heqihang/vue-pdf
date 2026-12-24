import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {existsSync} from 'node:fs'

// Native strings and translated JSON values from the reported pages.
const guides=[
 ['p1922-17','|_|_|:|_|_|','|_|_|: |_|_|'],
 ['p1917-45','|_|_|_|.|_|_|','|_|_|_|. |_|_|'],
 ['p1917-59',' |_|_|_|.|_|_|','|_|_|_|. |_|_|'],
 ['p1917-62',' |_|_|_|.|_|_|','|_|_|_|. |_|_|'],
 ['p1917-12',' |_|_|_|_|-|_|_|-|_|_|','|_|_|_|_|-|_|_|-|_|_|'],
 ['p1917-55','____','____'],
]
for(const variant of (existsSync(new URL('../../html/pdf-layout.js',import.meta.url))?['html','vue']:['vue'])){
 let source=await readFile(new URL(variant==='vue'?'../src/modules/pdf/pdf-layout.js':'../../html/pdf-layout.js',import.meta.url),'utf8')
 source=source.replace(/^import .*\n/gm,'').replace('export const PDFLayout =','window.PDFLayout =')
 const context={window:{},document:{createElement:()=>({getContext:()=>({measureText:()=>({fontBoundingBoxAscent:9,fontBoundingBoxDescent:2})})})}}
 vm.runInNewContext(source,context)
 function setup(original,text,{edges=[],other=[]}={}){
  const item={str:original,fontName:'native',width:67.095,height:9,transform:[9,0,0,9,36,758.5]},items=[item,...other]
  const content={items,styles:{native:{fontFamily:'serif',ascent:.8,descent:-.2}}}
  const font={widthOfTextAtSize:(s,z)=>Array.from(s).length*z/2,heightAtSize:(z,o)=>z*(o?.descender===false?.8:1),inkBoundsAtSize:(s,z)=>({ascent:z*.7,descent:0})}
  const page={view:[0,0,595,842],rotate:0,getOperatorList:async()=>({}),commonObjs:{has:()=>true,get:()=>({name:'native'})}}
  const app={scope:{document:context.document},pdfDoc:{numPages:1,getPage:async()=>page},getPageTextContent:async()=>content,
   importedTexts:new Map([['p1-1',text]]),getPageMergedSourceIndices:()=>new Set(),getPageSourceAppearances:async()=>new Map(),
   originalPdfFontObjects:new Map(),regionEditor:{size:0,pages:()=>new Set(),has:()=>false,get:()=>null,layout:(id,t,f,base)=>base},inferFontWeight:()=> 'normal',
   getReplacementFontFamily:()=> 'serif',getReplacementMetrics:async()=>font,fontSettings:{enabled:true},mergeRecords:[]}
  const api=context.window.PDFLayout.create(app)
  api.replacementRuleCache.set(1,Promise.resolve([]))
  api.replacementCellCache.set(1,{height:842,boxes:[],edges})
  return {api,item,app}
 }
 test(`${variant}: whitespace-only guide changes retain original glyphs, without truncation`,async()=>{
  for(const [id,original,text]of guides){
   const {api}=setup(original,text),l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
   assert.equal(l.preserveNativeSource,true,id);assert.equal(l.text,original,id);assert.equal(l.incomplete,false,id)
   assert.equal((await api.collectPlainImportedEdits()).length,0,'native guides must not be removed or redrawn during export')
  }
 })
 test(`${variant}: free red note grows only as needed, ignoring unrelated header edges`,async()=>{
  const edges=[{left:36,right:123.17,top:14,bottom:14},{left:36,right:123.17,top:54,bottom:54}]
  const {api}=setup('*表示必填项字段','* indicates a required field',{edges})
  const l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
  assert.equal(l.incomplete,false);assert.equal(l.lines[0],'* indicates a required field')
  assert.equal(l.x,36);assert.equal(l.fontSize,9);assert.ok(l.width>125.99&&l.width<126.03)
 })
 test(`${variant}: actual structural changes are not mistaken for spacing changes`,async()=>{
  for(const value of ['|_|_|:|_|','|_|_|.|_|_|','changed label']){
   const {api}=setup('|_|_|:|_|_|',value),l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
   assert.notEqual(l.preserveNativeSource,true);assert.equal(l.text,value)
  }
 })
 test(`${variant}: matching enclosing row rules still constrain widening`,async()=>{
  const edges=[{left:36,right:123.17,top:70,bottom:70},{left:36,right:123.17,top:90,bottom:90}]
  const {api}=setup('*表示必填项字段','* indicates a required field',{edges})
  const l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
  assert.equal(l.incomplete,true);assert.ok(l.x+l.width<=122.671)
 })

 test(`${variant}: page borders do not consume the imported text gutter`,async()=>{
  for(const scale of [1,1.5,2]){
   const {api,app}=setup('source','Very long translated label '.repeat(30));app.getPageScale=()=>scale
   app.pdfViewer={getPageView:()=>({div:{clientLeft:9,getBoundingClientRect:()=>({left:0,right:595*scale,width:595*scale}),querySelector:()=>({getBoundingClientRect:()=>({left:9,width:595*scale-18})})}})}
   const l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
   assert.equal(l.incomplete,true)
   assert.ok(Math.abs(595*scale-((l.x+l.width)*scale+9)-10)<.001)
  }
 })
 test(`${variant}: imported overflow stops 10 screen pixels before its right neighbor at different scales`,async()=>{
  for(const scale of [1,1.5,2]){
   const other=[{str:'neighbor',fontName:'native',width:30,height:9,transform:[9,0,0,9,140,758.5]}]
   const {api,app}=setup('*表示必填项字段','* indicates a required field',{other});app.getPageScale=()=>scale
   const l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
   assert.equal(l.incomplete,true)
   assert.ok(Math.abs((140-l.x-l.width)*scale-10)<.001)
  }
 })
 test(`${variant}: widening still stops before adjacent text`,async()=>{
  const other=[{str:'neighbor',fontName:'native',width:30,height:9,transform:[9,0,0,9,140,758.5]}]
  const {api}=setup('*表示必填项字段','* indicates a required field',{other})
  const l=(await api.getPlainReplacementLayouts(1)).get('p1-1')
  assert.equal(l.incomplete,true);assert.ok(l.x+l.width<=139.401);assert.match(l.lines[0],/\.\.\.$/)
 })
}
