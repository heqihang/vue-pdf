import { PDFRegionHit } from './pdf-region-hit.js';
/** 批量操作预览不写入排版数据；只有确认后才允许提交。 */
export const PDFBatchPreview=Object.freeze({create:app=>{
  const {document,window}=app.scope||{document:globalThis.document,window:globalThis.window};
  const dialog=document.createElement('dialog');dialog.className='pdf-batch-review';dialog.setAttribute('aria-labelledby','batchReviewTitle');
  dialog.innerHTML='<section class="batch-review-panel"><header><h2 id="batchReviewTitle">批量应用预览</h2><button type="button" data-cancel aria-label="关闭预览">×</button></header><p data-summary></p><p class="batch-review-note">当前仅预览，尚未修改。确认后同步字号、行间距、位置及尺寸，保留各区域文字；整组未替换的区域会跳过。</p><div class="batch-review-list" tabindex="0" aria-label="匹配页面及排除原因"></div><div class="batch-review-nav" aria-label="定位匹配页面"><button type="button" data-prev>上一个</button><button type="button" data-next>下一个</button></div><p data-message role="status" aria-live="polite"></p><footer><button type="button" data-cancel>取消</button><button type="button" data-confirm>全部应用</button></footer></section><div class="batch-review-highlights" aria-hidden="true"></div>';
  document.body.append(dialog);
  const list=dialog.querySelector('.batch-review-list'),message=dialog.querySelector('[data-message]'),confirm=dialog.querySelector('[data-confirm]'),highlights=dialog.querySelector('.batch-review-highlights');
  let pending=null,epoch=0,located=null,paintFrame=null,pageObserver=null;
  const markers=new Map();
  const clearLocatedRow=()=>list.querySelector('[data-located="true"]')?.removeAttribute('data-located');
  const clearHighlights=()=>{markers.clear();highlights.replaceChildren();};
  const frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
  const targets=(page,ids)=>{
    const wanted=new Set(ids),seen=new Set();
    const result=[];
    for(const element of page.querySelectorAll('[data-id]')){
      const id=element.dataset.id.replace(/-replacement$/,'');if(!wanted.has(id)||seen.has(id))continue;
      const css=window.getComputedStyle(element),rect=PDFRegionHit.rect(element,css);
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
    if(!visible.length&&report.ids.length&&!pending.applying)message.textContent=`当前视野目标区域：0 / ${report.ids.length}，请使用定位按钮查看。`;
    else if(message.textContent.startsWith('当前视野目标区域：'))message.textContent='';
    const visibleIds=new Set(visible.map(target=>target.id));
    for(const [id,marker]of markers)if(!visibleIds.has(id)){marker.remove();markers.delete(id);}
    for(const {id,rect}of visible){
      let marker=markers.get(id);
      if(!marker){marker=document.createElement('div');marker.className='batch-review-highlight';markers.set(id,marker);highlights.append(marker);}
      marker.dataset.source=report.pageNum===pending.sourcePage?'true':'false';
      for(const [key,value]of Object.entries({left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'}))if(marker.style[key]!==value)marker.style[key]=value;
    }
  };
  const schedulePaint=()=>{
    if(!pending||!located||paintFrame!==null)return;
    paintFrame=window.requestAnimationFrame(()=>{paintFrame=null;paint();});
  };
  const finish=(accepted,error)=>{
    if(!pending)return;
    const state=pending;pending=null;located=null;pageObserver?.disconnect();clearLocatedRow();epoch++;if(paintFrame!==null){window.cancelAnimationFrame(paintFrame);paintFrame=null;}clearHighlights();
    if(dialog.open)dialog.close();if(error)state.reject(error);else state.resolve(accepted);
  };
  const previous=dialog.querySelector('[data-prev]'),next=dialog.querySelector('[data-next]');
  let destinations=[],navigationIndex=-1;
  const navigate=direction=>{
    if(!pending||pending.applying)return;
    const count=destinations.length;
    if(!count){message.textContent='暂无可定位的匹配页面。';return;}
    const index=navigationIndex<0?0:(navigationIndex+direction+count)%count;
    const target=destinations[index];
    if(target)void locate(target.report,target.details);
  };
  previous.addEventListener('click',()=>navigate(-1));
  next.addEventListener('click',()=>navigate(1));
  const locate=async (report,details)=>{
    if(!pending||pending.applying)return;
    navigationIndex=destinations.findIndex(target=>target.details===details);
    details.scrollIntoView?.({block:'nearest',inline:'nearest'});
    const state=pending,token=++epoch;located=null;pageObserver?.disconnect();clearLocatedRow();clearHighlights();message.textContent=`正在定位第 ${report.pageNum} 页…`;
    try{
      app.pdfViewer.currentPageNumber=report.pageNum;
      const layer=await app.smartMerge.ensurePageTextLayer(report.pageNum);
      if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
      // A ready text layer may still be hidden while its translated canvas
      // is being rendered. Wait for that same page before finding/highlighting
      // targets; otherwise the first click sees no visible spans.
      await app.pageTextLayerRefreshTasks?.get(report.pageNum);
      if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
      let page=layer?.closest('.page')||app.viewerDiv.querySelector(`.page[data-page-number="${report.pageNum}"]`);
      if(!page)throw new Error('页面尚未准备完成');
      if(app.importedTexts?.size||app.regionEditor?.size||page.hasAttribute('data-pdf-preview-pending')){
        await app.refreshImportedPageBackgrounds(report.pageNum);
        if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
        page=app.viewerDiv.querySelector(`.page[data-page-number="${report.pageNum}"]`)||page;
      }
      const elements=targets(page,report.ids);
      if(report.ids.length&&!elements.length)throw new Error('未找到目标文字区域，请稍后重试');
      // 页中心不等于匹配位置；先滚到第一个真实目标，再等滚动与文本层布局稳定。
      (elements[0]?.element||page).scrollIntoView({block:elements.length?'center':'start',inline:'nearest',behavior:'instant'});
      await app.yieldPdfUi();await frame();await frame();
      if(pending!==state||epoch!==token||state.doc!==app.pdfDoc)return;
      located={page,report};details.dataset.located='true';message.textContent='';
      // The viewer's event bus is recreated when another PDF is opened.
      // Observe this page so later preview completion/rebuilt spans always
      // repaint highlights, even without a scroll or another click.
      if(!pageObserver&&typeof window.MutationObserver==='function')pageObserver=new window.MutationObserver(schedulePaint);
      pageObserver?.observe(page,{subtree:true,childList:true,attributes:true,attributeFilter:['data-pdf-preview-pending','data-id','class','style']});
      paint();
    }catch(error){if(pending===state&&epoch===token)message.textContent=`无法定位第 ${report.pageNum} 页：${error.message}`;}
  };
  dialog.querySelectorAll('[data-cancel]').forEach(button=>button.addEventListener('click',()=>{if(!pending?.applying)finish(false);}));
  confirm.addEventListener('click',()=>{
    if(!pending||pending.applying)return;
    if(!pending.count){message.textContent='没有剩余目标区域可应用。';return;}
    finish(true);
  });
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!pending?.applying)finish(false);});
  dialog.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    event.preventDefault();event.stopPropagation();
    if(!pending?.applying)finish(false);
  });
  dialog.addEventListener('close',()=>{if(!dialog.open)finish(false);});
  // 页面滚动、缩放或文本层重绘后同步高亮；预览列表自身滚动不影响 PDF 高亮。
  window.addEventListener('scroll',event=>{if(!event.target?.nodeType||!dialog.contains(event.target))schedulePaint();},true);
  window.addEventListener('resize',schedulePaint);
  app.eventBus?.on('textlayerrendered',schedulePaint);app.eventBus?.on('pagerendered',schedulePaint);
  return Object.freeze({get open(){return dialog.open;},get applying(){return !!pending?.applying;},cancel:()=>finish(false),confirm({reports,count,groups=0,sourcePage,sourceIds=[],ignoredPages=new Set(),onApplyPage}){
    finish(false);destinations=[];navigationIndex=-1;list.replaceChildren();clearHighlights();message.textContent='';
    reports=[...reports.filter(row=>row.pageNum!==sourcePage),...(Number.isInteger(sourcePage)?[{pageNum:sourcePage,ids:sourceIds,issues:[]}]:[])].sort((a,b)=>a.pageNum-b.pageNum);
    const affected=reports.filter(row=>row.pageNum!==sourcePage&&row.ids.length);
    dialog.querySelector('[data-summary]').textContent=`找到 ${count} 个目标区域${groups?`（${groups} 个组合）`:''}，涉及 ${affected.length} 页。`;
    for(const report of reports){
      const isSource=report.pageNum===sourcePage;
      const details=document.createElement('div'),actionable=report.pageNum>0&&report.ids.length>0;
      details.className='batch-review-row';details.dataset.page=String(report.pageNum);if(isSource)details.dataset.source='true';
      const summary=document.createElement(actionable?'button':'span');
      if(actionable){summary.type='button';summary.dataset.jumpPage='';}
      summary.textContent=isSource?`第 ${report.pageNum} 页 · 当前页（${report.ids.length} 个所选区域）`:`第 ${report.pageNum} 页 · ${report.ids.length} 个目标区域`;
      details.append(summary);
      if(actionable){
        destinations.push({report,details});
        details.addEventListener('click',event=>{
          if(!event.target.closest('[data-apply-page],[data-ignore-page]'))void locate(report,details);
        });
        if(!isSource){
        const apply=document.createElement('button');apply.type='button';apply.textContent='应用此页';
        
        apply.dataset.applyPage='';
        apply.addEventListener('click',async()=>{
          const state=pending;
          if(!state||state.applying||apply.disabled||ignoredPages.has(report.pageNum))return;
          state.applying=true;epoch++;
          const controls=[...dialog.querySelectorAll('button:not(:disabled):not([data-prev]):not([data-next]):not([data-confirm])')];
          controls.forEach(control=>control.disabled=true);
          message.textContent=`正在应用第 ${report.pageNum} 页…`;
          try{await onApplyPage(report.pageNum);}
          catch(error){if(pending===state)finish(false,error);return;}
          if(pending!==state)return;
          state.applying=false;
          if(details.dataset.applied!=='true'){
            state.count-=report.ids.length;details.dataset.applied='true';summary.textContent+=' · 已应用';
          }
          controls.forEach(control=>control.disabled=false);ignore.disabled=true;apply.disabled=true;
          schedulePaint();
          confirm.disabled=state.count===0;
          message.textContent=`第 ${report.pageNum} 页已应用，剩余 ${state.count} 个目标区域。`;
        });
        const ignore=document.createElement('button');ignore.type='button';ignore.dataset.ignorePage='';
        const updateIgnored=()=>{
          const ignored=ignoredPages.has(report.pageNum);details.dataset.ignored=String(ignored);
          ignore.textContent=ignored?'已忽略':'忽略';ignore.setAttribute('aria-pressed',String(ignored));apply.disabled=ignored||details.dataset.applied==='true';
        };
        ignore.addEventListener('click',()=>{
          if(!pending||pending.applying||details.dataset.applied==='true')return;
          if(ignoredPages.has(report.pageNum)){ignoredPages.delete(report.pageNum);pending.count+=report.ids.length;}
          else{ignoredPages.add(report.pageNum);pending.count-=report.ids.length;}
          updateIgnored();confirm.disabled=pending.count===0;
          message.textContent=`${ignoredPages.has(report.pageNum)?'已忽略':'已重新加入'}第 ${report.pageNum} 页，剩余 ${pending.count} 个目标区域。`;
        });
        updateIgnored();details.append(ignore,apply);
        }
      }
      list.append(details);
    }
    confirm.disabled=count===0;
    if(!count)message.textContent='没有剩余目标区域可应用。';
    dialog.show();
    return new Promise((resolve,reject)=>{pending={resolve,reject,doc:app.pdfDoc,count,sourcePage};dialog.querySelector('[data-cancel]').focus();});
  }});
}});
