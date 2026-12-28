import {pdfjsLib} from '@/services/pdf-runtime.js'
import {PDFRegionPreview} from './pdf-region-preview.js'
/** 同页多选整体平移：共同约束位移，不缩放各成员，也不改变文字排版。 */
export const PDFRegionGroupMove=Object.freeze({
  clamp(entries,dx,dy,page){
    const range=(start,end)=>[Math.max(...entries.map(({g})=>page[start]+.5-g.rect[start])),Math.min(...entries.map(({g})=>page[end]-.5-g.rect[end]))];
    const [left,right]=range('left','right'),[top,bottom]=range('top','bottom');
    return {x:left<=right?Math.max(left,Math.min(right,dx)):0,y:top<=bottom?Math.max(top,Math.min(bottom,dy)):0};
  },
  create:(app,{geometry,shiftFrame})=>{
    const {document,window}=app.scope||{document:globalThis.document,window:globalThis.window};
    let state=null,suppressUntil=0;
    const active=own=>state===own&&own.phase==='drag'&&own.doc===app.pdfDoc&&app.regionEditor.canEdit;
    const release=own=>{
      if(own.disposed)return;own.disposed=true;own.resolveEntries?.();
      if(own.handle.hasPointerCapture?.(own.pointer))own.handle.releasePointerCapture(own.pointer);
      if(own.paint!=null)window.cancelAnimationFrame(own.paint);
      for(const renderer of own.renderers)renderer.destroy();own.renderers.clear();
      own.cancelPaper?.();own.root.remove();
      for(const entry of own.entries)entry.info.element.removeAttribute('data-region-group-active');
    };
    const reset=()=>{const own=state;state=null;if(own){if(own.phase==='drag'&&own.moved)suppressUntil=Date.now()+300;release(own);}};
    const draw=own=>{
      if(!active(own)||!own.entries.length||!own.moved)return;
      own.delta=PDFRegionGroupMove.clamp(own.entries,own.x-own.startX,own.y-own.startY,own.page.getBoundingClientRect());
      for(const {info,g,ghost}of own.entries){
        Object.assign(ghost.style,{left:g.origin.x+own.delta.x-g.m[2]*2+'px',top:g.origin.y+own.delta.y-g.m[3]*2+'px'});
        ghost.hidden=false;info.element.dataset.regionGroupActive='1';
      }
      own.root.dataset.ready=own.ready?'1':'0';
    };
    const schedule=own=>{
      if(own.paint!=null)return;
      own.paint=window.requestAnimationFrame(()=>{own.paint=null;draw(own);});
    };
    const preparePaper=async own=>{
      let task=null;
      try{
        const result=await app.generateEditedPdf({pageNum:own.pageNum,preview:true,omitRegionIds:own.ids});
        if(!result||!active(own))return false;
        task=pdfjsLib.getDocument({data:result.bytes,cMapUrl:`${app.pdfResourceBase}cmaps/`,cMapPacked:true,standardFontDataUrl:`${app.pdfResourceBase}standard_fonts/`});
        const pdf=await task.promise,page=await pdf.getPage(1);
        if(!active(own))return false;
        const view=app.pdfViewer.getPageView(own.pageNum-1),ratio=Math.max(1,window.devicePixelRatio||1),viewport=view.viewport.clone({scale:view.viewport.scale*ratio});
        const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        const render=page.render({canvasContext:canvas.getContext('2d'),viewport});own.cancelPaper=()=>render.cancel();
        const restore=app.smartMerge.enableMergeFrameScheduler();try{await render.promise;}finally{restore();own.cancelPaper=null;}
        if(!active(own))return false;
        const rect=(view.canvas||own.page.querySelector('canvas')).getBoundingClientRect(),sx=canvas.width/rect.width,sy=canvas.height/rect.height;
        for(const entry of own.entries){
          const old=entry.g.rect,erase=entry.erase;erase.width=Math.max(1,Math.ceil(old.width*sx));erase.height=Math.max(1,Math.ceil(old.height*sy));
          erase.getContext('2d').drawImage(canvas,(old.left-rect.left)*sx,(old.top-rect.top)*sy,old.width*sx,old.height*sy,0,0,erase.width,erase.height);
          Object.assign(erase.style,{left:old.left+'px',top:old.top+'px',width:old.width+'px',height:old.height+'px'});
        }
        return true;
      }finally{if(task)await task.destroy().catch(()=>{});}
    };
    const prepareText=async own=>{
      // 限制并发，避免一次框选大量文字时为每个区域同时创建 Worker。
      for(let start=0;start<own.entries.length;start+=4){
        if(!active(own))return false;
        await Promise.all(own.entries.slice(start,start+4).map(async entry=>{
          const renderer=await PDFRegionPreview.create(app,entry.info);own.renderers.add(renderer);
          try{
            if(!active(own))return;
            const {info}=entry,layout={...app.layoutFixedPdfText(info.text,app.regionEditor.measure(renderer.font,info.style),info.style.fontSize,info.style.lineHeight,info.frame.width,info.frame.height,{singleLine:!!info.frame.singleLine,baselineOffset:info.style.positionBaseline??info.base.baselineOffset}),alignment:info.frame.alignment||'left',letterSpacing:info.style.letterSpacing||0,wordSpacing:info.style.wordSpacing||0};
            const canvas=await renderer.render(layout,info.scale);if(canvas&&active(own))entry.clip.replaceChildren(canvas);
          }finally{renderer.destroy();own.renderers.delete(renderer);}
        }));
      }
      return active(own);
    };
    const prepare=async own=>{
      try{
        await app.regionResize?.whenKeyboardSettled?.();
        await app.regionEditor.whenGeometrySettled(true);
        if(!active(own))return;
        const members=new Map([...own.page.querySelectorAll('[data-region-selected="1"][data-id]')].map(element=>[element.dataset.id.replace(/-replacement$/,''),element]));
        for(const id of own.ids){
          const element=members.get(id);if(!element)throw new Error('选中区域已变化，请重新框选。');
          const info=await app.regionEditor.resolve(element);
          if(!active(own))return;
          if(!info||info.pageNum!==own.pageNum||info.doc!==own.doc)throw new Error('只能整体移动同一页的区域。');
          const g=geometry(info),ghost=document.createElement('div'),clip=document.createElement('div'),erase=document.createElement('canvas');
          ghost.className='region-group-move-ghost';clip.className='region-group-move-text';erase.className='region-group-move-erase';ghost.hidden=true;
          Object.assign(ghost.style,{width:info.frame.width*info.scale+'px',height:info.frame.height*info.scale+2+(element.dataset.regionLines!=='1'&&element.dataset.textOverflow!=='1'?2:0)+'px',transform:`matrix(${g.m.slice(0,4).join(',')},0,0)`,outlineColor:element.dataset.textOverflow==='1'?'#ef4444':element.dataset.regionLines==='1'?'#2563eb':'#059669'});
          ghost.append(clip);own.root.append(erase,ghost);own.entries.push({info,g,ghost,clip,erase});
        }
        own.resolveEntries();schedule(own);
        const [paper,text]=await Promise.all([preparePaper(own),prepareText(own)]);
        if(active(own)){own.ready=paper&&text;schedule(own);}
      }catch(error){own.resolveEntries?.();if(active(own)){console.warn('整组移动预览未准备完成，松开后更新准确排版。',error);own.ready=false;own.root.dataset.ready='0';}}
    };
    const finish=async(event,cancel=false)=>{
      const own=state;if(!own||own.phase!=='drag'||event.pointerId!==undefined&&event.pointerId!==own.pointer)return;
      event.preventDefault?.();event.stopImmediatePropagation?.();suppressUntil=Date.now()+300;
      if(cancel||!own.moved){state=null;release(own);return;}
      own.releasing=true;if(own.entries.length!==own.ids.length)await own.entriesReady;
      if(state!==own||own.doc!==app.pdfDoc||!app.regionEditor.canEdit)return;
      if(own.entries.length!==own.ids.length){state=null;release(own);app.setStatus('区域已变化，请重新框选。');return;}
      own.x=Number.isFinite(event.clientX)?event.clientX:own.x;own.y=Number.isFinite(event.clientY)?event.clientY:own.y;draw(own);own.phase='commit';
      for(const renderer of own.renderers)renderer.destroy();own.renderers.clear();own.cancelPaper?.();
      try{
        await app.regionEditor.moveGroup(own.entries.map(({info})=>({current:info,frame:shiftFrame(info,own.delta.x,own.delta.y)})));
      }catch(error){if(own.doc===app.pdfDoc)app.setStatus('整体移动失败：'+error.message);}
      finally{if(state===own)state=null;release(own);}
    };
    document.addEventListener('pointermove',event=>{
      const own=state;if(!own||own.phase!=='drag'||own.releasing||event.pointerId!==own.pointer)return;
      event.preventDefault();event.stopImmediatePropagation();own.x=event.clientX;own.y=event.clientY;own.moved ||= Math.hypot(own.x-own.startX,own.y-own.startY)>2;schedule(own);
    },true);
    document.addEventListener('pointerup',event=>void finish(event),true);
    document.addEventListener('pointercancel',event=>void finish(event,true),true);
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&state?.phase==='drag')void finish(event,true);},true);
    window.addEventListener('blur',()=>void finish({},true));window.addEventListener('scroll',()=>{if(state?.phase==='drag')void finish({},true);},true);
    return Object.freeze({get dragging(){return state?.phase==='drag';},get suppressClick(){return state?.phase==='drag'||Date.now()<suppressUntil;},reset,
      start(event,info){
        const ids=app.regionEditor.selectedIds;if(ids.length<2||!ids.includes(info.id))return false;
        event.preventDefault();event.stopImmediatePropagation();reset();
        const root=document.createElement('div');root.className='region-group-move-layer';root.dataset.ready='0';document.body.append(root);
        state={root,ids,handle:event.target,doc:app.pdfDoc,pageNum:info.pageNum,page:info.element.closest('.page'),pointer:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,phase:'drag',entries:[],renderers:new Set(),moved:false,ready:false,delta:{x:0,y:0}};
        state.entriesReady=new Promise(resolve=>state.resolveEntries=resolve);
        event.target.setPointerCapture?.(event.pointerId);void prepare(state);return true;
      }});
  }
});
