import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PDFRegionGroup} from '../src/modules/pdf/pdf-region-group.js'
const fixture=JSON.parse(await readFile(new URL('./fixtures/typical9-repeat-row.json',import.meta.url),'utf8'))
const templates=fixture.rows.filter(row=>fixture.sourceIds.includes(row.id))
const ids=groups=>groups.map(group=>group.map(pair=>pair.targetId).sort().join('|')).sort()
test('固定样本：典型9第2、3页三组重复表头均完整对应，编号保持各自原文',()=>{
 const before=structuredClone(fixture.rows),groups=PDFRegionGroup.match(templates,fixture.rows)
 assert.deepEqual(ids(groups),fixture.expectedTargetIds.map(group=>group.slice().sort().join('|')).sort())
 assert.deepEqual(fixture.rows,before)
})
test('固定样本：单选末块上下文仍为完整四块，前三块的后续移动不会影响原始匹配依据',()=>{
 const context=PDFRegionGroup.context('p2-44',fixture.rows)
 assert.deepEqual(context.map(row=>row.id),fixture.sourceIds)
 assert.deepEqual(ids(PDFRegionGroup.match(context,fixture.rows)),ids(PDFRegionGroup.match(templates,fixture.rows)))
})
test('诊断区分缺块、歧义和结构不符，不把无关文字计为漏配',()=>{
 const row=(id,key,x,y,size=12)=>({id,key,anchor:{x,y},role:{kind:'text',size,angle:0,lines:1}})
 const refs=[row('a','A',10,20),row('b','B',50,20),row('c','C',90,20)]
 assert.ok(PDFRegionGroup.analyze(refs,[row('x','A',10,100)]).reasons.missing)
 assert.ok(PDFRegionGroup.analyze(refs,[row('x','A',10,100),row('y','B',50,100),row('y2','B',50,100),row('z','C',90,100)]).reasons.ambiguous)
 assert.ok(PDFRegionGroup.analyze(refs,[row('x','A',10,100),row('y','Other',50,100,30),row('z','Different',90,100,30)]).reasons.structure)
 assert.deepEqual(PDFRegionGroup.analyze(refs,[row('x','Unrelated',500,500,30)]).reasons,{})
})
