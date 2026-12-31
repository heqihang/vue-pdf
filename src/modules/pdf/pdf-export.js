import * as PDFLib from 'pdf-lib'
/** export 功能模块，通过实时app接口访问其他功能。 */
export const PDFExport =Object.freeze({create:app=>{
const scope = app.scope;
const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
const PDF_EXPORT_RASTER_SCALE = 2;

const embedCanvasPng = async (pdfLibDoc, canvas, imageCache) => {
      const dataUrl = canvas.toDataURL('image/png');
      if (imageCache && imageCache.has(dataUrl)) return imageCache.get(dataUrl);
      const image = await pdfLibDoc.embedPng(app.dataUrlToUint8Array(dataUrl));
      if (imageCache) imageCache.set(dataUrl, image);
      return image;
    };

const drawPdfVectorLines = (page, font, layout, x, topY, bounds, color = 'rgb(0, 0, 0)') => {
      if(layout.prefixText){drawPdfVectorLines(page,font,{...layout,prefixText:undefined,lines:[layout.prefixText],alignment:'left',width:layout.paintInsetLeft,clip:false},x-(layout.paintInsetLeft||0),topY,null,color);}
      const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color);
      const values = hex ? (hex[1].length === 3 ? [...hex[1]].map(value => value + value).join('') : hex[1]).match(/../g).map(value => parseInt(value, 16)) : color.match(/\d+(?:\.\d+)?/g);
      const rgb = (values?.length >= 3 ? values.slice(0, 3) : [0, 0, 0]).map(value => Math.max(0, Math.min(255, Number(value))) / 255);
      // 同一段必须作为一个多行 PDF 文本对象写入。逐行 drawText 会产生多个
      // 相互独立的文本对象，阅读器拖选时容易按内容流顺序跳到邻近旧文字。
      const multilineText = layout.lines.join('\n');
      if (!multilineText) return;
      const letterSpacing=layout.letterSpacing||0, wordSpacing=layout.wordSpacing||0;
      const lineWidth=line=>font.widthOfTextAtSize(line,layout.fontSize)+Math.max(0,[...line].length-1)*letterSpacing+(line.match(/[ \u00a0]/g)||[]).length*wordSpacing;
      const show=(font,text)=>{
        if(!wordSpacing)return PDFLib.showText(font.encodeText(text));
        // Type0/CID fonts do not apply Tw to mapped Unicode spaces. TJ adds the
        // exact word gap while retaining real, selectable space characters.
        const parts=text.split(/([ \u00a0])/).filter(Boolean).flatMap(part=>[font.encodeText(part),...(/^[ \u00a0]$/.test(part)?[PDFLib.PDFNumber.of(-wordSpacing*1000/layout.fontSize)]:[])]);
        return PDFLib.PDFOperator.of('TJ',[page.doc.context.obj(parts)]);
      };
      const baselineY = topY - (layout.baselineOffset ?? font.heightAtSize(layout.fontSize, {
        descender: false
      }));
      // 固定合并框使用真实 PDF 裁剪路径，墨迹也不能超出框外。
      const clipped = layout.clip && bounds;
      if (clipped) page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.rectangle(bounds.x, bounds.y, bounds.width, bounds.height), PDFLib.clip(), PDFLib.endPath());
      try {
      if (font.originalFonts) {
        const names = new Map(font.originalFonts.map(font => [font, page.node.newFontDictionary('OriginalEditFont', font.originalRef)]));
        const operators = [PDFLib.pushGraphicsState(), PDFLib.beginText(), PDFLib.setTextRenderingMode(0), PDFLib.setCharacterSpacing(letterSpacing), PDFLib.setWordSpacing(0), PDFLib.setCharacterSqueeze(100), PDFLib.setTextRise(0), PDFLib.setFillingRgbColor(...rgb), ...(font.syntheticBold ? [PDFLib.setStrokingRgbColor(...rgb), PDFLib.setLineWidth(font.syntheticStrokeWidth ?? layout.fontSize * .028), PDFLib.setTextRenderingMode(2)] : [])];
        layout.lines.forEach((line, index) => {
          const offset = bounds ? (bounds.width - lineWidth(line)) * (layout.alignment === 'right' ? 1 : layout.alignment === 'center' ? .5 : 0) : 0;
          operators.push(PDFLib.setTextMatrix(1, 0, font.syntheticItalic ? .2 : 0, 1, x + Math.max(0, offset), baselineY - index * layout.lineHeight));
          for (const run of font.runs(line)) operators.push(PDFLib.setFontAndSize(names.get(run.font), layout.fontSize), show(run.font,run.text));
        });
        page.pushOperators(...operators, PDFLib.endText(), PDFLib.popGraphicsState());
        
        return;
      }
      if (font.originalRef || font.ref) {
        const name = page.node.newFontDictionary('OriginalEditFont', font.originalRef || font.ref);
        page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.beginText(), PDFLib.setCharacterSpacing(letterSpacing),PDFLib.setWordSpacing(0), PDFLib.setFillingRgbColor(...rgb),
          PDFLib.setFontAndSize(name, layout.fontSize), ...(font.syntheticBold ? [PDFLib.setStrokingRgbColor(...rgb), PDFLib.setLineWidth(font.syntheticStrokeWidth ?? layout.fontSize * .028), PDFLib.setTextRenderingMode(2)] : []), PDFLib.setLineHeight(layout.lineHeight),
          PDFLib.setTextMatrix(1, 0, font.syntheticItalic ? .2 : 0, 1, x, baselineY),
          ...layout.lines.flatMap((line, index) => [...(['center','right'].includes(layout.alignment) && bounds ? [PDFLib.setTextMatrix(1, 0, font.syntheticItalic ? .2 : 0, 1, x + Math.max(0, (bounds.width - lineWidth(line)) * (layout.alignment === 'right' ? 1 : .5)), baselineY - index * layout.lineHeight)] : index ? [PDFLib.nextLine()] : []), show(font,line)]),
          PDFLib.endText(), PDFLib.popGraphicsState());
        
        return;
      }
      page.drawText(multilineText, {
        x,
        y: baselineY,
        size: layout.fontSize,
        font,
        lineHeight: layout.lineHeight,
        color: PDFLib.rgb(...rgb)
      });
      } finally { if (clipped) page.pushOperators(PDFLib.popGraphicsState()); }
    };

