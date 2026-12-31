import { PDFRegionHit } from './pdf-region-hit.js';

/** json 功能模块，通过实时app接口访问其他功能。 */
export const PDFJson =Object.freeze({create:app=>{
const scope = app.scope;
const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
const pageAnnotationTextCache = new Map();
const sourceFingerprints = new WeakMap();
const getSourceFingerprint = doc => {
  if (!sourceFingerprints.has(doc)) {
    const bytes = app.pdfBuffer;
    const fingerprint = (async () => {
      if (!window.crypto?.subtle) throw new Error('无法验证 PDF 来源，请使用 HTTPS、localhost 或直接打开 HTML 文件。');
      const digest = await window.crypto.subtle.digest('SHA-256', bytes || await doc.getData());
      return 'sha256:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    })().catch(error => { sourceFingerprints.delete(doc); throw error; });
    sourceFingerprints.set(doc, fingerprint);
  }
  return sourceFingerprints.get(doc);
};
// 早期 JSON 把 PDF.js 的空白项也算入编号；仅在大量原文锚点确认后转换。
// 新导出的 JSON 带明确编号版本，稀疏 JSON 和证据不足的旧文件仍严格按 data-id。
const normalizeImportedSegments = async (segments, scheme) => {
  if (scheme === 'pdfjs-visible-index-v1') return { segments, legacy: false, aliases: new Map() };
  const pages = new Map();
  for (const row of segments) {
    const match = /^p(\d+)-(\d+)$/.exec(String(row?.id || ''));
    if (!match || +match[1] < 1 || +match[1] > app.pdfDoc.numPages) continue;
    if (!pages.has(+match[1])) pages.set(+match[1], []);
    pages.get(+match[1]).push({ row, index: +match[2] });
  }
  const normalize = value => String(value ?? '').replace(/\s/g, '');
  const mappings = new Map(), pageScores = new Map();let rawScore = 0, visibleScore = 0, anchors = 0;
  for (const [number, rows] of pages) {
    const items = (await app.getPageTextContent(number))?.items || [], visible = items.filter(item => item.str?.trim()), mapping = new Map();
    let index = 0;items.forEach((item, raw) => { if (item.str?.trim()) mapping.set(raw + 1, ++index); });
    mappings.set(number, mapping);
    let rawMatches=0,visibleMatches=0,pageAnchors=0;
    for (const { row, index } of rows) {
      const text = normalize(row.text);if (!text) continue;
      anchors++;pageAnchors++;if (text === normalize(items[index - 1]?.str)) {rawScore++;rawMatches++;}
      if (text === normalize(visible[index - 1]?.str)) {visibleScore++;visibleMatches++;}
    }
    pageScores.set(number,{rawMatches,visibleMatches,pageAnchors});
  }
  const legacy = scheme === 'pdfjs-raw-index' || rawScore >= 12 && rawScore >= anchors * .5 && rawScore > visibleScore * 1.5;
  const aliases = new Map();
  if (!legacy) return { segments, legacy, aliases };
  const textAliases = new Map();
  for (const [number,{rawMatches,visibleMatches,pageAnchors}] of pageScores) {
    if (rawMatches>=3 && rawMatches>=pageAnchors*.5 && rawMatches>visibleMatches*1.5 || scheme==='pdfjs-raw-index') continue;
    // 早期封面在合并后曾重新编号；完整原文可唯一匹配时恢复当前合并/原始 ID。
    const candidates=await buildJsonSegmentsForPage(number),present=new Set(candidates.map(row=>row.id));
    const content=(await app.getPageTextContent(number))?.items.filter(item=>item.str?.trim())||[];
    content.forEach((item,index)=>{const id=`p${number}-${index+1}`;if(!present.has(id))candidates.push({id,text:item.str});});
    const used=new Set();let cursor=0;
    for(const {row} of pages.get(number)){
      const key=normalize(row.text),matches=candidates.map((candidate,index)=>({candidate,index})).filter(({candidate})=>!used.has(candidate.id)&&normalize(candidate.text)===key);
      const selected=matches.find(({index})=>index>=cursor)||matches[0];
      if(selected){textAliases.set(String(row.id),selected.candidate.id);used.add(selected.candidate.id);cursor=selected.index+1;}
    }
    mappings.delete(number);
  }
  return { legacy, aliases, segments: segments.map(row => {
    const match = /^p(\d+)-(\d+)$/.exec(String(row?.id || '')), index = match && mappings.get(+match[1])?.get(+match[2]);
    const id=textAliases.get(String(row?.id)) || (index ? `p${match[1]}-${index}` : String(row?.id));
    if(row?.id==null)return row;aliases.set(String(row.id), id);return { ...row, id };
  }) };
};


const buildJsonSegmentsForPage = async (pageNum,{replacementState=false,onlyReplaced=false}={}) => {
      const textContent = await app.getPageTextContent(pageNum);
      const pageMerges = app.mergeRecords.filter(record => record.pageNum === pageNum);
      const removedIndices = new Set();
      const mergeRows = [];
      for (let m = 0; m < pageMerges.length; m++) {
        const record = pageMerges[m];
        const sourceIndices = app.getMergeSourceIndices(record);
        for (let si = 0; si < sourceIndices.length; si++) removedIndices.add(sourceIndices[si]);
        const mergeId = app.ensureMergeDataId(record);
        mergeRows.push({
          id: mergeId,
          page: pageNum,
          text: importedTexts.has(mergeId) ? importedTexts.get(mergeId) : record.mergedText,
          _originalText: record._initialText ?? app.joinMergedTextParts(sourceIndices.map(index=>textContent.items.filter(item=>item.str?.trim())[index-1]?.str||'')),
          _indices: sourceIndices,
          _order: sourceIndices.length ? Math.min(...sourceIndices) : Number.MAX_SAFE_INTEGER,
          _mergeOrder: m
        });
      }
      let rows = [];
      let sourceIndex = 0;
      if (textContent && textContent.items) {
        for (const item of textContent.items) {
          if (!(item.str || '').trim()) continue;
          sourceIndex++;
          if (removedIndices.has(sourceIndex)) continue;
          const sourceId = `p${pageNum}-${sourceIndex}`;
          rows.push({
            id: sourceId,
            page: pageNum,
            text: importedTexts.has(sourceId) ? importedTexts.get(sourceId) : item.str,
            _originalText: item.str,
            _indices: [sourceIndex],
            _order: sourceIndex,
            _mergeOrder: -1
          });
        }
      }
      const annotationRows = await getPageAnnotationTexts(pageNum);
      rows.push(...mergeRows);
      const sourceItems = (textContent?.items || []).filter(item => item.str?.trim());
      const annotationParts = new Map(), annotationCovered = new Set();
      // 正文、合并段落和链接是同一原文的不同入口；按原文索引去重，
      // 保留DOM上的全部ID与链接，仅让每处原文在JSON中出现一次。
      for (const annotation of [...annotationRows].sort((a,b) => b.sourceItems.length - a.sourceItems.length)) {
        const text = getAnnotationImportedText(annotation);
        if (text === annotation.text || getAnnotationTextOwner(annotation)) continue;
        const indices = annotation.sourceItems.map(source => source.index);
        if (indices.some(index => annotationCovered.has(index))) continue;
        const owners = rows.filter(row => row._indices.some(index => indices.includes(index)));
        if (owners.length === 1 && indices.every(index => owners[0]._indices.includes(index))) {
          const owner = owners[0];
          if (owner._indices.every(index => indices.includes(index))) owner.text = text;
          else {
            // 旧JSON只修改了合并段落中的一个链接时，带上段落其他原文。
            annotationParts.set(indices[0], text);
            indices.forEach(index => annotationCovered.add(index));
            const parts = owner._indices.flatMap(index => annotationCovered.has(index)
              ? annotationParts.has(index) ? [annotationParts.get(index)] : []
              : [importedTexts.get(`p${pageNum}-${index}`) ?? sourceItems[index - 1]?.str ?? '']);
            owner.text = app.joinMergedTextParts(parts);
          }
          indices.forEach(index => annotationCovered.add(index));
        } else if (owners.length && owners.every(row => row._indices.every(index => indices.includes(index)))) {
          // 一个链接跨多个未合并片段且被单独修改时，仍保留其完整译文。
          rows = rows.filter(row => !owners.includes(row));
          rows.push({id: annotation.id, page: pageNum, text, _originalText: annotation.text, _indices: indices,
            _order: Math.min(...indices), _mergeOrder: Number.MAX_SAFE_INTEGER});
          indices.forEach(index => annotationCovered.add(index));
        }
      }
      rows.sort((a, b) => a._order - b._order || a._mergeOrder - b._mergeOrder);
      return rows.filter(row=>!onlyReplaced||row.text!==row._originalText).map(row => ({
        id: row.id,
        page: row.page,
        text: row.text,
        element: 'content',
        ...(replacementState?{replaced:row.text!==row._originalText}:{})
      }));
    };

app.exportJsonBtn.addEventListener('click', async () => {
      if(app.exportedPdf)return;
      if(app.jsonFileInput.dataset.importing){app.setStatus('JSON 正在导入，请稍候再导出。');return;}
      if (!app.pdfDoc) {
        app.setStatus('⚠️ 请先加载 PDF 文件');
        return;
      }
      if (app.smartMerge.running) {
        app.setStatus('🤖 智能合并正在进行中，请稍候…');
        return;
      }
      try {
        app.setStatus('📤 正在生成 JSON...');
        const segments = [];
        const sourceDoc = app.pdfDoc, sourceTexts=importedTexts, sourceSerial=app.mergeRecordSerial;
        const outlineState=JSON.stringify(app.outline.snapshotTranslations());
        const numPages = sourceDoc.numPages;
        for (let n = 1; n <= numPages; n++) {
          const pageSegments = await buildJsonSegmentsForPage(n);
          if (app.pdfDoc !== sourceDoc) return;
          segments.push(...pageSegments);
          if(n%8===0)await app.yieldPdfUi?.();
        }
        const outlineSegments = await app.outline.segments();
        if (app.pdfDoc !== sourceDoc) return;
        for (const entry of outlineSegments) segments.push(entry);
        // Compare exported text verbatim across both content and bookmarks.
        const firstIdByText = new Map();
        for (const entry of segments) {
          entry.rep = firstIdByText.get(entry.text) ?? '';
          if (entry.rep === '') firstIdByText.set(entry.text, entry.id);
        }
        const sourcePdfFingerprint = await getSourceFingerprint(sourceDoc);
        if (app.pdfDoc !== sourceDoc) return;
        const jsonData = {
          sourcePdfFingerprint,
          fileName: app.currentFileName || 'document.pdf',
          idScheme: 'pdfjs-visible-index-v1',
          totalPages: numPages,
          segmentCount: segments.length,
          segments
        };
        const dotIdx = app.currentFileName.lastIndexOf('.');
        const baseName = dotIdx > 0 ? app.currentFileName.substring(0, dotIdx) : app.currentFileName || 'document';
        if(app.jsonFileInput.dataset.importing||importedTexts!==sourceTexts||app.mergeRecordSerial!==sourceSerial||outlineState!==JSON.stringify(app.outline.snapshotTranslations())){app.setStatus('JSON 生成期间文档发生变化，请重新导出。');return;}
        app.downloadBlob(JSON.stringify(jsonData, null, 2), `${baseName}.json`, 'application/json');
        app.setStatus(`✅ 已导出 JSON · ${segments.length} 个文本段`);
      } catch (err) {
        console.error('JSON 导出失败:', err);
        app.setStatus(`❌ JSON 导出失败: ${err.message || '未知错误'}`);
      }
    });

let importedTexts = new Map();

let jsonImportSequence = 0,activeImportReader=null;
const importLoading=document.createElement('div');
importLoading.className='history-loading';importLoading.dataset.jsonLoading='1';importLoading.hidden=true;
importLoading.setAttribute('role','status');importLoading.setAttribute('aria-live','polite');
importLoading.innerHTML='<div class="history-loading-card"><div class="loading-spinner" aria-hidden="true"></div><span>正在导入 JSON…</span></div>';
document.body.append(importLoading);
const showImportLoading=()=>{
      const toolbar=app.importJsonBtn.closest('.toolbar');
      importLoading.style.setProperty('--pdf-toolbar-height',Math.ceil(toolbar.getBoundingClientRect().height)+'px');
      importLoading.hidden=false;app.viewerContainer.setAttribute('aria-busy','true');
    };
const hideImportLoading=()=>{
      importLoading.hidden=true;app.viewerContainer.removeAttribute('aria-busy');
    };

const applyImportedTexts = (pageNum,options={}) => {
      app.captureTextBoundaries?.(pageNum);
      app.beginImportedPreviewUpdate(pageNum);
      let changed = 0;
      // 先建立元素到记录的索引，避免每个文本元素再次线性扫描全部合并记录。
      const mergeRecordBySpan = new Map();
      for (const mergeRecord of app.mergeRecords) {
        if (pageNum && mergeRecord.pageNum !== pageNum) continue;
        if (mergeRecord.mergedSpan) mergeRecordBySpan.set(mergeRecord.mergedSpan, mergeRecord);
      }
      app.forEachPageDiv(pageNum, pageDiv => {
        const layer = pageDiv.querySelector('.textLayer');
        assignPageElementIds(pageDiv, Number(pageDiv.dataset.pageNumber));
        if (!layer) return;
        const number = Number(pageDiv.dataset.pageNumber);
        if ((importedTexts.size || app.regionEditor.size) && !app.plainReplacementLayoutCache.has(number)) {
          const sourceDoc = app.pdfDoc;
          app.getPlainReplacementLayouts(number).then(() => {if(app.pdfDoc === sourceDoc)return app.prepareReplacementParagraphFlow(number);}).then(() => { if (app.pdfDoc === sourceDoc) applyImportedTexts(number); }).catch(error => console.warn('替换文字宽度计算失败:', error));
        }
        const els = layer.querySelectorAll('*');
        const plainLayouts=app.plainReplacementLayoutCache.get(number)?.layouts;
        // Capture native border corrections before replacing spans on a newly
        // rendered page. Its boundary observer may not have run yet.
        if([...els].some(el=>plainLayouts?.get(el.dataset.id)?.lockFrame&&!el.dataset.jsonOriginalLayout&&!el.dataset.spanBoundary))
          app.refreshTextBoundaries?.(pageDiv);
        for (const el of els) {
          const id = el.getAttribute('data-id');
          const rec = mergeRecordBySpan.get(el);
          const replacementLayout = app.plainReplacementLayoutCache.get(Number(pageDiv.dataset.pageNumber))?.layouts.get(id) || rec?.replacementFlow || rec?.replacementFixed;
          if (!id || (!importedTexts.has(id) && !replacementLayout && !el.classList.contains('is-json-replaced')) || (!el.classList.contains('is-merged') && !isPlainContentElement(el))) continue;
          const newText = importedTexts.get(id) ?? rec?.mergedText ?? replacementLayout?.text ?? el.dataset.jsonOriginalText ?? el.textContent;
          const isMerged = el.classList.contains('is-merged');
          // A render event can arrive before the fixed layouts are ready.
          // Leave the native span in place until its replacement is prepared.
          if(!isMerged&&!replacementLayout&&importedTexts.has(id)&&newText!==(el.dataset.jsonOriginalText??el.textContent))continue;
          const textChanged = (rec ? rec.mergedText : el.textContent) !== (rec ? newText : replacementLayout?.lines?.join('\n') ?? replacementLayout?.text ?? newText);
          let importedFontChanged = false;
          if (isMerged) {
            if (textChanged) el.textContent = newText;
            if (rec) {
              const source = app.pageTextContentCache.get(rec.pageNum)?.items?.filter(item => item.str?.trim())[app.getMergeSourceIndices(rec)[0] - 1];
              rec.fontName ||= source?.fontName || '';
              rec.originalFontName ||= app.getLoadedPdfFont(rec.pageNum, rec.fontName)?.name || '';
              const sourceText = rec._initialText == null ? rec.mergedText : rec._initialText;
              const previousImportedFontFamily = rec.importedFontFamily || '';
              rec.importedFontFamily = newText === sourceText && !app.regionEditor.has(rec.dataId) && !app.fontSettings.allText ? '' : app.getReplacementFontFamily(newText, rec.fontFamily, rec.originalFontName, app.getLoadedPdfFont(rec.pageNum, rec.fontName),rec.fontWeight);
              if (rec.replacementCompact) rec.importedFontFamily = rec.replacementCompact.family;
              el.style.fontFamily = rec.importedFontFamily || rec.fontFamily;
              el.style.fontWeight = '400';
              el.style.fontStyle = newText === sourceText && !app.regionEditor.has(rec.dataId) && !app.fontSettings.allText ? rec.fontStyle || 'normal' : 'normal';
              const naturalLatin = newText !== sourceText && (newText.match(/[A-Za-z]/g) || []).length > (newText.match(/[\u3400-\u9fff]/g) || []).length;
              el.style.letterSpacing = naturalLatin ? '0px' : '';el.style.wordSpacing = naturalLatin ? '0px' : '';el.style.fontKerning = naturalLatin ? 'none' : '';el.style.fontVariantLigatures = naturalLatin ? 'none' : '';
              el.style.color = rec.fontColor;
              importedFontChanged = previousImportedFontFamily !== rec.importedFontFamily;
            }
          } else if (textChanged || replacementLayout || el.classList.contains('is-json-replaced')) {
            // 导入内容及单独调整排版的区域使用固定布局；其余保留原 PDF。
            app.applyPlainImportedText(el, newText, replacementLayout);
          }
          if (textChanged) changed++;
          // 同步合并记录：缩放/翻页重绘后合并 span 仍显示新文本，且绿框位置（left/top/width/height）不变
          if (rec) {
            rec.mergedText = newText;
            if (app.hasOriginalMergeLines(rec)) {
              app.restoreOriginalMergeLines(el, rec);
              if (rec.replacementFlow && !rec.replacementFlow.changed) el.dataset.sourceAppearance = '1';
              continue;
            }
            app.restoreOriginalMergeLines(el, rec);
            // 字体或文本变化后重新计算显示范围；字号保持不变。
            if (isMerged && (rec.replacementFixed || textChanged || importedFontChanged)) {
              rec.fitScale = app.fitMergedSpanText(el);
            }
            if (rec.replacementCompact?.alignment) el.style.textAlign = rec.replacementFixed?.alignment || rec.replacementCompact.alignment;
          }
        }
      });
      const total = changed + applyAnnotationImportedTexts(pageNum);
      if (!options.deferBackground&&(importedTexts.size || app.regionEditor.size)) app.refreshImportedPageBackgrounds(pageNum).catch(err => console.warn('替换底图更新失败:', err));
      return total;
    };

app.importJsonBtn.addEventListener('click', () => {
      if(app.exportedPdf)return;
      if (!app.pdfDoc) {
        app.setStatus('⚠️ 请先加载 PDF 文件');
        return;
      }
      app.jsonFileInput.click();
    });

app.jsonFileInput.addEventListener('change', async e => {
      if(app.exportedPdf){e.target.value='';return;}
      const file = e.target.files?.[0];
      if (!file) return;
      const error = app.validateFileSize(file);
      if (error) {
        app.setStatus(error);
        e.target.value = '';
        return;
      }
      if(app.jsonFileInput.dataset.importing){e.target.value='';app.setStatus('当前 JSON 正在导入，请稍候。');return;}
      const sequence=++jsonImportSequence,sourceDoc=app.pdfDoc;
      e.target.value='';
      if(app.smartMerge.running){
        app.setStatus('已选择 JSON，智能合并完成后将自动导入…');
        await app.smartMerge.whenIdle();
      }
      await app.sessionApi?.whenHistoryIdle();
      try{
        if(app.regionResize.keyboardPending)await app.regionResize.whenKeyboardSettled();
        await app.regionEditor.whenGeometrySettled(true);
      }catch(error){
        app.setStatus('请先完成区域调整，再导入 JSON：'+error.message);
        return;
      }
      if(app.pdfDoc!==sourceDoc||sequence!==jsonImportSequence)return;
      // Read visible borders while the old editing state is still active.
      // The importing flag can temporarily change their CSS decoration.
      app.freezeTextBoundaries?.();
      const originalMergedFrames=new Map(app.mergeRecords.map(record=>{
        const span=record.mergedSpan,css=span?.isConnected?getComputedStyle(span):null;
        const gap=css?.getPropertyValue('--region-frame-bottom-gap').trim();
        const bottomGap=gap?parseFloat(gap):(record.originalLines?.length||1)>1?2:0;
        const frame=css?getComputedStyle(span,'::after'):null,w=parseFloat(css?.width),h=parseFloat(css?.height);
        const values=frame?[frame.left,frame.top,frame.width,frame.height].map(parseFloat):[];
        const decoration=w>0&&h>0&&frame.content!=='none'&&values.every(Number.isFinite)
          ?values.map((v,i)=>(v-(i===3?bottomGap:0))/(i%2?h:w)):undefined;
        return [record.dataId,{bottomGap,decoration}];
      }));
      let finishHistory=null;
      const reader=new FileReader();activeImportReader=reader;
      app.jsonFileInput.dataset.importing = String(sequence);
      app.updateUnmergeBtn();
      importLoading.dataset.sequence=String(sequence);
      showImportLoading();
      reader.onload = async () => {
        let committed=false,mutated=false;
        const previousUnmergeLocked = app.mergeApi.unmergeLocked, previous = new Map(importedTexts), previousFonts = app.fontSettings.snapshot(), previousRecords = app.mergeRecords.map(record => [record, record.mergedText]), previousOutline=app.outline?.snapshotTranslations?.();
        try {
          if (app.pdfDoc!==sourceDoc||sequence !== jsonImportSequence) return;
          const data = JSON.parse(String(reader.result).replace(/^\uFEFF/, ''));
          const segments = Array.isArray(data) ? data : Array.isArray(data.segments) ? data.segments : Object.entries(data).filter(([id]) => /^p\d+-/.test(id)).map(([id, text]) => ({ id, text }));
          if (Object.hasOwn(data, 'sourcePdfFingerprint')) {
            const expected = data.sourcePdfFingerprint;
            if (typeof expected !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(expected)) {
              app.setStatus('❌ JSON 的 PDF 来源标识无效，未导入任何内容。');
              return;
            }
            const actual = await getSourceFingerprint(sourceDoc);
            if (app.pdfDoc !== sourceDoc || sequence !== jsonImportSequence) return;
            if (expected !== actual) {
              app.setStatus('❌ JSON 与当前 PDF 的来源不匹配，正文和大纲均未修改。');
              return;
            }
          } else {
            hideImportLoading();
            const jsonName = typeof data.fileName === 'string' ? data.fileName : '未记录';
            if (!window.confirm(`此旧版 JSON 没有 PDF 来源标识，无法核对来源。\nJSON 记录的文件：${jsonName}\n当前 PDF：${app.currentFileName || '未命名'}\n确认两者对应后再继续，否则可能覆盖正文或大纲。是否继续？`)) {
              app.setStatus('已取消 JSON 导入，正文和大纲均未修改。');
              return;
            }
          }
          // Validate before asking for fonts or mutating either content map.
          const seenIds=new Set();
          for(const row of segments){
            if(!row||typeof row.id!=='string'||typeof row.text!=='string'||seenIds.has(row.id))throw new Error('JSON 文本段格式无效或 ID 重复，未修改正文和大纲。');
            seenIds.add(row.id);
          }
          // New exports use element; legacy files may still carry isOutline.
          const isBookmark = row => row.element === 'bookmark'
            || (row.element == null && row.isOutline === true);
          const outlineRows = segments.filter(row => row && isBookmark(row));
          const pageRows = segments.filter(row => row && !isBookmark(row));
          const outlineChanges = outlineRows.length ? await app.outline.prepareTranslations(outlineRows) : new Map();
          if (app.pdfDoc !== sourceDoc || sequence !== jsonImportSequence) return;
          if (!pageRows.length && outlineRows.length) {
            if(outlineChanges.size){finishHistory=app.sessionApi?.begin('导入 JSON 大纲');mutated=true;}
            const count = app.outline.applyTranslations(outlineChanges);
            committed=outlineChanges.size>0;
            app.setStatus(`📥 已导入 JSON · 更新 ${count} 条大纲`);
            return;
          }
          if(!pageRows.length)throw new Error('JSON 没有可导入的正文或大纲，未修改任何内容。');
          const normalized=await normalizeImportedSegments(pageRows,data.idScheme);
          const sourceCounts=new Map(),mergeIds=new Set(app.mergeRecords.map(record=>record.dataId));
          let recognized=0;
          const canonicalIds=new Set();
          for(const row of normalized.segments){
            if(canonicalIds.has(row.id))throw new Error('JSON 编号转换后存在重复 ID，未修改正文和大纲。');
            canonicalIds.add(row.id);
            const match=/^p([1-9]\d*)-(?:([1-9]\d*)|m([1-9]\d*)|a-(.+))$/.exec(row.id);
            if(!match||+match[1]>sourceDoc.numPages)throw new Error('JSON 中存在无效的正文 ID，未修改正文和大纲。');
            const number=+match[1];
            if(match[2]){
              if(!sourceCounts.has(number))sourceCounts.set(number,(await app.getPageTextContent(number)).items.filter(item=>item.str?.trim()).length);
              if(+match[2]>sourceCounts.get(number))throw new Error('JSON 的正文 ID 超出原文范围，未修改正文和大纲。');
              recognized++;
            }else if(match[3]){if(!mergeIds.has(row.id))throw new Error('JSON 的合并 ID 与当前进度不匹配，请先完成对应智能合并或恢复匹配进度；正文和大纲未修改。');recognized++;}
            else {if(!(await getPageAnnotationTexts(number)).some(item=>item.id===row.id))throw new Error('JSON 的链接文字 ID 与当前 PDF 不匹配，未修改正文和大纲。');recognized++;}
          }
          if(!recognized)throw new Error('JSON 中没有与当前正文或合并区域匹配的 ID，未修改正文和大纲。');
          const selection=app.fontSettings.automatic();
          if(app.pdfDoc!==sourceDoc||sequence!==jsonImportSequence)return;
          finishHistory=app.sessionApi?.begin('导入 JSON');
          // Snapshot the original border gap before changing text/overflow color.
          // Offscreen merged frames use the same source-line rule as their view.
          for(const record of app.mergeRecords){
            const frame=originalMergedFrames.get(record.dataId);
            record.importFrameBottomGap??=frame?.bottomGap??((record.originalLines?.length||1)>1?2:0);
            record.importFrameDecoration??=frame?.decoration;
          }
          app.mergeApi.mergeSelecting=false;
          app.mergeApi.mergeSelectRect?.remove();
          app.mergeApi.mergeSelectRect=null;
          mutated=true;
          // Partial re-imports update their IDs; omitted translations survive.
          importedTexts = new Map(previous);
          if(app.pdfDoc!==sourceDoc||sequence!==jsonImportSequence)return;
          for (const seg of normalized.segments) {
            if (seg && seg.id != null) {
              importedTexts.set(String(seg.id), String(seg.text ?? ''));
            }
          }

          // 字体覆盖全文；JSON 未包含或未改动的文字也建立固定布局，
          // 不改变正文内容。逐页让出主线程，支持较大的 PDF。
          for(let number=1;number<=sourceDoc.numPages;number++){
            if(app.pdfDoc!==sourceDoc||sequence!==jsonImportSequence)return;
            for(const row of await buildJsonSegmentsForPage(number))
              if(!importedTexts.has(row.id))importedTexts.set(row.id,row.text);
            if(number%8===0){app.setStatus(`📥 正在统一字体：${number} / ${sourceDoc.numPages} 页…`);await app.yieldPdfUi();}
          }
          // 智能合并后 DOM 中仅剩未被吸收的 span。先恢复这些 span 对应的
          // PDF 原始 ID，再应用 JSON，保证 p1-18 等编号不会因合并而漂移。
          await reconcileRenderedSourceDataIds();
          await app.prepareImportedFonts();
          if(app.pdfDoc!==sourceDoc||sequence!==jsonImportSequence)return;
          app.fontSettings.restore(selection);
          app.setStatus('📥 正在应用文本和字体，请稍候…');
          app.invalidateImportedBackground();
          await app.yieldPdfUi();
          if(app.pdfDoc!==sourceDoc||sequence!==jsonImportSequence)return;
          await app.prepareImportedReplacementLayouts();
          if (app.pdfDoc !== sourceDoc || sequence !== jsonImportSequence) return;
          let count = applyImportedTexts(undefined,{deferBackground:true});
          // Commit the JSON to every merge, even when PDF.js has not rendered its page.
          for(const record of app.mergeRecords){
            if(!importedTexts.has(record.dataId))continue;
            const text=importedTexts.get(record.dataId);
            if(record.mergedText!==text){record.mergedText=text;count++;}
          }
          const outlineCount = outlineChanges.size ? app.outline.applyTranslations(outlineChanges) : 0;
          app.mergeApi.unmergeLocked = true;
          committed=true;
          let previewError=null;
          try{await app.refreshImportedPageBackgrounds();await app.sessionApi.waitForPage();}catch(error){previewError=error;console.warn('PDF预览未更新，JSON替换结果已保留:',error);}
          if(app.pdfDoc===sourceDoc&&sequence===jsonImportSequence)app.setStatus(`📥 已导入 JSON · 更新 ${count} 处文本${outlineCount ? ` · 更新 ${outlineCount} 条大纲` : ''}${app.fontSettings.enabled?' · 全文字体 Times New Roman':''}${previewError?'（PDF预览未完成）':''}`);
        } catch (err) {
          if (app.pdfDoc === sourceDoc && sequence === jsonImportSequence) {
            if(mutated){
              app.mergeApi.unmergeLocked=previousUnmergeLocked;
              importedTexts=previous;app.fontSettings.restore(previousFonts);
              if(previousOutline)app.outline.restoreTranslations?.(previousOutline);
              for(const [record,text]of previousRecords)record.mergedText=text;
              app.invalidateImportedBackground();
              try{await app.prepareImportedReplacementLayouts();applyImportedTexts();await app.refreshImportedPageBackgrounds();}
              catch(restoreError){console.warn('恢复预览失败，原文本和字体设置已保留:',restoreError);}
            }
            app.setStatus(`❌ JSON 导入失败: ${err.message || '文件无效'}`);
          }
          console.error('JSON 导入失败:', err);
        } finally {
        // A successful import establishes the styling baseline. Neither the
        // import nor earlier merge operations may be undone across this boundary.
        if(activeImportReader===reader)activeImportReader=null;
        finishHistory?.(false);
        if(committed&&app.pdfDoc===sourceDoc&&sequence===jsonImportSequence)app.sessionApi.resetHistory();
        if(importLoading.dataset.sequence===String(sequence))hideImportLoading();
        if(app.jsonFileInput.dataset.importing===String(sequence)){
          delete app.jsonFileInput.dataset.importing;
          if(app.pdfDoc===sourceDoc&&sequence===jsonImportSequence)app.updateUnmergeBtn();
          e.target.value = ''; // 允许再次导入同一文件
        }
        }
      };
      reader.onerror = () => {
        if(activeImportReader===reader)activeImportReader=null;
        finishHistory?.(false);
        if(importLoading.dataset.sequence===String(sequence))hideImportLoading();
        if(app.jsonFileInput.dataset.importing!==String(sequence))return;
        delete app.jsonFileInput.dataset.importing;
        hideImportLoading();
        app.updateUnmergeBtn();
        e.target.value='';
        if(app.pdfDoc===sourceDoc&&sequence===jsonImportSequence)app.setStatus('❌ JSON 文件读取失败');
      };
      reader.onabort=reader.onerror;
      try{reader.readAsText(file, 'utf-8');}
      catch(error){reader.onerror();app.setStatus('❌ JSON 文件读取失败：'+error.message);}
    });

const cancelImport = () => {
      jsonImportSequence++;
      const reader=activeImportReader;activeImportReader=null;
      delete app.jsonFileInput.dataset.importing;
      hideImportLoading();
      if(reader?.readyState===1)reader.abort();
    };

const assignPageElementIds = (pageDiv, pageNum) => {
      pageDiv.setAttribute('data-id', `p${pageNum}-page`);
      const elements = [...pageDiv.querySelectorAll('*')];
      const usedIds = new Set([pageDiv.getAttribute('data-id'), ...elements.map(el => el.getAttribute('data-id')).filter(Boolean)]);
      for (const el of elements) {
        if(el.closest('[data-region-text-content]')||el.parentElement?.closest('.is-json-replaced[data-fixed-replacement-frame]'))continue;
        if (el.getAttribute('data-id') || el.classList.contains('merge-selection-fragment')) continue;
        const annotationId = el.getAttribute('data-annotation-id');
        const tag = el.tagName.toLowerCase();
        const siblings = [...(el.parentElement?.children || el.parentNode?.children || [])].filter(item => item.tagName === el.tagName);
        const layerName = el.classList.contains('textLayer') ? 'text' : el.classList.contains('annotationLayer') ? 'annotation' : '';
        const id = annotationId ? `p${pageNum}-a-${annotationId}` : layerName ? `p${pageNum}-layer-${layerName}` : `${el.parentElement?.getAttribute('data-id') || el.parentNode?.getAttribute('data-id') || `p${pageNum}-page`}-e-${tag}-${siblings.indexOf(el)}`;
        let uniqueId = id, suffix = 1;
        while (usedIds.has(uniqueId)) uniqueId = `${id}-${suffix++}`;
        el.setAttribute('data-id', uniqueId);
        usedIds.add(uniqueId);
      }
    };

const isPlainContentElement = el => !el.classList.contains('merge-selection-fragment') && !el.classList.contains('endOfContent') && !el.classList.contains('edit-cover') && !el.classList.contains('merge-select-rect') && !el.classList.contains('element-json-replacement') && !el.closest('[data-region-text-content]') && !el.parentElement?.closest('.is-json-replaced[data-fixed-replacement-frame]') && (!el.children.length || el.matches('.is-json-replaced[data-fixed-replacement-frame]'));

const getPageAnnotationTexts = async pageNum => {
      if (pageAnnotationTextCache.has(pageNum)) return pageAnnotationTextCache.get(pageNum).promise;
      const sourceDoc = app.pdfDoc, entry = {rows: [], promise: null};
      entry.promise = (async () => {
        const page = await sourceDoc.getPage(pageNum), annotations = await page.getAnnotations(),
          content = await app.getPageTextContent(pageNum);
        const items = (content?.items || []).filter(item => item.str?.trim()),
          appearances = await app.getPageSourceAppearances(pageNum);
        entry.rows = annotations.filter(annotation => annotation.rect && annotation.subtype === 'Link').map(annotation => {
          const [left, bottom, right, top] = annotation.rect;
          const sourceItems = items.map((item, index) => ({item, index: index + 1})).filter(({item}) => {
            const x = item.transform[4] + item.width / 2, y = item.transform[5];
            // 相邻链接常以文字基线共用边界；上边线属于上一行，不能再吸收一次。
            return x >= left && x <= right && y >= bottom - .01 && y < top - .01;
          });
          const legacyText = app.joinMergedTextParts(items.filter(item => {
            const x = item.transform[4] + item.width / 2, y = item.transform[5];
            return x >= left && x <= right && y >= bottom && y <= top;
          }).map(item => item.str));
          const dominantItem = app.getDominantSourceItem(sourceItems.map(source => source.item), page);
          return {
            dominantItem,
            id: `p${pageNum}-a-${annotation.id}`,
            annotationId: annotation.id,
            pageNum,
            text: app.joinMergedTextParts(sourceItems.map(({item}) => item.str)),
            legacyText,
            sourceItems,
            color: appearances.get(sourceItems[0]?.index)?.color || 'rgb(0, 0, 0)',
            bounds: {x: left, y: bottom, width: right - left, height: top - bottom},
            textStyle: content?.styles?.[dominantItem?.fontName] || {}
          };
        }).filter(row => row.text);
        return sourceDoc === app.pdfDoc ? entry.rows : [];
      })();
      pageAnnotationTextCache.set(pageNum, entry);
      try {
        return await entry.promise;
      } catch (error) {
        if (pageAnnotationTextCache.get(pageNum) === entry) pageAnnotationTextCache.delete(pageNum);
        console.warn('读取注释文字失败:', error);
        return [];
      }
    };

const getAnnotationImportedText = (row, preserveAlias = false) => {
      let value = row.text;
      if (importedTexts.has(row.id) && importedTexts.get(row.id) !== row.text) value = importedTexts.get(row.id);
      else for (const [id, text] of importedTexts) if (id.startsWith(`${row.id}-e-`) && text !== row.text) { value = text; break; }
      // 旧JSON可能把上边线上的前一行也导出进链接。未编辑的旧原文不是一次替换。
      return !preserveAlias && value === row.legacyText ? row.text : value;
    };

const getAnnotationTextOwner = row => {
      const indices = row.sourceItems.map(source => source.index);
      const record = app.mergeRecords.find(record => record.pageNum === row.pageNum &&
        indices.every(index => app.getMergeSourceIndices(record).includes(index)) &&
        (importedTexts.get(record.dataId) ?? record.mergedText) !== (record._initialText ?? record.mergedText));
      if (record) return { id: record.dataId, record };
      // 链接和文字层是同一段原文的两个别名，显式正文替换只绘制一次。
      if (indices.length && row.sourceItems.every(({index,item}) => importedTexts.has(`p${row.pageNum}-${index}`) && importedTexts.get(`p${row.pageNum}-${index}`) !== item.str)) return { id: `p${row.pageNum}-${indices[0]}` };
      return null;
    };

const getDirectoryLinkGeometry = row => {
      const number=row.pageNum,owner=getAnnotationTextOwner(row);
      const annotationText=getAnnotationImportedText(row);
      const text=annotationText!==row.text?annotationText:owner?.record
        ? importedTexts.get(owner.id)??owner.record.mergedText
        : app.joinMergedTextParts(row.sourceItems.map(({item,index})=>importedTexts.get(`p${number}-${index}`)??item.str));
      const sourceChanged=text!==row.text;
      if(!sourceChanged&&!row.sourceItems.some(({index})=>app.regionEditor.has(`p${number}-${index}`)))return null;
      const layouts=app.plainReplacementLayoutCache.get(number)?.layouts;
      const fixed=layouts?.get(row.id)||(row.sourceItems.length===1&&(layouts?.get(owner?.id)||layouts?.get(`p${number}-${row.sourceItems[0].index}`)));
      let start=fixed?.x??row.bounds.x,contentWidth=fixed?.contentWidth;
      if(!Number.isFinite(contentWidth)){
        const item=row.dominantItem||row.sourceItems[0]?.item,size=Math.max(1,Math.abs(item?.transform?.[3]||12));
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
        const font=app.getLoadedPdfFont(number,item?.fontName);
        ctx.font=`${size}px ${app.getReplacementFontFamily(text,row.textStyle.fontFamily||'serif',font?.name||'',font)}`;
        contentWidth=ctx.measureText(text).width;
      }
      return {text,start,right:start+contentWidth,originalRight:row.bounds.x+row.bounds.width};
    };

const getDirectoryLeaderEdits = async pageNum => {
      const rows=await getPageAnnotationTexts(pageNum);
      if(rows.length<2)return [];
      const content=await app.getPageTextContent(pageNum),items=content.items.filter(item=>item.str?.trim());
      const page=await app.pdfDoc.getPage(pageNum),width=page.view[2]-page.view[0];
      return rows.flatMap(row=>{
        const geometry=getDirectoryLinkGeometry(row),first=row.sourceItems[0]?.item;
        if(!geometry||!first||row.bounds.x>width*.5)return [];
        const number=items.find(item=>/^\d{1,5}$/.test(item.str.trim())&&item.transform[4]>width*.7
          &&Math.abs(item.transform[5]-first.transform[5])<Math.abs(first.transform[3]||12)*.45);
        if(!number)return [];
        const leaderEnd=number.transform[4]-27;
        if(leaderEnd<=row.bounds.x+row.bounds.width+4)return [];
        return [{row,geometry,leaderEnd,pageNumberLeft:number.transform[4],dotY:row.bounds.y+row.bounds.height*.29}];
      });
    };

const fitAnnotationLinkToText = (section, pageDiv, row, label) => {
      const anchor=section.querySelector('a');
      if(!anchor)return;
      const spans=label?[label]:row.sourceItems.map(({index})=>
        pageDiv.querySelector(`.textLayer [data-source-index="${index}"]:not([data-element-alias-hidden])`)).filter(Boolean);
      const scale=app.getPageScale(Number(pageDiv.dataset.pageNumber));
      const boxes=spans.flatMap(span=>{
        const layout=app.overflowApi.getLayout(span),raw=span.getBoundingClientRect();
        if(layout?.lineInk?.length&&Number.isFinite(layout.baselineOffset)){
          const inset=layout.paintInsetLeft||0;
          return layout.lineInk.map((ink,index)=>{
            const shift=layout.alignment==='center'?(layout.width-inset-ink.advance)/2:layout.alignment==='right'?layout.width-inset-ink.advance:0;
            return {left:raw.left+Math.max(0,inset+shift+(ink.left||0))*scale,right:raw.left+Math.min(layout.width,inset+shift+(ink.right??ink.advance))*scale,
              top:raw.top+(layout.baselineOffset+index*layout.lineHeight-ink.ascent)*scale,bottom:raw.top+(layout.baselineOffset+index*layout.lineHeight+ink.descent)*scale};
          }).filter(box=>Object.values(box).every(Number.isFinite)&&box.right>box.left&&box.bottom>box.top);
        }
        const range=document.createRange();range.selectNodeContents(span);
        return [...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0);
      });
      section.style.pointerEvents='none';
      anchor.querySelectorAll('[data-link-hit]').forEach(hit=>hit.remove());
      Object.assign(anchor.style,{pointerEvents:'none',cursor:'default',inset:'auto'});
      if(!boxes.length){Object.assign(anchor.style,{width:'0px',height:'0px'});return;}
      const origin=section.getBoundingClientRect(),left=Math.min(...boxes.map(box=>box.left)),top=Math.min(...boxes.map(box=>box.top));
      const right=Math.max(...boxes.map(box=>box.right)),bottom=Math.max(...boxes.map(box=>box.bottom));
      Object.assign(anchor.style,{left:`${left-origin.left}px`,top:`${top-origin.top}px`,width:`${right-left}px`,height:`${bottom-top}px`});
      for(const box of boxes){
        const hit=document.createElement('span');hit.dataset.linkHit='1';
        Object.assign(hit.style,{position:'absolute',pointerEvents:'auto',cursor:'pointer',left:`${box.left-left}px`,top:`${box.top-top}px`,width:`${box.right-box.left}px`,height:`${box.bottom-box.top}px`});
        anchor.appendChild(hit);
      }
    };

const applyAnnotationImportedTexts = pageNum => {
      let changed = 0;
      app.forEachPageDiv(pageNum, pageDiv => {
        const number = Number(pageDiv.dataset.pageNumber), rows = pageAnnotationTextCache.get(number)?.rows || [];
        const coveredSources = new Set();
        for (const row of rows) {
          const section = [...pageDiv.querySelectorAll('[data-annotation-id]')].find(el => el.getAttribute('data-annotation-id') === row.annotationId);
          if (!section) continue;
          const directoryGeometry=getDirectoryLinkGeometry(row);
          if(directoryGeometry){
            const scale=app.getPageScale(number),maxWidth=(pageDiv.clientWidth/scale-row.bounds.x-8);
            section.style.width=`${Math.max(1,Math.min(maxWidth,directoryGeometry.right-row.bounds.x))*scale}px`;
            section.querySelector('a')?.style.setProperty('width','100%');
          }else if(section.dataset.dynamicTextLink==='1')section.style.removeProperty('width');
          if(directoryGeometry)section.dataset.dynamicTextLink='1';else delete section.dataset.dynamicTextLink;
          const newText = getAnnotationImportedText(row);
          let label = section.querySelector('.element-json-replacement');
          if (!app.regionEditor.has(row.id)&&(newText === row.text && (!app.fontSettings.allText || !app.plainReplacementLayoutCache.get(number)?.layouts.has(row.id)) || getAnnotationTextOwner(row))) {
            label?.remove();
            fitAnnotationLinkToText(section,pageDiv,row,null);
            continue;
          }
          row.sourceItems.forEach(({index}) => coveredSources.add(index));
          if (!label) {
            label = document.createElement('span');
            label.className = 'element-json-replacement';
            label.setAttribute('data-id', `${row.id}-replacement`);
            section.appendChild(label);
          }
          if (label.textContent !== newText) changed++;
          const fixed=app.plainReplacementLayoutCache.get(number)?.layouts.get(row.id);
          label.textContent = fixed?.lines?.join('\n') ?? newText;label.dataset.jsonLogicalText=newText;
          app.markTextOverflow(label, fixed);
          const rect = section.getBoundingClientRect(), scale = app.getPageScale(number), item = row.sourceItems[0].item;
          const font = app.getLoadedPdfFont(number, (row.dominantItem || item).fontName), size = (fixed?.fontSize ?? Math.abs(item.transform[3])) * scale;
          const singleLine = fixed?.singleLine ?? (!/[\r\n]/.test(newText) && row.sourceItems.every(source => Math.abs(source.item.transform[5] - item.transform[5]) < Math.abs(item.transform[3]) * .15));
          const family = app.getReplacementFontFamily(newText, row.textStyle.fontFamily || 'serif', font?.name || '', font);
          const width = fixed ? fixed.width*scale : rect.width;
          Object.assign(label.style, {
            position: 'absolute',
            left:fixed?`${fixed.x*scale-rect.left+pageDiv.getBoundingClientRect().left}px`:'0',
            top:fixed?`${fixed.top*scale-rect.top+pageDiv.getBoundingClientRect().top}px`:'0',
            width: `${width}px`,
            height: '100%',
            boxSizing: 'border-box',
            padding: '0',
            color: row.color,
            background: 'transparent',
            zIndex: '1',
            pointerEvents: 'none',
            whiteSpace:'pre',
            overflowWrap: singleLine ? 'normal' : 'anywhere',
            overflow: 'hidden',
            fontFamily: family,
            fontWeight: '400',
            fontStyle: font?.italic || /italic|oblique/i.test(font?.name || '') ? 'italic' : 'normal',
            fontSize: `${size}px`, letterSpacing:`${(fixed?.letterSpacing || 0)*scale}px`, wordSpacing:`${(fixed?.wordSpacing || 0)*scale}px`,
            lineHeight:fixed?`${fixed.lineHeight*scale}px`:'1.15',textAlign:fixed?.alignment||'left'
          });
          label.style.height = `${fixed?fixed.height*scale:rect.height}px`;
          fitAnnotationLinkToText(section,pageDiv,row,label);
        }
        const layer = pageDiv.querySelector('.textLayer');
        for (const el of layer?.querySelectorAll('[data-id]') || []) {
          const record = app.mergeRecords.find(item => item.mergedSpan === el),
            indices = record ? app.getMergeSourceIndices(record) : [Number(el.dataset.sourceIndex)];
          const hidden = indices.length && indices.every(index => coveredSources.has(index));
          if (hidden) {
            if (!el.dataset.elementAliasHidden) el.dataset.elementAliasHidden = JSON.stringify(el.style.visibility || '');
            el.style.visibility = 'hidden';
          } else if (el.dataset.elementAliasHidden) {
            el.style.visibility = JSON.parse(el.dataset.elementAliasHidden);
            delete el.dataset.elementAliasHidden;
          }
        }
        assignPageElementIds(pageDiv, number);
      });
      return changed;
    };

const assignContentDataIds = pageNum => {
      const mergesBySpan = new Map(app.mergeRecords.map(record => [record.mergedSpan, record]));
      app.forEachPageDiv(pageNum, pageDiv => {
        const layer = pageDiv.querySelector('.textLayer');
        const pageNum = pageDiv.getAttribute('data-page-number') || '';
        assignPageElementIds(pageDiv, pageNum);
        if (!layer) return;
        const els = layer.querySelectorAll('*');
        let sourceSeq = 0;
        for (const el of els) {
          // 跳过非内容元素（文本层结束标记、合并覆盖层、框选矩形）
          if (el.classList.contains('endOfContent') || el.classList.contains('edit-cover') || el.classList.contains('merge-select-rect')) continue;
          if (!(el.textContent || '').trim()) continue;
          if (el.classList.contains('is-merged')) {
            const mergeRecord = mergesBySpan.get(el);
            if (mergeRecord) el.setAttribute('data-id', app.ensureMergeDataId(mergeRecord));
            continue;
          }
          if (!isPlainContentElement(el)) continue;
          sourceSeq++;
          if (!el.dataset.sourceIndex) el.dataset.sourceIndex = String(sourceSeq);
          el.setAttribute('data-id', `p${pageNum}-${el.dataset.sourceIndex}`);
        }
        assignPageElementIds(pageDiv, pageNum);
      });
    };

const reconcilePageSourceDataIds = async pageNum => {
      if (!pageNum) return 0;
      const pageDiv = app.getPageDiv(pageNum);
      const layer = pageDiv && pageDiv.querySelector('.textLayer');
      if (!layer) return 0;
      const textContent = await app.getPageTextContent(pageNum);
      if (!textContent?.items) return 0;
      let pdfPage = null;
      try {
        pdfPage = await app.pdfDoc.getPage(pageNum);
      } catch (fontPageErr) {
        console.warn('读取页面字体对象失败:', fontPageErr);
      }
      const removedIndices = app.getPageMergedSourceIndices(pageNum);
      const normalizeSourceText = text => app.cleanTextForMatch(text).replace(/\s+/g, ' ');
      const sourceItems = [];
      let sourceIndex = 0;
      for (const _textItem3 of textContent.items) {
        const sourceText = _textItem3.str || '';
        if (!sourceText.trim()) continue;
        sourceIndex++;
        if (removedIndices.has(sourceIndex)) continue;
        const textStyle = textContent.styles && textContent.styles[_textItem3.fontName];
        sourceItems.push({
          index: sourceIndex,
          text: normalizeSourceText(sourceText),
          fontName: _textItem3.fontName || '',
          advanceEm: _textItem3.width / Math.hypot(_textItem3.transform[0], _textItem3.transform[1]),
          ascent: textStyle?.ascent,
          descent: textStyle?.descent,
          fontFamily: textStyle && textStyle.fontFamily ? textStyle.fontFamily : ''
        });
      }
      const sourceByIndex = new Map(sourceItems.map(item => [item.index, item]));
      const candidates = [];
      const all = layer.querySelectorAll('*');
      for (const el of all) {
        if (el.classList.contains('is-merged') || el.classList.contains('endOfContent') || el.classList.contains('edit-cover') || el.classList.contains('merge-select-rect')) continue;
        // 只处理叶子文本元素，避免将 textLayer 内的容器 div 当成额外文本段。
        if (!isPlainContentElement(el)) continue;
        if (!(el.textContent || '').trim()) continue;
        candidates.push(el);
      }
      const used = new Set();
      let cursor = 0;
      let reconciled = 0;
      const findSource = match => {
        const position = sourceItems.findIndex((item, index) => index >= cursor && match(item));
        return position >= 0 ? position : sourceItems.findIndex(match);
      };
      for (const candidate of candidates) {
        const candidateText = normalizeSourceText(candidate.textContent);
        const existingIndex = parseInt(candidate.dataset.sourceIndex, 10);
        const existingItem = sourceByIndex.get(existingIndex);
        const existingId = `p${pageNum}-${existingIndex}`;
        const isImportedValue = existingIndex > 0 && importedTexts.has(existingId) && (candidate.textContent === importedTexts.get(existingId) || candidate.dataset.jsonLogicalText === importedTexts.get(existingId));
        let matchedPos = -1;
        if (existingItem && !used.has(existingIndex) && (existingItem.text === candidateText || isImportedValue)) {
          matchedPos = findSource(item => item.index === existingIndex);
        }
        if (matchedPos < 0) {
          matchedPos = findSource(item => !used.has(item.index) && item.text === candidateText);
        }
        if (matchedPos < 0) continue;
        const matchedIndex = sourceItems[matchedPos].index;
        used.add(matchedIndex);
        cursor = Math.max(cursor, matchedPos + 1);
        candidate.dataset.sourceIndex = String(matchedIndex);
        candidate.setAttribute('data-id', `p${pageNum}-${matchedIndex}`);
        // 记录 PDF.js 已加载的嵌入字体名称，供普通文本替换时复用原字体。
        const matchedSource = sourceItems[matchedPos];
        let loadedFontName = '';
        if (pdfPage && matchedSource.fontName) {
          try {
            const fontObject = pdfPage.commonObjs.get(matchedSource.fontName);
            loadedFontName = fontObject && fontObject.loadedName ? fontObject.loadedName : '';
            candidate.dataset.pdfOriginalFontName = fontObject?.name || '';
            candidate.dataset.pdfFontWeight = app.inferFontWeight(fontObject?.name, getComputedStyle(candidate).fontWeight);
            candidate.dataset.pdfFontStyle = fontObject?.italic || /italic|oblique/i.test(fontObject?.name || '') ? 'italic' : getComputedStyle(candidate).fontStyle;
          } catch (fontObjectErr) {
            // 字体对象尚未进入 commonObjs 时使用 textContent 提供的字体族。
          }
        }
        if (loadedFontName || matchedSource.fontFamily) {
          const escapedLoadedName = loadedFontName.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          candidate.dataset.pdfFontFamily = (escapedLoadedName ? `"${escapedLoadedName}", ` : '') + (matchedSource.fontFamily || 'sans-serif');
        }
        candidate.dataset.pdfFontName = matchedSource.fontName;
        const advance = matchedSource.advanceEm;
        if (advance > 0 && Number.isFinite(advance) && candidateText === matchedSource.text) {
          const value = String(advance);
          if (candidate.dataset.pdfAdvanceEm !== value) candidate.dataset.pdfAdvanceEm = value;
        }
        if (Number.isFinite(matchedSource.ascent)) candidate.dataset.pdfFontAscent = String(matchedSource.ascent);
        if (Number.isFinite(matchedSource.descent)) candidate.dataset.pdfFontDescent = String(matchedSource.descent);
        reconciled++;
      }
      return reconciled;
    };

const reconcileRenderedSourceDataIds = async () => {
      const pageDivs = app.viewerDiv.querySelectorAll('.page[data-page-number]');
      for (const _pageDiv of pageDivs) {
        const pageNum = parseInt(_pageDiv.getAttribute('data-page-number'), 10);
        if (pageNum > 0) {
          assignContentDataIds(pageNum);
          await reconcilePageSourceDataIds(pageNum);
          if (_pageDiv.querySelector('.textLayer') || _pageDiv.querySelector('.annotationLayer')) await getPageAnnotationTexts(pageNum);
        }
      }
    };

const getSpanIndex = span => {
      const layer = span.closest('.textLayer');
      if (!layer) return -1;
      const spans = layer.querySelectorAll('span');
      return [...spans].indexOf(span);
    };
return {get normalizeImportedSegments(){return normalizeImportedSegments;},
get pageAnnotationTextCache(){return pageAnnotationTextCache;},
get buildJsonSegmentsForPage(){return buildJsonSegmentsForPage;},
get importedTexts(){return importedTexts;},set importedTexts(value){importedTexts=value;},
get cancelImport(){return cancelImport;},
get jsonImportSequence(){return jsonImportSequence;},set jsonImportSequence(value){jsonImportSequence=value;},
get applyImportedTexts(){return applyImportedTexts;},
get assignPageElementIds(){return assignPageElementIds;},
get isPlainContentElement(){return isPlainContentElement;},
get getPageAnnotationTexts(){return getPageAnnotationTexts;},
get getAnnotationImportedText(){return getAnnotationImportedText;},
get getAnnotationTextOwner(){return getAnnotationTextOwner;},
get getDirectoryLeaderEdits(){return getDirectoryLeaderEdits;},
get applyAnnotationImportedTexts(){return applyAnnotationImportedTexts;},
get assignContentDataIds(){return assignContentDataIds;},
get reconcilePageSourceDataIds(){return reconcilePageSourceDataIds;},
get reconcileRenderedSourceDataIds(){return reconcileRenderedSourceDataIds;},
get getSpanIndex(){return getSpanIndex;}};
}});
