import { PDFRegionHit } from './pdf-region-hit.js'
import { PDFRegionGroupMove } from './pdf-region-group-move.js'
import { PDFRegionPreview } from './pdf-region-preview.js'
import * as PDFLib from 'pdf-lib'
import { pdfjsLib } from '@/services/pdf-runtime.js'
/** 区域拖拽改宽高，页面操作统一以 CSS px 计算，保存时换算 PDF 坐标；不缩放字形或字号。 */

  export const PDFRegionResize =Object.freeze({create:app=>{
const scope = app.scope;
const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
    // 与实线边框相同的顶部外扩量；文本预览在 clip 内抵消此偏移。
    const frameTopGap=2;
    // 绿色多行框只外扩装饰下沿，排版高度和 PDF 保存尺寸保持原值。
    const frameBottomGap=info=>info.element.dataset.regionLines!=='1'&&info.element.dataset.textOverflow!=='1'?2:0;
    const overlay=document.createElement('div'),preview=document.createElement('div'),clip=document.createElement('div'),erase=document.createElement('canvas');
    overlay.className='region-resize-overlay';clip.className='region-resize-clip';preview.className='region-resize-preview';erase.className='region-resize-erase';
    overlay.hidden=erase.hidden=true;preview.hidden=true;clip.append(preview);overlay.append(clip);
    for(const [axis,name]of [['move','拖动移动区域'],['x','拖动调整宽度'],['y','拖动调整高度']]){
      const button=document.createElement('button');button.type='button';button.className='region-resize-handle';button.dataset.axis=axis;button.hidden=true;button.title=axis==='move'?'拖动移动区域（多选时整体移动）；方向键微调（多选时整体移动），Shift 加速':name;if(axis==='move')button.textContent='✥';button.setAttribute('aria-label',button.title);overlay.append(button);
    }
    const visibleOutline=document.createElement('div');visibleOutline.className='region-resize-visible-frame';visibleOutline.hidden=true;
    Object.assign(visibleOutline.style,{position:'absolute',pointerEvents:'none',boxSizing:'border-box',borderStyle:'dashed'});overlay.insertBefore(visibleOutline,overlay.querySelector('.region-resize-handle'));
    document.body.append(erase,overlay);
    let current=null,drag=null,sequence=0,suppressedUntil=0,pointerTarget=null;
    // 链接注释层可能盖住文字；实际命中框时也同步最上层元素的光标。
    const setRegionPointer=target=>{
      if(target===pointerTarget)return;
      pointerTarget?.removeAttribute('data-region-pointer');
      pointerTarget=target?.setAttribute?target:null;
      pointerTarget?.setAttribute('data-region-pointer','1');
    };
    const boundaryObserver=new MutationObserver(()=>{if(current&&!drag)position(current);});
    const matrix=element=>{
      const match=/^matrix\(([^)]+)\)$/.exec(getComputedStyle(element).transform||'');
      const values=match?match[1].split(',').map(Number):[1,0,0,1,0,0];
      return values.every(Number.isFinite)&&Math.abs(values[0]*values[3]-values[1]*values[2])>.00001?values:[1,0,0,1,0,0];
    };
    const geometry=info=>{
      if(info.liveGeometry)return info.liveGeometry;
      const sourceRect=info.element.getBoundingClientRect(),m=info.boundaryMatrix||matrix(info.element),source=info.boundarySourceFrame||info.frame,w=source.width*info.scale,h=source.height*info.scale;
      const xs=[0,m[0]*w,m[2]*h,m[0]*w+m[2]*h],ys=[0,m[1]*w,m[3]*h,m[1]*w+m[3]*h];
      const origin={x:sourceRect.left-Math.min(...xs)+(info.boundaryShift?.x||0),y:sourceRect.top-Math.min(...ys)+(info.boundaryShift?.y||0)};
      if(!info.boundarySourceFrame)return {m,origin,rect:sourceRect};
      const width=info.frame.width*info.scale,height=info.frame.height*info.scale;
      const vx=[0,m[0]*width,m[2]*height,m[0]*width+m[2]*height],vy=[0,m[1]*width,m[3]*height,m[1]*width+m[3]*height];
      const left=origin.x+Math.min(...vx),top=origin.y+Math.min(...vy),right=origin.x+Math.max(...vx),bottom=origin.y+Math.max(...vy);
      return {m,origin,rect:{left,top,right,bottom,width:right-left,height:bottom-top}};
    };
    const visibleRect=info=>app.boundaryFrames?.rect(info.element)||PDFRegionHit.rect(info.element,getComputedStyle(info.element),true);
    const capturePresentation=(info,g)=>({rect:visibleRect(info),origin:{...g.origin},width:info.frame.width,height:info.frame.height});
    const presentationRect=(info,frame,g)=>{
      const base=info.presentation;
      if(!base)return visibleRect(info);
      const dx=g.origin.x-base.origin.x,dy=g.origin.y-base.origin.y;
      const left=base.rect.left+dx,top=base.rect.top+dy;
      const width=Math.max(1,base.rect.width+(frame.width-base.width)*info.scale*g.m[0]);
      const height=Math.max(1,base.rect.height+(frame.height-base.height)*info.scale*g.m[3]);
      return {left,top,right:left+width,bottom:top+height,width,height};
    };
    const upright=g=>g.m[0]>0&&g.m[3]>0&&Math.abs(g.m[1])+Math.abs(g.m[2])<.0001;
    const showEdge=axis=>{
      for(const button of overlay.querySelectorAll('.region-resize-handle'))button.hidden=button.dataset.axis!==axis;
    };
    const edgeAt=(info,event)=>{
      if(!Number.isFinite(event?.clientX)||!Number.isFinite(event?.clientY))return null;
      const {m,origin}=geometry(info),w=info.frame.width*info.scale,h=info.frame.height*info.scale;
      const point=(x,y)=>({x:origin.x+m[0]*x+m[2]*y,y:origin.y+m[1]*x+m[3]*y});
      const distance=(a,b)=>{
        const x=b.x-a.x,y=b.y-a.y,length=x*x+y*y;
        if(length<.00001)return Infinity;
        const t=Math.max(0,Math.min(1,((event.clientX-a.x)*x+(event.clientY-a.y)*y)/length));
        return Math.hypot(event.clientX-a.x-t*x,event.clientY-a.y-t*y);
      };
      const g=geometry(info);
      if(upright(g)){
        const r=presentationRect(info,info.frame,g),right=distance({x:r.right,y:r.top},{x:r.right,y:r.bottom}),bottom=distance({x:r.left,y:r.bottom},{x:r.right,y:r.bottom});
        return Math.min(right,bottom)<=7?(right<=bottom?'x':'y'):null;
      }
      const bottom=h+frameBottomGap(info);
      const edges=[['x',point(w,-frameTopGap),point(w,bottom)],['y',point(0,bottom),point(w,bottom)]];
      const nearest=edges.map(([axis,a,b])=>({axis,distance:distance(a,b)})).sort((a,b)=>a.distance-b.distance)[0];
      return nearest.distance<=7?nearest.axis:null;
    };
    const actionAt=(info,event)=>{
      if(!Number.isFinite(event?.clientX)||!Number.isFinite(event?.clientY))return null;
      const g=geometry(info),{origin,m}=g;
      if(upright(g)){const r=presentationRect(info,info.frame,g);return Math.hypot(event.clientX-r.left,event.clientY-r.top)<=20?'move':edgeAt(info,event);}
      return Math.hypot(event.clientX-origin.x+m[2]*frameTopGap,event.clientY-origin.y+m[3]*frameTopGap)<=20?'move':edgeAt(info,event);
    };
    const position=(info,frame=info.frame,g=geometry(info))=>{
      Object.assign(overlay.style,{left:`${g.origin.x-g.m[2]*frameTopGap}px`,top:`${g.origin.y-g.m[3]*frameTopGap}px`,width:`${frame.width*info.scale}px`,height:`${frame.height*info.scale+frameTopGap+frameBottomGap(info)}px`,transform:`matrix(${g.m.slice(0,4).join(',')},0,0)`});
      overlay.dataset.selected=info.element.dataset.regionSelected==='1'?'1':'0';
      overlay.dataset.incomplete=info.element.dataset.textOverflow==='1'?'1':'0';
      overlay.dataset.multiline=info.element.dataset.regionLines==='1'?'0':'1';
      const drawing=drag?.moved||!!info.liveGeometry;
      overlay.dataset.dragging=drawing?'1':'0';
      if(info.element.dataset.regionOverlayActive!=='1')info.element.dataset.regionOverlayActive='1';
      if(drawing){if(info.element.dataset.regionOverlayDragging!=='1')info.element.dataset.regionOverlayDragging='1';}else if(info.element.dataset.regionOverlayDragging)delete info.element.dataset.regionOverlayDragging;
      if(upright(g)){
        const r=presentationRect(info,frame,g),border=info.element.dataset.regionSelected==='1'?2:1;
        const originX=g.origin.x-g.m[2]*frameTopGap,originY=g.origin.y-g.m[3]*frameTopGap;
        const left=(r.left-originX)/g.m[0]-border,top=(r.top-originY)/g.m[3]-border,width=r.width/g.m[0],height=r.height/g.m[3];
        overlay.style.borderColor='transparent';
        Object.assign(visibleOutline.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px',borderWidth:border+'px',borderStyle:border===2?'solid':'dashed',borderColor:info.element.dataset.textOverflow==='1'?'#ef4444':info.element.dataset.regionLines==='1'?'#2563eb':'#059669'});
        visibleOutline.hidden=!drawing;
        for(const button of overlay.querySelectorAll('.region-resize-handle')){
          const axis=button.dataset.axis;
          if(axis==='x')Object.assign(button.style,{right:'auto',bottom:'auto',left:(left+width-7)+'px',top:top+'px',width:'14px',height:height+'px'});
          if(axis==='y')Object.assign(button.style,{right:'auto',bottom:'auto',left:left+'px',top:(top+height-7)+'px',width:width+'px',height:'14px'});
          if(axis==='move')Object.assign(button.style,{left:(left-10)+'px',top:(top-10)+'px'});
        }
      }else{overlay.style.removeProperty('border-color');visibleOutline.hidden=true;for(const button of overlay.querySelectorAll('.region-resize-handle'))button.removeAttribute('style');}

      overlay.hidden=false;
    };
    const clearActive=()=>{visibleOutline.hidden=true;boundaryObserver.disconnect();current?.element.removeAttribute('data-region-overlay-active');current?.element.removeAttribute('data-region-overlay-dragging');};
    const hide=()=>{if(drag)return;setRegionPointer(null);showEdge(null);clearActive();current=null;sequence++;preview.hidden=erase.hidden=overlay.hidden=true;};
    const show=async (element,event)=>{
      if(!app.regionEditor.canEdit||app.mergeMode||app.unmergeMode){hide();return;}
      if(groupMove.dragging||drag||app.regionEditor.editing||!app.pdfDoc||!keyboardOutline.hidden)return;
      if(current?.element===element&&element.isConnected&&Math.abs(current.scale-app.getPageScale(current.pageNum))<.0001){sequence++;position(current);showEdge(actionAt(current,event));return;}
      const own=++sequence,info=await app.regionEditor.resolve(element);
      if(!info||own!==sequence||drag||app.regionEditor.editing||!app.regionEditor.canEdit)return;
      clearActive();preview.hidden=erase.hidden=true;current=info;boundaryObserver.observe(element,{attributes:true,attributeFilter:['data-text-overflow','data-region-lines','data-region-selected','data-content-frame']});position(info);showEdge(actionAt(info,event));
    };
    const shiftFrame=(info,dx,dy)=>{
      const t=app.pdfViewer.getPageView(info.pageNum-1).viewport.transform||[info.scale,0,0,-info.scale,0,0];
      const [a,b,c,d]=t,det=a*d-b*c;
      const x=(d*dx-c*dy)/det,y=-(-b*dx+a*dy)/det;
      return {...info.frame,x:info.frame.x+x,top:info.frame.top+y,offsetX:(info.frame.offsetX||0)+x,offsetY:(info.frame.offsetY||0)+y};
    };
    const resizedFrame=(info,g,axis,dx,dy)=>{
      if(axis!=='x'&&axis!=='y')return {frame:{...info.frame},geometry:g};
      const [a,b,c,d]=g.m,det=a*d-b*c,scale=info.scale;
      const localX=(d*dx-c*dy)/det/scale,localY=(-b*dx+a*dy)/det/scale;
      const page=info.element.closest('.page').getBoundingClientRect(),minimum=4/scale;
      const isX=axis==='x',length=isX?info.frame.width:info.frame.height;
      let lo=minimum-length,hi=Infinity;
      // 只移动被拖动的边，对边固定；在屏幕坐标中约束边的两个端点，兼容旋转。
      for(const end of [0,isX?info.frame.height:info.frame.width]){
        const x=isX?info.frame.width:end,y=isX?end:info.frame.height;
        const px=g.origin.x+(a*x+c*y)*scale,py=g.origin.y+(b*x+d*y)*scale;
        for(const [velocity,base,min,max]of [[(isX?a:c)*scale,px,page.left+.5,page.right-10],[(isX?b:d)*scale,py,page.top+.5,page.bottom-.5]]){
          if(Math.abs(velocity)<.00001)continue;
          const first=(min-base)/velocity,last=(max-base)/velocity;
          lo=Math.max(lo,Math.min(first,last));hi=Math.min(hi,Math.max(first,last));
        }
      }
      const delta=lo<=hi?Math.max(lo,Math.min(hi,isX?localX:localY)):0;
      const frame={...info.frame,[isX?'width':'height']:length+delta,singleLine:isX?info.frame.singleLine:false,alignment:'left'};
      return {frame,geometry:g};
    };
    const clampedFrame=(info,g,axis,dx,dy)=>resizedFrame(info,g,axis,dx,dy).frame;
    const movedFrame=(info,g,dx,dy)=>{
      const page=info.element.closest('.page').getBoundingClientRect(),rect=g.rect;
      const clamp=(value,lo,hi)=>lo<=hi?Math.max(lo,Math.min(hi,value)):0;
      dx=clamp(dx,page.left+.5-rect.left,page.right-.5-rect.right);
      dy=clamp(dy,page.top+.5-rect.top,page.bottom-.5-rect.bottom);
      return {frame:shiftFrame(info,dx,dy),geometry:{...g,origin:{x:g.origin.x+dx,y:g.origin.y+dy}}};
    };
    // Paint only a temporary paper/background patch. Original rules and shading
    // stay visible while old letters are erased during the live text preview.
    const isActiveDrag=state=>drag===state&&state.phase==='drag'&&!state.suppressPreview&&state.info.doc===app.pdfDoc;
    const preparePaper=async state=>{
      let task=null;
      try{
        const doc=await app.loadEditablePdf();
        if(!isActiveDrag(state))return false;
        const one=await PDFLib.PDFDocument.create(),[page]=await one.copyPages(doc,[state.info.pageNum-1]);one.addPage(page);
        const match=/^p\d+-(\d+)$/.exec(state.info.id);
        let indices=state.info.record?app.getMergeSourceIndices(state.info.record):match?[+match[1]]:[];
        if(!indices.length){const row=(await app.getPageAnnotationTexts(state.info.pageNum)).find(row=>row.id===state.info.id);indices=row?.sourceItems.map(source=>source.index)||[];}
        if(!isActiveDrag(state))return false;
        const boxes=app.getOriginalSourceBoxes(state.info.pageNum,indices);
        if(!boxes.length||!app.removeUnderlyingPdfText(one,page,boxes,new Map()))return false;
        const data=await one.save();
        if(!isActiveDrag(state))return false;
        task=pdfjsLib.getDocument({data,cMapUrl:`${app.pdfResourceBase}cmaps/`,cMapPacked:true,standardFontDataUrl:`${app.pdfResourceBase}standard_fonts/`});
        const pdf=await task.promise,source=await pdf.getPage(1);
        if(!isActiveDrag(state))return false;
        const view=app.pdfViewer.getPageView(state.info.pageNum-1),viewport=view.viewport.clone();
        const canvas=view.canvas||state.info.element.closest('.page').querySelector('.canvasWrapper canvas');
        const rect=canvas?.getBoundingClientRect(),old=state.g.rect;
        if(!rect?.width||!rect.height||!old.width||!old.height)return false;
        // 直接绘制文字区域背后的表格线和底色，避免整页位图和二次裁剪。
        erase.width=Math.max(1,Math.ceil(old.width*canvas.width/rect.width));
        erase.height=Math.max(1,Math.ceil(old.height*canvas.height/rect.height));
        const x=erase.width/old.width,y=erase.height/old.height;
        const transform=[x*rect.width/viewport.width,0,0,y*rect.height/viewport.height,
          (rect.left-old.left)*x,(rect.top-old.top)*y];
        Object.assign(erase.style,{left:`${old.left}px`,top:`${old.top}px`,width:`${old.width}px`,height:`${old.height}px`});
        const release=app.smartMerge.enableMergeFrameScheduler();
        try{
          const render=source.render({canvasContext:erase.getContext('2d'),viewport,transform});
          state.cancelPaper=()=>render.cancel();
          await render.promise;
        }finally{state.cancelPaper=null;release();}
        return isActiveDrag(state);
      }catch(error){if(isActiveDrag(state))console.warn('拖动文字预览未准备完成，松开后仍会更新准确排版。',error);return false;}
      finally{if(task)await task.destroy().catch(()=>{});}
    };
    const renderPreview=async state=>{
      if(state.rendering||state.previewFailed||!state.renderer||!state.paper)return;
      state.rendering=true;
      try{
        while(drag===state&&state.phase==='drag'&&!state.suppressPreview&&state.renderedKey!==state.layoutKey){
          const key=state.layoutKey,layout=state.layout;
          const canvas=await state.renderer.render(layout,state.info.scale);
          if(!canvas||drag!==state||state.phase!=='drag'||state.suppressPreview)return;
          // 拖动持续产生新尺寸时也显示已完成的一帧，下一帧直接追上最新尺寸。
          const border=state.info.element.dataset.regionSelected==='1'?2:1;
          Object.assign(clip.style,{inset:`${frameTopGap-border}px ${-border}px ${frameBottomGap(state.info)-border}px`});
          Object.assign(preview.style,{top:'0',height:`${layout.height*state.info.scale}px`});
          preview.replaceChildren(canvas);
          state.renderedKey=key;
          preview.hidden=false;erase.hidden=false;
        }
      }catch(error){
        if(drag===state&&state.phase==='drag'){
          state.previewFailed=true;preview.hidden=erase.hidden=true;
          console.warn('准确字形预览暂不可用，保留原字形，松开后更新排版。',error);
        }
      }finally{state.rendering=false;}
    };
    const draw=state=>{
      if(state.suppressPreview){clearActive();preview.hidden=erase.hidden=overlay.hidden=true;return;}
      position(state.info,state.frame,state.draftG||state.g);
      if(!state.moved||!state.font||!state.paper||state.axis==='move'&&state.info.nativeMove)return;
      const key=`${state.frame.width}:${state.frame.height}:${!!state.frame.singleLine}:${state.frame.alignment}`;
      if(state.layoutKey!==key){
        state.layoutKey=key;
        const prefixText=state.info.style.choicePrefixText,paintInsetLeft=prefixText?(state.info.style.choicePrefixWidth||0):0;
        const displayText=prefixText?state.info.text.replace(/^\s*[○◯◦●•]\s*/u,''):state.info.text;
        state.layout=state.axis==='move'&&state.info.base.lines?{...state.info.base,alignment:state.info.boundarySourceFrame?'left':state.frame.alignment||'left'}:{...app.layoutFixedPdfText(displayText,state.metric||=app.regionEditor.measure(state.font,state.info.style),state.info.style.fontSize,state.info.style.lineHeight,state.frame.width-paintInsetLeft,state.frame.height,{singleLine:!!state.frame.singleLine,baselineOffset:state.info.style.positionBaseline??state.info.base.baselineOffset}),
          width:state.frame.width,prefixText,paintInsetLeft,alignment:state.frame.alignment||'left',letterSpacing:state.info.style.letterSpacing||0,wordSpacing:state.info.style.wordSpacing||0};
      }
      overlay.dataset.incomplete=state.layout.incomplete?'1':'0';overlay.dataset.multiline=state.layout.lines.length>1?'1':'0';
      visibleOutline.style.borderColor=state.layout.incomplete?'#ef4444':state.layout.lines.length>1?'#059669':'#2563eb';
      void renderPreview(state);
    };
    const stopDragPreview=state=>{
      if(state.paintFrame!=null)cancelAnimationFrame(state.paintFrame);
      state.cancelPaper?.();
      state.renderer?.destroy();
    };
    const scheduleDragDraw=state=>{
      if(state.paintFrame!=null)return;
      state.paintFrame=requestAnimationFrame(()=>{
        state.paintFrame=null;
        if(isActiveDrag(state))draw(state);
      });
    };
    const start=event=>{
      if(!app.regionEditor.canEdit||app.mergeMode||app.unmergeMode)return;
      const handle=event.target.closest?.('.region-resize-handle');
      if(!handle||handle.hidden||!overlay.contains(handle)||!current||drag||app.regionEditor.editing||event.button>0)return;
      if(!current.element.isConnected||Math.abs(current.scale-app.getPageScale(current.pageNum))>.0001){hide();return;}
      if(handle.dataset.axis==='move'&&groupMove.start(event,current)){hide();return;}
      event.preventDefault();event.stopImmediatePropagation();
      if(app.smartMerge.running||app.jsonFileInput.dataset.importing)return;
      const startG=geometry(current),startInfo={...current,presentation:capturePresentation(current,startG)};
      const state={info:startInfo,g:startG,axis:handle.dataset.axis,x:event.clientX,y:event.clientY,frame:{...current.frame,...(handle.dataset.axis==='move'?{}:{singleLine:handle.dataset.axis==='x'?current.frame.singleLine:false,alignment:'left'})},pointer:event.pointerId,moved:false,phase:'drag'};drag=state;
      preview.hidden=erase.hidden=true;
      showEdge(state.axis);handle.setPointerCapture?.(event.pointerId);
          state.paperTask=preparePaper(state).then(ready=>{if(isActiveDrag(state)){state.paper=ready;scheduleDragDraw(state);}});
          PDFRegionPreview.create(app,state.info).then(renderer=>{if(isActiveDrag(state)){state.renderer=renderer;state.font=renderer.font;scheduleDragDraw(state);}else renderer.destroy();}).catch(error=>{if(drag===state)console.warn('准确字形预览未准备完成，暂时保留原文。',error);});
      draw(state);
    };
    const finish=async(event,cancel=false)=>{
      const state=drag;
      if(!state||state.phase!=='drag'||event.pointerId!==undefined&&event.pointerId!==state.pointer)return;
      event.preventDefault?.();event.stopImmediatePropagation?.();
      suppressedUntil=Date.now()+300;
      if(cancel||!state.moved){stopDragPreview(state);drag=null;preview.hidden=erase.hidden=true;hide();return;}
      state.phase='commit';stopDragPreview(state);drag=null;
      const committed={...state.info,frame:state.frame,liveGeometry:frameGeometry(state.info,state.frame,state.draftG||state.g)};
      current=committed;position(committed);showEdge(state.axis);
      try{await app.regionEditor[state.axis==='move'?'move':'resize'](state.info,state.frame);}
      catch(error){if(state.info.doc===app.pdfDoc)app.setStatus('区域调整失败：'+error.message);}
      finally{
        if(!drag&&current===committed){
          preview.hidden=erase.hidden=true;clearActive();current=null;
          if(state.info.element.isConnected&&state.info.doc===app.pdfDoc)show(state.info.element,event).catch(console.warn);else hide();
        }
      }
    };
    document.addEventListener('pointerdown',start,true);
    document.addEventListener('pointermove',event=>{
      if(groupMove.dragging)return;
      if(drag){
        if(drag.phase!=='drag'||event.pointerId!==drag.pointer)return;
        event.preventDefault();event.stopImmediatePropagation();
        const dx=event.clientX-drag.x,dy=event.clientY-drag.y;drag.moved ||= Math.hypot(dx,dy)>2;
        if(!drag.moved)return;
        if(drag.axis==='move'){const next=movedFrame(drag.info,drag.g,dx,dy);drag.frame=next.frame;drag.draftG=next.geometry;}
        else {const next=resizedFrame(drag.info,drag.g,drag.axis,dx,dy);drag.frame=next.frame;drag.draftG=next.geometry;}scheduleDragDraw(drag);return;
      }
      if(overlay.contains(event.target)){if(current)showEdge(actionAt(current,event));return;}
      if(app.regionEditor.editing){hide();return;}
      const element=app.regionEditor.find(event);
      setRegionPointer(element?event.target:null);
      if(element)show(element,event).catch(console.warn);
      else hide();
    },true);
    document.addEventListener('pointerleave',()=>{if(!drag)hide();});
    document.addEventListener('pointerup',event=>finish(event),true);
    document.addEventListener('pointercancel',event=>finish(event,true),true);
    // 连续键盘操作实时更新全部选框，排版仍沿用一秒静默防抖。
    const selectionKey=()=>app.regionEditor.selected?.dataset.id?.replace(/-replacement$/, '');
    const selectionSignature=()=>JSON.stringify([selectionKey(),[...app.regionEditor.selectedIds].sort()]);
    const keyboardQueue=[],keyboardWaiters=new Set();
    const notifyKeyboardSettled=()=>{if(!keyboardRunning&&!keyboardQueue.length){for(const resolve of keyboardWaiters)resolve();keyboardWaiters.clear();}};
    const whenKeyboardSettled=(flush=false)=>{
      const done=keyboardRunning||keyboardQueue.length?new Promise(resolve=>keyboardWaiters.add(resolve)):Promise.resolve();
      // 批量操作已锁定新输入，但锁定前排队的方向键仍须先落实，不能被 editing 判定丢弃。
      if(flush&&!keyboardRunning&&keyboardQueue.length){
        if(keyboardFrame!=null){cancelAnimationFrame(keyboardFrame);keyboardFrame=null;}
        void runKeyboard(true);
      }
      return done;
    };
    const keyboardOutline=document.createElement('div');keyboardOutline.className='region-keyboard-outline';keyboardOutline.hidden=true;document.body.append(keyboardOutline);
    const keyboardExtraOutlines=new Map(),keyboardSources=new Set();
    let keyboardBase=null,keyboardLoad=null,keyboardPaint=null,keyboardRunning=false,keyboardEpoch=0,keyboardFrame=null;
    const clearKeyboardOutline=()=>{
      keyboardBase=null;keyboardLoad=null;keyboardPaint=null;
      for(const source of keyboardSources)source.removeAttribute('data-region-keyboard-active');keyboardSources.clear();
      for(const outline of keyboardExtraOutlines.values())outline.remove();keyboardExtraOutlines.clear();keyboardOutline.hidden=true;
    };
    const keyboardAllowed=()=>app.regionEditor.canEdit&&!app.mergeMode&&!app.unmergeMode&&!app.smartMerge.running&&!app.jsonFileInput.dataset.importing;
    const scheduleKeyboard=()=>{if(!keyboardRunning&&keyboardFrame==null)keyboardFrame=requestAnimationFrame(()=>{keyboardFrame=null;void runKeyboard();});};
    const frameGeometry=(info,frame,g)=>{
      const [a,b,c,d]=g.m,w=frame.width*info.scale,h=frame.height*info.scale;
      const xs=[0,a*w,c*h,a*w+c*h],ys=[0,b*w,d*h,b*w+d*h];
      const left=g.origin.x+Math.min(...xs),top=g.origin.y+Math.min(...ys),right=g.origin.x+Math.max(...xs),bottom=g.origin.y+Math.max(...ys);
      return {...g,rect:{left,top,right,bottom,width:right-left,height:bottom-top}};
    };
    const keyboardDraft=(info,g,tasks)=>{
      let frame={...info.frame};const steps=[];
      for(const task of tasks){
        const draft={...info,frame};let next;
        if(task.resize){const axis=task.x?'x':'y',delta=task.x||task.y;next=resizedFrame(draft,g,axis,(axis==='x'?g.m[0]:g.m[2])*delta,(axis==='x'?g.m[1]:g.m[3])*delta);}
        else next=movedFrame(draft,g,task.x,task.y);
        frame=next.frame;g=frameGeometry(info,frame,next.geometry);steps.push({frame,moving:!task.resize});
      }
      return {frame,g,steps};
    };
    const getKeyboardBase=async(id,doc,epoch,signature)=>{
      const matches=base=>base&&base.id===id&&base.doc===doc&&base.epoch===epoch&&base.signature===signature;
      if(matches(keyboardBase))return keyboardBase;
      if(matches(keyboardLoad))return keyboardLoad.promise;
      const own={id,doc,epoch,signature};keyboardLoad=own;
      own.promise=(async()=>{
        if(app.regionEditor.selectedIds.length>1)await app.regionEditor.whenGeometrySettled(true);
        const infos=app.regionEditor.selectedIds.length>1?await app.regionEditor.resolveSelection():[await app.regionEditor.resolve(app.regionEditor.selected)];
        if(!infos.length||infos.some(info=>!info)||doc!==app.pdfDoc||epoch!==keyboardEpoch||signature!==selectionSignature()||!keyboardAllowed())return null;
        const base={id,doc,epoch,signature,entries:infos.map(info=>{const g=geometry(info);return {info:{...info,presentation:capturePresentation(info,g)},g};})};keyboardBase=base;return base;
      })().finally(()=>{if(keyboardLoad===own)keyboardLoad=null;});
      return own.promise;
    };
    const selectionDraft=(base,tasks)=>{
      const entries=base.entries.map(entry=>({...entry,frame:{...entry.info.frame},steps:[]}));
      const active=entries.find(entry=>entry.info.id===base.id);
      if(!active)return entries;
      for(const task of tasks){
        if(task.resize||entries.length===1){
          const next=keyboardDraft({...active.info,frame:active.frame},active.g,[task]);active.frame=next.frame;active.g=next.g;active.steps.push(...next.steps);
        }else{
          const delta=PDFRegionGroupMove.clamp(entries,task.x,task.y,active.info.element.closest('.page').getBoundingClientRect());
          for(const entry of entries){
            entry.frame=shiftFrame({...entry.info,frame:entry.frame},delta.x,delta.y);
            entry.g=frameGeometry(entry.info,entry.frame,{...entry.g,origin:{x:entry.g.origin.x+delta.x,y:entry.g.origin.y+delta.y}});
            entry.steps.push({frame:entry.frame,moving:true});
          }
        }
      }
      return entries;
    };
    const drawKeyboardSelection=(base,entries)=>{
      const ids=new Set(entries.map(entry=>entry.info.id));
      for(const [id,outline]of keyboardExtraOutlines)if(!ids.has(id)){outline.remove();keyboardExtraOutlines.delete(id);}
      for(const source of keyboardSources)source.removeAttribute('data-region-keyboard-active');keyboardSources.clear();
      for(const {info,frame,g}of entries){
        let outline=keyboardOutline;
        if(info.id!==base.id){outline=keyboardExtraOutlines.get(info.id);if(!outline){outline=document.createElement('div');outline.className='region-keyboard-outline';keyboardExtraOutlines.set(info.id,outline);document.body.append(outline);}}
        info.element.dataset.regionKeyboardActive='1';keyboardSources.add(info.element);
        Object.assign(outline.style,{left:`${g.origin.x-g.m[2]*frameTopGap}px`,top:`${g.origin.y-g.m[3]*frameTopGap}px`,width:`${frame.width*info.scale}px`,height:`${frame.height*info.scale+frameTopGap+frameBottomGap(info)}px`,transform:`matrix(${g.m.slice(0,4).join(',')},0,0)`,borderColor:info.element.dataset.textOverflow==='1'?'#ef4444':info.element.dataset.regionLines==='1'?'#2563eb':'#059669'});
        if(upright(g)){const r=presentationRect(info,frame,g);Object.assign(outline.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',transform:'none'});}
        outline.hidden=false;
      }
      hide();
    };
    const updateKeyboardOutline=async()=>{
      if(!keyboardQueue.length||!keyboardAllowed()||drag||groupMove.dragging)return;
      const id=selectionKey(),doc=app.pdfDoc,epoch=keyboardEpoch,signature=selectionSignature();if(!id)return;
      try{
        const base=await getKeyboardBase(id,doc,epoch,signature);
        if(!base||epoch!==keyboardEpoch||signature!==selectionSignature()||!keyboardQueue.length)return;
        drawKeyboardSelection(base,selectionDraft(base,keyboardQueue.filter(task=>task.signature===signature&&task.doc===doc&&task.epoch===epoch)));
      }catch(error){console.warn('键盘边框预览失败：',error);}
    };
    const runKeyboard=async(flushPending=false)=>{
      if(keyboardRunning||!keyboardQueue.length)return;keyboardRunning=true;
      const epoch=keyboardEpoch,doc=app.pdfDoc,id=selectionKey(),signature=selectionSignature();
      const valid=()=>epoch===keyboardEpoch&&doc===app.pdfDoc&&keyboardAllowed()&&signature===selectionSignature()&&!drag&&!groupMove.dragging;
      try{
        if(!valid()||app.regionEditor.editing&&!flushPending){keyboardQueue.length=0;return;}
        const base=await getKeyboardBase(id,doc,epoch,signature);
        if(!base||!valid()){if(epoch===keyboardEpoch)keyboardQueue.length=0;return;}
        const tasks=keyboardQueue.splice(0).filter(task=>task.signature===signature&&task.doc===doc&&task.epoch===epoch);if(!tasks.length)return;
        const entries=selectionDraft(base,tasks);if(!valid())return;
        keyboardBase={...base,entries:entries.map(({info,frame,g})=>({info:{...info,frame},g}))};
        drawKeyboardSelection(keyboardBase,entries);
        const token={};keyboardPaint=token;
        Promise.all(entries.filter(entry=>entry.steps.length).map(entry=>app.regionEditor.transformMany(entry.info,entry.steps))).catch(error=>{
          if(doc===app.pdfDoc)app.setStatus('键盘调整失败：'+error.message);
        }).finally(()=>{if(keyboardPaint===token)clearKeyboardOutline();});
      }catch(error){if(doc===app.pdfDoc)app.setStatus(`键盘调整失败：${error.message}`);}
      finally{keyboardRunning=false;if(!keyboardPaint)clearKeyboardOutline();if(keyboardQueue.length){void updateKeyboardOutline();scheduleKeyboard();}else notifyKeyboardSettled();}
    };
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&drag){event.preventDefault();event.stopImmediatePropagation();return finish({},true);}
      if(!/^Arrow(Left|Right|Up|Down)$/.test(event.key)||!keyboardAllowed()||drag||groupMove.dragging||app.regionEditor.editing&&!keyboardRunning||event.altKey||event.metaKey||event.isComposing||event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),dialog'))return;
      const handle=event.target.closest?.('.region-resize-handle'),selected=app.regionEditor.selected||handle&&!handle.hidden&&overlay.contains(handle)&&current?.element;if(!selected)return;
      if(!app.regionEditor.selected)app.regionEditor.select(selected);
      event.preventDefault();event.stopImmediatePropagation();
      const step=(event.shiftKey?10:1)*(/Left|Up/.test(event.key)?-1:1),x=/Left|Right/.test(event.key)?step:0,y=x?0:step;
      keyboardQueue.push({id:selectionKey(),signature:selectionSignature(),doc:app.pdfDoc,epoch:keyboardEpoch,resize:!!event.ctrlKey,x,y});void updateKeyboardOutline();scheduleKeyboard();
    },true);
    document.addEventListener('click',event=>{if(Date.now()<suppressedUntil&&app.viewerDiv.contains(event.target)||overlay.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();}},true);
    document.addEventListener('focusin',event=>{const element=app.regionEditor.find(event);if(element)show(element).catch(console.warn);},true);
    const selectionChanged=()=>{
      const signature=selectionSignature();
      if(keyboardBase&&keyboardBase.signature!==signature||keyboardQueue.some(task=>task.signature!==signature)){keyboardEpoch++;keyboardQueue.length=0;if(keyboardFrame!=null)cancelAnimationFrame(keyboardFrame);keyboardFrame=null;clearKeyboardOutline();notifyKeyboardSettled();}
    };
    const reset=()=>{groupMove.reset();keyboardEpoch++;keyboardQueue.length=0;clearKeyboardOutline();if(keyboardFrame!=null)cancelAnimationFrame(keyboardFrame);keyboardFrame=null;setRegionPointer(null);sequence++;if(drag)stopDragPreview(drag);drag=null;showEdge(null);clearActive();current=null;preview.hidden=erase.hidden=overlay.hidden=true;notifyKeyboardSettled();};
    window.addEventListener('resize',reset);
    window.addEventListener('scroll',()=>{if(!keyboardRunning){clearKeyboardOutline();if(keyboardQueue.length)void updateKeyboardOutline();}if(drag?.phase==='drag')finish({},true);else if(drag){clearActive();drag.suppressPreview=true;preview.hidden=erase.hidden=overlay.hidden=true;}else hide();},true);
    const groupMove=PDFRegionGroupMove.create(app,{geometry,shiftFrame});
    return Object.freeze({get dragging(){return !!drag||groupMove.dragging;},get suppressClick(){return !!drag||Date.now()<suppressedUntil||groupMove.suppressClick;},get keyboardPending(){return keyboardRunning||!!keyboardQueue.length;},reset,selectionChanged,whenKeyboardSettled,clampedFrame,movedFrame});
  }});