const downloadBlob = (bytes, filename, mimeType) => {
      const blob = new Blob([bytes], {
        type: mimeType || 'application/pdf'
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.hidden = true;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // 部分浏览器在 click() 返回后才真正开始读取 Blob，延迟释放可避免偶发空文件。
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 0);
    };

const getEditedFileName = () => {
      if (!app.currentFileName) return 'edited.pdf';
      const dotIdx = app.currentFileName.lastIndexOf('.');
      const base = dotIdx > 0 ? app.currentFileName.substring(0, dotIdx) : app.currentFileName;
      return `${base}_edited.pdf`;
    };

const drawPlainImportedEdit = async (pdfLibDoc, pages, edit, fontCache, imageCache) => {
      const page = pages[edit.pageNum - 1], item = edit.item;
      const bounds = app.getPlainImportedEditBounds(edit);
      if (!page || !bounds) return false;
      const sourceSize = Math.max(1, Math.hypot(item.transform[0], item.transform[1]), Math.hypot(item.transform[2], item.transform[3]), Math.abs(item.height || 0));
      const size = edit.replacementLayout?.fontSize ?? sourceSize;
      const text = app.normalizePdfVectorText(edit.replacementLayout?.text ?? edit.newText);
      const font = await app.getPdfVectorFont(pdfLibDoc, fontCache, edit.fontFamily, edit.fontWeight, edit.fontStyle, {
        page,
        originalFontName: edit.originalFontName,
        strokeWidth: edit.replacementLayout?.fontStrokeWidthPt,
        text: [text, ...(edit.replacementLayout?.lines || []), '...'].join('\n')
      });
      if (!app.canEncodePdfVectorText(font, text)) throw new Error(`原字体无法写入替换文字：${edit.dataId}`);
      if (Math.abs(item.transform[1])>.01 || Math.abs(item.transform[2])>.01) {
        const fixed=edit.replacementLayout,layout=app.layoutFixedPdfText(text,font,size,fixed?.lineHeight||size*1.2,fixed?.width??Math.abs(item.width),fixed?.height??font.heightAtSize(size),{singleLine:true,baselineOffset:fixed?.baselineOffset ?? font.heightAtSize(size,{descender:false})});
        if(fixed)Object.assign(layout,fixed);
        page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.concatTransformationMatrix(...item.transform.slice(0,4).map(value=>value/sourceSize),item.transform[4]+(fixed?.offsetX||0),item.transform[5]-(fixed?.offsetY||0)));
        try{drawPdfVectorLines(page,font,layout,0,layout.baselineOffset,{x:0,y:layout.baselineOffset-layout.height,width:layout.width,height:layout.height},fixed?.color);}finally{page.pushOperators(PDFLib.popGraphicsState());}
        return 'vector';
      }

      const pageWidth = page.getWidth(), pageHeight = page.getHeight();
      const sourceWidth = Math.abs(item.width || bounds.width), sourceX = item.transform[4];
      const singleLine = edit.replacementLayout?.singleLine ?? (!edit.bounds && !/[\r\n]/.test(text));
      const width = edit.replacementLayout?.width ?? (edit.bounds ? bounds.width : Math.max(sourceWidth, font.widthOfTextAtSize(text.replace(/\n/g, ''), size)));
      const centered = !edit.bounds && Math.abs(sourceX + sourceWidth / 2 - pageWidth / 2) < size * .3;
      const x = edit.replacementLayout?.x ?? (edit.bounds ? bounds.x : Math.max(0, Math.min(centered ? sourceX + (sourceWidth - width) / 2 : sourceX, Math.max(0, pageWidth - width))));
      const topY = edit.replacementLayout?.top != null ? pageHeight - edit.replacementLayout.top : edit.bounds ? bounds.y + bounds.height : item.transform[5] + font.heightAtSize(size, {descender: false});
      const lineHeight = edit.replacementLayout?.lineHeight || (edit.bounds ? size * 1.15 : Math.max(size, font.heightAtSize(size)));
      const layout = edit.replacementLayout?.lines ? {
        lines: edit.replacementLayout.lines,
        fontSize: size, letterSpacing:edit.replacementLayout.letterSpacing||0, wordSpacing:edit.replacementLayout.wordSpacing||0,
        lineHeight
      } : singleLine ? {
        lines: [text],
        fontSize: size,
        lineHeight
      } : app.layoutPdfVectorText(text, font, size, lineHeight, width, pageHeight);
      const height = edit.replacementLayout?.fixedBounds ? edit.replacementLayout.height : Math.min(topY, font.heightAtSize(size) + (layout.lines.length - 1) * lineHeight);
      layout.clip = !!edit.replacementLayout?.fixedBounds;
      layout.baselineOffset = edit.replacementLayout?.baselineOffset;
      layout.alignment=edit.replacementLayout?.alignment;
      layout.prefixText=edit.replacementLayout?.prefixText;layout.paintInsetLeft=edit.replacementLayout?.paintInsetLeft;
      const inset=edit.replacementLayout?.paintInsetLeft||0;
      drawPdfVectorLines(page, font, layout, x+inset, topY, singleLine && !layout.clip ? null : {
        x:x+inset,
        y: topY - height,
        width:width-inset,
        height
      }, edit.replacementLayout?.color);
      return 'vector';
    };

