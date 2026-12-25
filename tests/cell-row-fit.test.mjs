import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const fixture=JSON.parse(await readFile(new URL('./fixtures/last-page-row-lines.json',import.meta.url),'utf8'))
for(const variant of ['html','vue']){
 let layout,editor
 try{layout=await readFile(new URL(variant==='html'?'../../html/pdf-layout.js':'../src/modules/pdf/pdf-layout.js',import.meta.url),'utf8');editor=await readFile(new URL(variant==='html'?'../../html/pdf-region-editor.js':'../src/modules/pdf/pdf-region-editor.js',import.meta.url),'utf8')}catch{continue}
 const a=layout.indexOf('const replacementRuleCache'),b=layout.indexOf('const paragraphRuleShifts',a)
 const cells=new Function('app','pdfjsLib',layout.slice(a,b)+';return {getReplacementCell,replacementCellCache}')({}, {})
 test(`${variant}: actual last-page segmented lines bound each of the three reported labels`,()=>{
  cells.replacementCellCache.set(1933,structuredClone(fixture))
  for(const row of fixture.labels){const cell=cells.getReplacementCell(1933,row.left,row.right,row.baseline);assert.equal(cell.top,row.rowTop,row.id);assert.equal(cell.bottom,row.rowBottom,row.id)}
 })
 test(`${variant}: broken lines are not bridged across wide gaps; inner rectangles retain boundaries`,()=>{
  const outer={left:0,right:100,top:0,bottom:100}
  cells.replacementCellCache.set(1,{height:100,boxes:[outer],edges:[{left:0,right:40,top:50,bottom:50},{left:60,right:100,top:50,bottom:50}]})
  assert.equal(cells.getReplacementCell(1,45,55,25).top,0)
  cells.replacementCellCache.set(2,{height:100,boxes:[outer,{left:10,right:30,top:10,bottom:30}],edges:[]})
  assert.deepEqual(cells.getReplacementCell(2,12,25,80),{left:10,right:30,top:10,bottom:30})
 })
 test(`${variant}: a complete green frame touching a row line remains eligible for smart fitting`,()=>{
  cells.replacementCellCache.set(1933,structuredClone(fixture))
  const page={dataset:{pageNumber:'1933'},getBoundingClientRect:()=>({left:0,right:595,top:0,bottom:842})},layer={getBoundingClientRect:()=>({left:0,top:0,height:842})};let height=40;
  const element={dataset:{},closest:selector=>selector==='.page'?page:layer,getBoundingClientRect:()=>({left:42,right:217,top:340,bottom:340+height,width:175,height})};
  const na=editor.indexOf('    const needsSmartFit='),nb=editor.indexOf('    // Right first',na);
  const needs=new Function('app','PDFRegionHit','getComputedStyle',editor.slice(na,nb)+';return needsSmartFit')({getPageScale:()=>1,overflowApi:{getLayout:()=>({baselineOffset:9.6})},getReplacementCell:cells.getReplacementCell},{rect:el=>el.getBoundingClientRect()},()=>({fontSize:'12px'}));
  assert.equal(needs(element),true);height=18;assert.equal(needs(element),false);
 })
 const font={widthOfTextAtSize:(s,z)=>[...s].length*z*.6,heightAtSize:(z,o)=>z*(o?.descender===false?.8:1),inkBoundsAtSize:(_,z)=>({ascent:z*.72,descent:z*.2})}
 const la=layout.indexOf('const normalizePdfVectorText'),lb=layout.indexOf('const layoutPdfVectorText',la)
 const layoutText=new Function('app',layout.slice(la,lb)+';return layoutFixedPdfText')({mergeApi:{tokenizeTextForWrap:s=>s.match(/\s+|\S+/g)||[]}})
 const ca=editor.indexOf('    const chooseSmartFit='),cb=editor.indexOf('    const smartFitRegion=',ca)
 const api=new Function('app','limits',editor.slice(ca,cb)+';return {planSmartFit,getSmartFitDimensions,overlapExtent}')({layoutFixedPdfText:layoutText},{fontSize:[1,200]})
 const pa=editor.indexOf('        const placement=c=>{',cb),pb=editor.indexOf('        let best=',pa)
 const fit=(text,{frameHeight=12,scale=1}={})=>{
  const row=fixture.labels[0],origin={left:row.left*scale,top:340*scale},frame={x:row.left,top:340,width:175,height:frameHeight,singleLine:frameHeight<=12},style={fontSize:12,lineHeight:14.4,positionBaseline:9.6}
  const safeTop=row.rowTop*scale+2,safeBottom=row.rowBottom*scale-2,safeLeft=36*scale+1,safeRight=(row.left+175)*scale;
  const beforeBox={left:origin.left,right:origin.left+175*scale,top:origin.top-2,bottom:origin.top+frameHeight*scale};
  const placement=new Function('origin','scale','safeTop','safeBottom','safeLeft','safeRight','beforeBox','element','obstacles','overlapExtent',editor.slice(pa,pb)+';return placement')(origin,scale,safeTop,safeBottom,safeLeft,safeRight,beforeBox,{dataset:{}},[],api.overlapExtent);
  const dimensions=api.getSmartFitDimensions({frame,origin,scale,obstacles:[],maxRight:safeRight,maxBottom:safeBottom});
  for(const d of dimensions)d.upRoom=Math.max(0,(origin.top-safeTop-2)/scale);
  const best=api.planSmartFit({base:{},text,frame,style,font,dimensions,leftRoom:0,accept:c=>placement(c)!==null});
  assert(best,'must find a complete fit inside the row');
  const shift=placement(best),result=layoutText(text,font,best.size,best.leading,best.width,best.height,{singleLine:best.singleLine,baselineOffset:best.autoBaseline?undefined:style.positionBaseline*best.size/style.fontSize});
  assert.equal(result.incomplete,false);assert(origin.top-shift*scale-2>=safeTop-.11);assert(origin.top-shift*scale+best.height*scale<=safeBottom+.11);
  return {best,dimensions};
 }
 test(`${variant}: reported label wraps inside its own row with clearance at multiple scales`,()=>{
  for(const scale of [.8,1,1.667,2])for(const text of fixture.labels.map(row=>row.text))fit(text,{scale});
 })
 test(`${variant}: font shrinks when full text cannot fit even after using safe row space`,()=>{
  const {best,dimensions}=fit('Lower limit of reference range with additional laboratory measurement details',{frameHeight:40});
  assert(best.size<12);assert(best.size>=1);assert(best.height<40);assert(dimensions.every(d=>d.height<40));
 })
}
