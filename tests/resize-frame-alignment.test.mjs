import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { existsSync } from 'node:fs'

const htmlPath = ['../../html/pdf-region-editor.js', '../../../html/html/pdf-region-editor.js'].find(path => existsSync(new URL(path, import.meta.url)))
for (const variant of (htmlPath ? ['html', 'vue'] : ['vue'])) {
  const path = variant === 'html' ? htmlPath : '../src/modules/pdf/pdf-region-editor.js'
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const start = source.indexOf('    const resolve = async element => {')
  const end = source.indexOf('    const resolveSelection=', start)
  assert(start >= 0 && end > start)
  for (const scale of [.8, 1, 1.667, 2]) {
    for (const lockFrame of [false, true]) {
      for (const alignment of ['left', 'center', 'right']) {
        test(`${variant}: ${lockFrame ? 'locked' : 'tight'} ${alignment} frame at ${scale}x`, async () => {
          const model = { width:40, height:20, contentWidth:22, singleLine:true, lockFrame, alignment, baselineOffset:14 }
          const doc = {}, overrides = new Map()
          const element = { dataset:{ id:'p1-1' }, textContent:'○ Yes', closest:()=>({dataset:{pageNumber:'1'},getBoundingClientRect:()=>({left:0,top:0})}), getBoundingClientRect:()=>({left:100,top:200,width:40*scale,height:20*scale}) }
          const view = { viewport:{transform:[scale,0,0,-scale,0,0]} }
          const app = {pdfDoc:doc, mergeRecords:[], importedTexts:new Map(), getPlainReplacementLayouts:async()=>new Map([['p1-1',model]]), getPageScale:()=>scale, pdfViewer:{getPageView:()=>view} }
          const css = { transform:'none', fontFamily:'sans-serif' }
          const resolve = vm.runInNewContext(source.slice(start,end)+';resolve', {app,overrides,regionId:el=>el.dataset.id,getComputedStyle:()=>css})
          const info = await resolve(element)
          const expectedWidth = lockFrame ? 40 : 22
          const expectedShift = lockFrame ? 0 : alignment === 'center' ? 9 : alignment === 'right' ? 18 : 0
          assert.equal(info.frame.width, expectedWidth)
          assert.ok(Math.abs(info.frame.x*scale - (100+expectedShift*scale)) < 1e-8)
          assert.equal(!!info.boundarySourceFrame, !lockFrame)
          // Right drag edge must match the border retained by PDFOverflow.mark.
          assert.ok(Math.abs((info.frame.x+info.frame.width)*scale - (100+(expectedShift+expectedWidth)*scale)) < 1e-8)
        })
      }
    }
  }
}