// 覆盖源文件的打开动作，让所有导出的PDF从第一页顶部打开。
const setPdfOpenFirstPage = doc => {
      const first=doc.getPages()[0];
      if(!first)return;
      const {x,y,height}=first.getCropBox();
      doc.catalog.set(PDFLib.PDFName.of('OpenAction'),doc.context.obj([first.ref,PDFLib.PDFName.of('XYZ'),x,y+height,null]));
    };

// 只修改原有书签对象的 Title，保留原 PDF 的目标坐标、链接动作和树结构。
const writeOutlineTitles = (pdf, changes) => {
  if (!changes.size) return;
  const { PDFDict, PDFHexString, PDFName } = PDFLib;
  const outlineKey = PDFName.of('Outlines'), firstKey = PDFName.of('First');
  const nextKey = PDFName.of('Next'), titleKey = PDFName.of('Title');
  const root = pdf.context.lookup(pdf.catalog.get(outlineKey));
  const visited = new Set();
  const pending = root instanceof PDFDict ? [[root.get(firstKey), 'outline', 1]] : [];
  // PDF.js 按层读取书签，使用相同的顺序保持树路径编号一致。
  for (let i = 0; i < pending.length; i++) {
    const [ref, parent, index] = pending[i];
    const node = pdf.context.lookup(ref);
    if (!(node instanceof PDFDict) || visited.has(node)) continue;
    visited.add(node);
    const id = `${parent}-${index}`;
    if (changes.has(id)) {
      node.set(titleKey, PDFHexString.fromText(changes.get(id)));
      changes.delete(id);
    }
    pending.push([node.get(firstKey), id, 1], [node.get(nextKey), parent, index + 1]);
  }
  if (changes.size) throw new Error('无法匹配部分已修改的大纲书签，PDF 未导出。');
};

