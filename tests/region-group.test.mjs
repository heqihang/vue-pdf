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
 assert.ok(groups.some(group=>group.map(x=>x.targetId).sort().join(',')==='x,y,z'))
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

test('文字仅作辅助：两块固定文字定位后，其他槽位允许任意文案，但偏离原位置不匹配',()=>{
 const short=[row('a','Label',10,20),row('b','D1)_V1',50,20)]
 assert.equal(PDFRegionGroup.match(short,[row('x','Label',10,100),row('y','随访',50,100)]).length,0)
 const refs=[row('a','A',10,20),row('b','B',40,20),row('c','Source',70,20)]
 for(const text of ['Visit completed','任意中文内容','D8)_V2','Αθήνα','—']){
  assert.equal(PDFRegionGroup.match(refs,[row('x','A',10,100),row('y','B',40,100),row('z',text,70,100)]).length,1)
 }
 assert.equal(PDFRegionGroup.match(refs,[row('x','A',10,100),row('y','B',40,100),row('z','Other',90,100)]).length,0)
 assert.notEqual(PDFRegionGroup.key('D1)_V1'),PDFRegionGroup.key('D8)_V2'))
})

const structured=(id,key,x,y,cell,size=12)=>({...row(id,key,x,y),role:{kind:'text',size,angle:0,lines:1,cell}})
const cellA={left:0,right:220,top:0,bottom:40},cellB={left:200,right:420,top:100,bottom:140}
const refs=['姓名','状态','地点','备注'].map((text,i)=>structured('s'+i,text,10+i*50,10,cellA))
const values=['Rana','Completed','Αθήνα','—'].map((text,i)=>structured('t'+i,text,210+i*50,110,cellB))

test('四块文案全部不同仍按完整位置、字号和单元格结构匹配，不依赖语言或编号格式',()=>{
 const groups=PDFRegionGroup.match(refs,[...refs,...values])
 assert.equal(groups.length,2)
 assert.ok(groups.some(group=>group.every(pair=>pair.variable)&&group.length===4))
})

test('结构不同、字号不同、缺少成员和重叠歧义不误配',()=>{
 const topology=values.map((value,i)=>({...value,role:{...value.role,cell:i===3?{left:350,right:450,top:100,bottom:140}:value.role.cell}}))
 const wrongSize=values.map(value=>({...value,role:{...value.role,size:30}}))
 for(const rows of [topology,wrongSize,values.slice(0,3),[...values,{...values[1],id:'duplicate'}]]){
  assert.equal(PDFRegionGroup.match(refs,rows).length,0)
 }
})

test('无表格的三块区域可按原始排版和几何结构匹配',()=>{
 const a=refs.slice(0,3).map(value=>({...value,role:{...value.role,cell:null}}))
 const b=values.slice(0,3).map(value=>({...value,role:{...value.role,cell:null}}))
 assert.equal(PDFRegionGroup.match(a,b).length,1)
 assert.equal(PDFRegionGroup.match(a.slice(0,2),b.slice(0,2)).length,0)
})

test('单选通过原始同排相邻区域定位，不依赖当前移动后的坐标，并隔离其他单元格和行',()=>{
 const roles=(id,text,x,y,cell=cellA)=>({...structured(id,text,x,y,cell),role:{...structured(id,text,x,y,cell).role,width:30}})
 const line=[roles('a','A',10,10),roles('b','B',45,10),roles('c','C',80,10),roles('d','Suffix',115,10)]
 const noise=[roles('other-cell','Other',150,10,cellB),roles('next-row','Other',115,40)]
 assert.deepEqual(PDFRegionGroup.context('d',[...line,...noise]).map(row=>row.id),['a','b','c','d'])
 assert.deepEqual(PDFRegionGroup.context('missing',line),[])
 assert.deepEqual(PDFRegionGroup.context('a',[line[0]]),[])
})
