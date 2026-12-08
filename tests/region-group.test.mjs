import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFRegionGroup } from '../src/modules/pdf/pdf-region-group.js'

const row=(id,key,x,y)=>({id,key,anchor:{x,y}})
const templates=[row('a','eCRF',10,20),row('b','Version:',50,20),row('c','V2.0',100,20)]
test('同页重复组合按内容和相对位置匹配，排除孤立同名文字及不完整组合',()=>{
 const rows=[...templates,row('x','eCRF',210,320),row('y','Version:',250,320),row('z','V2.0',300,320),row('noise','Version:',250,520),row('partial','eCRF',510,620),row('wrong','Other',550,620)]
 const groups=PDFRegionGroup.match(templates,rows)
 assert.equal(groups.length,2)
 assert.deepEqual(groups[1].map(x=>x.targetId).sort(),['x','y','z'])
 assert.equal(groups.flat().some(x=>x.targetId==='noise'),false)
})
test('组合内重复内容一一对应，区域不会在多个组合中重复使用',()=>{
 const refs=[row('a','Yes',10,20),row('b','Yes',40,20),row('c','Yes',70,20)]
 const rows=[...refs,row('d','Yes',10,100),row('e','Yes',40,100),row('f','Yes',70,100)]
 const groups=PDFRegionGroup.match(refs,rows)
 assert.equal(groups.length,2)
 assert.equal(new Set(groups.flat().map(x=>x.targetId)).size,6)
})
test('不能区分的同名重叠区域不应用，防止误配',()=>{
 const rows=[row('x','eCRF',210,320),row('y','Version:',250,320),row('y2','Version:',250,320),row('z','V2.0',300,320)]
 assert.deepEqual(PDFRegionGroup.match(templates,rows),[])
})

test('同文忽略英文大小写、尾部分隔下划线、全半角及换行，匹配截图中的三段组合',()=>{
 const refs=[row('a','Single dose administration',38.5,735),row('b','DLT',92.5,735),row('c','Observation period(',110.5,735)]
 const rows=[...refs,row('x','Single dose administration_',38.5,217),row('y','dlt',92.5,217),row('z','observation\nperiod（',110.5,217)]
 const groups=PDFRegionGroup.match(refs,rows)
 assert.equal(groups.length,2)
 assert.deepEqual(groups[0].map(x=>x.targetId).sort(),['x','y','z'])
 assert.equal(PDFRegionGroup.key('观察 \n 期'),PDFRegionGroup.key('观察期'))
 assert.equal(PDFRegionGroup.key('\u200bObservation\u00a0period（_'),PDFRegionGroup.key('observation period('))
})

test('不会忽略数字、编号、正文单词及内部下划线的差别',()=>{
 for(const [a,b]of [['D1)_V1','D8)_V2'],['Single dose administration','Multiple dose administration'],['patient_id','patientid']]){
  assert.notEqual(PDFRegionGroup.key(a),PDFRegionGroup.key(b))
 }
})

test('三块固定文字定位后，第四块D1/V1可匹配D8/V2和D15/V3，不要求编号内容一致',()=>{
 const refs=[row('a','Single dose administration',38.5,735),row('b','DLT',92.5,735),row('c','Observation period(',110.5,735),row('d','D1)_V1',158.5,735)]
 const rows=[...refs,row('x','Single dose administration_',38.5,217),row('y','DLT',92.5,217),row('z','observation period(',110.5,217),row('v','D8）_V2',158.5,217),row('x2','Single dose administration_',38.5,457),row('y2','DLT',92.5,457),row('z2','Observation period(',110.5,457),row('v2','D15)_V3',158.5,457)]
 const groups=PDFRegionGroup.match(refs,rows)
 assert.equal(groups.length,3)
 const pairs=groups.flat();assert.equal(pairs.length,12)
 assert.ok(pairs.some(p=>p.sourceId==='d'&&p.targetId==='v'&&p.variable))
 assert.ok(pairs.some(p=>p.sourceId==='d'&&p.targetId==='v2'&&p.variable))
})

test('单项或固定锚点不足时不放宽编号；不同结构、不同正文、偏离原位置仍不匹配',()=>{
 const short=[row('a','Label',10,20),row('b','D1)_V1',50,20)]
 assert.equal(PDFRegionGroup.match(short,[row('x','Label',10,100),row('y','D8)_V2',50,100)]).length,0)
 const refs=[row('a','A',10,20),row('b','B',40,20),row('c','D1)_V1',70,20)]
 for(const bad of [row('z','X8)_V2',70,100),row('z','D8)_V2',90,100),row('z','different words',70,100)]){
  assert.equal(PDFRegionGroup.match(refs,[row('x','A',10,100),row('y','B',40,100),bad]).length,0)
 }
 assert.notEqual(PDFRegionGroup.key('D1)_V1'),PDFRegionGroup.key('D8)_V2'))
})