const previewRevisions=new WeakMap();
const generateEditedPdf = async (options={}) => {
      const omitted=new Set(options.omitRegionIds||[]);
      const onlyPage=Number.isInteger(options.pageNum)&&options.pageNum>0&&options.pageNum<=app.pdfDoc.numPages?options.pageNum:null;
      await app.prepareImportedFonts();
      if(!options.layoutsPrepared)await app.prepareImportedReplacementLayouts(onlyPage);
      const plainImportedEdits = await app.collectPlainImportedEdits(onlyPage);
      // 合并本身只改变文本层的分段结构，原 PDF 的矢量文字并未发生变化。
      // 因此只把内容真正变化的合并区域写回 PDF，避免把几百个未改区域
      // 截图后重复嵌入，造成文件从几百 KB 膨胀到几十 MB。
      const editedMerges = app.mergeApi.mergeRecords.filter(merge => {
        if(onlyPage&&merge.pageNum!==onlyPage)return false;
        const initialText = merge._initialText ?? merge.mergedText;
        const text = app.importedTexts.get(merge.dataId) ?? merge.mergedText;
        return app.fontSettings.allText || app.regionEditor.has(merge.dataId) || !!merge.replacementFlow || String(text ?? '') !== String(initialText ?? '');
      });
      if (editedMerges.length === 0 && plainImportedEdits.length === 0 && !omitted.size) return null;

      // Repeated undo/redo often revisits the exact same page layout.
      // Cache only small single-page vector PDFs, scoped to the source document.
      const sourceDoc=app.pdfDoc;
      const revisionKey=options.preview&&onlyPage?JSON.stringify({
        page:onlyPage,omit:[...omitted].sort(),fonts:app.fontSettings.snapshot(),edits:plainImportedEdits,
        regions:app.regionEditor.snapshot(),
        merges:editedMerges.map(record=>Object.fromEntries(['dataId','mergedText','leftPt','topPt','widthPt','heightPt','fontSizePt','lineHeightPt','fontFamily','importedFontFamily','fontColor','fontWeight','fontStyle','originalFontName','replacementFontName','replacementFixed','replacementFlow'].map(key=>[key,record[key]])))
      }):null;
      const revisions=previewRevisions.get(sourceDoc);
      if(revisionKey&&revisions?.has(revisionKey)){
        const cached=revisions.get(revisionKey);revisions.delete(revisionKey);revisions.set(revisionKey,cached);
        return cached;
      }
      const isolatedPreview=!!(options.preview&&onlyPage);
      const pdfLibDoc = await app.loadEditablePdf(isolatedPreview?{pageNum:onlyPage}:{});
      // 保留原页码索引供编辑逻辑使用，预览文档本身只含目标页。
      const pages = isolatedPreview?{[onlyPage-1]:pdfLibDoc.getPage(0)}:pdfLibDoc.getPages();
      const fontCache = new Map();
      const imageCache = new Map();
      let vectorTextCount = 0;
      let rasterFallbackCount = 0;

      // 先从原内容流中真正移除被替换区域的旧文本对象。若只画白色矩形，
      // 旧文字虽然不可见，仍会参与复制和拖选，并与新文字交叉排序。
      const nativeFlowReplays = new Map(app.fontSettings.enabled ? [] : editedMerges.filter(record=>!omitted.has(record.dataId)&&!app.regionEditor.has(record.dataId)).map(record => [record, app.captureOriginalMergeFlow(pdfLibDoc, pages[record.pageNum - 1], record, fontCache)]));
      // 同样位移的原表格文字批量原样重放，保留字形、字距和字号，避免逐格重排。
      const nativePlainGroups = new Map(), nativePlainReplays = new Map();
      for (const edit of plainImportedEdits) {
        if(omitted.has(edit.dataId))continue;
        const shift = edit.replacementLayout?.nativeShift, index = Number(/^p\d+-(\d+)$/.exec(edit.dataId)?.[1]);
        if (!shift || !index || edit.newText !== edit.originalText) continue;
        const key = `${edit.pageNum}:${shift.x.toFixed(6)}:${shift.y.toFixed(6)}`;
        if (!nativePlainGroups.has(key)) nativePlainGroups.set(key, {pageNum:edit.pageNum, shift, edits:[], indices:[]});
        const group = nativePlainGroups.get(key);group.edits.push(edit);group.indices.push(index);
      }
      for (const group of nativePlainGroups.values()) {
        const replay = app.captureOriginalMergeFlow(pdfLibDoc, pages[group.pageNum-1], {
          pageNum:group.pageNum, sourceIndices:group.indices, mergedText:'', _initialText:'',
          replacementFlow:{changed:false,x:group.shift.x,recordX:0,originalTop:0,top:group.shift.y}
        }, fontCache);
        if (replay) group.edits.forEach((edit,index) => nativePlainReplays.set(edit,index ? '' : replay));
      }
      const textRemovalBoxesByPage = new Map();
      const addTextRemovalBox = (pageNum, box) => {
        if (!box || !(box.width > 0) || !(box.height > 0)) return;
        if (!textRemovalBoxesByPage.has(pageNum)) textRemovalBoxesByPage.set(pageNum, []);
        textRemovalBoxesByPage.get(pageNum).push(box);
      };
      const trimCircleBox=(box,circle)=>box&&circle?{...box,sourceLeft:circle.right-.12}:box;
      for (const removalMerge of editedMerges) {
        const removalPage = pages[removalMerge.pageNum - 1];
        if (!removalPage) continue;
        const removalPageHeight = removalPage.getSize().height;
        const removalMergeHeight = removalMerge.heightPt || removalMerge.fontSizePt * 1.3;
        await app.getPageTextContent(removalMerge.pageNum);
        const circle=removalMerge.replacementFixed?.choiceGlyph;
        const sourceBoxes = app.mergeApi.getMergeSourceIndices(removalMerge)
          .filter(index=>index!==removalMerge.replacementFixed?.preservedMarkerIndex)
          .flatMap(index=>app.getOriginalSourceBoxes(removalMerge.pageNum,[index]).map(box=>trimCircleBox(box,index===circle?.index?circle:null)));
        if (sourceBoxes.length) {
          for (const box of sourceBoxes) addTextRemovalBox(removalMerge.pageNum, box);
          continue;
        }
        addTextRemovalBox(removalMerge.pageNum, {
          x: removalMerge.leftPt,
          y: removalPageHeight - removalMerge.topPt - removalMergeHeight,
          width: removalMerge.widthPt,
          height: removalMergeHeight + app.mergeApi.MERGE_COVER_TOP_OVERLAP_PT
        });
      }
      for (const _edit of plainImportedEdits) {
        addTextRemovalBox(_edit.pageNum, trimCircleBox(app.getPlainImportedEditBounds(_edit),_edit.replacementLayout?.choiceGlyph));
      }
      // 旧恢复文件中的原文区域可能没有替换模型，也需要在移动底图里移除。
      const coveredIds=new Set([...editedMerges.map(record=>record.dataId),...plainImportedEdits.map(edit=>edit.dataId)]);
      for(const id of omitted){
        if(coveredIds.has(id))continue;
        const match=/^p(\d+)-(\d+)$/.exec(id),record=app.mergeApi.mergeRecords.find(record=>record.dataId===id);
        const number=record?.pageNum||Number(/^p(\d+)-/.exec(id)?.[1]);
        if(!number||onlyPage&&number!==onlyPage)continue;
        await app.getPageTextContent(number);
        let indices=record?app.mergeApi.getMergeSourceIndices(record).filter(index=>index!==record.replacementFixed?.preservedMarkerIndex):match?[Number(match[2])]:[];
        if(!indices.length){const annotation=(await app.getPageAnnotationTexts(number)).find(row=>row.id===id);indices=annotation?.sourceItems.map(source=>source.index)||[];}
        for(const box of app.getOriginalSourceBoxes(number,indices))addTextRemovalBox(number,box);
      }
      let removedOriginalTextCount = 0;
      textRemovalBoxesByPage.forEach((boxes, pageNum) => {
        const removalTargetPage = pages[pageNum - 1];
        if (removalTargetPage) {
          removedOriginalTextCount += app.removeUnderlyingPdfText(pdfLibDoc, removalTargetPage, boxes, fontCache);
          app.moveReplacementClosingRules(pdfLibDoc, removalTargetPage, pageNum);
        }
      });
      if (!removedOriginalTextCount) {
        console.warn('未识别到可安全移除的底层文本对象。');
      }

      // 目录点线是原 PDF 的矢量图形。文字变长或变短后重画这一小段，
      // 同时把链接注释的热区调整到可见文字宽度，避免覆盖点线。
      const directoryPages=new Set([...plainImportedEdits.map(edit=>edit.pageNum),...editedMerges.map(merge=>merge.pageNum)]);
      for(const number of directoryPages){
        if(onlyPage&&number!==onlyPage)continue;
        const page=pages[number-1];if(!page)continue;
        for(const entry of await app.getDirectoryLeaderEdits(number)){
          const {row,geometry,leaderEnd,pageNumberLeft,dotY}=entry;
          if(omitted.has(row.id)||row.sourceItems.some(({index})=>omitted.has(`p${number}-${index}`)))continue;
          // 从标题起点遮盖旧点线，避免原点线起点早于估算位置。
          const eraseFrom=Math.min(row.bounds.x,geometry.start)-.5,eraseTo=pageNumberLeft-2;
          if(eraseTo>eraseFrom)page.drawRectangle({x:eraseFrom,y:row.bounds.y,width:eraseTo-eraseFrom,height:row.bounds.height,color:PDFLib.rgb(1,1,1)});
          // 用实际的圆点绘制，避免零长度虚线在平头端点下完全不可见。
          const dotStart=geometry.right+8;
          for(let x=dotStart;x<=leaderEnd;x+=5){
            page.drawCircle({x,y:dotY,size:.35,color:PDFLib.rgb(.25,.25,.25)});
          }
          const annots=page.node.Annots()?.asArray?.()||[];
          for(const ref of annots){
            const dict=pdfLibDoc.context.lookup(ref),rect=dict?.get?.(PDFLib.PDFName.of('Rect'));
            const values=pdfLibDoc.context.lookup(rect)?.asArray?.().map(value=>value.asNumber?.());
            if(!values||values.length!==4||Math.abs(values[0]-row.bounds.x)>.5||Math.abs(values[1]-row.bounds.y)>.5||Math.abs(values[2]-row.bounds.x-row.bounds.width)>.5)continue;
            dict.set(PDFLib.PDFName.of('Rect'),pdfLibDoc.context.obj([row.bounds.x,row.bounds.y,Math.max(row.bounds.x+1,Math.min(pageNumberLeft-8,geometry.right)),row.bounds.y+row.bounds.height]));
            break;
          }
        }
      }

      // 处理合并记录
      let drawnMerges=0;
      for (const merge of editedMerges) {
        if(omitted.has(merge.dataId))continue;
        if(drawnMerges++%16===0)await app.yieldPdfUi();
        if (nativeFlowReplays.get(merge)) { app.appendOriginalTextFlow(pdfLibDoc, pages[merge.pageNum - 1], nativeFlowReplays.get(merge));vectorTextCount++;continue; }
        const page = pages[merge.pageNum - 1];
        if (!page) continue;
        const {
          height: pageHeight
        } = page.getSize();
        let mergeHeightPt = merge.replacementHeightPt || merge.heightPt || merge.fontSizePt * 1.3;
        let renderTopPt = merge.replacementTopPt ?? merge.topPt;
        let yPt = pageHeight - renderTopPt - mergeHeightPt;

        // 绘制合并后的文字（支持多行换行）
        // 替换后的文字保留原字号和字形，按内容换行。
        const isImportedText = merge.fitScale !== undefined;
        const fitScale = 1;
        const cssFontSize = (merge.cssFontSize || 12) * fitScale;
        const fontFamily = merge.importedFontFamily || merge.fontFamily || '"Microsoft YaHei", "SimSun", sans-serif';
        const fontStr = `${merge.fontWeight || 'normal'} ${cssFontSize}px ${fontFamily}`;
        const viewerScale = (merge.cssFontSize || 12) / merge.fontSizePt;
        const lineHeightCSS = merge.lineHeightPt * viewerScale * fitScale;

        // 优先写入真正的 PDF 文本对象，使修改内容可以选择、复制和搜索。
        try {
          // Offscreen merged regions may not have a rendered span yet; JSON is authoritative.
          const vectorText = app.normalizePdfVectorText(app.importedTexts.get(merge.dataId) ?? merge.mergedText);
          const vectorFont = await app.getPdfVectorFont(pdfLibDoc, fontCache, fontFamily, app.inferFontWeight(merge.originalFontName, merge.fontWeight), merge.fontStyle || 'normal', {
            page,
            originalFontName: merge.replacementFontName || merge.originalFontName, strokeWidth: merge.fontStrokeWidthPt, text: [vectorText, ...(merge.replacementFixed?.lines || []), '...'].join('\n')
          });
          if (app.canEncodePdfVectorText(vectorFont, vectorText)) {
            const preferredFontSizePt = merge.fontSizePt * fitScale;
            let preferredLineHeightPt = merge.lineHeightPt * fitScale;
            const vectorLayout = merge.replacementFixed ? {...merge.replacementFixed} : app.layoutFixedPdfText(vectorText, vectorFont, preferredFontSizePt, preferredLineHeightPt, merge.widthPt, merge.heightPt);
            vectorLayout.alignment = merge.replacementFixed?.alignment || merge.textAlign || 'left';
            renderTopPt = vectorLayout.top ?? merge.topPt;mergeHeightPt = vectorLayout.height;
            yPt = pageHeight - renderTopPt - mergeHeightPt;
            const paintX=(vectorLayout.x??merge.leftPt)+(vectorLayout.paintInsetLeft||0);
            const paintWidth=vectorLayout.width-(vectorLayout.paintInsetLeft||0);
            drawPdfVectorLines(page, vectorFont, {...vectorLayout,width:paintWidth}, paintX, pageHeight - renderTopPt, {
              x:paintX, y:pageHeight-renderTopPt-vectorLayout.height, width:paintWidth, height:vectorLayout.height
            }, merge.fontColor);
            vectorTextCount++;
            continue;
          }
          throw new Error(`无法写入 ${merge.dataId} 的文字字符。`);
        } catch (vectorErr) {
          throw vectorErr;
        }

        // 特殊 Unicode 字符无法由 PDF 标准字体编码时，保留 Canvas 兼容回退。
        try {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const dpr = PDF_EXPORT_RASTER_SCALE;
          const mergeScaleX = isImportedText ? 1 : merge.scaleX || 1;
          // 内容宽度 = 框选宽度 / scaleX（因为 scaleX 会拉伸内容）
          const cssW = merge.widthPt / mergeScaleX * viewerScale;
          const cssH = mergeHeightPt * viewerScale;
          canvas.width = Math.ceil(cssW * dpr);
          canvas.height = Math.ceil(cssH * dpr);
          ctx.scale(dpr, dpr);

          // 透明兼容层保留原始页面底色。
          ctx.clearRect(0, 0, cssW, cssH);

          // 英文优先按单词、中文按单字换行，避免英文单词被截断且兼容无空格中文。
          ctx.font = fontStr;
          ctx.fillStyle = '#000000';
          ctx.textBaseline = 'top';
          const tokens = app.mergeApi.tokenizeTextForWrap(merge.mergedText);
          let line = '';
          let lineY = 2;
          for (const _token3 of tokens) {
            if (!_token3) continue;
            const testLine = line + _token3;
            const metrics = ctx.measureText(testLine);
            if (metrics.width > cssW - 4 && line !== '') {
              ctx.fillText(line.trimStart(), 2, lineY);
              line = _token3;
              lineY += lineHeightCSS;
              if (lineY + cssFontSize > cssH) break;
            } else {
              line = testLine;
            }
          }
          if (line && lineY + cssFontSize <= cssH) {
            ctx.fillText(line.trimStart(), 2, lineY);
          }
          const pngImage = await embedCanvasPng(pdfLibDoc, canvas, imageCache);
          page.drawImage(pngImage, {
            x: merge.leftPt,
            y: yPt,
            width: merge.widthPt,
            height: merge.heightPt
          });
          rasterFallbackCount++;
        } catch (err) {
          console.warn('合并文字 Canvas 渲染失败:', err);
        }
      }

      // 处理未合并但由 JSON 按 data-id 修改的普通文本。
      let plainEditCount = 0;
      for (const [editIndex,_edit2] of plainImportedEdits.entries()) {
        if(omitted.has(_edit2.dataId))continue;
        if(editIndex%32===0)await app.yieldPdfUi();
        if (nativePlainReplays.has(_edit2)) {
          app.appendOriginalTextFlow(pdfLibDoc, pages[_edit2.pageNum-1], nativePlainReplays.get(_edit2));
          plainEditCount++;vectorTextCount++;continue;
        }
        const plainEditResult = await drawPlainImportedEdit(pdfLibDoc, pages, _edit2, fontCache, imageCache);
        if (plainEditResult) {
          plainEditCount++;
          if (plainEditResult === 'vector') vectorTextCount++;
          if (plainEditResult === 'raster') rasterFallbackCount++;
        }
      }

      pdfLibDoc.setProducer('PDF Viewer');
      setPdfOpenFirstPage(pdfLibDoc);
      const outputDoc=pdfLibDoc;
      // 对象流可压缩新增的页面指令和资源索引；不影响 PDF 阅读器兼容性。
      const result = {
        bytes: await outputDoc.save({
          useObjectStreams: true
        }),
        previewPage:options.preview&&onlyPage?onlyPage:null,
        changedPages:[...new Set([...editedMerges.map(record=>record.pageNum),...plainImportedEdits.map(edit=>edit.pageNum)])],
        modificationCount: editedMerges.length + plainEditCount,
        vectorTextCount,
        rasterFallbackCount
      };
      if(revisionKey&&sourceDoc===app.pdfDoc&&result.bytes.byteLength<=8*1024*1024){
        const cache=previewRevisions.get(sourceDoc)||new Map();
        cache.set(revisionKey,result);
        let total=[...cache.values()].reduce((sum,row)=>sum+row.bytes.byteLength,0);
        while(cache.size>4||total>24*1024*1024){
          const key=cache.keys().next().value;total-=cache.get(key).bytes.byteLength;cache.delete(key);
        }
        previewRevisions.set(sourceDoc,cache);
      }
      return result;
    };

