import { PDFRegionHit } from './pdf-region-hit.js';
import { PDFBatchPreview } from './pdf-batch-preview.js';
import { PDFRegionGroup } from './pdf-region-group.js';

/** 页面输入和显示统一使用 CSS px；仅在保存到 PDF 排版模型时换算，缩放后位置及字号一致。 */

  export const PDFRegionEditor = Object.freeze({ create: app => {
const scope = app.scope;
const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
    const overrides = new Map(), edited = new Set(), attributes = new WeakMap(), selector = '[data-id]';
    const canEdit=()=>!!app.mergeApi?.unmergeLocked&&!app.jsonFileInput.dataset.importing&&app.viewerContainer.classList.contains('show-span-boundaries');
    const regionId=element=>element.dataset.id?.replace(/-replacement$/, '');
    // 溢出框可能窄到连省略号都无法显示；显示文本为空仍须允许调整。
    const editable=element=>!!regionId(element)&&(element.dataset.textOverflow==='1'||!!element.textContent.trim())
      &&(element.dataset.textOverflow==='1'||element.dataset.spanBoundary==='1'||element.classList.contains('is-merged')||edited.has(regionId(element)));
    let target = null, busy = false, generation = 0, opener = null, timer = null, selectedId = null, navigationEpoch = 0, navigating = false;
    const navigationQueue=[],selectedIds=new Set();
    const dialog = document.createElement('dialog');
    dialog.className = 'pdf-font-dialog pdf-region-dialog';
    dialog.setAttribute('aria-labelledby', 'regionEditorTitle');
    dialog.innerHTML = `<form novalidate>
      <h2 id="regionEditorTitle">调整文字区域</h2>
      <p data-region-format-scope hidden>仅应用填写或修改的项目；留空项保留各区域的原值。</p>
      <label>字号（px）<input name="fontSize" type="number" min="1" max="200" step="1" inputmode="numeric" required></label>
      <label>行间距（px）<input name="lineHeight" type="number" min="1" max="300" step="1" inputmode="numeric" required></label>
      <p class="region-error" role="alert" aria-live="polite"></p>
      <div class="font-actions"><button type="button" data-reset>恢复默认</button><button type="button" data-cancel>取消</button><button type="submit">应用</button></div>
    </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form'), error = dialog.querySelector('.region-error');
    const menu=document.createElement('div');
    menu.className='pdf-region-context-menu';menu.hidden=true;menu.setAttribute('role','menu');menu.setAttribute('aria-label','文字区域操作');
    menu.innerHTML='<button type="button" role="menuitem" data-apply-group>将所选区域应用到相同组合</button><button type="button" role="menuitem" data-smart-process hidden>智能处理</button><button type="button" role="menuitem" data-center-region title="将所选区域水平居中，保持框内文字排版">居中</button>';
    const batchLoading=document.createElement('div');
    batchLoading.className='history-loading';batchLoading.hidden=true;batchLoading.dataset.regionBatchLoading='1';batchLoading.setAttribute('role','status');batchLoading.setAttribute('aria-live','polite');
    batchLoading.innerHTML='<div class="history-loading-card"><div class="loading-spinner" aria-hidden="true"></div><span>正在查找相同内容…</span></div>';
    const batchMessage=batchLoading.querySelector('span');
    document.body.append(menu,batchLoading);
    const batchPreview=PDFBatchPreview.create(app);
    let batchCompletion=null;
    const smartProcess=menu.querySelector('[data-smart-process]');
    let contextTarget=null,batchPending=false;
    const hideMenu=()=>{menu.hidden=true;contextTarget=null;};

    const fields = Object.fromEntries(['fontSize','lineHeight'].map(name => [name, dialog.querySelector(`[name="${name}"]`)]));
    // 输入及粘贴统一为整数 px；PDF 排版模型仍按页面比例换算。
    const normalizeInteger=input=>{
      if(!input.value.trim())return;
      const value=Number(input.value);
      input.value=Number.isFinite(value)&&value>=0?String(Math.round(value)):'';
    };
    for(const input of Object.values(fields)){
      input.addEventListener('beforeinput',event=>{if(event.data&&/[^0-9]/.test(event.data))event.preventDefault();});
      input.addEventListener('keydown',event=>{if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&['.',',','e','E','+','-'].includes(event.key))event.preventDefault();});
      input.addEventListener('input',()=>normalizeInteger(input));
      input.addEventListener('change',()=>normalizeInteger(input));
      input.addEventListener('paste',event=>{
        event.preventDefault();
        const text=event.clipboardData?.getData('text')?.trim(),value=Number(text);
        if(text&&Number.isFinite(value)&&value>=0)input.value=String(Math.round(value));
      });
    }
    const close = () => {
      if (busy) return;
      target = null;
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus();
      opener = null;
    };
    const decorate = element => {
      const active=editable(element);
      if(active&&selectedIds.has(regionId(element)))element.dataset.regionSelected='1';else delete element.dataset.regionSelected;
      if(active){
        const lineCount=app.overflowApi.getLayout(element)?.lines.length||Number(element.dataset.mergeSelection)||element.textContent.split(/\r?\n/).length;
        const count=String(Math.max(1,lineCount));
        if(element.dataset.regionLines!==count)element.dataset.regionLines=count;
        if((count!=='1'||overrides.get(regionId(element))?.manualSize)&&overrides.has(regionId(element))&&!overrides.get(regionId(element)).tightMove&&!overrides.get(regionId(element)).nativeMove)element.dataset.regionCustom='1';else delete element.dataset.regionCustom;
      }else{delete element.dataset.regionLines;delete element.dataset.regionCustom;}
      if(active){
        if(!attributes.has(element))attributes.set(element,Object.fromEntries(['tabindex','role','title','aria-label','aria-disabled'].map(name=>[name,element.getAttribute?.(name)??null])));
        element.dataset.regionEditable='1';
        if(!canEdit()){
          element.setAttribute('aria-disabled','true');element.setAttribute('tabindex','-1');
          element.setAttribute('title',!app.mergeApi?.unmergeLocked?'导入 JSON 替换内容后可调整区域':'当前为只读状态');
        }else{
          element.removeAttribute('aria-disabled');
          element.setAttribute('tabindex','0');element.setAttribute('role','button');
        }
        if(canEdit()&&element.dataset.textOverflow!=='1'){
          element.setAttribute('tabindex','0');element.setAttribute('role','button');
          element.setAttribute('title','单击选中，拖动框选或Ctrl＋单击多选，右键可居中或应用到相同组合；空格选中本页首框，Shift＋空格定位全文首个红框，Tab下一个，Shift＋Tab上一个；双击或Enter调整字号和行间距');
          element.setAttribute('aria-label','文字区域，空格选中本页首框，Shift＋空格定位全文首个红框，Tab下一个，Shift加Tab上一个；方向键移动，Ctrl加方向键调整宽高，Enter调整字号和行间距');
        }
      }else if(element.dataset.regionEditable){
        delete element.dataset.regionEditable;
        const saved=attributes.get(element);
        if(saved)for(const [name,value]of Object.entries(saved))if(value===null)element.removeAttribute(name);else element.setAttribute(name,value);
        attributes.delete(element);
      }
    };
    const decorateAll=(scope=app.viewerDiv)=>scope.querySelectorAll(selector).forEach(decorate);
    // ID 来自文档及 JSON；转义属性值并仅查找所在页，避免键盘操作扫描所有已渲染页。
    const findRegion=(id,predicate=()=>true,scope=app.viewerDiv)=>{
      const number=/^p(\d+)-/.exec(id)?.[1];
      const root=scope===app.viewerDiv&&number?scope.querySelector(`.page[data-page-number="${number}"]`)||scope:scope;
      const escaped=String(id).replace(/[\x00-\x1f\x7f"\\]/g,char=>`\\${char.charCodeAt(0).toString(16)} `);
      return [...root.querySelectorAll(`[data-id="${escaped}"],[data-id="${escaped}-replacement"]`)].find(predicate)||null;
    };
    const decorateSelection=previous=>{
      const changed=new Set([...previous,...selectedIds].filter(id=>previous.has(id)!==selectedIds.has(id)));
      if(!changed.size)return;
      const numbers=new Set([...changed].map(id=>/^p(\d+)-/.exec(id)?.[1]).filter(Boolean));
      for(const number of numbers){
        const page=app.viewerDiv.querySelector(`.page[data-page-number="${number}"]`);
        for(const element of (page||app.viewerDiv).querySelectorAll(selector))if(changed.has(regionId(element)))decorate(element);
      }
    };
    const select=(element,{toggle=false}={})=>{
      const previous=new Set(selectedIds);
      const id=element?regionId(element):null;
      if(!id){selectedIds.clear();selectedId=null;}
      else{
        const page=Number(/^p(\d+)-/.exec(id)?.[1]);
        if(toggle){
          if([...selectedIds].some(value=>Number(/^p(\d+)-/.exec(value)?.[1])!==page))selectedIds.clear();
          if(selectedIds.has(id))selectedIds.delete(id);else selectedIds.add(id);
          selectedId=selectedIds.has(id)?id:[...selectedIds].at(-1)||null;
        }else{
          if(!selectedIds.has(id)){selectedIds.clear();selectedIds.add(id);}
          selectedId=id;
        }
      }
      decorateSelection(previous);if(element)decorate(element);app.regionResize?.selectionChanged?.();element?.focus({preventScroll:true});
    };
    const dirtyPages=new Set();let decorateWholeDocument=false;
    const schedule=changes=>{
      for(const change of changes||[]){
        const page=change.target?.closest?.('.page');
        if(page)dirtyPages.add(page);else decorateWholeDocument=true;
      }
      if(timer!==null)return;
      timer=setTimeout(()=>{
        timer=null;
        if(decorateWholeDocument)decorateAll();else for(const page of dirtyPages)if(page.isConnected)decorateAll(page);
        dirtyPages.clear();decorateWholeDocument=false;
      },32);
    };
    // Stable IDs recover editing targets when PDF.js rebuilds a page or zooms.
    const observer=typeof MutationObserver==='function'?new MutationObserver(schedule):null;
    observer?.observe(app.viewerDiv,{subtree:true,childList:true,attributes:true,attributeFilter:['data-id','data-text-overflow','data-span-boundary','class']});
    const has = id => overrides.has(id);
    const pages = () => new Set([...overrides.keys()].map(id => Number(/^p(\d+)-/.exec(id)?.[1])).filter(Number.isInteger));
    const measure = (font, style = {}) => ({
      ...font,
      widthOfTextAtSize: (text, size) => Math.max(0, font.widthOfTextAtSize(text, size)
        + Math.max(0, [...text].length - 1) * (style.letterSpacing || 0)
        + (text.match(/[ \u00a0]/g) || []).length * (style.wordSpacing || 0))
    });
    const layout = (id, text, font, base) => {
      const style = overrides.get(id);
      if (!style) return base;
      const frame = {...(style.frame || base)};
      const prefixText=style.choicePrefixText&&/^\s*[○◯◦●•]/u.test(text)?style.choicePrefixText:undefined;
      const paintText=prefixText?text.replace(/^\s*[○◯◦●•]\s*/u,''):text;
      const paintInsetLeft=prefixText?style.choicePrefixWidth:Number.isFinite(base.markerLeftPt)?Math.max(0,Math.min(frame.width,base.markerLeftPt-frame.x)):0;
      const frozen=style.moveLayout;
      if(style.moveOnly&&frozen&&frozen.text===text&&frozen.width===frame.width&&frozen.height===frame.height){
        return {...base,...frozen,...frame,manualSize:!!style.manualSize,alignment:frame.alignment||'left',text:base.text??text};
      }
      const alignment=frame.alignment||base.alignment||'left';
      if(style.moveOnly&&!style.verticalCenter&&paintInsetLeft===(base.paintInsetLeft||0)&&frame.width===base.width&&frame.height===base.height&&!!frame.singleLine===!!base.singleLine
        &&style.fontSize===base.fontSize&&style.lineHeight===base.lineHeight
        &&(style.positionBaseline??base.baselineOffset)===base.baselineOffset
        &&(style.letterSpacing||0)===(base.letterSpacing||0)&&(style.wordSpacing||0)===(base.wordSpacing||0)){
        return {...base,...frame,alignment};
      }
      const result = app.layoutFixedPdfText(paintText, measure(font, style), style.fontSize, style.lineHeight,
        frame.width-paintInsetLeft, frame.height, { singleLine: !!frame.singleLine, baselineOffset:style.verticalCenter?undefined:style.positionBaseline, verticalCenter:!!style.verticalCenter, fitInkBaseline:true });
      return { ...base, ...frame, ...result, manualSize:!!style.manualSize,width:frame.width, paintInsetLeft, prefixText,alignment, text:base.text??text, letterSpacing: style.letterSpacing, wordSpacing: style.wordSpacing };
    };
    const limits = { fontSize:[1,200], letterSpacing:[-5,30], wordSpacing:[-5,40], lineHeight:[1,300] };
    const validate = value => {
      for (const [key,[min,max]] of Object.entries(limits)) if (!Number.isFinite(value[key]) || value[key] < min || value[key] > max) throw new Error('请输入各输入框允许范围内的数值。');
    };
    const set = (id, value) => {
      if (!/^p\d+-/.test(id)) throw new Error('未找到区域编号。');
      if(value.smartFit){value={...value};delete value.boundaryInkWidth;delete value.boundaryInkOffset;delete value.boundaryInkHeight;delete value.boundaryInkTop;}
      validate(value);
      edited.add(id);
      overrides.set(id, { ...value, frame: value.frame ? {...Object.fromEntries(['x','top','offsetX','offsetY','width','height','singleLine','alignment','rotated','fixedBounds'].filter(key=>value.frame[key]!==undefined).map(key=>[key,value.frame[key]]))} : undefined });
    };
    const locate = event => {
      if(!canEdit()||app.mergeMode||app.unmergeMode||app.smartMerge.running||app.jsonFileInput.dataset.importing)return null;
      const hit=rect=>PDFRegionHit.contains(rect,event.clientX,event.clientY);
      const frame=element=>PDFRegionHit.rect(element,getComputedStyle(element),true);
      const direct=event.target.closest?.(selector);
      if(direct&&app.viewerDiv.contains(direct)&&editable(direct)&&hit(frame(direct)))return direct;
      const page=event.target.closest?.('.page');
      if(!page||!app.viewerDiv.contains(page)||!Number.isFinite(event.clientX))return null;
      return [...page.querySelectorAll(selector)].filter(editable).map(element=>({element,rect:frame(element)}))
        .filter(({rect})=>hit(rect))
        .sort((a,b) => a.rect.width*a.rect.height-b.rect.width*b.rect.height)[0]?.element || null;
    };
    const resolve = async element => {
      if(!app.pdfDoc)return null;
      const doc=app.pdfDoc,pageNum=Number(element.closest('.page')?.dataset.pageNumber),id=regionId(element);
      if(!id||!pageNum)return null;
      const record=app.mergeRecords.find(record=>record.dataId===id),layouts=await app.getPlainReplacementLayouts(pageNum);
      if(app.pdfDoc!==doc)return null;
      const scale=app.getPageScale(pageNum),candidate=record?.replacementFixed||layouts.get(id)||app.overflowApi.getLayout(element);
      // 原样保留的红色必填标记仅是保护哨兵，不含几何或字号；选中后按原生文字解析。
      const model=candidate?.preserveRequiredMarker||candidate?.preserveNativeSource?null:candidate;
      const css=getComputedStyle(element),rect=element.getBoundingClientRect();
      const match=/^matrix\(([^)]+)\)$/.exec(css.transform||''),raw=match?match[1].split(',').map(Number):[1,0,0,1,0,0];
      const sx=Math.hypot(raw[0],raw[1])||1,sy=Math.hypot(raw[2],raw[3])||1;
      // 原生文本层的 scaleX 用于匹配字宽。尺寸先换算为可见宽高，悬停时不能重复缩放。
      const boundaryMatrix=model?null:[raw[0]/sx,raw[1]/sx,raw[2]/sy,raw[3]/sy,0,0];
      const base=model||{fontSize:parseFloat(css.fontSize)/scale,lineHeight:parseFloat(css.lineHeight)/scale||parseFloat(css.fontSize)/scale*1.2,
        width:(Number.isFinite(parseFloat(css.width))?parseFloat(css.width)*sx:rect.width)/scale,
        height:(Number.isFinite(parseFloat(css.height))?parseFloat(css.height)*sy:rect.height)/scale,singleLine:!/[\r\n]/.test(element.textContent)};
      const view=app.pdfViewer?.getPageView(pageNum-1);
      // PDF.js coordinates start at the text layer, inside the viewer's page border.
      const pageRect=(element.closest('.textLayer')||element.closest('.page')).getBoundingClientRect();
      const m=boundaryMatrix||raw,w=base.width*scale,h=base.height*scale;
      const originLeft=rect.left-Math.min(0,m[0]*w,m[2]*h,m[0]*w+m[2]*h),originTop=rect.top-Math.min(0,m[1]*w,m[3]*h,m[1]*w+m[3]*h);
      const point=view?.viewport?.convertToPdfPoint?.(originLeft-pageRect.left,originTop-pageRect.top);
      const origin={x:record?.leftPt??point?.[0]??(originLeft-pageRect.left)/scale,top:record?.topPt??(point?view.pdfPage.view[3]-point[1]:(originTop-pageRect.top)/scale)};
      // 优先使用当前PDF布局的首行基线。首次编辑原生文本时，从源文字坐标恢复，
      // 避免把浏览器行盒高度当成PDF的字形基线。
      let baselineOffset=base.baselineOffset;
      if(!Number.isFinite(baselineOffset)){
        const index=Number(element.dataset.sourceIndex||/^p\d+-(\d+)$/.exec(id)?.[1]);
        if(index>0&&app.getPageTextContent&&view?.viewport?.convertToViewportPoint){
          const content=await app.getPageTextContent(pageNum);
          if(app.pdfDoc!==doc)return null;
          const item=content.items.filter(item=>item.str?.trim())[index-1];
          if(item?.transform){
            const point=view.viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
            const [a,b,c,d]=m,det=a*d-b*c,dx=point[0]+pageRect.left-originLeft,dy=point[1]+pageRect.top-originTop;
            if(Math.abs(det)>.00001)baselineOffset=(-b*dx+a*dy)/det/scale;
          }
        }
        if(!Number.isFinite(baselineOffset)||baselineOffset<0)baselineOffset=app.getPreviewBaselineOffset(css.fontFamily,base.fontSize*scale,base.lineHeight*scale,element.textContent,'400')/scale;
      }
      const saved=overrides.get(id),style={...saved,fontSize:saved?.fontSize??base.fontSize,lineHeight:saved?.lineHeight??base.lineHeight,letterSpacing:saved?.letterSpacing??base.letterSpacing??0,wordSpacing:saved?.wordSpacing??base.wordSpacing??0,verticalCenter:!!saved?.verticalCenter,positionBaseline:saved?.positionBaseline??baselineOffset};
      let frame={...origin,...base,...saved?.frame},boundarySourceFrame=null,boundaryShift=null,boundaryTranslation=null;
      // 仅未锁定布局的完整单行蓝框贴合文字，与 PDFOverflow.mark 保持一致。
      // 导入 JSON 后锁定的框保留完整宽度，不能再按 contentWidth 把手柄移入框内。
      if(!element.dataset.contentFrame&&!saved?.manualSize&&model?.singleLine&&!model.incomplete&&!model.truncated&&!model.clipped&&model.contentWidth>0&&model.contentWidth<model.width){
        boundarySourceFrame={...frame};
        const shift=model.alignment==='center'?(model.width-((model.paintInsetLeft||0)+model.contentWidth))/2:model.alignment==='right'?model.width-((model.paintInsetLeft||0)+model.contentWidth):0;
        const matrix=/^matrix\(([^)]+)\)$/.exec(css.transform||''),m=matrix?matrix[1].split(',').map(Number):[1,0,0,1,0,0];
        boundaryShift={x:m[0]*shift*scale,y:m[1]*shift*scale};
        const [a,b,c,d]=view?.viewport?.transform||[scale,0,0,-scale,0,0],det=a*d-b*c;
        const dx=(d*boundaryShift.x-c*boundaryShift.y)/det,dy=-(-b*boundaryShift.x+a*boundaryShift.y)/det;
        boundaryTranslation={dx,dy};
        frame={...frame,x:frame.x+dx,top:frame.top+dy,width:(model.paintInsetLeft||0)+model.contentWidth,offsetX:(frame.offsetX||0)+dx,offsetY:(frame.offsetY||0)+dy};
      }
      return {id,pageNum,doc,frame,nativeMove:!!saved?.nativeMove||!saved&&!model&&!record&&/^p\d+-\d+$/.test(id),boundarySourceFrame,boundaryShift,boundaryTranslation,boundaryMatrix,element,style,base,record,scale,
        text:app.importedTexts.get(id)??record?.mergedText??base.text??element.dataset.jsonLogicalText??element.dataset.jsonOriginalText??element.textContent,
        family:base.family||record?.importedFontFamily||record?.fontFamily||css.fontFamily,
        color:base.color||record?.fontColor||'rgb(0, 0, 0)'};
    };
    const resolveSelection=async()=>{
      const ids=[...selectedIds],doc=app.pdfDoc;
      const rows=await Promise.all(ids.map(async id=>{const element=findRegion(id,editable);return element?await resolve(element):null;}));
      if(doc!==app.pdfDoc||rows.some(row=>!row||row.doc!==doc)||rows.some(row=>row.pageNum!==rows[0]?.pageNum))throw new Error('选中区域已变化，请重新选择。');
      return rows;
    };
    const open = async element => {
      if(!canEdit()||busy||batchPending||geometryBatch||!app.pdfDoc||app.regionResize?.dragging)return;
      if(app.smartMerge.running||app.jsonFileInput.dataset.importing){app.setStatus('请等待当前处理完成后再调整区域。');return;}
      const sequence=++generation,doc=app.pdfDoc,id=regionId(element);
      const ids=selectedIds.has(id)?[...selectedIds]:[id];
      const rows=ids.length>1?await resolveSelection():[await resolve(element)];
      if(!canEdit()||doc!==app.pdfDoc||!rows[0]||sequence!==generation||selectedId!==id
        ||ids.length!==selectedIds.size||ids.some(value=>!selectedIds.has(value)))return;
      const initial={};
      target={rows,doc,initial};
      dialog.querySelector('#regionEditorTitle').textContent=rows.length>1?`调整 ${rows.length} 个文字区域`:'调整文字区域';
      dialog.querySelector('[data-region-format-scope]').hidden=rows.length===1;
      for(const [name,input] of Object.entries(fields)){
        const values=rows.map(row=>row.style[name]*row.scale);
        const mixed=values.some(value=>Math.abs(value-values[0])>1e-6);
        input.value=initial[name]=mixed?'':String(Math.round(values[0]));
        input.placeholder=mixed?'多个值':'';
        input.min=String(Math.max(...rows.map(row=>Math.ceil(limits[name][0]*row.scale))));
        input.max=String(Math.min(...rows.map(row=>Math.floor(limits[name][1]*row.scale))));
        input.step='1';
      }
      error.textContent='';opener=document.activeElement;
      if(!dialog.open)dialog.showModal();fields.fontSize.focus();
    };
    const refresh = async (current,{alreadyInvalidated=false}={}) => {
      if(current.doc!==app.pdfDoc)return;
      if(!alreadyInvalidated)app.invalidateImportedBackground(current.pageNum);
      await app.yieldPdfUi();
      if(current.doc!==app.pdfDoc)return;
      await app.prepareImportedReplacementLayouts(current.pageNum);
      if (current.doc !== app.pdfDoc) return;
      app.applyImportedTexts(current.pageNum,{deferBackground:true});
      await app.refreshImportedPageBackgrounds(current.pageNum,{layoutsPrepared:true});
      if (current.doc === app.pdfDoc) {
        const page=app.pdfViewer.getPageView(current.pageNum-1)?.div||app.viewerDiv;
        decorateAll(page);app.overflowApi.scan(page);
      }
    };
    const apply = async reset => {
      if (!canEdit() || !target || busy || target.doc !== app.pdfDoc) return;
      const {rows,doc,initial}=target, sequence=generation;
      const snapshots=rows.map(({id})=>({id,value:overrides.get(id),edited:edited.has(id)}));
      let updates=[];
      try {
        if(reset)updates=snapshots.filter(snapshot=>snapshot.value).map(({id})=>({id}));
        else {
          const values=readValues(initial);
          updates=Object.keys(values).length?rows.map(row=>{
            const style={...row.style,...Object.fromEntries(Object.entries(values).map(([name,value])=>[name,value/row.scale]))};
            const boundary=app.boundaryFrames?.formatWidth?.(row.element,row.scale)||{};
            const value={...updatedStyle(row,style),...boundary,moveOnly:false,moveLayout:undefined,nativeMove:false,tightMove:false,smartFit:false,preferredFontSize:style.fontSize};
            const matrix=/^matrix\(([^)]+)\)$/.exec(getComputedStyle(row.element).transform||'');
            const axes=matrix?matrix[1].split(',').map(Number):[1,0,0,1];
            if(axes[0]>0&&axes[3]>0&&Math.abs(axes[1])+Math.abs(axes[2])<.00001&&Number.isFinite(boundary.boundaryInkWidth)&&Number.isFinite(boundary.boundaryInkHeight)){
              const dx=boundary.boundaryInkOffset||0,dy=boundary.boundaryInkTop||0;
              value.frame={...row.frame,x:row.frame.x+dx,top:row.frame.top+dy,width:boundary.boundaryInkWidth,height:boundary.boundaryInkHeight};
              value.boundaryInkOffset=0;value.boundaryInkTop=0;
              if(Number.isFinite(value.positionBaseline))value.positionBaseline-=dy;
            }
            validate(value);
            return {id:row.id,value};
          }):[];
        }
      }catch(err){error.textContent=err.message;return;}
      if(!updates.length){close();return;}
      let finishHistory,committed=false,started=false;
      try {
        finishHistory=app.sessionApi?.begin(reset?'恢复默认排版':'调整字号和行间距');
        busy=true;started=true;
        form.querySelectorAll('button,input').forEach(element=>element.disabled=true);
        error.textContent=`正在更新 ${updates.length} 个区域…`;
        for(const {id,value} of updates){
          if(reset)overrides.delete(id);
          else set(id,value);
        }
        await refresh(rows[0]);
        if(doc!==app.pdfDoc||sequence!==generation)return;
        committed=true;busy=false;close();
        app.setStatus(reset?`已恢复 ${updates.length} 个区域的默认排版。`:`已更新 ${updates.length} 个区域的排版。`);
      } catch(err) {
        if(doc===app.pdfDoc&&sequence===generation){
          if(started){
            for(const {id,value,edited:wasEdited} of snapshots){
              if(value)overrides.set(id,value);else overrides.delete(id);
              if(wasEdited)edited.add(id);else edited.delete(id);
            }
            try{await refresh(rows[0]);}catch(restoreError){console.warn('区域预览恢复失败:',restoreError);}
          }
          error.textContent=err.message||'区域更新失败，请重试。';
        }
      } finally {
        finishHistory?.(committed);
        if(sequence===generation){busy=false;form.querySelectorAll('button,input').forEach(element=>element.disabled=false);}
      }
    };
    // 始终匹配完整逻辑文本，不能用截断后的 DOM 文本或被吸收的源片段匹配。
    const textKey=PDFRegionGroup.key;
    const readValues=initial=>{
      const values={};
      for(const [name,input] of Object.entries(fields)){
        const raw=input.value.trim();
        if(!raw||raw===initial[name])continue;
        if(!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)<Number(input.min)||Number(raw)>Number(input.max))
          throw new Error('请输入允许范围内的整数字号和行间距。');
        values[name]=Number(raw);
      }
      return values;
    };
    const updatedStyle=(current,values)=>{
      // Keep the frame fixed; smaller ink gets equal top/bottom space inside it.
      // Persist this choice so zoom, batch application and export share a baseline.
      const verticalCenter=!!values.verticalCenter||!!current.style.verticalCenter||values.fontSize<current.style.fontSize-.001;
      return {...current.style,...values,verticalCenter,
        positionBaseline:verticalCenter?undefined:Number.isFinite(current.style.positionBaseline)?current.style.positionBaseline*values.fontSize/current.style.fontSize:undefined,frame:current.frame};
    };
    // 离屏区域从 PDF 排版模型读取，不为查找同文而逐页绘制整份文档。
    const resolveRow=async(row,source,records)=>{
      if(row.id===source.id)return source;
      const saved=overrides.get(row.id),record=records.get(row.id);
      const model=record?record.replacementFixed:(await app.getPlainReplacementLayouts(row.page)).get(row.id);
      if(model&&!model.preserveRequiredMarker&&!model.preserveNativeSource){
        return {id:row.id,pageNum:row.page,doc:source.doc,scale:app.getPageScale(row.page),base:model,text:row.text,family:model.family,record,
          frame:{...(record?{x:record.leftPt,top:record.topPt}:{}),...model,...saved?.frame},
          style:{...saved,fontSize:saved?.fontSize??model.fontSize,lineHeight:saved?.lineHeight??model.lineHeight,
            letterSpacing:saved?.letterSpacing||0,wordSpacing:saved?.wordSpacing||0,verticalCenter:!!saved?.verticalCenter,positionBaseline:saved?.positionBaseline??model.baselineOffset}};
      }
      // 原样保留的标记直接读取 PDF 几何；禁止逐个渲染离屏页面。
      const index=Number(/^p\d+-(\d+)$/.exec(row.id)?.[1]);
      if(index||record){
        const page=await app.pdfDoc.getPage(row.page),content=await app.getPageTextContent(row.page);
        const item=content.items.filter(item=>item.str?.trim())[index?index-1:app.getMergeSourceIndices(record)[0]-1];
        if(item?.transform){
          const size=record?.fontSizePt||Math.hypot(item.transform[0],item.transform[1])||Math.abs(item.height)||1;
          const ascent=content.styles?.[item.fontName]?.ascent??.8;
          const frame={x:record?.leftPt??item.transform[4],top:record?.topPt??page.view[3]-page.view[1]-item.transform[5]-ascent*size,
            width:record?.widthPt??Math.abs(item.width),height:record?.heightPt??size,
            singleLine:record?(record.originalLines?.length||1)<=1:true,...saved?.frame};
          return {id:row.id,pageNum:row.page,doc:source.doc,scale:app.getPageScale(row.page),frame,
            nativeMove:!!saved?.nativeMove||!saved&&!record,
            style:{...saved,fontSize:saved?.fontSize??size,lineHeight:saved?.lineHeight??record?.lineHeightPt??size,
              letterSpacing:saved?.letterSpacing||0,wordSpacing:saved?.wordSpacing||0,verticalCenter:!!saved?.verticalCenter,positionBaseline:saved?.positionBaseline??ascent*size}};
        }
      }
      // 兼容尚未建立替换模型的早期恢复文件，仅渲染命中的页。
      const layer=await app.smartMerge.ensurePageTextLayer(row.page);
      const page=layer?.closest('.page');
      const element=page&&findRegion(row.id,()=>true,page);
      if(!element)throw new Error(`无法读取文字区域 ${row.id}，未应用批量修改。`);
      return resolve(element);
    };
    const groupRows=async(pageNum,rows,records)=>{
      const content=await app.getPageTextContent(pageNum),items=content.items.filter(item=>item.str?.trim()),page=await app.pdfDoc.getPage(pageNum);
      // 全部逻辑区域参与候选；不能先按文案过滤，否则任意文案的布局匹配永远无法命中。
      const annotations=rows.some(row=>/-a-/.test(row.id))?await app.getPageAnnotationTexts(pageNum):[];
      const annotationIndex=new Map();for(const annotation of annotations)if(!annotationIndex.has(annotation.id))annotationIndex.set(annotation.id,annotation);
      try{await app.getReplacementRules?.(pageNum);}catch(error){console.warn('组合表格结构读取失败，改用文字位置匹配:',error);}
      return rows.flatMap(row=>{
        const record=records.get(row.id),index=Number(/^p\d+-(\d+)$/.exec(row.id)?.[1]),item=items[index-1],annotation=annotationIndex.get(row.id);
        const sources=record?app.getMergeSourceIndices(record).map(index=>items[index-1]).filter(Boolean):item?[item]:annotation?.sourceItems.map(source=>source.item)||[];
        const first=sources[0],size=record?.fontSizePt||Math.hypot(first?.transform[0]||0,first?.transform[1]||0)||Math.abs(first?.height||0);
        const anchor=record?{x:record.leftPt,y:record.topPt}:item?{x:item.transform[4],y:page.view[3]-page.view[1]-item.transform[5]}:annotation?{x:annotation.bounds.x,y:page.view[3]-page.view[1]-annotation.bounds.y-annotation.bounds.height}:null;
        if(!anchor||!first)return [];
        const left=Math.min(...sources.map(item=>item.transform[4])),right=Math.max(...sources.map(item=>item.transform[4]+Math.abs(item.width||0)));
        const cell=page.rotate%360===0?(app.getReplacementCell?.(pageNum,left-page.view[0],right-page.view[0],first.transform[5]-page.view[1])||app.getReplacementCell?.(pageNum,left-page.view[0],left-page.view[0],first.transform[5]-page.view[1])):null;
        const role={kind:record?'merged':annotation?'annotation':'text',size,angle:Math.atan2(first.transform[1],first.transform[0]),
          width:right-left,lines:record?.originalLines?.length||1,cell:cell?{left:cell.left,right:cell.right,top:cell.top,bottom:cell.bottom}:null};
        const pageWidth=page.view[2]-page.view[0],pageHeight=page.view[3]-page.view[1];
        role.region={x:(anchor.x-page.view[0])/pageWidth,y:anchor.y/pageHeight,
          cell:cell?{left:cell.left/pageWidth,right:cell.right/pageWidth,top:cell.top/pageHeight,bottom:cell.bottom/pageHeight}:null};
        return [{...row,key:textKey(row.text),anchor,role}];
      });
    };
    const appliedStyle=(source,current)=>{
      const ratio=source.scale/current.scale,frame={...current.frame};
      // 位置应用相对原区域的偏移，不能将所有同文框堆到源框的绝对坐标。
      for(const [coordinate,offset]of [['x','offsetX'],['top','offsetY']]){
        frame[coordinate]=(current.frame[coordinate]||0)-(current.frame[offset]||0)+(source.frame[offset]||0)*ratio;
        frame[offset]=(source.frame[offset]||0)*ratio;
      }
      if(source.nativeMove&&current.nativeMove&&Math.abs(source.style.fontSize*ratio-current.style.fontSize)<.001)return {...current.style,moveOnly:true,nativeMove:true,frame};
      for(const dimension of ['width','height'])frame[dimension]=source.frame[dimension]*ratio;
      frame.singleLine=source.frame.singleLine;
      const boundary=Object.fromEntries(['boundaryInkWidth','boundaryInkOffset','boundaryInkHeight','boundaryInkTop'].map(key=>[key,Number.isFinite(source.style[key])?source.style[key]*ratio:undefined]));
      return {...updatedStyle(current,{fontSize:source.style.fontSize*ratio,lineHeight:source.style.lineHeight*ratio,verticalCenter:!!source.style.verticalCenter}),...boundary,manualSize:!!source.style.manualSize,smartFit:!!source.style.smartFit,alignmentIntent:source.style.alignmentIntent,moveOnly:false,nativeMove:false,tightMove:false,moveLayout:undefined,frame};
    };
    const applyMatching=async(requested,group=false)=>{
      if(!canEdit()||!requested||busy||batchPending||dialog.open||app.regionResize?.dragging||requested.doc!==app.pdfDoc)return;
      const {id,pageNum,doc}=requested,sequence=generation;
      let releaseBatch;const completed=new Promise(resolve=>{releaseBatch=resolve;});batchCompletion=completed;
      let source,before;const sources=new Map();let combinationCount=0;const reports=[];
      const changedPages=new Set();let finishHistory,committed=false;
      const valid=()=>{if(doc!==app.pdfDoc||sequence!==generation)throw new Error('PDF 已切换，批量修改已停止。');};
      const progress=text=>{batchMessage.textContent=text;};
      try{
        batchPending=true;batchLoading.hidden=false;progress('正在等待所选区域更新完成…');hideMenu();
        // 先完成防抖中的移动/拉伸，再读取当前状态；撤销后的状态也走同一路径。
        await app.regionResize?.whenKeyboardSettled?.(true);
        await whenGeometrySettled(true);valid();
        // 等文字层及 PDF 预览完全稳定，再读取源框；第一次不能拿刷新前的 DOM 快照。
        await app.pageTextLayerRefreshTasks?.get(pageNum);valid();
        let sourcePage=app.viewerDiv.querySelector(`.page[data-page-number="${pageNum}"]`);
        if(sourcePage?.hasAttribute('data-pdf-preview-pending'))await app.refreshImportedPageBackgrounds(pageNum);
        valid();sourcePage=app.viewerDiv.querySelector(`.page[data-page-number="${pageNum}"]`);
        if(sourcePage?.hasAttribute('data-pdf-preview-pending'))throw new Error('所选区域预览尚未就绪，请稍后重试。');
        if(!canEdit())throw new Error('请在可编辑模式下使用批量应用。');
        const ids=group?requested.ids:[id];
        if(group&&ids.length<2)throw new Error('请先拖动框选或按住 Ctrl 单击，选中同页的多个区域。');
        const sourceRows=await app.buildJsonSegmentsForPage(pageNum,{replacementState:true});valid();
        // 索引仅在本次批量操作内复用，换文档、撤销或重新导入不会复用旧数据。
        const records=new Map(),recordsByPage=new Map();
        for(const record of app.mergeRecords){
          if(!records.has(record.dataId))records.set(record.dataId,record);
          if(!recordsByPage.has(record.pageNum))recordsByPage.set(record.pageNum,new Map());
          recordsByPage.get(record.pageNum).set(record.dataId,record);
        }
        const pageRecords=number=>recordsByPage.get(number)||new Map();
        const replacedSources=new Set(sourceRows.filter(row=>row.replaced).map(row=>row.id));
        const changedSourceCount=ids.filter(id=>replacedSources.has(id)).length;
        const originalRows=await groupRows(pageNum,sourceRows,pageRecords(pageNum));valid();
        const context=group?[]:PDFRegionGroup.context(id,originalRows);
        const contextual=!group&&context.some(row=>row.replaced);
        if(!changedSourceCount&&!contextual&&!ids.some(id=>edited.has(id))){
          batchLoading.hidden=true;
          await batchPreview.confirm({sourcePage:pageNum,sourceIds:ids,count:0,reports:[{pageNum,ids:[],texts:[],issues:['所选区域及其相邻组合未实际替换文字；调整字体、移动或拉伸不算文字替换，因此不会启动批量应用。']}]});valid();
          app.setStatus('所选区域及其相邻组合未实际替换文字，不参与批量应用。');return;
        }
        for(const sourceId of ids){
          const element=findRegion(sourceId,element=>{
            if(!editable(element))return false;
            const css=getComputedStyle(element),rect=element.getBoundingClientRect();
            return css.display!=='none'&&css.visibility!=='hidden'&&css.opacity!=='0'&&rect.width>0&&rect.height>0;
          });
          const current=element?await resolve(element):await resolveRow({id:sourceId,page:pageNum},{doc},records);valid();
          if(!current||current.pageNum!==pageNum)throw new Error('请在同一页内选择要作为组合的区域。');
          validate(current.style);sources.set(sourceId,current);
        }
        source=sources.get(id);
        before={overrides:[...overrides],edited:[...edited]};busy=true;app.regionResize?.reset();
        progress(group?'正在查找整份 PDF 中的相同组合…':'正在查找同一区域中内容相近的目标…');await app.yieldPdfUi();
        const sourceText=sourceRows.find(row=>row.id===source.id)?.text??source.text;
        const key=textKey(sourceText);
        if(!key)throw new Error('空白内容不能进行批量应用。');
        const templates=group?originalRows.filter(row=>sources.has(row.id)):[];valid();
        if(group&&templates.length!==sources.size)throw new Error('部分所选区域缺少独立内容或原始位置，无法匹配组合。');
        const matches=[],matchedIds=new Set();
        const appendMatch=(row,source)=>{if(!matchedIds.has(row.id)){matchedIds.add(row.id);matches.push({row,source});}};
        for(let number=1;number<=doc.numPages;number++){
          if(number===pageNum)continue;
          const rows=await app.buildJsonSegmentsForPage(number,{replacementState:true});valid();
          const report={pageNum:number,ids:[],texts:[],issues:[]};reports.push(report);
          const matchStart=matches.length;
          if(group){
            const candidates=await groupRows(number,rows,pageRecords(number));valid();
            const {groups,reasons}=PDFRegionGroup.analyze(templates,candidates,4,{strictContent:group});
            const labels={missing:'内容或原始位置未完全匹配',ambiguous:'存在多个位置相近的候选，无法唯一对应',structure:'单元格关系、字号或版式结构不一致'};
            for(const [code,count]of Object.entries(reasons))report.issues.push(`${labels[code]}：排除 ${count} 个同文候选位置。`);
            if(candidates.length<rows.length)report.issues.push(`${rows.length-candidates.length} 个逻辑区域缺少可用于组合匹配的原始位置。`);
            const byId=new Map(rows.map(row=>[row.id,row]));
            for(const pairs of groups){
              // 以整个组合判断是否替换过文字；活动组合内所选成员一同跟随，整组原文不受影响。
              if(!pairs.some(pair=>byId.get(pair.targetId)?.replaced))continue;
              combinationCount++;
              for(const pair of pairs)if(sources.has(pair.sourceId))appendMatch(byId.get(pair.targetId),sources.get(pair.sourceId));
            }
          }
          // 上下文匹配不再回退为“整份文档同文全选”。独立区域还需校验原始槽位。
          if(!group){
            const candidates=await groupRows(number,rows,pageRecords(number));valid();
            const template=originalRows.find(row=>row.id===source.id);
            const sameText=candidates.filter(row=>PDFRegionGroup.similarText(sourceText,row.text));
            const eligible=template?PDFRegionGroup.single(template,sameText):[];
            if(eligible.length===1)appendMatch(eligible[0],source);
            else if(eligible.length>1)report.issues.push('同一区域存在多个候选，无法唯一对应；本页未修改。');
            if(sameText.length>eligible.length)report.issues.push(`排除 ${sameText.length-eligible.length} 个内容相近但版式区域不同的候选。`);
          }
          const found=matches.slice(matchStart);report.ids=found.map(match=>match.row.id);report.texts=found.map(match=>match.row.text);
          if(!report.ids.length&&!report.issues.length)report.issues.push(group?'未找到内容和原始位置均一致的完整组合；本页未修改。':'未找到内容及原始位置相近的唯一对应区域；本页未修改。');
          if(!group&&!contextual){const skipped=rows.filter(row=>!row.replaced&&textKey(row.text)===key).length;if(skipped)report.issues.push(`跳过 ${skipped} 个同文但未实际替换文字的区域。`);}
          if(number%8===0){progress(`正在查找：${number} / ${doc.numPages} 页…`);await app.yieldPdfUi();valid();}
        }
        batchLoading.hidden=true;
        const appliedPages=new Set(),ignoredPages=new Set();
        const applyConfirmed=async selectedPage=>{
        before={overrides:[...overrides],edited:[...edited]};
        changedPages.clear();committed=false;
        if(!canEdit())throw new Error('编辑状态已变化，请重新预览。');
        batchLoading.hidden=false;progress('正在应用已确认的匹配结果…');
        const selectedMatches=matches.filter(({row})=>!ignoredPages.has(row.page)&&(selectedPage===null?!appliedPages.has(row.page):row.page===selectedPage));
        if(!selectedMatches.length){batchLoading.hidden=true;return;}
        const updates=[],prepared=new Set();
        for(const {row,source:template}of selectedMatches){
          if(!prepared.has(row.page)){
            progress(`正在准备匹配结果：${updates.length} / ${selectedMatches.length} 个区域…`);
            await app.yieldPdfUi();valid();
            prepared.add(row.page);valid();
          }
          const current=await resolveRow(row,template,records);valid();
          if(!current)throw new Error(`无法读取文字区域 ${row.id}。`);
          const value=await fittedBatchStyle(template,current,row);validate(value);
          updates.push({id:row.id,value,pageNum:row.page});
          if(updates.length%16===0){await app.yieldPdfUi();valid();}
        }
        // 先收集并校验全部目标，再一次性提交；历史中只产生一步。
        finishHistory=app.sessionApi?.begin(selectedPage===null?'全部应用':`应用第 ${selectedPage} 页`,{recordUnchanged:true});
        for(const {id,value,pageNum}of updates){set(id,value);changedPages.add(pageNum);}
        // 整批先失效，再绘制；后面的页不能让前面可见页的绘制版本过期。
        for(const pageNum of changedPages)app.invalidateImportedBackground(pageNum);
        const viewport=app.viewerContainer.getBoundingClientRect();
        const visibleView=view=>{
          if(!view?.canvas?.width||!view.textLayer?.renderingDone)return false;
          if(!view.div||!viewport.height||!viewport.width)return true;
          const rect=view.div.getBoundingClientRect();
          return rect.bottom>viewport.top&&rect.top<viewport.bottom&&rect.right>viewport.left&&rect.left<viewport.right;
        };
        let painted=0;
        for(const pageNum of changedPages){
          progress(`正在更新相同内容：${++painted} / ${changedPages.size} 页…`);
          const view=app.pdfViewer.getPageView(pageNum-1);
          if(visibleView(view))await refresh({doc,pageNum},{alreadyInvalidated:true});
          valid();await app.yieldPdfUi();valid();
        }
        await app.refreshDirtyVisiblePages?.();valid();
        committed=true;
        const summary=selectedPage!==null?`已应用第 ${selectedPage} 页的 ${updates.length} 个目标区域，可通过上一步撤销。`:`已应用到 ${updates.length} 个内容相同的已替换区域，涉及 ${changedPages.size} 页，可通过上一步整体撤销。`;
        app.setStatus(summary);
        for(const page of changedPages)appliedPages.add(page);
        finishHistory?.(true);finishHistory=null;changedPages.clear();batchLoading.hidden=true;
        };
        const accepted=await batchPreview.confirm({reports,count:matches.length,groups:group||contextual?combinationCount:0,sourcePage:pageNum,sourceIds:[...sources.keys()],ignoredPages,onApplyPage:applyConfirmed});valid();
        if(accepted)await applyConfirmed(null);
        else if(!appliedPages.size)app.setStatus(matches.length?'已取消批量应用，页面内容未修改。':'没有可应用的目标，请查看预览中的排除原因。');

      }catch(err){
        if(doc===app.pdfDoc&&sequence===generation){
          if(changedPages.size){
            overrides.clear();edited.clear();for(const [id,value]of before.overrides)overrides.set(id,value);for(const id of before.edited)edited.add(id);
            for(const pageNum of changedPages){
              try{const view=app.pdfViewer.getPageView(pageNum-1),viewport=app.viewerContainer.getBoundingClientRect(),rect=view?.div?.getBoundingClientRect();
                if(view?.canvas?.width&&view.textLayer?.renderingDone&&(!rect||!viewport.height||rect.bottom>viewport.top&&rect.top<viewport.bottom))await refresh({doc,pageNum});else app.invalidateImportedBackground(pageNum);await app.yieldPdfUi();}
              catch(restoreError){console.warn('批量排版恢复失败:',restoreError);}
              if(doc!==app.pdfDoc)break;
            }
          }
          app.setStatus(err.message||'批量更新失败，请重试。');
        }
      }finally{
        finishHistory?.(committed);
        if(sequence===generation){busy=false;batchPending=false;batchLoading.hidden=true;}
        if(batchCompletion===completed)batchCompletion=null;releaseBatch();
      }
    };
    const geometryLoading=document.createElement('div');
    geometryLoading.className='region-geometry-loading';geometryLoading.hidden=true;
    geometryLoading.setAttribute('role','status');geometryLoading.setAttribute('aria-live','polite');
    geometryLoading.innerHTML='<div class="history-loading-card"><div class="loading-spinner" aria-hidden="true"></div><span>正在更新区域并渲染页面…</span></div>';
    document.body.append(geometryLoading);
    let geometryLoadingTimer=null;
    const hideGeometryLoading=(immediate=false)=>{
      clearTimeout(geometryLoadingTimer);geometryLoadingTimer=null;
      delete geometryLoading.dataset.active;
      if(immediate)geometryLoading.hidden=true;
      else geometryLoadingTimer=setTimeout(()=>{geometryLoading.hidden=true;geometryLoadingTimer=null;},160);
    };
    const showGeometryLoading=()=>{
      clearTimeout(geometryLoadingTimer);geometryLoadingTimer=null;
      geometryLoading.style.setProperty('--pdf-toolbar-height',Math.ceil(document.querySelector('.toolbar')?.getBoundingClientRect().height||56)+'px');
      geometryLoading.hidden=false;
      geometryLoading.getBoundingClientRect();
      geometryLoading.dataset.active='1';
      // Paint the transition before expensive font/layout work. Hidden tabs
      // must still complete even when animation frames are suspended.
      return new Promise(resolve=>{
        let frame,timer;
        const done=()=>{clearTimeout(timer);window.cancelAnimationFrame(frame);resolve();};
        timer=setTimeout(done,80);
        frame=window.requestAnimationFrame(()=>{clearTimeout(timer);timer=setTimeout(done,0);});
      });
    };
    const dirtyGeometry=new Map();
    const geometryDebounceMs=1000;
    let geometryBatch=null,geometryTimer=null,geometryDeadline=0;
    const clearGeometryTimer=()=>{
      if(geometryTimer!==null)clearTimeout(geometryTimer);
      geometryTimer=null;
    };
    const scheduleGeometryPaint=()=>{
      clearGeometryTimer();
      const batch=geometryBatch;
      if(batch&&!batch.running)geometryTimer=setTimeout(()=>{
        geometryTimer=null;void paintGeometry(batch);
      },Math.max(0,geometryDeadline-Date.now()));
    };
    const paintGeometry=async batch=>{
      if(batch!==geometryBatch||batch.running)return;
      batch.running=true;
      const pages=[...dirtyGeometry.values()];dirtyGeometry.clear();
      try{
        await showGeometryLoading();
        for(const page of pages){
          if(batch!==geometryBatch)return;
          try{await refresh(page);}catch(error){batch.error=error;}
        }
      }finally{
        batch.running=false;
        if(batch===geometryBatch){
          if(dirtyGeometry.size)scheduleGeometryPaint();
          else {
            geometryBatch=null;hideGeometryLoading();
            if(batch.error)batch.reject(batch.error);else batch.resolve();
          }
        }
      }
    };
    const queueGeometryPaint=current=>{
      dirtyGeometry.set(current.pageNum,current);
      geometryDeadline=Date.now()+geometryDebounceMs;
      if(!geometryBatch){
        const batch={running:false,error:null};
        batch.done=new Promise((resolve,reject)=>{batch.resolve=resolve;batch.reject=reject;});
        geometryBatch=batch;
      }
      scheduleGeometryPaint();
      return geometryBatch.done;
    };
    const whenGeometrySettled=(flush=false)=>{
      const batch=geometryBatch;
      if(flush&&batch){
        geometryDeadline=0;clearGeometryTimer();void paintGeometry(batch);
      }
      return batch?.done||Promise.resolve();
    };
    const resetGeometryPaint=()=>{
      hideGeometryLoading(true);
      clearGeometryTimer();dirtyGeometry.clear();
      const batch=geometryBatch;geometryBatch=null;batch?.resolve();
    };
    const geometrySnapshot=id=>({value:overrides.get(id),edited:edited.has(id)});
    const restoreGeometries=async changes=>{
      const pages=new Set(),doc=app.pdfDoc;
      for(const {id,snapshot} of changes){
        if(snapshot.value)overrides.set(id,snapshot.value);else overrides.delete(id);
        if(snapshot.edited)edited.add(id);else edited.delete(id);
        pages.add(Number(/^p(\d+)-/.exec(id)?.[1]));
      }
      for(const pageNum of pages){
        const view=app.pdfViewer.getPageView(pageNum-1);
        if(view?.canvas?.width&&view.textLayer?.renderingDone)await refresh({pageNum,doc});
        else app.invalidateImportedBackground(pageNum);
      }
    };
    const restoreGeometry=(id,snapshot)=>restoreGeometries([{id,snapshot}]);
    const geometryKeys=['x','top','width','height','offsetX','offsetY'];
    // The visible blue outline can be narrower than the layout that produced it.
    // A move translates that full layout; it must never turn the tight outline into a clipping box.
    const moveGeometry=(current,frame)=>{
      const source=current.boundarySourceFrame;
      if(!source)return frame;
      const {dx,dy}=current.boundaryTranslation;
      return {...source,x:frame.x-dx,top:frame.top-dy,offsetX:(frame.offsetX||0)-dx,offsetY:(frame.offsetY||0)-dy};
    };
    const moveBoundary=(current,before,after)=>{
      const [a,b,c,d]=app.pdfViewer.getPageView(current.pageNum-1)?.viewport?.transform||[current.scale,0,0,-current.scale];
      const dx=after.x-before.x,dy=after.top-before.top;
      app.boundaryFrames?.move?.(current.element,a*dx-c*dy,b*dx-d*dy);
    };
    const transformMany=async (current,steps)=>{
      if(!canEdit())throw new Error(!app.mergeApi?.unmergeLocked?'请先导入 JSON 替换内容，再调整区域。':app.jsonFileInput.dataset.importing?'JSON 正在导入，请稍候再编辑。':'预览模式只读，请先点击“显示边界”再编辑。');
      if(busy||dialog.open||current.doc!==app.pdfDoc)throw new Error('页面正在处理，请稍后重试。');
      let prior=current.frame,label,translation=true;
      for(const {moving,frame:requested} of steps){
        const frame={...prior,...requested,...(moving||requested.singleLine!==undefined?{}:{singleLine:prior.singleLine})};
        if(!Number.isFinite(frame.width)||!Number.isFinite(frame.height)||frame.width<=0||frame.height<=0||moving&&(!Number.isFinite(frame.x)||!Number.isFinite(frame.top)))throw new Error('区域尺寸无效。');
        if(geometryKeys.every(key=>Math.abs((frame[key]||0)-(prior[key]||0))<1e-7))continue;
        const before=geometrySnapshot(current.id);
        translation&&=moving;
        const latest=overrides.get(current.id)||current.style;
        const boundary={};
        if(!moving){
          if(Number.isFinite(latest.boundaryInkWidth))boundary.boundaryInkWidth=Math.max(.01,latest.boundaryInkWidth+frame.width-prior.width);
          if(Number.isFinite(latest.boundaryInkHeight))boundary.boundaryInkHeight=Math.max(.01,latest.boundaryInkHeight+frame.height-prior.height);
        }
        set(current.id,{...latest,...boundary,manualSize:!translation||!!current.style.manualSize,moveLayout:translation?(current.style.moveLayout||{...current.base,text:current.base.choiceGlyph?current.text.replace(/^\s*[○◯◦●•]\s*/u,''):current.text,width:(current.boundarySourceFrame||current.frame).width,height:current.frame.height}):undefined,moveOnly:translation,tightMove:translation&&!!current.boundarySourceFrame,nativeMove:translation&&current.nativeMove,
          positionBaseline:current.style.positionBaseline??current.base?.baselineOffset,
          frame:translation?moveGeometry(current,frame):frame});
        if(moving)moveBoundary(current,prior,frame);
        else app.boundaryFrames?.resize?.(current.element,prior,frame,current.scale);
        label=moving?'移动区域':'调整区域大小';
        app.sessionApi?.recordGeometry(current.id,label,before,geometrySnapshot(current.id));
        prior=frame;
      }
      if(!label)return;
      await queueGeometryPaint(current);
      if(current.doc===app.pdfDoc)app.setStatus(label==='移动区域'?'已移动区域。':'已调整区域大小。');
    };
    // 整组先校验、后同步提交；沿用一秒防抖和几何增量历史，所有成员可一起撤销。
    const moveGroup=async changes=>{
      if(!canEdit()||busy||batchPending||dialog.open)throw new Error('请在可编辑状态下移动区域。');
      const doc=app.pdfDoc,pageNum=changes[0]?.current.pageNum,seen=new Set(),updates=[];
      for(const {current,frame:requested}of changes){
        if(current.doc!==doc||current.pageNum!==pageNum||seen.has(current.id))throw new Error('只能整体移动同一页内的独立区域。');
        seen.add(current.id);
        const frame={...current.frame,...Object.fromEntries(['x','top','offsetX','offsetY'].map(key=>[key,requested[key]??current.frame[key]??0]))};
        if(!['x','top','offsetX','offsetY'].every(key=>Number.isFinite(frame[key])))throw new Error('区域位置无效。');
        const value={...current.style,moveLayout:current.style.moveLayout||{...current.base,text:current.base.choiceGlyph?current.text.replace(/^\s*[○◯◦●•]\s*/u,''):current.text,width:(current.boundarySourceFrame||current.frame).width,height:current.frame.height},moveOnly:true,tightMove:!!current.boundarySourceFrame,nativeMove:current.nativeMove,positionBaseline:current.style.positionBaseline??current.base?.baselineOffset,frame:moveGeometry(current,frame)};validate(value);
        if(!/^p\d+-/.test(current.id))throw new Error('未找到区域编号。');
        if(geometryKeys.every(key=>Math.abs((frame[key]||0)-(current.frame[key]||0))<1e-7))continue;
        updates.push({current,value,frame,before:geometrySnapshot(current.id)});
      }
      for(const {current,value,frame}of updates){set(current.id,value);moveBoundary(current,current.frame,frame);}
      for(const {current,before}of updates)app.sessionApi?.recordGeometry(current.id,'整体移动区域',before,geometrySnapshot(current.id));
      if(!updates.length)return;
      await queueGeometryPaint(updates[0].current);
      if(doc===app.pdfDoc)app.setStatus(`已整体移动 ${updates.length} 个区域。`);
    };
    const transform=(current,frame,moving=false)=>transformMany(current,[{frame,moving}]);
    // 所有范围先转成屏幕坐标，兼容缩放、侧栏、滚动与旋转页面。
    const horizontalCenterRange=({edges=[],x,y,origin,scale,paper,screen})=>{
      const vertical=edges.filter(e=>e.right-e.left<.5&&e.bottom-e.top>2&&e.top<y&&e.bottom>y);
      const a=vertical.filter(e=>e.right<x-.01).sort((a,b)=>b.right-a.right)[0];
      const b=vertical.filter(e=>e.left>x+.01).sort((a,b)=>a.left-b.left)[0];
      const bounded=a&&b&&b.left-a.right>2;
      const left=Math.max(paper.left,bounded?origin+a.right*scale:screen.left)+1;
      const right=Math.min(paper.right,bounded?origin+b.left*scale:screen.right)-1;
      if(!(right>left))throw new Error('没有可用于居中的可见区域。');
      return {left,right,boundaryLeft:left-1,boundaryRight:right+1,bounded:!!bounded};
    };
    const originalHorizontalBounds=current=>{
      const item=current.base?.item,record=current.record;
      const left=record?.leftPt??item?.transform?.[4]??current.base?.x??current.frame.x;
      const width=record?.widthPt??(item?Math.abs(item.width):current.base?.width)??current.frame.width;
      return {left,right:left+width};
    };
    const automaticCenter=({pageNum,pageWidth,pageHeight=0,source,cell,size,text='',repeatedCover=false})=>{
      if(cell&&cell.top<100&&cell.bottom-cell.top<65)return true;
      const free=!cell||pageHeight>0&&cell.bottom-cell.top>pageHeight*.5&&cell.right-cell.left>pageWidth*.75;
      if(free&&size>=16&&/^(?:目\s*录|table\s+of\s+contents|contents)$/iu.test(text.trim()))return true;
      if((pageNum!==1&&!repeatedCover)||!free)return false;
      return size>=24||Math.abs((source.left+source.right)/2-pageWidth/2)<=Math.max(pageWidth*.05,size*.5);
    };
    // Repeated cover pages inherit the first cover's alignment rules only
    // when their original large heading and its source position match.
    const repeatsFirstCover=async pageNum=>{
      const [first,current]=await Promise.all([app.getPageTextContent(1),app.getPageTextContent(pageNum)]);
      const headings=content=>(content?.items||[]).filter(item=>item.str?.trim()&&Math.hypot(...item.transform.slice(0,2))>=24);
      const key=item=>item.str.normalize('NFC').replace(/\s+/gu,' ').trim();
      return headings(first).some(a=>headings(current).some(b=>key(a)===key(b)&&Math.abs(a.width-b.width)<4&&[0,3,4,5].every(i=>Math.abs(a.transform[i]-b.transform[i])<4)));
    };
    const centeredInkOffset=(best,text,font,style)=>{
      if(best.singleLine)return best.width/2;
      const probe=app.layoutFixedPdfText(text,font,best.size,best.leading,best.width,best.height,{baselineOffset:style.positionBaseline,verticalCenter:best.verticalCenter??!!style.verticalCenter});
      const ink=(probe.lineInk||[]).filter(box=>box.ascent+box.descent>0&&Number.isFinite(box.left+box.right));
      if(!ink.length)return best.width/2;
      return (Math.max(0,Math.min(...ink.map(box=>box.left)))+Math.min(best.width,Math.max(...ink.map(box=>box.right))))/2;
    };
    const centeredFrame=({frame,rect,range,transform,native=false,mode='center'})=>{
      const left=mode==='center'?range.left:(range.boundaryLeft??range.left)+(range.inset??0);
      const right=mode==='center'?range.right:(range.boundaryRight??range.right)-(range.inset??0);
      if(right<left||rect.width>right-left+.1)throw new Error('所选区域过宽，无法在对齐范围内放置，请先调整区域宽度。');
      const [a,b,c,d]=transform,det=a*d-b*c;
      if(!Number.isFinite(det)||Math.abs(det)<1e-8)throw new Error('页面坐标尚未就绪，请稍后重试。');
      const shift=mode==='left'?left-rect.left:mode==='right'?right-rect.right:(left+right-rect.left-rect.right)/2;
      const dx=d*shift/det,dy=b*shift/det;
      return {...frame,x:frame.x+dx,top:frame.top+dy,offsetX:(frame.offsetX||0)+dx,offsetY:(frame.offsetY||0)+dy,
        alignment:'left'};
    };
    const centerSelection=async (request,mode='center')=>{
      const action=mode==='left'?'左对齐':mode==='right'?'右对齐':'居中';
      if(!request||!canEdit()||busy||batchPending||dialog.open||app.regionResize?.dragging||request.doc!==app.pdfDoc)return;
      const sequence=++generation,doc=app.pdfDoc;
      const valid=()=>doc===app.pdfDoc&&sequence===generation&&canEdit();
      const snapshots=[];let finishHistory,committed=false,mutated=false,first;
      batchPending=true;
      try{
        await app.regionResize?.whenKeyboardSettled?.(true);await whenGeometrySettled(true);
        if(!valid())return;
        busy=true;app.regionResize?.reset();
        const updates=[];
        for(const id of new Set(request.ids)){
          let element=findRegion(id,editable);
          const pendingPage=element?.closest('.page'),pageNum=Number(pendingPage?.dataset.pageNumber);
          await app.pageTextLayerRefreshTasks?.get(pageNum);
          if(pendingPage?.hasAttribute('data-pdf-preview-pending'))await app.refreshImportedPageBackgrounds(pageNum);
          if(!valid())return;
          element=findRegion(id,editable);
          if(element?.closest('.page')?.hasAttribute('data-pdf-preview-pending'))throw new Error('页面预览尚未就绪，请稍后再居中。');
          const current=element&&await resolve(element);
          if(!valid())return;
          if(!current)throw new Error('未找到所选文字区域，请重新选择。');
          first??=current;
          const view=app.pdfViewer.getPageView(current.pageNum-1),viewport=view?.viewport;
          if(!viewport?.transform)throw new Error('页面尚未就绪，请稍后重试。');
          await app.getReplacementRules(current.pageNum);if(!valid())return;
          const geometry=app.replacementCellCache?.get(current.pageNum);
          const scale=geometry?.height?viewport.height/geometry.height:current.scale;
          const paper=view.div.getBoundingClientRect(),layer=(element.closest('.textLayer')||view.div).getBoundingClientRect(),rect=element.getBoundingClientRect();
          const container=app.viewerContainer,screen=container.getBoundingClientRect();
          const screenLeft=screen.left+(container.clientLeft||0),screenRight=container.clientWidth?screenLeft+container.clientWidth:screen.right;
          const range=horizontalCenterRange({edges:geometry?.strokedEdges?.length?geometry.strokedEdges:geometry?.edges,
            x:((rect.left+rect.right)/2-layer.left)/scale,y:((rect.top+rect.bottom)/2-layer.top)/scale,
            origin:layer.left,scale,paper,screen:{left:screenLeft,right:screenRight}});
          const sourceBounds=originalHorizontalBounds(current);
          const sourceLeft=layer.left+sourceBounds.left*scale,sourceRight=layer.left+sourceBounds.right*scale;
          range.inset=Math.max(0,Math.min(sourceLeft-range.boundaryLeft,range.boundaryRight-sourceRight));
          const frame=centeredFrame({frame:current.boundarySourceFrame||current.frame,rect:PDFRegionHit.rect(element,getComputedStyle(element)),range,transform:viewport.transform,native:current.nativeMove,mode});
          const value={...current.style,alignmentIntent:mode,moveLayout:current.style.moveLayout||{...current.base,text:current.base.choiceGlyph?current.text.replace(/^\s*[○◯◦●•]\s*/u,''):current.text,width:(current.boundarySourceFrame||current.frame).width,height:current.frame.height},moveOnly:true,nativeMove:!!current.nativeMove,tightMove:!!current.boundarySourceFrame,frame};validate(value);
          const previous=overrides.get(id);
          if(previous&&Math.abs(frame.x-current.frame.x)<.001&&Math.abs(frame.top-current.frame.top)<.001&&frame.alignment===(current.frame.alignment||'left'))continue;
          snapshots.push({id,value:previous,edited:edited.has(id)});updates.push({current,value});
        }
        if(!updates.length){app.setStatus(`所选区域已${action}，无需调整。`);return;}
        finishHistory=app.sessionApi?.begin(`${action}所选内容`);
        for(const {current,value}of updates)set(current.id,value);mutated=true;
        const pages=new Set();
        for(const {current}of updates)if(!pages.has(current.pageNum)){pages.add(current.pageNum);await refresh(current);if(!valid())return;}
        committed=true;app.setStatus(`已将 ${updates.length} 个区域${action}${mode==='center'?'':'，保留原有边距'}，可通过上一步撤销。`);
      }catch(error){
        if(valid()){
          if(mutated){
            for(const row of snapshots){if(row.value)overrides.set(row.id,row.value);else overrides.delete(row.id);if(row.edited)edited.add(row.id);else edited.delete(row.id);}
            try{if(first)await refresh(first);}catch(restoreError){console.warn('居中失败后恢复区域失败',restoreError);}
          }
          app.setStatus(error.message||`${action}失败，请重试。`);
        }
      }finally{finishHistory?.(committed);if(sequence===generation){busy=false;batchPending=false;findRegion(request.id,editable)?.focus({preventScroll:true});}}
    };
    menu.querySelector('[data-center-region]').addEventListener('click',()=>{const request=contextTarget;hideMenu();void centerSelection(request);});
    // 框选只改变选择集合，不改排版、不新增撤销步骤；所有命中坐标均为同页 CSS 像素。
    const marqueeBox=document.createElement('div');
    marqueeBox.className='pdf-region-marquee';marqueeBox.hidden=true;marqueeBox.setAttribute('aria-hidden','true');document.body.append(marqueeBox);
    let marquee=null,marqueeFrame=null,marqueeSuppressUntil=0;
    const clearMarquee=(restore=false)=>{
      const state=marquee;marquee=null;
      if(marqueeFrame!==null){cancelAnimationFrame(marqueeFrame);marqueeFrame=null;}
      marqueeBox.hidden=true;
      if(!state)return;
      app.viewerContainer.classList.remove('region-marquee-active');
      if(app.viewerContainer.hasPointerCapture?.(state.pointer))app.viewerContainer.releasePointerCapture(state.pointer);
      if(restore&&state.active&&state.doc===app.pdfDoc){
        const previous=new Set(selectedIds);selectedIds.clear();for(const id of state.previous)selectedIds.add(id);selectedId=state.previousId;decorateSelection(previous);
      }
    };
    const drawMarquee=()=>{
      const state=marquee;
      if(!state?.active)return;
      if(!canEdit()||state.doc!==app.pdfDoc||!state.page.isConnected){clearMarquee(true);return;}
      const bounds=state.bounds,x=Math.max(bounds.left,Math.min(state.x,bounds.right)),y=Math.max(bounds.top,Math.min(state.y,bounds.bottom));
      const left=Math.min(state.startX,x),top=Math.min(state.startY,y),right=Math.max(state.startX,x),bottom=Math.max(state.startY,y);
      Object.assign(marqueeBox.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
      marqueeBox.hidden=false;
      // 按可见边框的实际交集命中，排除仅擦到一条边的情况。
      const hits=state.candidates.filter(({rect})=>PDFRegionHit.intersects(rect,{left,top,right,bottom}));
      const previous=new Set(selectedIds);selectedIds.clear();for(const {id}of hits)selectedIds.add(id);selectedId=hits.at(-1)?.id||null;decorateSelection(previous);
    };
    document.addEventListener('pointerdown',event=>{
      if(event.button!==0||event.isPrimary===false||event.pointerType==='touch'||event.ctrlKey||event.metaKey||event.altKey||!canEdit()||busy||batchPending||dialog.open||app.mergeMode||app.unmergeMode||app.smartMerge.running||app.regionResize?.dragging||app.regionResize?.keyboardPending)return;
      if(event.target.closest?.('.region-resize-handle,button,input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
      const page=event.target.closest?.('.page');if(!page||!app.viewerDiv.contains(page))return;
      const bounds=page.getBoundingClientRect();
      marquee={pointer:event.pointerId,doc:app.pdfDoc,page,bounds,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,active:false,
        previous:[...selectedIds],previousId:selectedId,candidates:null};
      // 编辑状态用拖动框选；只读预览仍保留原生文本选择。
      event.preventDefault();
    },true);
    document.addEventListener('pointermove',event=>{
      const state=marquee;if(!state||event.pointerId!==state.pointer)return;
      state.x=event.clientX;state.y=event.clientY;
      if(!state.active){
        if(Math.hypot(state.x-state.startX,state.y-state.startY)<5)return;
        state.candidates=pageRegions(state.page).map(element=>({id:regionId(element),rect:PDFRegionHit.rect(element,getComputedStyle(element),true)}));
        state.active=true;hideMenu();app.regionResize?.reset();window.getSelection()?.removeAllRanges();
        app.viewerContainer.classList.add('region-marquee-active');app.viewerContainer.setPointerCapture?.(state.pointer);
      }
      event.preventDefault();event.stopImmediatePropagation();
      if(marqueeFrame===null)marqueeFrame=requestAnimationFrame(()=>{marqueeFrame=null;drawMarquee();});
    },true);
    document.addEventListener('pointerup',event=>{
      const state=marquee;if(!state||event.pointerId!==state.pointer)return;
      if(!state.active){clearMarquee();return;}
      state.x=event.clientX;state.y=event.clientY;drawMarquee();
      clearMarquee();marqueeSuppressUntil=Date.now()+300;event.preventDefault();event.stopImmediatePropagation();
      app.regionResize?.selectionChanged?.();app.viewerContainer.focus({preventScroll:true});
      app.setStatus(selectedIds.size?`已框选 ${selectedIds.size} 个区域，可通过右键菜单处理所选区域。`:'未框选到文字区域，请重新框选。');
    },true);
    document.addEventListener('pointercancel',event=>{if(event.pointerId===marquee?.pointer)clearMarquee(true);},true);
    app.viewerContainer.addEventListener('lostpointercapture',()=>clearMarquee(true));
    window.addEventListener('blur',()=>clearMarquee(true));
    window.addEventListener('scroll',()=>clearMarquee(true),true);window.addEventListener('resize',()=>clearMarquee(true));
    form.addEventListener('submit', event => { event.preventDefault(); return apply(false); });
    document.addEventListener('contextmenu',event=>{
      hideMenu();
      if(!canEdit()||busy||batchPending||dialog.open||marquee?.active||app.regionResize?.dragging)return;
      let element=locate(event);
      if(!element&&selectedIds.size>1){
        const regions=[...selectedIds].map(id=>findRegion(id,editable)).filter(Boolean);
        const page=regions[0]?.closest('.page');
        if(page&&app.viewerContainer.contains(event.target)){
          const rects=regions.map(region=>PDFRegionHit.rect(region,getComputedStyle(region),true));
          const bounds={left:Math.min(...rects.map(r=>r.left)),right:Math.max(...rects.map(r=>r.right)),
            top:Math.min(...rects.map(r=>r.top)),bottom:Math.max(...rects.map(r=>r.bottom))};
          bounds.width=bounds.right-bounds.left;bounds.height=bounds.bottom-bounds.top;
          if(PDFRegionHit.contains(bounds,event.clientX,event.clientY))element=regions[0];
        }
      }
      if(!element)return;
      event.preventDefault();event.stopImmediatePropagation();
      if(!app.regionResize?.keyboardPending)select(element);
      contextTarget={element,id:regionId(element),ids:selectedIds.has(regionId(element))?[...selectedIds]:[regionId(element)],pageNum:Number(element.closest('.page')?.dataset.pageNumber),doc:app.pdfDoc};
      smartProcess.hidden=!contextTarget.ids.some(id=>needsSmartFit(findRegion(id,editable)));
      menu.hidden=false;
      const rect=menu.getBoundingClientRect();
      Object.assign(menu.style,{left:Math.max(4,Math.min(event.clientX,window.innerWidth-rect.width-4))+'px',top:Math.max(4,Math.min(event.clientY,window.innerHeight-rect.height-4))+'px'});
      menu.querySelector('button').focus({preventScroll:true});
    },true);
    const needsSmartFit=element=>{
      const prior=element&&overrides.get(regionId(element)),priorLayout=element&&app.overflowApi.getLayout(element);
      const native=priorLayout?.item?.transform;
      const preferred=prior?.preferredFontSize??(native?Math.hypot(native[0],native[1]):0);
      if(prior?.smartFit&&!prior.manualSize&&preferred>prior.fontSize+.05)return true;
      if(!element)return false;
      if(element.dataset.textOverflow==='1')return true;
      const page=element.closest('.page');if(!page)return false;
      const box=PDFRegionHit.rect(element,getComputedStyle(element)),paper=page.getBoundingClientRect();
      if(box.right>paper.right-10+.1||box.left<paper.left+1)return true;
      if([...page.querySelectorAll(selector)].some(other=>{
        if(other===element||other.contains(element)||element.contains(other)||regionId(other)===regionId(element))return false;
        const css=getComputedStyle(other);if(css.display==='none'||css.visibility==='hidden'||css.opacity==='0')return false;
        const r=PDFRegionHit.rect(other,css);
        return r.left>box.left+2&&r.left<box.right&&r.bottom>box.top-3&&r.top<box.bottom+3;
      }))return true;
      // 完整文字也可能已压到表格行线；边线检查不局限于红色溢出标记。
      const pageNum=Number(page.dataset.pageNumber),scale=app.getPageScale?.(pageNum)||1;
      const layer=(element.closest('.textLayer')||page).getBoundingClientRect();
      const model=app.overflowApi.getLayout(element),css=getComputedStyle(element);
      const baseline=layer.height/scale-((element.getBoundingClientRect().top-layer.top)/scale+(model?.baselineOffset??parseFloat(css.fontSize)*.8/scale));
      const cell=app.getReplacementCell?.(pageNum,(box.left-layer.left)/scale,(box.right-layer.left)/scale,baseline);
      return !!cell&&(box.top<layer.top+cell.top*scale+2-.1||box.bottom>layer.top+cell.bottom*scale-2+.1);
    };
    // Preserve size: extend right, wrap downward, then try existing left room before shrinking.
    const chooseSmartFit=({frame,style,fits,minSize,dimensions,leftRoom=0})=>{
      const {width,height,singleLine}=frame,{fontSize:size,lineHeight:leading}=style;
      const original={width,height};
      const make=(w,h,one=true,fontSize=size,lineHeight=leading)=>({width:w,height:h,singleLine:one,size:fontSize,leading:lineHeight});
      const test=c=>fits(c.size,c.leading,c.width,c.height,c.singleLine,c);
      const minimize=(low,high,ok)=>{
        if(ok(low))return low;
        for(let i=0;i<17;i++){const mid=(low+high)/2;if(ok(mid))high=mid;else low=mid;}
        return high;
      };
      const right=dimensions.reduce((w,d)=>Math.max(w,d.width),0);
      if(right>=width&&test(make(right,height))){
        const w=minimize(width,right,w=>test(make(w,height)));
        return make(Math.min(right,w+.02),height);
      }
      // Preserve the original size and one-line layout when only ink clearance is missing.
      for(const d of dimensions){
        const h=Math.min(d.height,Math.max(height,size*1.4));
        if(h<=height||!test(make(d.width,h,true)))continue;
        const w=minimize(Math.min(width,d.width),d.width,w=>test(make(w,h,true)));
        const fitHeight=minimize(height,h,h=>test(make(w+.02,h,true)));
        return make(Math.min(d.width,w+.02),Math.min(h,fitHeight+.2),true);
      }
      const shifted=w=>({...make(w,height),shiftLeft:Math.max(0,w-right)});
      if(leftRoom>0&&right+leftRoom>=width&&test(shifted(right+leftRoom))){
        const w=minimize(Math.max(width,right),right+leftRoom,w=>test(shifted(w)));
        return shifted(Math.min(right+leftRoom,w+.02));
      }
      for(const d of [...dimensions].sort((a,b)=>b.width-a.width)){
        if(d.height<=height||!test(make(d.width,d.height,false)))continue;
        const h=minimize(height,d.height,h=>test(make(d.width,h,false)));
        const targetHeight=Math.min(d.height,h+.02);
        const w=minimize(Math.min(width,d.width),d.width,w=>test(make(w,targetHeight,false)));
        return make(Math.min(d.width,w+.02),targetHeight,false);
      }
      let best=null;
      for(const d of [original,...dimensions]){
        // Only introduce wrapping for a single line if the box can grow down.
        const one=!!singleLine&&d.height<=height;
        const scaled=n=>make(d.width,d.height,one,n,Math.max(1,leading*n/size));
        let low=minSize,high=size;
        if(!test(scaled(low))){
          // Wrapping can bring a taller glyph onto the first line at a
          // smaller size. A failed minimum-size probe is not conclusive.
          const steps=Math.max(1,Math.min(384,Math.ceil((size-minSize)*8)));
          let accepted=false;
          for(let i=1;i<steps;i++){
            const trial=size-(size-minSize)*i/steps;
            if(!test(scaled(trial)))continue;
            low=trial;high=size-(size-minSize)*(i-1)/steps;
            accepted=true;break;
          }
          if(!accepted)continue;
        }
        for(let i=0;i<17;i++){const mid=(low+high)/2;if(test(scaled(mid)))low=mid;else high=mid;}
        if(!best||low>best.size+.005){
          const c=scaled(low);
          const w=minimize(Math.min(width,d.width),d.width,w=>test({...c,width:w}));
          c.width=Math.min(d.width,w+.02);
          const h=minimize(Math.min(height,d.height),d.height,h=>test({...c,height:h}));
          c.height=Math.min(d.height,h+.02);
          best={...c,shiftUp:d.shiftUp?Math.min(d.shiftUp,Math.max(0,c.height-(d.height-d.shiftUp))):0};
        }
      }
      return best;
    };
    // Compute safe right/bottom limits in the same coordinate space as the
    // visible neighbors. An existing overlap may not grow into a new strip.
    const getSmartFitDimensions=({frame,origin,scale,obstacles,maxRight,maxBottom,gutter=0})=>{
      const {width,height}=frame;
      const coreRight=origin.left+width*scale,coreBottom=origin.top+height*scale;
      const rightRoom=Math.min(maxRight,...obstacles.filter(r=>r.left>origin.left+.1&&r.bottom>origin.top-3&&r.top<coreBottom+3).map(r=>r.left-gutter));
      const available=Math.max(0,(rightRoom-origin.left)/scale);
      const widths=new Set([Math.min(width,available),available]);
      for(const r of obstacles)if(r.bottom>coreBottom&&r.right>coreRight&&r.left>coreRight&&r.left<rightRoom)widths.add((r.left-origin.left-gutter)/scale);
      return [...widths].filter(w=>w>0&&w<=available).map(w=>{
        const right=origin.left+w*scale;
        const bottomRoom=Math.min(maxBottom,...obstacles.filter(r=>r.bottom>coreBottom&&r.right>origin.left&&r.left<right).map(r=>r.top-1));
        // 绿色框下沿额外外扩 2px，候选高度须为这段装饰留出位置。
        return {width:w,height:Math.max(0,(bottomRoom-origin.top-2)/scale)};
      });
    };
    const overlapExtent=(a,b)=>{
      const width=Math.min(a.right,b.right)-Math.max(a.left,b.left);
      const height=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
      return width>0&&height>0?{width,height}:{width:0,height:0};
    };
    const makeSmartFitProbe=({base,text,frame,style,font})=>{
      const choice=base.choiceGlyph||style.choicePrefixText;
      const displayText=choice?text.replace(/^\s*[○◯◦●•]\s*/u,''):Number.isFinite(base.markerLeftPt)?text.replace(/^\s*[*＊∗][ \t]*/u,''):text;
      const inset=choice?(style.choicePrefixWidth??base.paintInsetLeft??0):Number.isFinite(base.markerLeftPt)?Math.max(0,base.markerLeftPt-frame.x):0;
      return (size,leading,width,height,singleLine)=>{
          if(width<=inset)return false;
          const verticalCenter=!!style.verticalCenter;
          const baseline=!verticalCenter&&Number.isFinite(style.positionBaseline)?style.positionBaseline:undefined;
          const result=app.layoutFixedPdfText(displayText,font,size,leading,width-inset,height,{singleLine,baselineOffset:baseline,verticalCenter,probe:true});
          return result.lines.length&&!result.incomplete&&!result.truncated&&!result.clipped;
        };
    };
    const planSmartFit=({base,text,frame,style,font,dimensions,leftRoom,accept=()=>true})=>{
      const search=style=>chooseSmartFit({frame,style,dimensions,leftRoom,minSize:limits.fontSize[0],
        fits:(size,leading,width,height,singleLine,candidate)=>accept(candidate||{size,leading,width,height,singleLine})&&makeSmartFitProbe({base,text,frame,style,font})(size,leading,width,height,singleLine)});
      const fixed=search(style);
      if(fixed?.size>=style.fontSize-.001||!Number.isFinite(style.positionBaseline))return fixed;
      // When the original baseline clips taller glyphs at every size,
      // align ink inside the frame as a last resort. Never move the frame.
      const automatic=search({...style,positionBaseline:undefined});
      return automatic&&(!fixed||automatic.size>fixed.size+.001)?{...automatic,autoBaseline:true,anchoredAlternative:fixed}:fixed;
    };
    // Last resort: keep the source rectangle and fit its ink inside it.
    // This is separate from the preferred original-size expansion search.
    const planInPlaceFit=({base,text,frame,style,font,accept=()=>true})=>{
      const probe=makeSmartFitProbe({base,text,frame,style:{...style,verticalCenter:true,positionBaseline:undefined},font});
      let best=null;
      for(const singleLine of [true,false])for(const compact of [false,true]){
        const candidate=size=>({width:frame.width,height:frame.height,singleLine,size,
          leading:compact?Math.max(1,size*1.1):Math.max(1,style.lineHeight*size/style.fontSize),
          verticalCenter:true,autoBaseline:true,shiftUp:0,shiftLeft:0});
        const fits=c=>accept(c)&&probe(c.size,c.leading,c.width,c.height,c.singleLine);
        let low=limits.fontSize[0],high=style.fontSize;
        if(!fits(candidate(high))){
          if(!fits(candidate(low)))continue;
          for(let i=0;i<20;i++){const mid=(low+high)/2;if(fits(candidate(mid)))low=mid;else high=mid;}
        }else low=high;
        const c=candidate(low);
        if(!best||c.size>best.size+.001)best=c;
      }
      return best;
    };
    // A batch copies the fitting/alignment operation, not a short source
    // title's pixel width. Resolve each header against its own table cell.
    const fittedBatchStyle=async(source,current,row)=>{
      const copied=appliedStyle(source,current);
      if(source.style.manualSize||!source.style.smartFit&&!source.style.alignmentIntent)return copied;
      const base=current.base;if(!base)return copied;
      const page=await app.pdfDoc.getPage(current.pageNum);
      if(page.rotate%360!==0)return copied;
      await app.getReplacementRules(current.pageNum);
      const original=current.frame,[x0,y0,x1,y1]=page.view;
      const baseline=y1-y0-original.top-(current.style.positionBaseline??base.baselineOffset??current.style.fontSize);
      const cell=app.getReplacementCell(current.pageNum,original.x-x0,original.x-x0+original.width,baseline)
        ||app.getReplacementCell(current.pageNum,original.x-x0,original.x-x0,baseline);
      if(!cell||cell.top>(y1-y0)*.2||cell.bottom-cell.top>65||cell.left<(x1-x0)*.2)return copied;
      const intent=source.style.alignmentIntent||'center';
      const sourceBounds=originalHorizontalBounds(current);
      const pad=intent==='center'?Math.max(0,Math.min(1,cell.right-sourceBounds.right)):Math.max(0,Math.min(sourceBounds.left-cell.left,cell.right-sourceBounds.right));
      const maxWidth=cell.right-cell.left-2*pad;
      const top=original.top,maxHeight=cell.bottom-pad-top;
      if(!(maxWidth>0&&maxHeight>0))return copied;
      const frame={...original,x:x0+cell.left+pad,width:Math.min(original.width,maxWidth),height:Math.min(original.height,maxHeight)};
      const style={...copied,positionBaseline:current.style.positionBaseline,verticalCenter:!!current.style.verticalCenter};
      const text=row.text,font=measure(await app.getReplacementMetrics(current.pageNum,text+'...',current.family||base.family,base.originalFontName,base.fontWeight,base.fontStyle),style);
      let fit=planSmartFit({base,text,frame,style,font,dimensions:[{width:maxWidth,height:maxHeight}],leftRoom:0});
      if(!fit)fit=planInPlaceFit({base,text,frame:{...frame,width:maxWidth,height:maxHeight},style,font});
      if(!fit)return copied;
      const gap=pad;
      const x=intent==='left'?x0+cell.left+gap:intent==='right'?x0+cell.right-gap-fit.width:x0+(cell.left+cell.right-fit.width)/2;
      const next={...updatedStyle(current,{fontSize:fit.size,lineHeight:fit.leading,verticalCenter:fit.verticalCenter??style.verticalCenter}),
        smartFit:true,alignmentIntent:intent,manualSize:false,moveOnly:false,moveLayout:undefined,
        frame:{...frame,x,top,width:fit.width,height:fit.height,singleLine:fit.singleLine,alignment:'left',
          offsetX:(original.offsetX||0)+x-original.x,offsetY:original.offsetY||0}};
      if(fit.autoBaseline)next.positionBaseline=app.layoutFixedPdfText(text,font,fit.size,fit.leading,fit.width,fit.height,{singleLine:fit.singleLine}).baselineOffset;
      return next;
    };
    const smartFitRegion=async (id,valid)=>{
      let current,previous,wasEdited,changed=false;
      try{
        let element=findRegion(id,editable);
        // Preview updates temporarily hide every span. Measuring neighbors in
        // that state produces an empty obstacle list and a fit that rolls back
        // as soon as the refreshed preview makes those neighbors visible.
        const pendingPage=element?.closest('.page');
        if(pendingPage?.hasAttribute('data-pdf-preview-pending')){
          await app.refreshImportedPageBackgrounds(Number(pendingPage.dataset.pageNumber));
          if(!valid())return;
          element=findRegion(id,editable);
          if(element?.closest('.page')?.hasAttribute('data-pdf-preview-pending'))
            return {error:'页面预览尚未就绪，请稍后重试。'};
        }
        if(!needsSmartFit(element))return {unchanged:true};
        current=await resolve(element);
        if(!current||!valid())return;
        if(current.boundarySourceFrame)current={...current,frame:current.boundarySourceFrame};
        const {frame,style:currentStyle,text,pageNum,scale,base,record}=current;
        const native=base.item?.transform;
        const preferred=currentStyle.preferredFontSize??(currentStyle.smartFit?(native?Math.hypot(native[0],native[1]):record?.fontSizePt):currentStyle.fontSize);
        const size=Math.max(currentStyle.fontSize,preferred||0);
        const style={...currentStyle,fontSize:size,lineHeight:currentStyle.lineHeight*size/currentStyle.fontSize};
        const font=measure(await app.getReplacementMetrics(pageNum,text+'...',current.family,
          base.originalFontName||record?.replacementFontName||record?.originalFontName,base.fontWeight||record?.fontWeight,base.fontStyle||record?.fontStyle),style);
        if(!valid()||!element.isConnected)return;
        const page=element.closest('.page'),paper=page.getBoundingClientRect(),origin=element.getBoundingClientRect();
        const transform=getComputedStyle(element).transform;
        const matrix=transform==='none'||!transform?[1,0,0,1]:transform.match(/^matrix\(([^)]+)\)$/)?.[1].split(',').map(Number);
        const resizable=matrix&&matrix[0]>0&&matrix[3]>0&&Math.abs(matrix[1])+Math.abs(matrix[2])<.0001
          &&Math.abs(origin.width-frame.width*scale)<2&&Math.abs(origin.height-frame.height*scale)<2;
        const neighboringFrames=target=>[...target.closest('.page').querySelectorAll(selector)].filter(other=>other!==target&&regionId(other)!==current.id&&
          !other.contains(target)&&!target.contains(other)&&other.textContent.trim()).flatMap(other=>{
          const css=getComputedStyle(other);
          if(css.display==='none'||css.visibility==='hidden'||css.opacity==='0')return [];
          let rect=PDFRegionHit.rect(other,css);
          const otherLayout=app.overflowApi.getLayout(other);
          if(otherLayout?.singleLine&&Number.isFinite(otherLayout.baselineOffset)){
            const raw=other.getBoundingClientRect(),em=(otherLayout.fontSize||12)*scale;
            const baseline=raw.top+otherLayout.baselineOffset*scale;
            rect={...rect,top:Math.max(rect.top,baseline-em*.8),bottom:Math.min(rect.bottom,baseline+em*.2)};
          }
          return rect.width&&rect.height?[{id:regionId(other),rect}]:[];
        });
        const neighbors=neighboringFrames(element);
        const beforeBox=PDFRegionHit.rect(element,getComputedStyle(element));
        const obstacles=neighbors.map(({rect})=>rect.left>origin.left+2?{...rect,top:rect.top-3,bottom:rect.bottom+3}:rect);
        const dimensions=[];let autoCenter=false,boundedNote=false,centerPoint=null;let leftRoom=0,safeLeft=paper.left+2,safeRight=paper.right-1,safeBottom=paper.bottom-2,safeTop=paper.top+2;
        if(resizable){
          const pdfPage=await app.pdfDoc.getPage(pageNum);
          await app.getReplacementRules(pageNum);
          if(!valid()||!element.isConnected)return;
          const [x0,y0,,y1]=pdfPage.view;
          const baseline=y1-y0-frame.top-(style.positionBaseline??style.fontSize);
          const left=frame.x-x0;
          const cell=pdfPage.rotate%360===0&&(app.getReplacementCell(pageNum,left,left+frame.width,baseline)
            ||app.getReplacementCell(pageNum,left,left,baseline));
          boundedNote=!!record&&!!cell&&left>(pdfPage.view[2]-x0)*.6&&cell.top>100&&frame.height>style.fontSize*1.5;
          const sourceBounds=originalHorizontalBounds(current);
          const freeRegion=!cell||(cell.bottom-cell.top>(y1-y0)*.5&&cell.right-cell.left>(pdfPage.view[2]-x0)*.75);
          const repeatedCover=pageNum!==1&&freeRegion&&await repeatsFirstCover(pageNum);
          if(!valid()||!element.isConnected)return;
          autoCenter=automaticCenter({pageNum,pageWidth:pdfPage.view[2]-x0,pageHeight:y1-y0,source:{left:sourceBounds.left-x0,right:sourceBounds.right-x0},cell,repeatedCover,size:style.fontSize,text:base.item?.str||record?._initialText||text});
          centerPoint=cell?x0+(cell.left+cell.right)/2:(pdfPage.view[0]+pdfPage.view[2])/2;
          const layer=(element.closest('.textLayer')||page).getBoundingClientRect();
          const cellRight=Math.min(paper.right,cell?layer.left+cell.right*scale:paper.right);
          const nativeRight=layer.left+sourceBounds.right*scale;
          const nativeGap=Math.max(0,cellRight-nativeRight);
          const originalGap=cell?(nativeGap<=style.fontSize*scale*1.5?nativeGap:0):1;
          const maxRight=cellRight-originalGap;
          const maxBottom=Math.min(paper.bottom,cell?layer.top+cell.bottom*scale:paper.bottom)-2;
          safeBottom=maxBottom;safeRight=maxRight;
          const cellLeft=Math.max(paper.left,cell?layer.left+cell.left*scale:paper.left);
          safeLeft=cellLeft+Math.min(1,Math.max(0,layer.left+sourceBounds.left*scale-cellLeft));
          safeTop=Math.max(paper.top,cell?layer.top+cell.top*scale:paper.top)+2;
          if(!Number.isFinite(base.markerLeftPt)){
            const minLeft=Math.max(safeLeft,...obstacles.filter(r=>r.right<=origin.left+.1&&r.bottom>origin.top&&r.top<origin.bottom).map(r=>r.right+1));
            leftRoom=Math.max(0,(origin.left-minLeft)/scale);
          }
          dimensions.push(...getSmartFitDimensions({frame,origin,scale,obstacles,maxRight,maxBottom}));
        }
        // Keep the source origin fixed; reject growth beyond the cell or
        // into neighboring text instead of translating the region.
        const placement=c=>{
          const bottomGap=c.singleLine?0:2;
          const shift=c.shiftUp||0;
          // Wrapping removes the single-line choice-row rule, restoring the
          // border's 2px top overhang. Include it before choosing a candidate.
          const borderTop=element.dataset.choiceRow==='1'&&!c.singleLine?-2:Math.min(0,beforeBox.top-origin.top);
          const box={left:origin.left-(c.shiftLeft||0)*scale,right:origin.left-(c.shiftLeft||0)*scale+c.width*scale,
            top:origin.top-shift*scale+borderTop,bottom:origin.top-shift*scale+c.height*scale+bottomGap};
          if(box.left<safeLeft-.1||box.right>safeRight+.1||box.top<safeTop-.1||box.bottom>safeBottom+.1)return null;
          for(const rect of obstacles){
            const before=overlapExtent(beforeBox,rect),after=overlapExtent(box,rect);
            if(after.width>.5&&after.height>.5&&(after.width>before.width+.5||after.height>before.height+.5))return null;
          }
          return shift;
        };
        const inPlaceFrame={...frame,
          width:Math.max(.01,Math.min(frame.width,(safeRight-origin.left)/scale)),
          height:Math.max(.01,Math.min(frame.height,(safeBottom-origin.top)/scale))};
        let best=boundedNote?planInPlaceFit({base,text,frame:inPlaceFrame,style,font,accept:c=>placement(c)!==null}):planSmartFit({base,text,frame,style,font,dimensions,leftRoom,accept:c=>placement(c)!==null});
        if(best?.autoBaseline&&!best.verticalCenter&&!style.verticalCenter&&Number.isFinite(style.positionBaseline)){
          const ink=app.layoutFixedPdfText(text,font,best.size,best.leading,best.width,best.height,{singleLine:best.singleLine});
          const anchored={...best,shiftUp:ink.baselineOffset-style.positionBaseline};
          if(placement(anchored)!==null)best=anchored;
          else best=best.anchoredAlternative||planInPlaceFit({base,text,frame:inPlaceFrame,style,font,accept:c=>placement(c)!==null});
        }
        if(!best)best=planInPlaceFit({base,text,frame:inPlaceFrame,style,font,accept:c=>placement(c)!==null});
        if(best&&autoCenter){
          const centered={...best,shiftLeft:frame.x+centeredInkOffset(best,text,font,style)-centerPoint};
          if(placement(centered)!==null)best=centered;
        }
        if(best){const shift=placement(best);best=shift===null?null:{...best,shiftUp:shift};}
        if(!best)return {error:'无法在不遮挡相邻区域的情况下完整显示文字，未修改。'};
        previous=overrides.get(current.id);wasEdited=edited.has(current.id);
        const nextStyle={...updatedStyle(current,{fontSize:best.size,lineHeight:best.leading}),verticalCenter:best.verticalCenter??!!style.verticalCenter,positionBaseline:style.positionBaseline};
        if(best.autoBaseline){const probe=app.layoutFixedPdfText(text,font,best.size,best.leading,best.width,best.height,{singleLine:best.singleLine});nextStyle.positionBaseline=probe.baselineOffset;}
        set(current.id,{...nextStyle,choicePrefixText:base.choiceGlyph?.symbol||current.style.choicePrefixText,choicePrefixWidth:base.choiceGlyph?(base.paintInsetLeft||0):current.style.choicePrefixWidth,smartFit:true,preferredFontSize:style.fontSize,alignmentIntent:autoCenter?'center':undefined,manualSize:false,renderChoiceText:!!base.choiceGlyph||!!current.style.renderChoiceText,moveLayout:undefined,
          frame:{...frame,x:frame.x-(best.shiftLeft||0),top:frame.top-(best.shiftUp||0),offsetY:(frame.offsetY||0)-(best.shiftUp||0),offsetX:(frame.offsetX||0)-(best.shiftLeft||0),alignment:'left',width:best.width,height:best.height,singleLine:best.singleLine}});
        changed=true;
        await refresh(current);
        if(!valid())return;
        const painted=findRegion(current.id);
        if(!painted)throw new Error('未找到处理后的区域，已恢复原排版。');
        const renderedBox=PDFRegionHit.rect(painted,getComputedStyle(painted));
        if(renderedBox.left<safeLeft-.5||renderedBox.right>safeRight+.5||renderedBox.top<safeTop-.5||renderedBox.bottom>safeBottom+.5)throw new Error('调整后会越出页面或单元格，已恢复原排版。');
        if(neighboringFrames(painted).some(({rect})=>{
          const before=overlapExtent(beforeBox,rect),after=overlapExtent(renderedBox,rect);
          // Ignore shared edges and subpixel border rounding, but do not
          // exempt a whole neighbor just because it already touched the box.
          return after.width>.5&&after.height>.5&&(after.width>before.width+.5||after.height>before.height+.5);
        }))throw new Error('调整后会遮挡相邻区域，已恢复原排版。');
        const result=painted&&app.overflowApi.getLayout(painted);
        if(result&&(result.incomplete||result.truncated||result.clipped))throw new Error('刷新后文字仍不完整，已恢复原排版。');
        return {changed:true,shrunk:best.size<currentStyle.fontSize-.001};
      }catch(err){
        if(valid()){
          if(changed){
            if(previous)overrides.set(current.id,previous);else overrides.delete(current.id);
            if(!wasEdited)edited.delete(current.id);
            try{await refresh(current);}catch(restoreError){console.warn('区域恢复失败',restoreError);}
          }
          return {error:err.message||'智能处理失败，请重试。'};
        }
      }
    };
    const smartFitSelection=async request=>{
      if(!request||busy||batchPending||!canEdit()||request.doc!==app.pdfDoc||app.regionResize?.dragging)return;
      busy=true;
      const sequence=++generation;
      const valid=()=>request.doc===app.pdfDoc&&sequence===generation&&canEdit();
      let finishHistory,changed=0,unchanged=0,failed=0,last;
      try{
        await app.regionResize?.whenKeyboardSettled?.();
        await whenGeometrySettled(true);
        if(!valid())return;
        finishHistory=app.sessionApi?.begin('智能处理所选区域');
        for(const id of new Set(request.ids)){
          if(!valid())return;
          last=await smartFitRegion(id,valid);
          if(last?.changed)changed++;
          else if(last?.unchanged)unchanged++;
          else failed++;
        }
        if(!valid())return;
        if(request.ids.length>1)app.setStatus(`已检查 ${request.ids.length} 个区域：调整 ${changed} 个，${unchanged} 个无需调整${failed?`，${failed} 个无法调整`:''}。`);
        else if(last?.changed)app.setStatus(last.shrunk?'已缩小字号以完整显示文字。':'已智能调整区域，保留原字号。');
        else if(last?.error)app.setStatus(last.error);
      }catch(err){if(valid())app.setStatus(err.message||'智能处理失败，请重试。');}
      finally{finishHistory?.(changed>0);if(sequence===generation)busy=false;}
    };
    let rangeRunning=false,rangeDoc=null;
    const rangeDialog=document.createElement('dialog');rangeDialog.className='smart-merge-modal smart-process-modal';
    rangeDialog.setAttribute('aria-labelledby','smartProcessText');
    rangeDialog.innerHTML='<form class="smart-merge-dialog" novalidate><div class="smart-merge-text" id="smartProcessText">请输入需要智能处理的页码范围。仅处理范围内的红框，处理逻辑与右键“智能处理”相同。</div><div class="smart-merge-range"><label class="smart-merge-field"><span>起始页码</span><input type="number" id="smartProcessStartPage" min="1" step="1" inputmode="numeric"></label><label class="smart-merge-field"><span>结束页码</span><input type="number" id="smartProcessEndPage" min="1" step="1" inputmode="numeric"></label></div><div class="smart-merge-error" role="alert" aria-live="polite"></div><div class="smart-merge-actions"><button type="submit" class="smart-merge-btn-confirm">确定</button><button type="button" class="smart-merge-btn-cancel">取消</button></div></form>';
    document.body.append(rangeDialog);
    const rangeStart=rangeDialog.querySelector('#smartProcessStartPage'),rangeEnd=rangeDialog.querySelector('#smartProcessEndPage'),rangeError=rangeDialog.querySelector('.smart-merge-error');
    const closeRange=()=>{if(rangeDialog.open)rangeDialog.close();rangeDialog.classList.remove('show');};
    rangeDialog.querySelector('.smart-merge-btn-cancel').addEventListener('click',closeRange);
    rangeDialog.addEventListener('close',()=>rangeDialog.classList.remove('show'));
    const runSmartRange=async(start,end)=>{
      const doc=app.pdfDoc;if(!doc||doc!==rangeDoc||rangeRunning||batchPreview.applying||app.exportedPdf||!app.mergeApi.unmergeLocked||app.jsonFileInput.dataset.importing)return;
      if(batchPreview.open){const completed=batchCompletion;batchPreview.cancel();await completed;}
      if(doc!==app.pdfDoc||busy||batchPending)return;
      await app.regionResize?.whenKeyboardSettled?.();await whenGeometrySettled(true);
      if(doc!==app.pdfDoc)return;
      const boundaries=app.viewerContainer.classList.contains('show-span-boundaries');
      const sequence=++generation,originPage=app.pdfViewer.currentPageNumber,scrollTop=app.viewerContainer.scrollTop,scrollLeft=app.viewerContainer.scrollLeft;
      const valid=()=>doc===app.pdfDoc&&sequence===generation&&canEdit();
      const progress=text=>{batchMessage.textContent=text;};
      let finishHistory,changed=0,checked=0,unchanged=0,failed=0,failedPages=0;
      const reportProgress=number=>progress(`正在智能处理：第 ${number} / ${end} 页 · 已检查 ${checked} 个 · 已调整 ${changed} 个红框${unchanged+failed?` · ${unchanged+failed} 个未调整`:''}…`);
      rangeRunning=true;busy=true;batchLoading.hidden=false;app.regionResize?.reset();app.updateUnmergeBtn();
      try{
        finishHistory=app.sessionApi?.begin(`智能处理第 ${start} - ${end} 页红框`);
        if(!boundaries)app.setSpanBoundariesVisible(true);
        for(let number=start;number<=end&&valid();number++){
          reportProgress(number);await app.yieldPdfUi();
          try{
            app.pdfViewer.currentPageNumber=number;
            const layer=await app.smartMerge.ensurePageTextLayer(number,{preserveRendering:true});
            await app.pageTextLayerRefreshTasks?.get(number);if(!valid())return;
            if(!layer)throw new Error('页面文字层未就绪');
            await app.prepareImportedReplacementLayouts(number);app.applyImportedTexts(number,{deferBackground:true});
            await app.refreshImportedPageBackgrounds(number);if(!valid())return;
            const page=app.getPageDiv(number)||layer.closest('.page');app.overflowApi.scan(page);
            const ids=[...new Set([...page.querySelectorAll(selector)].filter(element=>element.dataset.textOverflow==='1'&&editable(element)).map(regionId))];
            for(const id of ids){
              if(!valid())return;
              // Earlier fits may already have resolved a neighboring red frame.
              const element=findRegion(id,editable);if(element?.dataset.textOverflow!=='1')continue;
              checked++;reportProgress(number);await app.yieldPdfUi();
              const result=await smartFitRegion(id,valid);
              if(result?.changed)changed++;else if(result?.unchanged)unchanged++;else failed++;
              reportProgress(number);await app.yieldPdfUi();
            }
          }catch(error){if(!valid())return;failedPages++;console.warn(`批量智能处理第 ${number} 页失败:`,error);}
        }
        if(valid())app.setStatus(`已智能处理第 ${start} - ${end} 页：检查 ${checked} 个红框，调整 ${changed} 个${unchanged?`，${unchanged} 个无需调整`:''}${failed?`，${failed} 个保留原样`:''}${failedPages?`，${failedPages} 页未能处理`:''}，可通过上一步撤销。`);
      }catch(error){if(valid())app.setStatus(error.message||'批量智能处理失败');}
      finally{
        if(doc===app.pdfDoc&&sequence===generation){
          app.pdfViewer.currentPageNumber=originPage;app.viewerContainer.scrollTop=scrollTop;app.viewerContainer.scrollLeft=scrollLeft;
          if(!boundaries)app.setSpanBoundariesVisible(false);
          finishHistory?.(changed>0);rangeRunning=false;busy=false;batchLoading.hidden=true;app.updateUnmergeBtn();
        }else finishHistory?.(false);
      }
    };
    app.byId('smartProcessBtn')?.addEventListener('click',()=>{
      const previewIdle=batchPreview.open&&!batchPreview.applying;
      if(!app.pdfDoc||((busy||batchPending)&&!previewIdle)||rangeRunning||rangeDialog.open||batchPreview.applying||dialog.open||app.sessionApi?.busy||!app.mergeApi.unmergeLocked||app.exportedPdf||app.jsonFileInput.dataset.importing)return;
      rangeDoc=app.pdfDoc;const total=rangeDoc.numPages;
      rangeStart.max=rangeEnd.max=String(total);rangeStart.value='1';rangeEnd.value=String(total);rangeError.textContent='';
      rangeDialog.classList.add('show');rangeDialog.showModal();rangeStart.focus();
    });
    rangeDialog.querySelector('form').addEventListener('submit',event=>{
      event.preventDefault();const total=app.pdfDoc?.numPages||0,start=Number(rangeStart.value),end=Number(rangeEnd.value);
      if(!/^\d+$/.test(rangeStart.value)||!/^\d+$/.test(rangeEnd.value)||start<1||end<start||end>total){rangeError.textContent=`请输入 1 - ${total} 之间的整数页码，起始页码不能大于结束页码。`;return;}
      if(app.pdfDoc!==rangeDoc){closeRange();return;}
      closeRange();void runSmartRange(start,end);
    });
    smartProcess.addEventListener('click',()=>{
      const request=contextTarget;
      hideMenu();
      void smartFitSelection(request);
    });
    menu.querySelector('[data-apply-group]').addEventListener('click',()=>void applyMatching(contextTarget,(contextTarget?.ids.length||0)>1));
    document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))hideMenu();},true);
    window.addEventListener('scroll',hideMenu,true);window.addEventListener('resize',hideMenu);
    new MutationObserver(()=>{if(!canEdit()){clearMarquee(true);hideMenu();}}).observe(app.viewerContainer,{attributes:true,attributeFilter:['class']});
    dialog.querySelector('[data-reset]').addEventListener('click', () => apply(true));
    dialog.querySelector('[data-cancel]').addEventListener('click', close);
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    document.addEventListener('click', event => {
      if(app.regionResize?.suppressClick){event.preventDefault();event.stopImmediatePropagation();return;}
      if(Date.now()<marqueeSuppressUntil&&app.viewerContainer.contains(event.target)){marqueeSuppressUntil=0;event.preventDefault();event.stopImmediatePropagation();return;}
      const element=locate(event);
      if(!element){
        if(canEdit()&&!app.mergeMode&&!app.unmergeMode&&!app.smartMerge.running&&!app.jsonFileInput.dataset.importing&&app.viewerDiv.contains(event.target)){
          select(null);
          if(!event.target.closest?.('a,button,input,textarea,select,[contenteditable]'))app.viewerContainer.focus({preventScroll:true});
        }
        return;
      }
      event.preventDefault();event.stopImmediatePropagation();
      select(element,{toggle:event.ctrlKey||event.metaKey});
    },true);
    document.addEventListener('dblclick',event=>{
      if(app.regionResize?.suppressClick){event.preventDefault();event.stopImmediatePropagation();return;}
      if(Date.now()<marqueeSuppressUntil&&app.viewerContainer.contains(event.target)){marqueeSuppressUntil=0;event.preventDefault();event.stopImmediatePropagation();return;}
      const element=locate(event);
      if(!element)return;
      event.preventDefault();event.stopImmediatePropagation();
      select(element);
      open(element).catch(err=>app.setStatus(`无法打开区域设置：${err.message}`));
    },true);
    const canNavigate=()=>canEdit()&&!!app.pdfDoc&&(!busy||app.regionResize?.keyboardPending)&&!dialog.open&&!app.mergeMode&&!app.unmergeMode&&!app.smartMerge.running&&!app.regionResize?.dragging&&!marquee?.active;
    const pageRegions=(page,redOnly=false)=>{
      app.boundaries?.refresh(page);decorateAll(page);
      const seen=new Set(),rects=new Map();
      return [...page.querySelectorAll(selector)].filter(element=>{
        if(!editable(element)||redOnly&&element.dataset.textOverflow!=='1')return false;
        const css=getComputedStyle(element),rect=element.getBoundingClientRect(),id=regionId(element);
        if(css.display==='none'||css.visibility==='hidden'||css.visibility==='collapse'||css.opacity==='0'||(rect.width<=0&&element.dataset.textOverflow!=='1')||rect.height<=0||seen.has(id))return false;
        seen.add(id);rects.set(element,rect);return true;
      }).map(element=>({element,rect:rects.get(element)}))
        .sort((a,b)=>a.rect.top-b.rect.top||a.rect.left-b.rect.left).map(item=>item.element);
    };
    const redBoundaryMessage=direction=>direction>0?'没有下一个红框。':'没有上一个红框。';
    const selectByKey=async ({direction,redOnly,boundaryFrom})=>{
      const doc=app.pdfDoc,epoch=navigationEpoch,fromId=selectedId;
      const valid=()=>doc===app.pdfDoc&&epoch===navigationEpoch&&fromId===selectedId&&canNavigate();
      await app.regionResize?.whenKeyboardSettled?.();
      if(!valid())return false;
      const currentPage=Math.max(1,Math.min(doc.numPages,app.pdfViewer.currentPageNumber||1));
      const firstDocumentRed=redOnly&&direction===0;
      const start=firstDocumentRed?1:direction&&fromId?Number(/^p(\d+)-/.exec(fromId)?.[1])||currentPage:currentPage;
      const step=direction||1;
      let fullyScanned=true;
      for(let number=start;number>=1&&number<=doc.numPages;number+=step){
        if(firstDocumentRed){
          // Search PDF layout models in page order. Do not render every page
          // of a large document just to discover that it has no red regions.
          if(number===1||number%8===0){app.setStatus(`正在查找整份文档的第一个红框：${number} / ${doc.numPages} 页…`);await app.yieldPdfUi();}
          if(!valid())return false;
          try{await app.prepareImportedReplacementLayouts(number);}catch(error){
            if(!valid())return false;
            throw new Error(`第 ${number} 页红框检查失败：${error.message}`);
          }
          if(!valid())return false;
          const incomplete=layout=>!!layout&&(layout.incomplete??!!(layout.truncated||layout.clipped));
          const layouts=await app.getPlainReplacementLayouts(number);
          if(!valid())return false;
          const candidate=[...layouts.values()].some(incomplete)
            ||app.mergeRecords.some(record=>record.pageNum===number&&incomplete(record.replacementFixed))
            ||app.pdfViewer.getPageView(number-1)?.div?.querySelector('[data-text-overflow="1"]');
          if(!candidate)continue;
          app.pdfViewer.scrollPageIntoView({pageNumber:number});
        }
        const layer=await app.smartMerge.ensurePageTextLayer(number,{preserveRendering:true});
        if(!valid())return false;
        let page=app.pdfViewer.getPageView(number-1)?.div;
        // 跨页只等待该页现有的替换预览，避免在临时隐藏的文字层中漏过红框。
        if(page?.hasAttribute('data-pdf-preview-pending')){
          await app.refreshImportedPageBackgrounds(number);
          if(!valid())return false;
          page=app.pdfViewer.getPageView(number-1)?.div;
        }
        if(redOnly&&(!layer||!page)){
          if(firstDocumentRed)throw new Error(`第 ${number} 页尚未完成渲染，未跳过该页的红框。`);
          fullyScanned=false;
          if(number===start)return true;
          continue;
        }
        if(page){
          if(redOnly)app.overflowApi.scan(page);
          const regions=pageRegions(page,redOnly),found=direction&&number===start&&fromId?regions.findIndex(element=>regionId(element)===fromId):-1;
          const index=direction===0?0:(found>=0?found:direction>0?-1:regions.length)+direction;
          if(redOnly&&direction!==0&&number===start&&(found<0||regions[found].dataset.textOverflow!=='1'))return true;
          let next=regions[index];
          if(redOnly){
            for(let i=index;i>=0&&i<regions.length;i+=step){
              next=regions[i].dataset.textOverflow==='1'?regions[i]:undefined;
              if(next)break;
            }
          }
          if(next){if(firstDocumentRed&&selectedIds.size>1)select(null);select(next);next.scrollIntoView({block:'center',inline:'nearest',behavior:'auto'});if(firstDocumentRed)app.setStatus(`已定位第 ${number} 页的第一个红框。`);return true;}
        }
        if(direction===0&&!firstDocumentRed)break;
      }
      if(redOnly&&direction===0){app.setStatus('整份文档没有红框。');return true;}
      if(redOnly)return fullyScanned&&boundaryFrom===fromId?{boundary:direction,fromId}:true;
      app.setStatus(direction===0?'当前页没有可选中的文字框。':fromId?(direction>0?'已选中最后一个框。':'已选中第一个框。'):'没有可选中的文字框。');
      return true;
    };
    const navigate=async()=>{
      if(navigating)return;
      navigating=true;
      const epoch=navigationEpoch;
      try{
        while(epoch===navigationEpoch&&navigationQueue.length&&canNavigate()){
          const result=await selectByKey(navigationQueue.shift());
          if(!result){if(epoch===navigationEpoch)navigationQueue.length=0;break;}
          if(result.boundary&&epoch===navigationEpoch&&!navigationQueue.length&&canNavigate()&&selectedId===result.fromId)
            app.setStatus(redBoundaryMessage(result.boundary));
        }
      }catch(error){if(epoch===navigationEpoch){navigationQueue.length=0;app.setStatus(`无法切换文字框：${error.message}`);}}
      finally{
        navigating=false;
        if(epoch===navigationEpoch)navigationQueue.length=0;
        if(navigationQueue.length&&canNavigate())void navigate();
      }
    };
    document.addEventListener('keydown',event=>{
      if(batchPreview.open)return;
      if(marquee?.active){
        if(event.key==='Escape'){clearMarquee();select(null);marqueeSuppressUntil=Date.now()+300;}
        event.preventDefault();event.stopImmediatePropagation();return;
      }
      if(batchPending){event.preventDefault();event.stopImmediatePropagation();return;}
      if(!menu.hidden&&event.key==='Escape'){hideMenu();event.preventDefault();event.stopImmediatePropagation();return;}
      if(!menu.hidden&&/^Arrow/.test(event.key)){event.preventDefault();event.stopImmediatePropagation();return;}
      if(!menu.hidden&&event.key==='Tab')hideMenu();
      if(event.key==='Escape'){
        clearMarquee();navigationEpoch++;navigationQueue.length=0;
        select(null);app.regionResize?.reset();
        return;
      }
      const within=event.target===app.viewerContainer||app.viewerDiv.contains(event.target);
      const firstRed=event.shiftKey&&event.key===' ';
      if((!within&&!firstRed)||!canNavigate()||event.ctrlKey||event.metaKey||event.altKey||event.isComposing||event.target.closest?.('input,textarea,select,button,a,[contenteditable]:not([contenteditable="false"]),dialog'))return;
      const redOnly=firstRed||!event.shiftKey&&(event.key==='['||event.key===']');
      if(redOnly&&!firstRed&&(!selectedId||findRegion(selectedId,editable)?.dataset.textOverflow!=='1'))return;
      if(redOnly||event.key===' '||event.key==='Tab'){
        event.preventDefault();event.stopImmediatePropagation();
        const status=app.statusEl?.textContent;
        if(status===redBoundaryMessage(-1)||status===redBoundaryMessage(1))app.setStatus('');
        // 长按仅保留一个同方向的重复请求，手动逐次按键仍逐次切换。
        const direction=event.key===' '?0:event.shiftKey||event.key==='['?-1:1;
        if(event.repeat&&(firstRed&&navigating||navigationQueue.some(request=>request.direction===direction&&request.redOnly===redOnly)))return;
        navigationQueue.push({direction,redOnly,
          boundaryFrom:redOnly&&!event.repeat?selectedId:null});void navigate();return;
      }
      if(event.key!=='Enter')return;
      const element=event.target.closest?.(selector);
      if(!element||!editable(element))return;
      event.preventDefault();event.stopImmediatePropagation();
      select(element);open(element).catch(err=>app.setStatus(`无法打开区域设置：${err.message}`));
    },true);
    return Object.freeze({ get canEdit(){return canEdit();}, select, get selectedIds(){return [...selectedIds];}, get selected(){return selectedId?findRegion(selectedId,editable):null;}, has, pages, measure, layout, set, resolve, resolveSelection, moveGroup, transformMany, geometrySnapshot, restoreGeometry, restoreGeometries, whenGeometrySettled, suspend:()=>{batchPreview.cancel();clearMarquee();hideMenu();navigationEpoch++;navigationQueue.length=0;if(!busy){generation++;close();}}, snapshot:()=>({overrides:[...overrides],edited:[...edited]}), restore:saved=>{overrides.clear();edited.clear();for(const [id,value] of saved.overrides)set(id,value);for(const id of saved.edited)edited.add(id);decorateAll();}, resize:(current,frame)=>transform(current,frame), move:(current,frame)=>transform(current,frame,true), find:locate, get rangeRunning(){return rangeRunning;}, get editing(){return busy||batchPending||dialog.open||rangeDialog.open||!!marquee?.active;}, remove:id=>{edited.delete(id);const removed=overrides.delete(id);decorateAll();return removed;}, refresh:decorateAll, get:id=>overrides.get(id), get size(){return overrides.size;},
      reset() { closeRange();rangeRunning=false; batchPreview.cancel();clearMarquee();hideMenu();batchPending=false;batchLoading.hidden=true;navigationEpoch++;navigationQueue.length=0;dirtyPages.clear();resetGeometryPaint();decorateWholeDocument=false;generation++;selectedId=null;selectedIds.clear();overrides.clear();edited.clear();if(timer!==null){clearTimeout(timer);timer=null;}decorateAll();busy=false;target=null;opener=null;error.textContent='';form.querySelectorAll('button,input').forEach(element=>element.disabled=false);if(dialog.open)dialog.close(); }
    });
  }});
