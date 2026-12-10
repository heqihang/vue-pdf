/** 批量操作预览不写入排版数据；只有确认后才允许提交。 */
export const PDFBatchPreview=Object.freeze({create:app=>{
  const {document,window}=app.scope||{document:globalThis.document,window:globalThis.window};
  const dialog=document.createElement('dialog');dialog.className='pdf-batch-review';dialog.setAttribute('aria-labelledby','batchReviewTitle');
  dialog.innerHTML='<section class="batch-review-panel"><header><h2 id="batchReviewTitle">批量应用预览</h2><button type="button" data-cancel aria-label="关闭预览">×</button></header><p data-summary></p><p class="batch-review-note">当前仅预览，尚未修改。确认后同步字号、行间距、位置及尺寸，保留各区域文字；整组未替换的区域会跳过。</p><div class="batch-review-list" tabindex="0" aria-label="匹配页面及排除原因"></div><p data-message role="status" aria-live="polite"></p><footer><button type="button" data-cancel>取消</button><button type="button" data-confirm>确认应用</button></footer></section><div class="batch-review-highlights" aria-hidden="true"></div>';
  document.body.append(dialog);
  const list=dialog.querySelector('.batch-review-list'),message=dialog.querySelector('[data-message]'),confirm=dialog.querySelector('[data-confirm]'),highlights=dialog.querySelector('.batch-review-highlights');
  let pending=null,epoch=0,located=null,paintFrame=null;
  const markers=new Map();
  const clearHighlights=()=>{markers.clear();highlights.replaceChildren();};
  const frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
  const targets=(page,ids)=>{
    const wanted=new Set(ids),seen=new Set();
    const result=[];
    for(const element of page.querySelectorAll('[data-id]')){
      const id=element.dataset.id.replace(/-replacement$/,'');if(!wanted.has(id)||seen.has(id))continue;
      const rect=element.getBoundingClientRect(),css=window.getComputedStyle(element);
      if(!rect.width||!rect.height||css.display==='none'||css.visibility==='hidden'||css.opacity==='0')continue;
      seen.add(id);result.push({id,element,rect});
    }
    return result;
  };
  const paint=()=>{
    if(!pending||!located||pending.doc!==app.pdfDoc||!located.page.isConnected){clearHighlights();return;}
    const {page,report}=located,container=app.viewerContainer?.getBoundingClientRect();
    const viewport={left:Math.max(0,container?.left||0),top:Math.max(0,container?.top||0),right:Math.min(window.innerWidth,container?.right||window.innerWidth),bottom:Math.min(window.innerHeight,container?.bottom||window.innerHeight)};
    // 先读取所有目标的几何数据，再更新样式；滚动时复用高亮节点。
    const visible=targets(page,report.ids).filter(({rect})=>rect.right>viewport.left&&rect.left<viewport.right&&rect.bottom>viewport.top&&rect.top<viewport.bottom);
    const visibleIds=new Set(visible.map(target=>target.id));
    for(const [id,marker]of markers)if(!visibleIds.has(id)){marker.remove();markers.delete(id);}
    for(const {id,rect}of visible){
      let marker=markers.get(id);
      if(!marker){marker=document.createElement('div');marker.className='batch-review-highlight';markers.set(id,marker);highlights.append(marker);}
      for(const [key,value]of Object.entries({left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'}))if(marker.style[key]!==value)marker.style[key]=value;
    }
    const text=report.ids.length?`第 ${report.pageNum} 页：当前可见并已高亮 ${visible.length} / ${report.ids.length} 个目标区域。${visible.length?'':'目标不在当前视野内，请重新定位。'}`:`第 ${report.pageNum} 页没有可应用区域，请查看排除原因。`;
    if(message.textContent!==text)message.textContent=text;
  };
  const schedulePaint=()=>{
    if(!pending||!located||paintFrame!==null)return;
    paintFrame=window.requestAnimationFrame(()=>{paintFrame=null;paint();});
  };
  const finish=accepted=>{
    if(!pending)return;
    const state=pending;pending=null;located=null;epoch++;if(paintFrame!==null){window.cancelAnimationFrame(paintFrame);paintFrame=null;}clearHighlights();
    if(dialog.open)dialog.close();state.resolve(accepted);
  };
  const locate=async report=>{
    const state=pending,token=++epoch;located=null;clearHighlights();confirm.disabled=true;message.textContent=`正在定位第 ${report.pageNum} 页…`;
    try{
      app.pdfViewer.currentPageNumber=report.pageNum;
      const layer=await app.smartMerge.ensurePageTextLayer(report.pageNum);
      if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
      const page=layer?.closest('.page')||app.viewerDiv.querySelector(`.page[data-page-number="${report.pageNum}"]`);
      if(!page)throw new Error('页面尚未准备完成');
      const elements=targets(page,report.ids);
      if(report.ids.length&&!elements.length)throw new Error('未找到目标文字区域，请稍后重试');
      // 页中心不等于匹配位置；先滚到第一个真实目标，再等滚动与文本层布局稳定。
      (elements[0]?.element||page).scrollIntoView({block:elements.length?'center':'start',inline:'nearest',behavior:'instant'});
      await app.yieldPdfUi();await frame();await frame();
      if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
      located={page,report};paint();
    }catch(error){if(pending===state&&epoch===token)message.textContent=`无法定位第 ${report.pageNum} 页：${error.message}`;}
    finally{if(pending===state&&epoch===token)confirm.disabled=!state.count;}
  };
  dialog.querySelectorAll('[data-cancel]').forEach(button=>button.addEventListener('click',()=>finish(false)));
  confirm.addEventListener('click',()=>{if(!confirm.disabled)finish(true);});
  dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
  dialog.addEventListener('close',()=>{if(!dialog.open)finish(false);});
  // 页面滚动、缩放或文本层重绘后同步高亮；预览列表自身滚动不影响 PDF 高亮。
  window.addEventListener('scroll',event=>{if(!event.target?.nodeType||!dialog.contains(event.target))schedulePaint();},true);
  window.addEventListener('resize',schedulePaint);
  app.eventBus?.on('textlayerrendered',schedulePaint);app.eventBus?.on('pagerendered',schedulePaint);
  return Object.freeze({get open(){return dialog.open;},cancel:()=>finish(false),confirm({reports,count,groups=0}){
    finish(false);list.replaceChildren();clearHighlights();message.textContent='可点击“定位”查看页面中的目标区域。';
    const affected=reports.filter(row=>row.ids.length);
    dialog.querySelector('[data-summary]').textContent=`找到 ${count} 个目标区域${groups?`（${groups} 个组合）`:''}，涉及 ${affected.length} 页。`;
    for(const report of reports){
      const details=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent=`第 ${report.pageNum} 页 · ${report.ids.length} 个目标区域${report.skipped?` · ${report.skipped} 个原文组合已跳过`:''}`;
      details.append(summary);details.open=!!report.ids.length||reports.length===1;
      if(report.ids.length){const text=document.createElement('p');text.textContent=report.texts.slice(0,3).map(text=>String(text).slice(0,65)).join(' / ');details.append(text);}
      const reasons=document.createElement('ul');
      for(const issue of report.issues){const li=document.createElement('li');li.textContent=issue;reasons.append(li);}details.append(reasons);
      if(report.pageNum>0){const button=document.createElement('button');button.type='button';button.textContent='定位此页';button.addEventListener('click',()=>void locate(report));details.append(button);}
      list.append(details);
    }
    confirm.disabled=!count;dialog.showModal();
    return new Promise(resolve=>{pending={resolve,doc:app.pdfDoc,count};dialog.querySelector('[data-cancel]').focus();});
  }});
}});
