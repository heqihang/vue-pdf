
/** 保存独立的编辑工程：原 PDF 二进制 + 可恢复的数据模型，不保存 DOM 或栅格截图。 */

  const magic='PDFMERGE',maxPdf=100*1024*1024,maxMetadata=32*1024*1024;
  const recordKeys=['pageNum','spanIndices','sourceIndices','dataId','mergedText','_initialText','originalLines','preserveSourceAppearance','auditRowFrame','textAlign','leftPt','topPt','widthPt','heightPt','fontSizePt','cssFontSize','fontFamily','importedFontFamily','fontWeight','fontName','originalFontName','fontColor','lineHeightPt','scaleX','fitScale','isEdited','savedSpans','absorbedMergeRecords','importFrameBottomGap','importFrameDecoration'];
  const copyRecord=record=>Object.fromEntries(recordKeys.filter(key=>record[key]!==undefined).map(key=>[key,key==='absorbedMergeRecords'?record[key].map(copyRecord):record[key]]));
  const fail=()=>{throw new Error('保存文件内容无效或已损坏，请选择“保存页面”下载的文件。');};
  const validId=(id,pages)=>typeof id==='string'&&/^p\d+-[\w-]+$/.test(id)&&+id.match(/^p(\d+)/)[1]>0&&+id.match(/^p(\d+)/)[1]<=pages;
  const validate=state=>{
    if(!state||state.format!=='pdf-merge-session'||typeof state.fileName!=='string'||!Number.isInteger(state.pageCount)||state.pageCount<1||state.pageCount>100000)fail();
    const array=value=>{if(!Array.isArray(value)||value.length>200000)fail();return value;};
    const seen=new Set();let count=0;
    const records=(values,depth=0)=>{
      if(depth>32)fail();
      for(const record of array(values)){
        if(++count>200000||!record||!Number.isInteger(record.pageNum)||record.pageNum<1||record.pageNum>state.pageCount||!validId(record.dataId,state.pageCount)||!record.dataId.startsWith(`p${record.pageNum}-`)||seen.has(record.dataId)||typeof record.mergedText!=='string')fail();
        seen.add(record.dataId);
        for(const key of ['leftPt','topPt','widthPt','heightPt','fontSizePt','lineHeightPt'])if(!Number.isFinite(record[key])||Math.abs(record[key])>1e7)fail();
        if(record.widthPt<=0||record.heightPt<=0||record.fontSizePt<=0||record.lineHeightPt<=0)fail();
        if(record.importFrameBottomGap!==undefined&&(!Number.isFinite(record.importFrameBottomGap)||record.importFrameBottomGap<0||record.importFrameBottomGap>16))fail();
        if(record.importFrameDecoration!==undefined&&(!Array.isArray(record.importFrameDecoration)||record.importFrameDecoration.length!==4||record.importFrameDecoration.some(value=>!Number.isFinite(value)||Math.abs(value)>1e6)))fail();
        for(const key of ['scaleX','fitScale','cssFontSize'])if(record[key]!==undefined&&(!Number.isFinite(record[key])||record[key]<=0))fail();
        for(const key of ['fontFamily','importedFontFamily','fontWeight','fontName','originalFontName','fontColor','textAlign','_initialText'])if(record[key]!==undefined&&typeof record[key]!=='string')fail();
        for(const key of ['spanIndices','sourceIndices'])for(const index of array(record[key]||[]))if(!Number.isInteger(index)||index<(key==='spanIndices'?0:1))fail();
        if(record.originalLines!==undefined&&array(record.originalLines).some(line=>typeof line!=='string'))fail();
        for(const span of array(record.savedSpans||[]))if(!span||typeof span.textContent!=='string'||typeof span.style!=='string'||typeof span.className!=='string'||!span.dataset||Object.values(span.dataset).some(value=>typeof value!=='string'))fail();
        records(record.absorbedMergeRecords||[],depth+1);
      }
    };
    records(state.merges);
    const pairs=(values,check)=>{const ids=new Set();for(const row of array(values)){if(!Array.isArray(row)||row.length!==2||!validId(row[0],state.pageCount)||ids.has(row[0])||!check(row[1]))fail();ids.add(row[0]);}};
    pairs(state.texts,value=>typeof value==='string');
    if(state.outlineTexts!==undefined){
      const ids=new Set();
      for(const pair of array(state.outlineTexts)){
        if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||!/^outline(?:-[1-9]\d*)+$/.test(pair[0])||ids.has(pair[0])||typeof pair[1]!=='string')fail();
        ids.add(pair[0]);
      }
    }
    if(state.boundaryFrames!==undefined)pairs(state.boundaryFrames,value=>value&&typeof value.key==='string'&&value.key.length<65536&&Array.isArray(value.frame)&&value.frame.length===4&&value.frame.every(n=>Number.isFinite(n)&&Math.abs(n)<100)&&value.frame[2]>0&&value.frame[3]>0);
    if(!state.regions)fail();
    pairs(state.regions.overrides,value=>{
      if(!value||typeof value!=='object')return false;
      for(const [key,min,max]of [['fontSize',1,200],['lineHeight',1,300],['letterSpacing',-5,30],['wordSpacing',-5,40]])if(!Number.isFinite(value[key])||value[key]<min||value[key]>max)return false;
      const frame=value.frame;if(!frame)return true;
      for(const key of ['x','top','offsetX','offsetY','width','height'])if(frame[key]!==undefined&&(!Number.isFinite(frame[key])||Math.abs(frame[key])>1e7))return false;
      return !(frame.width!==undefined&&frame.width<=0||frame.height!==undefined&&frame.height<=0);
    });
    for(const id of array(state.regions.edited))if(!validId(id,state.pageCount))fail();
    if(!state.fonts||!['simsun','nsimsun','sans-serif','times-new-roman'].includes(state.fonts.chinese)||!['simsun','nsimsun','sans-serif','times-new-roman'].includes(state.fonts.other))fail();
    if(typeof state.locked!=='boolean'||!Number.isInteger(state.page)||state.page<1||state.page>state.pageCount||!Number.isFinite(state.zoom)||state.zoom<25||state.zoom>500)fail();
    return state;
  };
  const encode=(state,pdf)=>{
    validate(state);
    const metadata=new TextEncoder().encode(JSON.stringify(state));
    if(metadata.length>maxMetadata||pdf.byteLength>maxPdf)throw new Error('保存内容超出限制（原 PDF 最大 100MB）。');
    const header=new Uint8Array(12);header.set(new TextEncoder().encode(magic));new DataView(header.buffer).setUint32(8,metadata.length,true);
    return new Blob([header,metadata,pdf],{type:'application/octet-stream'});
  };
  const decode=async file=>{
    if(file.size<17||file.size>maxPdf+maxMetadata+12)fail();
    const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
    if(new TextDecoder().decode(header.slice(0,8))!==magic)fail();
    const length=new DataView(header.buffer).getUint32(8,true),pdfSize=file.size-12-length;
    if(!length||length>maxMetadata||pdfSize<5||pdfSize>maxPdf)fail();
    const state=validate(JSON.parse(await file.slice(12,12+length).text()));
    const pdf=await file.slice(12+length).arrayBuffer();
    if(!new TextDecoder().decode(new Uint8Array(pdf,0,Math.min(1024,pdf.byteLength))).includes('%PDF-'))fail();
    return {state,pdf};
  };
  // PDF.js can reset a view or cancel its text layer while history is restored.
  // Drive the current view instead of polling a stale renderingDone forever.
  const settleHistoryPage=async(app,scope,{timeout=15000,interval=25}={})=>{
    const doc=app.pdfDoc,number=app.pdfViewer.currentPageNumber;
    const release=app.smartMerge.enableMergeFrameScheduler();
    let view,queue,drawError,deadline=Date.now()+timeout,recovered=false;
    const releaseView=()=>{if(view)view.renderingQueue=queue;};
    const attach=next=>{releaseView();view=next;queue=view.renderingQueue;view.renderingQueue=null;drawError=null;};
    try{
      for(;;){
        if(doc!==app.pdfDoc)throw new Error('PDF 已切换，请在新文件加载完成后重试。');
        const next=app.pdfViewer.getPageView(number-1);
        if(!next)throw new Error('无法获取待恢复的页面，请重试。');
        if(next!==view)attach(next);
        if(!view.pdfPage)view.setPdfPage(await doc.getPage(number));
        if(view.renderingState===0){
          drawError=null;
          const drawingView=view;
          Promise.resolve(view.draw()).catch(error=>{if(view===drawingView)drawError=error;});
        }
        if(view.renderingState===2)view.resume?.();
        const text=view.textLayer;
        const cancelledText=view.renderingState===3&&text&&!text.renderingDone&&
          Object.prototype.hasOwnProperty.call(text,'textLayerRenderTask')&&!text.textLayerRenderTask;
        if(view.renderingState===3&&(!view.textLayer||view.textLayer.renderingDone))return;
        if(drawError||cancelledText||Date.now()>=deadline){
          if(recovered)throw drawError||new Error('页面渲染未能完成，请重新尝试撤销或重做。');
          if(drawError&&drawError.name!=='RenderingCancelledException')throw drawError;
          recovered=true;drawError=null;deadline=Date.now()+timeout;
          view.reset();
          continue;
        }
        await new Promise(resolve=>scope.setTimeout(resolve,interval));
      }
    }finally{releaseView();release();}
  };
  const afterHistoryPaint=scope=>new Promise(resolve=>{
    let frame,timer;
    const done=()=>{scope.clearTimeout(timer);if(frame!=null)scope.cancelAnimationFrame(frame);resolve();};
    // A hidden tab has no animation frames. Do not hold the history lock for it.
    timer=scope.setTimeout(done,100);
    frame=scope.requestAnimationFrame(done);
  });
  export const PDFSession =Object.freeze({create:app=>{
const scope = app.scope;
const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
    const saveButton=document.getElementById('saveMergeBtn'),restoreButton=document.getElementById('restoreMergeBtn'),input=document.getElementById('mergeSessionInput');
    const dialog=document.createElement('dialog');dialog.className='pdf-font-dialog';dialog.setAttribute('aria-label','保存或恢复页面进度');dialog.textContent='正在处理合并进度，请稍候…';dialog.addEventListener('cancel',event=>event.preventDefault());document.body.append(dialog);
    const undoButton=document.getElementById('undoBtn'),redoButton=document.getElementById('redoBtn');
    const controls=[undoButton.closest('.toolbar'),app.viewerContainer].filter(Boolean);
    const historyButtons=[undoButton,redoButton];
    const historyBadges=historyButtons.map(button=>button.querySelector('.history-count'));
    const loading=document.createElement('div');
    loading.className='history-loading';loading.hidden=true;loading.setAttribute('role','status');loading.setAttribute('aria-live','polite');
    loading.innerHTML='<div class="history-loading-card"><div class="loading-spinner" aria-hidden="true"></div><span>正在恢复页面…</span></div>';
    document.body.append(loading);
    const waitForPage=async()=>{
      const doc=app.pdfDoc,number=app.pdfViewer.currentPageNumber;
      await settleHistoryPage(app,app.scope);
      if(doc!==app.pdfDoc)throw new Error('PDF 已切换');
      await app.pageTextLayerRefreshTasks.get(number);
      if(app.importedTexts.size||app.regionEditor.size)await app.refreshImportedPageBackgrounds(number);
      app.regionEditor.refresh();app.overflowApi.scan();
      await afterHistoryPaint(app.scope);
    };
    const past=[],future=[],keys=['merges','texts','regions','fonts','locked'];
    let busy=false,replaying=false,active=null,geometryEntry=null,geometryDeadline=0;
    const sealGeometry=()=>{geometryEntry=null;geometryDeadline=0;};
    const updateHistory=()=>{
      undoButton.disabled=busy||!!active||!past.length;
      redoButton.disabled=busy||!!active||!future.length;
      undoButton.title=past.length?'撤销：'+past.at(-1).label:'没有可撤销的操作';
      redoButton.title=future.length?'重做：'+future.at(-1).label:'没有可重做的操作';
      [past.length,future.length].forEach((count,index)=>{
        historyBadges[index].textContent=String(count);
        historyButtons[index].setAttribute('aria-label',index===0
          ? '上一步，可撤销 '+count+' 次'
          : '下一步，可重做 '+count+' 次');
      });
    };
    const resetHistory=()=>{
      if(replaying)return;
      past.length=future.length=0;sealGeometry();
      const transaction=active;active=null;transaction?.settle();
      updateHistory();
    };
    const idle=()=>{
      if(busy||active||app.loadingOverlay?.classList.contains('show')||app.smartMerge.running||app.jsonFileInput.dataset.importing||app.regionEditor.editing||app.regionResize.dragging||app.mergeSelecting||(app.downloadBtn.disabled&&!app.exportedPdf))throw new Error('当前操作尚未完成，请完成后再保存或恢复。');
    };
    const capture=(clone=true)=>{
      if(!app.pdfDoc||!app.pdfBuffer)throw new Error('请先上传 PDF 文件。');
      const page=app.pdfViewer.currentPageNumber||1,rect=app.getPageDiv(page)?.getBoundingClientRect(),container=app.viewerContainer.getBoundingClientRect();
      const state={format:'pdf-merge-session',savedAt:new Date().toISOString(),fileName:app.currentFileName,pageCount:app.pdfDoc.numPages,
        boundaryFrames:app.boundaryFrames.snapshot(),merges:app.mergeRecords.map(copyRecord),texts:[...app.importedTexts],regions:app.regionEditor.snapshot(),fonts:app.fontSettings.snapshot(),locked:app.mergeApi.unmergeLocked,
        page,zoom:app.currentZoom,scroll:rect?{x:(container.left-rect.left)/(rect.width||1),y:(container.top-rect.top)/(rect.height||1)}:null,
        boundaries:app.viewerContainer.classList.contains('show-span-boundaries'),mergeMode:app.mergeMode,unmergeMode:app.unmergeMode};
      if(clone)state.outlineTexts=app.outline.snapshotTranslations();
      return clone?JSON.parse(JSON.stringify(state)):state;
    };
    const captureHistory=()=>{
      const state=capture(false);
      for(const key of keys)state[key]=JSON.stringify(state[key]);
      return state;
    };
    const expand=state=>Object.assign({...state},Object.fromEntries(keys.map(key=>[key,JSON.parse(state[key])])));
    const begin=(label,{recordUnchanged=false}={})=>{
      // A smart-merge run owns all of its internal paragraph merges.
      if(active||replaying||!app.pdfDoc)return ()=>{};
      sealGeometry();
      const doc=app.pdfDoc,before=captureHistory();
      let settle;
      const done=new Promise(resolve=>{settle=resolve;});
      const transaction={done,settle};active=transaction;updateHistory();
      return (commit=true)=>{
        if(active!==transaction)return;
        try{
          if(!commit||doc!==app.pdfDoc)return;
          const after=captureHistory();
          if(!recordUnchanged&&keys.every(key=>before[key]===after[key]))return;
          past.push({before,after,label});future.length=0;
        }finally{active=null;settle();updateHistory();}
      };
    };
    // All geometry edits within the same one-second quiet period form one step,
    // even if the user switches regions or mixes moving and resizing.
    const recordGeometry=(id,label,before,after)=>{
      if(active||replaying||!app.pdfDoc)return;
      const now=Date.now();
      if(!geometryEntry||now>=geometryDeadline||past.at(-1)!==geometryEntry){
        geometryEntry={geometry:[],label};past.push(geometryEntry);
      }
      const change=geometryEntry.geometry.find(change=>change.id===id);
      if(change)change.after=after;
      else geometryEntry.geometry.push({id,before,after});
      if(geometryEntry.label!==label)geometryEntry.label='调整区域';
      geometryDeadline=now+1000;future.length=0;updateHistory();
    };
    const whenHistoryIdle=()=>active?.done??Promise.resolve();
    const rebindFonts=async records=>{
      const pages=new Map();
      for(const record of records){if(!pages.has(record.pageNum))pages.set(record.pageNum,[]);pages.get(record.pageNum).push(record);}
      let index=0;
      for(const [pageNum,rows]of pages){
        if(index++%8===0)await app.yieldPdfUi();
        const content=await app.getPageTextContent(pageNum),names=Object.keys(content?.styles||{});
        const rename=text=>typeof text==='string'?text.replace(/g_d\d+_(f\w+)/g,(old,suffix)=>names.find(name=>name.endsWith(`_${suffix}`))||old):text;
        const visit=record=>{
          for(const key of ['fontFamily','fontName'])record[key]=rename(record[key]);
          record.importedFontFamily='';
          for(const span of record.savedSpans||[])span.style=rename(span.style);
          for(const child of record.absorbedMergeRecords||[])visit(child);
        };
        rows.forEach(visit);
      }
    };
    const apply=async({state,pdf},showBoundaries=!!state.boundaries,firstPage=false)=>{
      await app.loadPdf(pdf.slice(0),state.fileName,undefined,{quiet:replaying});
      if(!app.pdfDoc||app.pdfDoc.numPages!==state.pageCount)throw new Error('保存文件中的 PDF 与进度不匹配。');
      app.outline.applyTranslations(new Map(state.outlineTexts || []));
      app.mergeRecords=state.merges.map(copyRecord);app.mergeRecordSerial=0;
      // 被吸收的旧合并也保留编号，后续取消合并再合并不会出现重复 ID。
      const serial=records=>{for(const record of records){app.mergeRecordSerial=Math.max(app.mergeRecordSerial,Number(/-m(\d+)$/.exec(record.dataId)?.[1])||0);serial(record.absorbedMergeRecords||[]);}};serial(app.mergeRecords);
      app.importedTexts=new Map(state.texts);app.fontSettings.restore(state.fonts);app.regionEditor.restore(state.regions);app.boundaryFrames.restore(state.boundaryFrames);
      app.mergeApi.unmergeLocked=state.locked;app.applyZoom(state.zoom);
      await rebindFonts(app.mergeRecords);
      const edited=app.importedTexts.size||app.regionEditor.size;
      if(edited){app.invalidateImportedBackground();await app.prepareImportedReplacementLayouts();}
      app.refreshMergeCovers();app.assignContentDataIds();
      if(edited){
        // A full-document font change needs only the current page painted now.
        // Remaining pages already carry their font state and refresh on demand.
        app.applyImportedTexts(undefined,{deferBackground:!!app.fontSettings.allText});
        await app.refreshImportedPageBackgrounds(app.fontSettings.allText?(firstPage?1:state.page):undefined,{layoutsPrepared:!!app.fontSettings.allText});
      }
      app.regionEditor.refresh();app.overflowApi.scan();app.updateUnmergeBtn();app.updateImportJsonBtn();
      app.setSpanBoundariesVisible(showBoundaries);
      if(!state.locked&&state.mergeMode)app.toggleMergeMode();
      else if(!state.locked&&state.unmergeMode)app.toggleUnmergeMode();
      const targetPage=firstPage?1:state.page;
      app.pdfViewer.currentPageNumber=targetPage;app.pdfViewer.scrollPageIntoView({pageNumber:targetPage});app.pageInput.value=targetPage;
      const page=app.getPageDiv(targetPage),rect=page?.getBoundingClientRect(),container=app.viewerContainer.getBoundingClientRect();
      if(firstPage){app.viewerContainer.scrollTop=0;app.viewerContainer.scrollLeft=0;}
      else if(rect&&state.scroll&&Number.isFinite(state.scroll.x)&&Number.isFinite(state.scroll.y)){
        app.viewerContainer.scrollLeft+=rect.left-container.left+state.scroll.x*rect.width;
        app.viewerContainer.scrollTop+=rect.top-container.top+state.scroll.y*rect.height;
      }
    };
    const canRestoreInPlace=state=>state.zoom===app.currentZoom
      &&state.locked===app.mergeApi.unmergeLocked
      &&JSON.stringify(state.texts)===JSON.stringify([...app.importedTexts])
      &&JSON.stringify(state.fonts)===JSON.stringify(app.fontSettings.snapshot());
    const restoreInPlace=async state=>{
      const current=app.mergeRecords,doc=app.pdfDoc;
      app.boundaryFrames.restore(state.boundaryFrames);
      const mergesChanged=JSON.stringify(current.map(copyRecord))!==JSON.stringify(state.merges);
      const oldRegions=app.regionEditor.snapshot(),pages=new Set();
      const before=new Map(oldRegions.overrides),after=new Map(state.regions.overrides);
      for(const id of new Set([...before.keys(),...after.keys()])){
        if(JSON.stringify(before.get(id))!==JSON.stringify(after.get(id)))pages.add(Number(/^p(\d+)-/.exec(id)?.[1]));
      }
      if(mergesChanged){
        const oldPages=new Map(),newPages=new Map();
        for(const [rows,map]of [[current.map(copyRecord),oldPages],[state.merges,newPages]]){
          for(const record of rows){if(!map.has(record.pageNum))map.set(record.pageNum,[]);map.get(record.pageNum).push(record);}
        }
        for(const pageNum of new Set([...oldPages.keys(),...newPages.keys()])){
          if(JSON.stringify(oldPages.get(pageNum)||[])!==JSON.stringify(newPages.get(pageNum)||[]))pages.add(pageNum);
        }
        // Restore original selection spans in the existing text layer. The
        // original PDF, workers and embedded fonts remain loaded.
        for(const pageNum of pages){
          const layer=app.getPageDiv(pageNum)?.querySelector('.textLayer');
          if(!layer)continue;
          const originals=new Map();
          const visit=record=>{
            for(const saved of record.savedSpans||[])originals.set(saved.dataset?.sourceIndex||saved.dataset?.id||saved.index,saved);
            for(const child of record.absorbedMergeRecords||[])visit(child);
          };
          current.filter(record=>record.pageNum===pageNum).forEach(visit);
          app.clearMergeArtifacts(pageNum);
          const existing=new Set([...layer.querySelectorAll('span')].map(span=>span.dataset.sourceIndex||span.dataset.id));
          for(const [id,saved]of originals)if(!existing.has(id)){layer.append(app.restoreSpanFromSaved(saved));existing.add(id);}
        }
        app.mergeRecords=state.merges.map(copyRecord);
        // Keep the serial monotonic within the loaded document.
        const serial=rows=>{for(const row of rows){app.mergeRecordSerial=Math.max(app.mergeRecordSerial,Number(/-m(\d+)$/.exec(row.dataId)?.[1])||0);serial(row.absorbedMergeRecords||[]);}};
        serial(app.mergeRecords);
      }
      app.regionResize.reset();
      for(const pageNum of pages){
        await app.pageTextLayerRefreshTasks.get(pageNum);
        const page=app.getPageDiv(pageNum);
        for(const el of page?.querySelectorAll('[data-id]')||[]){
          for(const key of ['left','top','width','height'])el.style.removeProperty('--original-frame-'+key);
          for(const key of ['left','right','top','bottom'])el.style.removeProperty('--glyph-frame-'+key);
          app.overflowApi.mark(el,null);
        }
      }
      app.regionEditor.restore(state.regions);
      const edited=app.importedTexts.size||app.regionEditor.size||oldRegions.overrides.length;
      for(const pageNum of pages){
        if(doc!==app.pdfDoc)throw new Error('PDF 已切换');
        if(edited){
          app.invalidateImportedBackground(pageNum);
          await app.prepareImportedReplacementLayouts(pageNum);
        }
        if(mergesChanged)app.refreshMergeCovers(pageNum);
        app.assignContentDataIds(pageNum);
        if(edited){
          app.applyImportedTexts(pageNum,{deferBackground:true});
          await app.refreshImportedPageBackgrounds(pageNum,{layoutsPrepared:true});
        }
      }
      app.setSpanBoundariesVisible(!!state.boundaries);
      if(app.mergeMode!==!!state.mergeMode)app.toggleMergeMode();
      if(app.unmergeMode!==!!state.unmergeMode)app.toggleUnmergeMode();
      app.updateUnmergeBtn();app.regionEditor.refresh();app.overflowApi.scan();
    };
    const run=async (action,{modal=true}={})=>{
      idle();busy=true;updateHistory();saveButton.disabled=restoreButton.disabled=true;
      const frozen=[];
      try{
        if(modal)dialog.showModal();
        else {
          // Do not paint a backdrop for undo/redo. Block other edits until the
          // commit finishes, without changing how the document looks.
          for(const node of controls)if(!node.hasAttribute('inert')){node.setAttribute('inert','');frozen.push(node);}
        }
        const result=await action();
        return result;
      }finally{
        if(modal&&dialog.open)dialog.close();
        for(const node of frozen)node.removeAttribute('inert');
        busy=false;saveButton.disabled=!!app.exportedPdf;restoreButton.disabled=false;updateHistory();
      }
    };
    const settleEdits=async()=>{
      const doc=app.pdfDoc;
      if(app.regionResize.keyboardPending)await app.regionResize.whenKeyboardSettled();
      await app.regionEditor.whenGeometrySettled(true);
      if(doc!==app.pdfDoc)throw new Error('PDF 已切换，请在新文件加载完成后重试。');
    };
    const save=async()=>{
      if(app.exportedPdf)return;
      await settleEdits();
      if(app.exportedPdf)return;
      return run(async()=>{
      await app.yieldPdfUi();const blob=encode(capture(),app.pdfBuffer),url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=`${app.currentFileName.replace(/\.pdf$/i,'')||'document'}_合并进度.pdfmerge`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      app.setStatus('已保存全部页面的合并、编辑进度及文档大纲。刷新后点击“恢复页面”上传此文件即可继续。');
    });
    };
    const restoreFile=async file=>{
      await settleEdits();
      return run(async()=>{
      const saved=await decode(file),previous=app.pdfDoc?{state:capture(),pdf:app.pdfBuffer.slice(0)}:null;
      try{await apply(saved,true,true);resetHistory();app.setStatus(`已恢复 · ${saved.state.merges.length} 处合并 · 第 1 页，可继续编辑。`);}
      catch(error){if(previous){try{await apply(previous);}catch(rollback){console.error('原进度恢复失败:',rollback);}}throw error;}
    });
    };
    const travelImpl=async undo=>{
      if(busy)return false;
      if(app.regionResize.keyboardPending)await app.regionResize.whenKeyboardSettled();
      await app.regionEditor.whenGeometrySettled(true).catch(()=>{});
      const from=undo?past:future,to=undo?future:past,entry=from.at(-1);
      if(busy||!entry||!app.pdfDoc)return false;
      sealGeometry();
      app.regionResize.reset();
      return run(async()=>{
        if(entry.geometry){
          const previous=entry.geometry.map(change=>({id:change.id,snapshot:app.regionEditor.geometrySnapshot(change.id)}));
          try{
            await app.regionEditor.restoreGeometries(entry.geometry.map(change=>({id:change.id,snapshot:undo?change.before:change.after})));
            await waitForPage();
          }
          catch(error){
            try{await app.regionEditor.restoreGeometries(previous);}
            catch(rollback){console.warn('区域预览恢复失败:',rollback);}
            throw error;
          }
          from.pop();to.push(entry);
          app.setStatus((undo?'已撤销：':'已重做：')+entry.label);
          return true;
        }
        const pdf=app.pdfBuffer,previous=capture(),state=expand(undo?entry.before:entry.after);
        replaying=true;
        try{
          // Rebuild the original text layer so removed spans and imported
          // drawing layers cannot leak into the restored revision.
          if(canRestoreInPlace(state))await restoreInPlace(state);
          else await apply({state:{...state,outlineTexts:previous.outlineTexts},pdf});
          await waitForPage();
          from.pop();to.push(entry);
          app.setStatus((undo?'已撤销：':'已重做：')+entry.label);
          return true;
        }catch(error){
          try{await apply({state:previous,pdf});}
          catch(rollback){console.error('撤销或重做失败，且无法恢复原进度:',rollback);resetAfterReplay();}
          throw error;
        }finally{replaying=false;}
      },{modal:false});
    };
    let travelling=false;
    const travel=async undo=>{
      if(travelling||busy||!(undo?past:future).length)return false;
      travelling=true;
      loading.querySelector('span').textContent=undo?'正在撤销并渲染页面…':'正在重做并渲染页面…';
      loading.style.setProperty('--pdf-toolbar-height',Math.ceil(undoButton.closest('.toolbar').getBoundingClientRect().height)+'px');
      loading.hidden=false;app.viewerContainer.setAttribute('aria-busy','true');
      try{
        await afterHistoryPaint(app.scope);
        return await travelImpl(undo);
      }finally{loading.hidden=true;app.viewerContainer.removeAttribute('aria-busy');travelling=false;}
    };
    const resetAfterReplay=()=>{replaying=false;resetHistory();};
    const undo=()=>travel(true),redo=()=>travel(false);
    const report=error=>{console.error(error);app.setStatus(`操作失败：${error.message||'文件无效'}`);};
    saveButton.addEventListener('click',()=>save().catch(report));
    restoreButton.addEventListener('click',()=>{try{idle();input.click();}catch(error){report(error);}});
    input.addEventListener('change',()=>{const file=input.files?.[0];input.value='';if(file)restoreFile(file).catch(report);});
    undoButton.addEventListener('click',()=>undo().catch(report));
    redoButton.addEventListener('click',()=>redo().catch(report));
    document.addEventListener('keydown',event=>{
      if(event.defaultPrevented||event.isComposing||event.repeat||event.altKey||event.ctrlKey===event.metaKey||
        !app.pdfDoc||busy||document.querySelector('dialog[open],#smartMergeModal.show')||
        event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
      const key=event.key.toLowerCase();
      const button=key==='z'?(event.shiftKey?redoButton:undoButton):key==='y'&&event.ctrlKey&&!event.shiftKey?redoButton:null;
      if(!button||button.disabled)return;
      event.preventDefault();button.click();
    });
    updateHistory();
    return Object.freeze({waitForPage,save,restoreFile,begin,recordGeometry,resetHistory,whenHistoryIdle,undo,redo,get busy(){return busy;}});
  }});
