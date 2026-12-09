/** 批量操作预览不写入排版数据；只有确认后才允许提交。 */
export const PDFBatchPreview=Object.freeze({create:app=>{
  const {document,window}=app.scope||{document:globalThis.document,window:globalThis.window};
  const dialog=document.createElement('dialog');dialog.className='pdf-batch-review';dialog.setAttribute('aria-labelledby','batchReviewTitle');
  dialog.innerHTML='<section class="batch-review-panel"><header><h2 id="batchReviewTitle">批量应用预览</h2><button type="button" data-cancel aria-label="关闭预览">×</button></header><p data-summary></p><p class="batch-review-note">当前仅预览，尚未修改。确认后同步字号、行间距、位置及尺寸，保留各区域文字；整组未替换的区域会跳过。</p><div class="batch-review-list" tabindex="0" aria-label="匹配页面及排除原因"></div><p data-message role="status" aria-live="polite"></p><footer><button type="button" data-cancel>取消</button><button type="button" data-confirm>确认应用</button></footer></section><div class="batch-review-highlights" aria-hidden="true"></div>';
  document.body.append(dialog);
  const list=dialog.querySelector('.batch-review-list'),message=dialog.querySelector('[data-message]'),confirm=dialog.querySelector('[data-confirm]'),highlights=dialog.querySelector('.batch-review-highlights');
  let pending=null,epoch=0,located=null,paintFrame=null;
  const frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
  const targets=(page,ids)=>{
    const wanted=new Set(ids),seen=new Set();
    return [...page.querySelectorAll('[data-id]')].filter(element=>{
      const id=element.dataset.id.replace(/-replacement$/,'');if(!wanted.has(id)||seen.has(id))return false;
      const rect=element.getBoundingClientRect(),css=window.getComputedStyle(element);
      if(!rect.width||!rect.height||css.display==='none'||css.visibility==='hidden'||css.opacity==='0')return false;
      seen.add(id);return true;
    });
  };
  const paint=()=>{
    highlights.replaceChildren();
    if(!pending||!located||pending.doc!==app.pdfDoc||!located.page.isConnected)return;
    const {page,report}=located,container=app.viewerContainer?.getBoundingClientRect();
    const viewport={left:Math.max(0,container?.left||0),top:Math.max(0,container?.top||0),right:Math.min(window.innerWidth,container?.right||window.innerWidth),bottom:Math.min(window.innerHeight,container?.bottom||window.innerHeight)};
    let visible=0;
    for(const element of targets(page,report.ids)){
      const rect=element.getBoundingClientRect();
      if(rect.right<=viewport.left||rect.left>=viewport.right||rect.bottom<=viewport.top||rect.top>=viewport.bottom)continue;
      visible++;const marker=document.createElement('div');marker.className='batch-review-highlight';
      Object.assign(marker.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});highlights.append(marker);
    }
    message.textContent=report.ids.length?`第 ${report.pageNum} 页：当前可见并已高亮 ${visible} / ${report.ids.length} 个目标区域。${visible?'':'目标不在当前视野内，请重新定位。'}`:`第 ${report.pageNum} 页没有可应用区域，请查看排除原因。`;
  };
  const schedulePaint=()=>{
    if(!pending||!located||paintFrame!==null)return;
    paintFrame=window.requestAnimationFrame(()=>{paintFrame=null;paint();});
  };
  const finish=accepted=>{
    if(!pending)return;
    const state=pending;pending=null;located=null;epoch++;if(paintFrame!==null){window.cancelAnimationFrame(paintFrame);paintFrame=null;}highlights.replaceChildren();
    if(dialog.open)dialog.close();state.resolve(accepted);
  };
  const locate=async report=>{
    const state=pending,token=++epoch;located=null;highlights.replaceChildren();confirm.disabled=true;message.textContent=`正在定位第 ${report.pageNum} 页…`;
    try{
      app.pdfViewer.currentPageNumber=report.pageNum;
      const layer=await app.smartMerge.ensurePageTextLayer(report.pageNum);
      if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
      const page=layer?.closest('.page')||app.viewerDiv.querySelector(`.page[data-page-number="${report.pageNum}"]`);
      if(!page)throw new Error('页面尚未准备完成');
      const elements=targets(page,report.ids);
      if(report.ids.length&&!elements.length)throw new Error('未找到目标文字区域，请稍后重试');
      // 页中心不等于匹配位置；先滚到第一个真实目标，再等滚动与文本层布局稳定。
      (elements[0]||page).scrollIntoView({block:elements.length?'center':'start',inline:'nearest',behavior:'instant'});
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
    finish(false);list.replaceChildren();highlights.replaceChildren();message.textContent='可点击“定位”查看页面中的目标区域。';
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