app.downloadBtn.addEventListener('click', async () => {
      if(app.exportedPdf)return;
      if (!app.pdfDoc) {
        app.setStatus('⚠️ 请先加载 PDF 文件');
        return;
      }
      if (app.mergeApi.smartMerge.running) {
        app.setStatus('🤖 智能合并正在进行中，请稍候…');
        return;
      }
      if(app.jsonFileInput.dataset.importing){
        app.setStatus('📥 JSON 正在导入，请稍候…');
        return;
      }
      try {
        const sourceDoc=app.pdfDoc;
        if(app.regionResize.keyboardPending)await app.regionResize.whenKeyboardSettled();
        await app.regionEditor.whenGeometrySettled(true);
        if(sourceDoc!==app.pdfDoc)return;
        app.setStatus('📦 正在生成 PDF...');
        if (app.mergeApi.mergeRecords.length > 0 || app.importedTexts.size > 0 || app.regionEditor.size) {
          const preview=await app.buildImportedBackground();
          if(sourceDoc!==app.pdfDoc)return;
          if(!preview){app.setStatus('页面内容正在更新，请稍后导出');return;}
          const editedPdfResult=preview?.result;
          if (editedPdfResult) {
            const changes = new Map(app.outline.snapshotTranslations());
            let bytes = editedPdfResult.bytes;
            if (changes.size) {
              // 正文预览有缓存；按点击下载时的最新大纲写入独立副本。
              const doc = await PDFLib.PDFDocument.load(bytes, {updateMetadata:false});
              if (sourceDoc !== app.pdfDoc) return;
              writeOutlineTitles(doc, changes);
              bytes = await doc.save({useObjectStreams:true});
            }
            if (sourceDoc !== app.pdfDoc) return;
            app.downloadBlob(bytes, app.getEditedFileName());
            let exportStatus = `✅ 已下载修改后的 PDF · ${editedPdfResult.vectorTextCount} 处可复制文本`;
            if (editedPdfResult.rasterFallbackCount > 0) {
              exportStatus += ` · ${editedPdfResult.rasterFallbackCount} 处特殊字符使用兼容图像`;
            }
            app.setStatus(exportStatus);
            return;
          }
        }

        // 内容未修改时也设置打开位置，避免继承原PDF指向后续页的打开动作。
        const doc=await app.loadEditablePdf();
        if(sourceDoc!==app.pdfDoc)return;
        doc.setProducer('PDF Viewer');
        setPdfOpenFirstPage(doc);
        writeOutlineTitles(doc, new Map(app.outline.snapshotTranslations()));
        const bytes=await doc.save({useObjectStreams:true});
        if(sourceDoc!==app.pdfDoc)return;
        app.downloadBlob(bytes, app.currentFileName || 'document.pdf');
        app.setStatus('✅ 已下载 PDF');
      } catch (err) {
        console.error('下载失败:', err);
        app.setStatus(`❌ 下载失败: ${err.message || '未知错误'}`);
      }
    });
return {get setPdfOpenFirstPage(){return setPdfOpenFirstPage;},get PDF_EXPORT_RASTER_SCALE(){return PDF_EXPORT_RASTER_SCALE;},
get embedCanvasPng(){return embedCanvasPng;},
get drawPdfVectorLines(){return drawPdfVectorLines;},
get downloadBlob(){return downloadBlob;},
get getEditedFileName(){return getEditedFileName;},
get drawPlainImportedEdit(){return drawPlainImportedEdit;},
get generateEditedPdf(){return generateEditedPdf;}};
}});
