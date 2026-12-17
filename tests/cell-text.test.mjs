import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFCellText} from '../src/modules/pdf/pdf-cell-text.js';
const OPS=Object.fromEntries(['save','restore','transform','constructPath','rectangle','moveTo','lineTo','closePath','curveTo','stroke','fill','endPath','beginText','setTextMatrix','setFont','setCharSpacing','setWordSpacing','setHScale','setLeading','setTextRise','moveText','setLeadingMoveText','nextLine','showText'].map((n,i)=>[n,i+1]));
function fixture(){
 const fnArray=[],argsArray=[];const add=(name,args=[])=>{fnArray.push(OPS[name]);argsArray.push(args);};
 for(let row=0;row<3;row++){
  const y=300-row*35;for(const x of [160,319.5]){add('constructPath',[[OPS.rectangle],[x,y,159.5,35]]);add('stroke');}
  add('beginText');add('setFont',['f1',12]);add('setTextMatrix',[1,0,0,1,245.5,y+12]);add('showText',[[...'研究中心编号 110'].map(unicode=>({unicode,width:unicode===' '?583.333333:unicode>='0'&&unicode<='9'?500:1000,isSpace:unicode===' '}))]);
 }
 const item={str:'研究中心编号 110',width:97,height:12,fontName:'f1',dir:'ltr',transform:[12,0,0,12,245.5,312],hasEOL:true};
 const content={items:[item],styles:{f1:{fontFamily:'serif'}}};return {ops:{fnArray,argsArray},content,item};
}
test('同一文字对象跨真实表格竖线：按字形位置拆成两块，保留字体、基线和行结束标记',()=>{
 const f=fixture(),geometry=PDFCellText.analyze(f.ops,OPS),result=PDFCellText.splitContent(f.content,geometry);
 assert.deepEqual(result.items.map(i=>i.str),['研究中心编号','110']);
 assert.equal(result.items[0].transform[4],245.5);assert.ok(Math.abs(result.items[1].transform[4]-324.5)<.001);
 assert.equal(result.items[0].width,72);assert.equal(result.items[1].width,18);
 assert.equal(result.items[0].fontName,'f1');assert.equal(result.items[1].transform[5],312);
 assert.equal(result.items[0].hasEOL,false);assert.equal(result.items[1].hasEOL,true);assert.equal(result.styles,f.content.styles);assert.equal(f.content.items.length,1);
});
test('不跨列、无描边、外框线及错误字形映射不拆；不从字符中间强行切开',()=>{
 const f=fixture(),g=PDFCellText.analyze(f.ops,OPS);
 const same=(item,g2=g)=>{const content={...f.content,items:[item]};assert.equal(PDFCellText.splitContent(content,g2).items[0],item);};
 same({...f.item,str:'标题',width:24});same({...f.item,str:'另一段内容'});same({...f.item,dir:'rtl'});same({...f.item,transform:[0,12,-12,0,245.5,312]});
 const noStroke={...f.ops,fnArray:f.ops.fnArray.map(op=>op===OPS.stroke?OPS.fill:op)};same(f.item,PDFCellText.analyze(noStroke,OPS));
 same(f.item,{...g,dividers:[{x:320,bottom:300,top:335}] ,glyphs:g.glyphs.map(g=>Math.abs(g.x-324.5)<.001?{...g,x:318}:g)});
 assert.equal(PDFCellText.splitContent(f.content,{dividers:[],glyphs:[]}),f.content);
});
test('流式文字层和JSON文字读取使用同一拆分，缓存并发读取，取消流不会影响后续翻页',async()=>{
 const f=fixture();let reads=0,ops=0;
 const page={getOperatorList:async()=>{ops++;return f.ops;},streamTextContent:()=>{reads++;return new ReadableStream({start(c){c.enqueue(f.content);c.close();}});}};
 const doc={getPage:async()=>page};PDFCellText.install(doc,OPS);PDFCellText.install(doc,OPS);
 const p=await doc.getPage(1),[a,b]=await Promise.all([p.getTextContent(),p.getTextContent()]);assert.equal(a,b);assert.equal(reads,1);assert.equal(ops,1);
 const stream=p.streamTextContent(),reader=stream.getReader();assert.deepEqual((await reader.read()).value.items.map(i=>i.str),['研究中心编号','110']);assert.equal((await reader.read()).done,true);
 await p.streamTextContent().cancel();assert.equal((await p.getTextContent()).items.length,2);
});
test('分隔线分析失败时保留原始内容，避免整页空白',async()=>{
 const f=fixture(),page={getOperatorList:async()=>{throw new Error('operator unavailable');},streamTextContent:()=>new ReadableStream({start(c){c.enqueue(f.content);c.close();}})},doc={getPage:async()=>page};
 PDFCellText.install(doc,OPS);assert.deepEqual((await(await doc.getPage(1)).getTextContent()).items,[f.item]);
});
