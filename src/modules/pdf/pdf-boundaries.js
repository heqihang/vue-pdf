
/** 蓝色边界仅标记非空、未合并的文字 span；不改变原文本和合并记录。 */

  export const PDFBoundaries =Object.freeze({create:(root, scope, options={})=>{
    const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
    const dirty=new Set();let timer=null,all=false;
    const eligible=span=>!!span.closest('.page')&&!!span.textContent.replace(/[\s\u200B-\u200D\u2060\uFEFF]/gu,'')
      &&!span.closest('.is-merged,[data-merge-span],.edit-cover')&&!span.querySelector('span');
    const view = root.ownerDocument.defaultView;
    const metrics = root.ownerDocument.createElement('canvas').getContext('2d');
    const inkCache = new Map();
    const props = ['left','right','top','bottom'];
    const measureInkFrame = span => {
      const css = view.getComputedStyle(span), value = span.textContent;
      const size = parseFloat(css.fontSize);
      const replaced = span.classList.contains('is-json-replaced');
      const native = !replaced || value === span.dataset.jsonOriginalText;
      const contentWidth = parseFloat(css.width), height = parseFloat(css.height);
      const target = [0,0,0,0];
      const locked=span.dataset.fixedReplacementFrame==='1';
      // 锁定的 JSON 单行框保留排版宽度，但仍需按实际字形收紧上下边线。
      // 页面重绘时不能把已有的收紧量清零，否则日期/时间格式提示会被上一行边线穿过。
      const rect=span.getBoundingClientRect(),custom=span.matches('[data-region-custom="1"]');
      // 日期/时间标签即使以前手动拉伸过，也不能让装饰下边线压住独立的格式提示。
      // 只收紧这类冲突的装饰边框；保留实际编辑框及其他手动区域的尺寸。
      const formatHint=text=>/^\s*[(（][yYmMdDhHsS:/ .-]+[)）]\s*$/u.test(text);
      const formatConflict=locked&&custom&&!formatHint(value)&&[...span.closest?.('.textLayer')?.querySelectorAll('span[data-id]')||[]].some(other=>{
        if(other===span||!formatHint(other.textContent))return false;
        const hint=other.getBoundingClientRect();
        return hint.top>rect.top+size*.4&&hint.top<rect.bottom&&Math.abs(hint.left-rect.left)<size*.7;
      });
      const editable = !span.matches('[data-text-overflow="1"]')&&(!custom||formatConflict)
        &&(!locked||Number(span.dataset.regionLines||1)<=1&&!/[\r\n]/.test(value));
      const length = (v, whole, fallback) => v.endsWith('%') ? parseFloat(v)*whole/100 : v ? parseFloat(v) : fallback;
      const boxLeft = length(css.getPropertyValue('--span-boundary-left').trim(),contentWidth,0);
      const boxWidth = length(css.getPropertyValue('--span-boundary-width').trim(),contentWidth,contentWidth);
      const boxTop = length(css.getPropertyValue('--span-boundary-top').trim(),height,-2);
      if(size>0 && editable && !/[\r\n]/.test(value)){
        const original = native ? Number(span.dataset.pdfAdvanceEm) : 0;
        const matrix = css.transform?.match(/^matrix\(([^,]+),\s*([^,]+),/);
        const scaleX = matrix ? Math.hypot(Number(matrix[1]),Number(matrix[2])) : 1;
        const font = [css.fontStyle,css.fontWeight,css.fontSize,css.fontFamily].join(' ');
        const key = font+'\n'+css.letterSpacing+'\n'+css.wordSpacing+'\n'+value;
        let ink = inkCache.get(key);
        if (!ink && metrics) {
          metrics.font = font;
          metrics.textAlign = 'left';
          metrics.textBaseline = 'alphabetic';
          if ('letterSpacing' in metrics) metrics.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
          if ('wordSpacing' in metrics) metrics.wordSpacing = css.wordSpacing === 'normal' ? '0px' : css.wordSpacing;
          const m = metrics.measureText(value);
          ink = {left:m.actualBoundingBoxLeft,right:m.actualBoundingBoxRight,ascent:m.actualBoundingBoxAscent,descent:m.actualBoundingBoxDescent,fontAscent:m.fontBoundingBoxAscent,fontDescent:m.fontBoundingBoxDescent,width:m.width};
          if (inkCache.size >= 4096) inkCache.clear();
          inkCache.set(key,ink);
        }
        const lineHeight = parseFloat(css.lineHeight);
        if (Number.isFinite(contentWidth) && Number.isFinite(height)) {
          const shift = css.textAlign==='right' ? contentWidth-(ink?.width||0) : css.textAlign==='center' ? (contentWidth-(ink?.width||0))/2 : 0;
          const inkX = Math.max(0,native ? css.direction==='rtl' ? 0 : original*size/(scaleX||1) : 0, (ink?.right||0)+shift);
          if (ink && ink.ascent+ink.descent>0) {
            const baseline = Number.isFinite(lineHeight) && Number.isFinite(ink.fontAscent) && Number.isFinite(ink.fontDescent)
              ? (parseFloat(css.paddingTop)||0)+(lineHeight-ink.fontAscent-ink.fontDescent)/2+ink.fontAscent
              : size*(Number(span.dataset.pdfFontAscent)||.8);
            target[0]=boxLeft-(shift-ink.left);
            const topBaseline = replaced ? baseline : size*(Number(span.dataset.pdfFontAscent)||.8);
            target[2]=boxTop-(topBaseline-ink.ascent);
            // 下沿按当前行实际笔画收紧，保留 1px 给边线和抗锯齿。
            // PDF 字体 ascent 可能大于 1em；底边使用当前行盒基线，
            // 避免把 PDF 字体的定位留白计入可见字形。
            const inkBottom = baseline + ink.descent + 1;
            if (Number.isFinite(inkBottom) && inkBottom > Math.max(0,boxTop)+2) target[3]=inkBottom-height;
          }
          target[1]=inkX-boxLeft-boxWidth;
        }
      }
      const sx = rect.width/contentWidth, sy = rect.height/height;
      const m = css.transform.match(/^matrix\(([^)]+)\)$/)?.[1].split(',').map(Number);
      const upright = css.transform === 'none' || (m && m[0]>0 && m[3]>0 && Math.abs(m[1])+Math.abs(m[2])<.001);
      const box = {left:rect.left+boxLeft*sx,right:rect.left+(boxLeft+boxWidth)*sx,top:rect.top+boxTop*sy,bottom:rect.bottom};
      if(locked){target[0]=0;target[1]=0;}
      const change = target.map((v,i)=>v>.5 || (i===3 && v<-.5) ? Math.ceil(v) : 0);
      const wanted = {left:box.left-change[0]*sx,right:box.right+change[1]*sx,top:box.top-change[2]*sy,bottom:box.bottom+change[3]*sy};
      return {span,rect,box,wanted,change,sx,sy,locked,originalInk:!replaced&&!/[\r\n]/.test(value)&&!/^[_|\s]+$/u.test(value),valid:editable && upright && sx>0 && sy>0 && Number.isFinite(box.right+box.top)};
    };
    // Native text is painted on the PDF canvas. Its embedded glyphs can have
    // a different descent from the browser font used by the invisible text layer.
    const canvasInk = new WeakMap();
    const mergeFrameGap = .7;
    const adjacentMergeEdges = (frame, obstacles) => {
      let top = -Infinity, bottom = Infinity;
      const {rect, wanted} = frame;
      const center = (rect.top + rect.bottom) / 2;
      for (const box of obstacles) {
        if (box.right <= wanted.left || box.left >= wanted.right) continue;
        if (box.bottom <= center) top = Math.max(top, box.bottom + mergeFrameGap);
        if (box.top >= center) bottom = Math.min(bottom, box.top - mergeFrameGap);
      }
      return {top, bottom};
    };
    // Clip only the decorative blue stroke if it still intersects a green
    // frame, including overlaps from the side or an enclosing merge frame.
    const maskMergeOverlap = (span, bounds, sx, sy, obstacles) => {
      const layers = [];
      for (const box of obstacles) {
        const left=Math.max(bounds.left,box.left-mergeFrameGap);
        const top=Math.max(bounds.top,box.top-mergeFrameGap);
        const right=Math.min(bounds.right,box.right+mergeFrameGap);
        const bottom=Math.min(bounds.bottom,box.bottom+mergeFrameGap);
        if(right-left < .05 || bottom-top < .05)continue;
        const px = value => value.toFixed(3)+'px';
        layers.push(`linear-gradient(#000,#000) ${px((left-bounds.left)/sx)} ${px((top-bounds.top)/sy)} / ${px((right-left)/sx)} ${px((bottom-top)/sy)} no-repeat`);
      }
      if(layers.length){
        const mask=['linear-gradient(#000,#000)',...layers].join(',');
        const composite=['subtract',...layers.map(()=>'add')].join(',');
        if(span.style.getPropertyValue('--merge-overlap-mask')!==mask)span.style.setProperty('--merge-overlap-mask',mask);
        if(span.style.getPropertyValue('--merge-overlap-composite')!==composite)span.style.setProperty('--merge-overlap-composite',composite);
      }else{
        span.style.removeProperty('--merge-overlap-mask');
        span.style.removeProperty('--merge-overlap-composite');
      }
    };
    const getGreenFrames = page => [...page.querySelectorAll('.textLayer span.is-merged:not([data-text-overflow="1"])')]
      .flatMap(span=>{
        const rect=span.getBoundingClientRect();
        if(!(rect.width>0&&rect.height>0))return [];
        const css=view.getComputedStyle(span);
        const pad=css.outlineStyle==='none'?0:Math.max(0,(parseFloat(css.outlineWidth)||0)+(parseFloat(css.outlineOffset)||0));
        return [{left:rect.left-pad,right:rect.right+pad,top:rect.top-pad,bottom:rect.bottom+pad}];
      });
    const refineBottoms = (page, frames, obstacles) => {
      const canvas = page.querySelector('.canvasWrapper canvas');
      if (!canvas || !canvas.width || !canvas.height || canvas.width*canvas.height>12000000) return;
      const a = canvas.getBoundingClientRect(), px=canvas.width/a.width, py=canvas.height/a.height;
      if (!(px>0&&py>0)) return;
      let cached=canvasInk.get(canvas);
      if (!cached || cached.width!==canvas.width || cached.height!==canvas.height) {
        try {
          const context=canvas.getContext('2d');
          if(!context)return;
          cached=context.getImageData(0,0,canvas.width,canvas.height);
          canvasInk.set(canvas,cached);
        } catch { return; }
      }
      const {data,width,height}=cached;
      for (const f of frames) {
        if (!f.valid || !f.originalInk || f.rect.height<7) continue;
        const {rect,wanted}=f;
        const reach=Math.max(2,rect.height*.24);
        let limit=Math.min(wanted.bottom+reach, adjacentMergeEdges(f, obstacles).bottom);
        for (const other of frames) {
          if (other===f || other.rect.top<rect.top+rect.height*.55 ||
              other.wanted.left>=wanted.right || other.wanted.right<=wanted.left) continue;
          limit=Math.min(limit,Math.max(rect.top+rect.height*.55,other.wanted.top));
        }
        const x0=Math.max(0,Math.ceil((wanted.left-a.left)*px));
        const x1=Math.min(width,Math.floor((wanted.right-a.left)*px));
        if(x1-x0<4)continue;
        let bottom=null;
        for(let y=Math.min(height-1,Math.ceil((limit-a.top)*py)-1);y>=Math.max(0,Math.floor((wanted.bottom-Math.max(reach,rect.height*.40)-a.top)*py));y--){
          let count=0,run=0,longest=0;
          for(let x=x0;x<x1;x++){
            const i=(y*width+x)*4;
            if(data[i+3]>128&&Math.max(data[i],data[i+1],data[i+2])<156){
              count++;longest=Math.max(longest,++run);
            } else run=0;
          }
          // Ignore table rules crossing the entire text region.
          if(count && longest<(x1-x0)*.94){bottom=a.top+(y+1)/py;break;}
        }
        if(bottom!==null){
          f.inkBottom=bottom;
          wanted.bottom=bottom+1;
          f.change[3]=(wanted.bottom-f.box.bottom)/f.sy;
        }
      }
    };

    const applyInkFrames = (frames, obstacles) => {
      const gap = .7; // CSS 像素；相邻边线不能盖在一起。
      for (const entry of frames) {
        const {span,rect,box,wanted,change,sx,sy,valid} = entry;
        if (valid) {
          const next = {...wanted};
          for (const other of frames) {
            if (other===entry || !other.valid) continue;
            const r=other.rect, b=other.wanted;
            if (wanted.right<=b.left || wanted.left>=b.right || wanted.bottom<=b.top || wanted.top>=b.bottom) continue;
            const dx=(r.left+r.right-rect.left-rect.right)/2;
            const dy=(r.top+r.bottom-rect.top-rect.bottom)/2;
            const h=Math.min(rect.height,r.height);
            if (Math.abs(dy)>=h*.55) {
              // 上下两行即使原有框略微交叠，也在两行之间分开。
              const cut=dy>0
                ? Math.max((rect.bottom+r.top)/2,(entry.inkBottom??-Infinity)+gap/2)
                : Math.max((r.bottom+rect.top)/2,(other.inkBottom??-Infinity)+gap/2);
              if(dy>0)next.bottom=Math.min(next.bottom,cut-gap/2);
              else next.top=Math.max(next.top,cut+gap/2);
            } else if (dx>0 && r.left>=rect.left && r.right>rect.right) {
              const cut=Math.max(rect.right,Math.min(r.left,(wanted.right+b.left)/2));
              next.right=Math.min(next.right,cut-gap/2);
            } else if(dx<0 && r.right<=rect.right && r.left<rect.left) {
              const cut=Math.min(rect.left,Math.max(r.right,(wanted.left+b.right)/2));
              next.left=Math.max(next.left,cut+gap/2);
            }
          }
          // Merged text keeps its own border. Reserve that space when drawing
          // the decoration for adjacent, independent text rows.
          const edge = adjacentMergeEdges(entry, obstacles);
          const top = Math.max(next.top, edge.top), bottom = Math.min(next.bottom, edge.bottom);
          if (bottom - top >= Math.min(6, rect.height * .5)) {
            next.top = top;
            next.bottom = bottom;
          }
          if(!entry.locked&&next.right-next.left>=Math.min(4,rect.width*.5)){
            change[0]=(box.left-next.left)/sx;change[1]=(next.right-box.right)/sx;
          }
          if(next.bottom-next.top>=Math.min(6,rect.height*.5)){
            change[2]=(box.top-next.top)/sy;change[3]=(next.bottom-box.bottom)/sy;
          }
        }
        if (valid) maskMergeOverlap(span,{
          left:box.left-change[0]*sx, right:box.right+change[1]*sx,
          top:box.top-change[2]*sy, bottom:box.bottom+change[3]*sy
        },sx,sy,obstacles);
        else maskMergeOverlap(span,{},1,1,[]);
        props.forEach((side,i)=>{
          const name='--glyph-frame-'+side;
          const extra=Math.abs(change[i])>.05 ? change[i].toFixed(2)+'px' : '';
          if (span.style.getPropertyValue(name)!==extra) {
            if(extra)span.style.setProperty(name,extra);else span.style.removeProperty(name);
          }
        });
      }
    };

    const drawingClass='pdf-form-boundary';
    const isPart=span=>span.matches('span[data-id]')&&eligible(span)&&!span.matches('.is-json-replaced,[data-text-overflow="1"]');
    const scanFormFields=(layer,frames,obstacles)=>{
      const area=layer.getBoundingClientRect();
      if(!area.width||!area.height)return;
      const spans=[...layer.querySelectorAll('span[data-id]')].filter(span=>span.textContent.trim());
      const groups=[];
      const sameLine=(a,b,gap)=>{
        const h=Math.min(a.height,b.height);
        return h>0&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=h*.8
          &&b.left>=a.left&&b.left-a.right<=h*gap;
      };
      // An exported paragraph may be reconstructed as separate spans by PDF.js.
      // Only join clearly continuing prose; independent field labels stay separate.
      const continues=(first,second)=>{
        if(!second||!isPart(second))return false;
        const left=first.textContent.trim(),right=second.textContent.trim();
        const isCoverStudy=layer.closest('.page')?.dataset.pageNumber==='1'
          &&/^Phase\s+(?:[IVX]+|\d+)\s+clinical study\b/i.test(left)
          &&/^[A-Z]{1,12}[–-]\d[\w–-]*\s+(?:for|in|with)\s+\p{L}/u.test(right);
        if(!/^\p{Lu}.*\b(?:to|of|the|a|an|and|or|for|with|from|in|on|by|at)$/u.test(left)
          ||left.split(/\s+/).length<5||(!isCoverStudy&&!/^\p{Ll}[\p{L}'’-]+\s+\p{L}/u.test(right))
          ||right.split(/\s+/).length<4)return false;
        const a=first.getBoundingClientRect(),b=second.getBoundingClientRect();
        const h=a.height,step=b.top-a.top;
        if(!(h>0&&Math.abs(a.left-b.left)<=h*.15&&Math.abs(h-b.height)<=h*.12
          &&step>=h*.9&&step<=h*1.35&&a.width>=h*8&&b.width<=a.width+h*.15))return false;
        const view=layer.ownerDocument.defaultView;
        return view.getComputedStyle(first).fontFamily===view.getComputedStyle(second).fontFamily;
      };
      const paragraphs=new Set();
      for(let i=0;i<spans.length;i++){
        const first=spans[i];
        if(!isPart(first))continue;
        const text=first.textContent.trim(),a=first.getBoundingClientRect();
        if(/^[○◯☐□]$/u.test(text)){
          const label=spans[i+1];
          if(label&&isPart(label)&&/[\p{L}\p{N}]/u.test(label.textContent)&&sameLine(a,label.getBoundingClientRect(),1.1)){
            groups.push([first,label]);i++;
          }
        }else if(text==='|'){
          let j=i+1,pattern=text,previous=a;
          for(;j<spans.length&&j-i<=40;j++){
            const part=spans[j],value=part.textContent.trim(),box=part.getBoundingClientRect();
            if(!isPart(part)||!sameLine(previous,box,.8))break;
            if(/^[|_-]+$/.test(value)){pattern+=value;previous=box;continue;}
            if(/^(?:\|[_-]){4,}\|$/.test(pattern)&&/^(?:y{2,4}[-/.]m{1,2}[-/.]d{1,2}|d{1,2}[-/.]m{1,2}[-/.]y{2,4}|m{1,2}[-/.]d{1,2}[-/.]y{2,4})$/i.test(value)){
              groups.push(spans.slice(i,j+1));i=j;
            }
            break;
          }
        }else if(continues(first,spans[i+1])){
          const group=[first,spans[++i]];
          groups.push(group);paragraphs.add(group);
        }
      }
      const members=new Set(groups.flat());
      for(const span of layer.querySelectorAll('[data-form-boundary-member]'))if(!members.has(span))delete span.dataset.formBoundaryMember;
      for(const span of members)span.dataset.formBoundaryMember='1';
      layer.querySelectorAll(':scope > .'+drawingClass).forEach(box=>box.remove());
      const bottomBySpan=new Map((frames||[]).filter(f=>f.valid).map(f=>[f.span,f.box.bottom+f.change[3]*f.sy]));
      for(const group of groups){
        const rects=group.map(span=>span.getBoundingClientRect());
        const l=Math.min(...rects.map(r=>r.left)),r=Math.max(...rects.map(r=>r.right));
        const t=Math.min(...rects.map(r=>r.top)),b=Math.max(...rects.map((r,i)=>bottomBySpan.get(group[i])??r.bottom));
        const box=root.ownerDocument.createElement('div');box.className=drawingClass;
        box.setAttribute('aria-hidden','true');
        if(paragraphs.has(group))box.dataset.formParagraph='1';
        Object.assign(box.style,{left:(l-area.left)/area.width*100+'%',top:(t-area.top)/area.height*100+'%',
          width:(r-l)/area.width*100+'%',height:(b-t)/area.height*100+'%'});
        if(!paragraphs.has(group))maskMergeOverlap(box,{left:l,right:r,top:t,bottom:b},1,1,obstacles);
        layer.append(box);
      }
    };
    // One screen-pixel of empty space between visible ink and the inner stroke.
    // Sibling decorations cannot change padding, baselines, clipping or fit bounds.
    const contentClass='pdf-content-boundary', contentBoxes=new WeakMap();
    // Geometry belongs to the source region, not to its translated glyphs.
    // Store ink rectangles in layer coordinates; the existing 1px decoration
    // is added only when drawing, so zoom and selection keep their old rules.
    const savedFrames=new Map(),activeFrames=new Map();let sourceDocument;
    const syncDocument=()=>{const doc=options.getDocument?.();if(doc!==sourceDocument){sourceDocument=doc;savedFrames.clear();activeFrames.clear();}};
    const frameId=element=>(element.dataset.id||'').replace(/-replacement$/,'');
    const frameKey=id=>{const style=options.getRegionStyle?.(id);if(!style)return 'null';const values=['frame','fontSize','lineHeight','letterSpacing','wordSpacing','positionBaseline','verticalCenter','manualSize','choicePrefixWidth','choicePrefixText'].map(key=>style[key]??null);if(Number.isFinite(style.boundaryInkWidth))values.push(style.boundaryInkWidth,style.boundaryInkOffset||0);if(Number.isFinite(style.boundaryInkHeight))values.push(style.boundaryInkHeight,style.boundaryInkTop||0);return JSON.stringify(values);};
    const normalizedFrame=(ink,area)=>[(ink.left-area.left)/area.width,(ink.top-area.top)/area.height,(ink.right-ink.left)/area.width,(ink.bottom-ink.top)/area.height];
    const screenFrame=(frame,area)=>({left:area.left+frame[0]*area.width,top:area.top+frame[1]*area.height,right:area.left+(frame[0]+frame[2])*area.width,bottom:area.top+(frame[1]+frame[3])*area.height});
    const rememberFrame=(id,key,frame)=>{if(!savedFrames.has(id))savedFrames.set(id,new Map());savedFrames.get(id).set(key,frame.slice());};
    const freezeFrames=()=>{syncDocument();for(const [id,{key,frame}]of activeFrames)if(key===frameKey(id))rememberFrame(id,key,frame);};
    const frameSnapshot=()=>{syncDocument();return [...activeFrames].map(([id,{key,frame}])=>[id,{key,frame:frame.slice()}]);};
    const restoreFrames=rows=>{syncDocument();savedFrames.clear();activeFrames.clear();for(const [id,value]of rows||[]){rememberFrame(id,value.key,value.frame);activeFrames.set(id,{key:value.key,frame:value.frame.slice()});}};

    const formatWidth=(element,scale)=>{
      syncDocument();
      const active=activeFrames.get(frameId(element)),layer=element.closest('.textLayer,.annotationLayer');
      if(!active||!layer||!(scale>0))return {};
      const ink=screenFrame(active.frame,layer.getBoundingClientRect()),raw=element.getBoundingClientRect();
      return {boundaryInkWidth:(ink.right-ink.left)/scale,boundaryInkOffset:(ink.left-raw.left)/scale,boundaryInkHeight:(ink.bottom-ink.top)/scale,boundaryInkTop:(ink.top-raw.top)/scale};
    };

    // Resize the displayed boundary by the same axis delta as the model.
    // Keep its existing glyph insets; switching to the DOM line box changes
    // the untouched axis on the first manual resize.
    const resizeFrame=(element,before,after,scale)=>{
      syncDocument();
      const id=frameId(element),active=activeFrames.get(id),layer=element.closest('.textLayer,.annotationLayer');
      if(!active||!layer||!(scale>0))return;
      const area=layer.getBoundingClientRect();if(!(area.width>0&&area.height>0))return;
      const match=/^matrix\(([^)]+)\)$/.exec(view.getComputedStyle(element).transform||'');
      const m=match?match[1].split(',').map(Number):[1,0,0,1];
      const dw=(after.width-before.width)*scale,dh=(after.height-before.height)*scale;
      if(!m.slice(0,4).every(Number.isFinite)||!Number.isFinite(dw+dh))return;
      const ink=screenFrame(active.frame,area);
      ink.left+=Math.min(0,m[0])*dw+Math.min(0,m[2])*dh;
      ink.right+=Math.max(0,m[0])*dw+Math.max(0,m[2])*dh;
      ink.top+=Math.min(0,m[1])*dw+Math.min(0,m[3])*dh;
      ink.bottom+=Math.max(0,m[1])*dw+Math.max(0,m[3])*dh;
      if(!(ink.right>ink.left&&ink.bottom>ink.top))return;
      const key=frameKey(id),frame=normalizedFrame(ink,area);
      rememberFrame(id,key,frame);activeFrames.set(id,{key,frame});
    };

    // Translate the current visible frame with the text, retaining its insets.
    const moveFrame=(element,dx,dy)=>{
      syncDocument();
      const id=frameId(element),active=activeFrames.get(id),layer=element.closest('.textLayer,.annotationLayer');
      if(!active||!layer||!Number.isFinite(dx)||!Number.isFinite(dy))return;
      const area=layer.getBoundingClientRect();if(!(area.width>0&&area.height>0))return;
      const frame=active.frame.slice();frame[0]+=dx/area.width;frame[1]+=dy/area.height;
      const key=frameKey(id);rememberFrame(id,key,frame);activeFrames.set(id,{key,frame});
    };

    const canvasBounds=(page,bounds)=>{
      const canvas=page.querySelector('.canvasWrapper canvas'),image=canvas&&canvasInk.get(canvas);
      if(!image)return bounds;
      const area=canvas.getBoundingClientRect(),sx=image.width/area.width,sy=image.height/area.height;
      const x0=Math.max(0,Math.floor((bounds.left-area.left)*sx)),x1=Math.min(image.width,Math.ceil((bounds.right-area.left)*sx));
      const y0=Math.max(0,Math.floor((bounds.top-area.top)*sy)),y1=Math.min(image.height,Math.ceil((bounds.bottom-area.top)*sy));
      if(x1<=x0||y1<=y0)return bounds;
      const rows=[],columns=new Uint32Array(x1-x0);
      for(let y=y0;y<y1;y++){
        const xs=[];
        for(let x=x0;x<x1;x++){
          const at=(y*image.width+x)*4,d=image.data;
          if(d[at+3]>128&&Math.min(d[at],d[at+1],d[at+2])<156&&(Math.max(d[at],d[at+1],d[at+2])<210||Math.min(d[at],d[at+1],d[at+2])<100))xs.push(x);
        }
        // Exclude table rules, which are not part of a text boundary.
        if(xs.length>=(x1-x0)*.94)continue;
        rows.push([y,xs]);for(const x of xs)columns[x-x0]++;
      }
      let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
      for(const [y,xs]of rows)for(const x of xs){
        if(columns[x-x0]>=(y1-y0)*.94)continue;
        l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);
      }
      return Number.isFinite(l)?{left:area.left+l/sx,right:area.left+r/sx,top:area.top+t/sy,bottom:area.top+b/sy}:bounds;
    };
    const layoutInk=(element,layout,scale)=>{
      if(!layout?.lineInk||!Number.isFinite(layout.baselineOffset))return null;
      const rect=element.getBoundingClientRect(),inset=layout.paintInsetLeft||0;
      const width=layout.width-inset;
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
      const add=(box,x,baseline)=>{
        if(!(box?.ascent+box?.descent>0))return;
        left=Math.min(left,x+(box.left??0));right=Math.max(right,x+(box.right??box.advance));
        top=Math.min(top,baseline-box.ascent);bottom=Math.max(bottom,baseline+box.descent);
      };
      layout.lineInk.forEach((box,index)=>{
        const shift=layout.alignment==='center'?(width-box.advance)/2:layout.alignment==='right'?width-box.advance:0;
        add(box,inset+shift,layout.baselineOffset+index*layout.lineHeight);
      });
      if(layout.prefixText||layout.choiceGlyph){
        const css=view.getComputedStyle(element);
        metrics.font=[css.fontStyle,css.fontWeight,css.fontSize,css.fontFamily].join(' ');
        metrics.textBaseline='alphabetic';metrics.textAlign='left';
        const m=metrics.measureText(layout.prefixText||layout.choiceGlyph.symbol);
        add({left:-m.actualBoundingBoxLeft/scale,right:m.actualBoundingBoxRight/scale,ascent:m.actualBoundingBoxAscent/scale,descent:m.actualBoundingBoxDescent/scale},0,layout.baselineOffset);
      }
      if(!Number.isFinite(left+right+top+bottom))return null;
      // Match the existing paint clip, including ellipsized red frames.
      if(layout.clip){left=Math.max(0,left);right=Math.min(layout.width,right);if(!Number.isFinite(options.getRegionStyle?.(frameId(element))?.boundaryInkWidth)){top=Math.max(0,top);bottom=Math.min(layout.height,bottom);}}
      return {left:rect.left+left*scale,right:rect.left+right*scale,top:rect.top+top*scale,bottom:rect.top+bottom*scale};
    };
    const containSmallOverhang=(frame,ink,tolerance=8)=>{
      const out={...frame},width=frame.right-frame.left,height=frame.bottom-frame.top;
      for(const [start,end,length]of [['left','right',width]]){
        if(ink[end]-ink[start]>length+.01)continue;
        const shift=ink[start]<out[start]-1?ink[start]-out[start]:ink[end]>out[end]+1?ink[end]-out[end]:0;
        if(Math.abs(shift)<=tolerance){out[start]+=shift;out[end]+=shift;}
      }
      return out;
    };
    const separateDisplayFrames=entries=>{
      for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
        const a=entries[i],b=entries[j];
        if(a.layer!==b.layer||a.hidden||b.hidden||a.manual||b.manual||a.singleRow===false||b.singleRow===false)continue;
        const x=Math.min(a.ink.right,b.ink.right)-Math.max(a.ink.left,b.ink.left);
        const y=Math.min(a.ink.bottom,b.ink.bottom)-Math.max(a.ink.top,b.ink.top);
        if(x<=-4||y<=-4)continue;
        const ac=(a.slot.top+a.slot.bottom)/2,bc=(b.slot.top+b.slot.bottom)/2;
        if(Math.abs(ac-bc)>Math.min(a.slot.height||a.slot.bottom-a.slot.top,b.slot.height||b.slot.bottom-b.slot.top)*.45&&x>0){
          const [upper,lower]=ac<bc?[a,b]:[b,a],cut=(ac+bc)/2;
          if(cut-upper.ink.top>upper.pad+.5&&lower.ink.bottom-cut>lower.pad+.5){upper.ink.bottom=Math.min(upper.ink.bottom,cut-upper.pad-.5);lower.ink.top=Math.max(lower.ink.top,cut+lower.pad+.5);}
        }
      }
    };
    // Dense option rows can have less than four pixels between their ink.
    // Use only the available decorative padding, never crop trailing strokes.
    const separateSuffixStrokes=entries=>{
      const trims=new Map(),trim=entry=>{if(!trims.has(entry))trims.set(entry,{top:0,bottom:0});return trims.get(entry);};
      for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
        const a=entries[i],b=entries[j];
        if(!(a.completeSuffix||b.completeSuffix)||a.layer!==b.layer||a.hidden||b.hidden||a.manual||b.manual||a.singleRow===false||b.singleRow===false)continue;
        if(Math.min(a.ink.right,b.ink.right)<=Math.max(a.ink.left,b.ink.left))continue;
        const ac=(a.slot.top+a.slot.bottom)/2,bc=(b.slot.top+b.slot.bottom)/2;
        if(Math.abs(ac-bc)<=Math.min(a.slot.height||a.slot.bottom-a.slot.top,b.slot.height||b.slot.bottom-b.slot.top)*.45)continue;
        const [upper,lower]=ac<bc?[a,b]:[b,a];
        // Base decoration is 2px (1px stroke + 1px space), independent of selection.
        const missing=.1-(lower.ink.top-upper.ink.bottom-4);
        if(missing<=0)continue;
        const u=trim(upper),l=trim(lower),roomAbove=.9-u.bottom,roomBelow=.9-l.top;
        if(missing>roomAbove+roomBelow)continue;
        const below=Math.min(missing-Math.min(missing/2,roomAbove),roomBelow),above=missing-below;
        upper.ink.bottom-=above;lower.ink.top+=below;u.bottom+=above;l.top+=below;
      }
    };
    const drawContentFrames=(scope,framesByPage,captureNative=false)=>{
      syncDocument();
      const active=new Set(),entries=[];
      for(const element of scope.querySelectorAll('.textLayer [data-id],.annotationLayer .element-json-replacement')){
        const layer=element.closest('.textLayer,.annotationLayer'),page=element.closest('.page'),id=frameId(element),style=options.getRegionStyle?.(id);
        const locked=Number.isFinite(style?.boundaryInkWidth)&&style.boundaryInkWidth>0&&Number.isFinite(style?.boundaryInkHeight)&&style.boundaryInkHeight>0;
        const parent=element.parentElement?.closest('[data-id]'),parentStyle=parent&&options.getRegionStyle?.(frameId(parent));
        if(Number.isFinite(parentStyle?.boundaryInkWidth)&&Number.isFinite(parentStyle?.boundaryInkHeight))continue;
        if(!layer||!page||(!element.textContent.trim()&&!locked)||element.dataset.coveredRequiredStar==='1'||(!locked&&element.querySelector('[data-id]')))continue;
        const css=view.getComputedStyle(element),rect=element.getBoundingClientRect();
        if(css.display==='none'||(!captureNative&&css.visibility==='hidden')||rect.width<=0||rect.height<=0)continue;
        const layout=options.getLayout?.(element),scale=options.getScale?.(Number(page.dataset.pageNumber))||1;
        const native=!element.matches('.is-json-replaced,.element-json-replacement,[data-json-replacement]');
        const sourceText=element.dataset.jsonOriginalText??element.textContent;
        const completeSuffix=/_+\s*$/u.test(sourceText);
        let ink=locked?{left:rect.left+(style.boundaryInkOffset||0)*scale,right:rect.left+((style.boundaryInkOffset||0)+style.boundaryInkWidth)*scale,top:rect.top+(style.boundaryInkTop||0)*scale,bottom:rect.top+((style.boundaryInkTop||0)+style.boundaryInkHeight)*scale}:layoutInk(element,layout,scale);
        if(!ink){
          const f=(framesByPage.get(page)||[]).find(f=>f.span===element);
          const bounds=f?.wanted||rect;
          ink=canvasBounds(page,bounds);
          // Extend only the trailing strokes, keeping the measured row top.
          // A wider probe can also see descenders from the preceding row.
          if(native&&completeSuffix){
            const tail=canvasBounds(page,{...bounds,right:Math.max(bounds.right,rect.right),bottom:Math.max(bounds.bottom,rect.bottom)});
            ink={...ink,right:Math.max(ink.right,tail.right),bottom:Math.max(ink.bottom,tail.bottom)};
          }
        }
        if(!(ink.right>ink.left&&ink.bottom>ink.top))continue;
        const area=layer.getBoundingClientRect(),key=frameKey(id);
        // Reserve the original horizontal advance before locking JSON frames.
        // Replacement glyphs and ellipses may use the source's side bearings.
        if(native&&/\p{L}|\p{N}/u.test(sourceText)&&sourceText.trimEnd()===sourceText)ink.right=Math.max(ink.right,rect.right);
        // Capture new pages before JSON touches their text, even while the
        // pending-preview flag hides the text layer. Do not recapture ellipses.
        if(native&&key==='null'&&(!options.hasImported?.()||!savedFrames.get(id)?.has(key)))rememberFrame(id,key,normalizedFrame(ink,area));
        let saved=savedFrames.get(id)?.get(key);
        if(!saved&&id.includes('-a-')&&key==='null'){
          const parts=(options.getSourceIds?.(id)||[]).map(id=>savedFrames.get(id)?.get('null')).filter(Boolean);
          if(parts.length){const l=Math.min(...parts.map(f=>f[0])),t=Math.min(...parts.map(f=>f[1])),r=Math.max(...parts.map(f=>f[0]+f[2])),b=Math.max(...parts.map(f=>f[1]+f[3]));saved=[l,t,r-l,b-t];rememberFrame(id,key,saved);}
        }
        const actualInk={...ink},manual=!!(style?.manualSize||layout?.manualSize);
        if(saved)ink=screenFrame(saved,area);
        if(manual&&!saved)ink={left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom};
        if(!saved&&Number.isFinite(style?.boundaryInkWidth)&&style.boundaryInkWidth>0){const left=rect.left+(style.boundaryInkOffset||0)*scale;ink={...ink,left,right:left+style.boundaryInkWidth*scale};}
        if(!saved&&Number.isFinite(style?.boundaryInkHeight)&&style.boundaryInkHeight>0){const top=rect.top+(style.boundaryInkTop||0)*scale;ink={...ink,top,bottom:top+style.boundaryInkHeight*scale};}
        let slot=rect;
        if(!style&&element.dataset.jsonOriginalLayout){try{const o=JSON.parse(element.dataset.jsonOriginalLayout);slot=screenFrame([o.left,o.top,o.width,o.height],area);}catch{}}
        element.dataset.contentFrame=JSON.stringify([ink.left-rect.left-2,ink.top-rect.top-2,ink.right-ink.left+4,ink.bottom-ink.top+4]);
        activeFrames.set(id,{key,frame:normalizedFrame(ink,area)});
        let box=contentBoxes.get(element);
        if(!box?.isConnected){box=root.ownerDocument.createElement('div');box.className=contentClass;box.setAttribute('aria-hidden','true');box.dataset.forId=element.dataset.id;layer.append(box);contentBoxes.set(element,box);}
        active.add(box);element.dataset.contentBoundary='1';
        const selected=element.dataset.regionSelected==='1';
        const stroke=selected?2:1,pad=1+stroke;
        const color=element.dataset.textOverflow==='1'?'#ef4444':css.getPropertyValue('--region-frame-color').trim()||(element.matches('.is-merged')?'#059669':'#2563eb');
        const hidden=element.dataset.regionOverlayDragging==='1'||element.dataset.regionGroupActive==='1'||element.dataset.regionKeyboardActive==='1'||element.dataset.formBoundaryMember==='1';
        const singleRow=!style?.moveOnly&&!Number.isFinite(style?.boundaryInkWidth)&&!element.matches('.is-merged')&&layout?.singleLine!==false&&(slot.height||slot.bottom-slot.top)<=(parseFloat(css.fontSize)||12)*1.6;
        entries.push({element,layer,area,ink,actualInk,saved,slot,manual,hidden,singleRow,selected,stroke,pad,color,box,id,key,completeSuffix});
      }
      const suffixBounds=new Map(entries.filter(e=>e.completeSuffix).map(e=>[e,e.ink.bottom]));
      separateDisplayFrames(entries);
      for(const [entry,bottom]of suffixBounds)entry.ink.bottom=Math.max(entry.ink.bottom,bottom);
      separateSuffixStrokes(entries);
      for(const entry of entries)if(entry.saved&&!entry.manual&&!options.getRegionStyle?.(entry.id)?.moveOnly&&!Number.isFinite(options.getRegionStyle?.(entry.id)?.boundaryInkHeight))entry.ink=containSmallOverhang(entry.ink,entry.actualInk);
      for(const {element,area,ink,hidden,selected,stroke,pad,color,box,id,key}of entries){
        element.dataset.contentFrame=JSON.stringify([ink.left-element.getBoundingClientRect().left-2,ink.top-element.getBoundingClientRect().top-2,ink.right-ink.left+4,ink.bottom-ink.top+4]);
        activeFrames.set(id,{key,frame:normalizedFrame(ink,area)});
        const values={left:(ink.left-area.left-pad)/area.width*100+'%',top:(ink.top-area.top-pad)/area.height*100+'%',width:(ink.right-ink.left+2*pad)/area.width*100+'%',height:(ink.bottom-ink.top+2*pad)/area.height*100+'%',borderColor:color,borderWidth:stroke+'px',borderStyle:element.dataset.regionOverlayActive==='1'&&!selected?'dashed':'solid',visibility:hidden?'hidden':'visible'};
        for(const [key,value]of Object.entries(values))if(box.style[key]!==value)box.style[key]=value;
        box._ink=ink;
      }
      scope.querySelectorAll('.'+contentClass).forEach(box=>{if(!active.has(box))box.remove();});
      scope.querySelectorAll('.textLayer').forEach(layer=>{
        const area=layer.getBoundingClientRect();
        for(const group of layer.querySelectorAll(':scope > .'+drawingClass)){
          const old=group.getBoundingClientRect();
          const members=[...layer.querySelectorAll('[data-form-boundary-member]')].map(e=>contentBoxes.get(e)?._ink).filter(b=>b&&b.left<old.right&&b.right>old.left&&b.top<old.bottom&&b.bottom>old.top);
          if(!members.length)continue;
          const l=Math.min(...members.map(b=>b.left))-2,t=Math.min(...members.map(b=>b.top))-2,r=Math.max(...members.map(b=>b.right))+2,b=Math.max(...members.map(b=>b.bottom))+2;
          Object.assign(group.style,{left:(l-area.left)/area.width*100+'%',top:(t-area.top)/area.height*100+'%',width:(r-l)/area.width*100+'%',height:(b-t)/area.height*100+'%'});
        }
      });
    };
    const scan=(scope=root,captureNative=false)=>{
      if(!scope.isConnected)return;
      const mergeFrames=new Map(), pageFrames=new Map();
      for(const span of scope.querySelectorAll('span')){
        const page=span.closest('.page');
        let coveredStar=false;
        if(page&&/^[*＊∗]$/u.test(span.textContent.trim())&&!span.closest('.is-merged,[data-merge-span]')){
          if(!mergeFrames.has(page))mergeFrames.set(page,[...page.querySelectorAll('.is-merged,[data-merge-span]')]
            .map(element=>element.getBoundingClientRect()).filter(rect=>rect.width>0&&rect.height>0));
          const star=span.getBoundingClientRect();
          const x=(star.left+star.right)/2,y=(star.top+star.bottom)/2;
          coveredStar=star.width>0&&star.height>0&&mergeFrames.get(page).some(rect=>x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom);
        }
        if(coveredStar)span.dataset.coveredRequiredStar='1';
        else if(span.dataset.coveredRequiredStar)delete span.dataset.coveredRequiredStar;
        if(!coveredStar&&eligible(span)){
          if(span.dataset.spanBoundary!=='1')span.dataset.spanBoundary='1';
          if(!pageFrames.has(page))pageFrames.set(page,[]);
          pageFrames.get(page).push(measureInkFrame(span));
        }else if(span.dataset.spanBoundary){
          delete span.dataset.spanBoundary;
          maskMergeOverlap(span,{},1,1,[]);
          props.forEach(side=>span.style.removeProperty('--glyph-frame-'+side));
        }
      }
      const obstaclesByPage=new Map();
      pageFrames.forEach((frames,page)=>{
        const obstacles=getGreenFrames(page);
        obstaclesByPage.set(page,obstacles);
        refineBottoms(page,frames,obstacles);
        applyInkFrames(frames,obstacles);
      });
      scope.querySelectorAll('.textLayer').forEach(layer=>{
        const page=layer.closest('.page');
        scanFormFields(layer,pageFrames.get(page),obstaclesByPage.get(page)||[]);
      });
      drawContentFrames(scope,pageFrames,captureNative);
    };
    const schedule=target=>{
      const element=target?.nodeType===3?target.parentElement:target,page=element?.closest?.('.page');
      if(page)dirty.add(page);else all=true;
      if(timer!==null)return;
      timer=setTimeout(()=>{timer=null;if(all)scan();else dirty.forEach(scan);dirty.clear();all=false;},0);
    };
    const observer=new MutationObserver(changes=>{for(const change of changes){
      if(change.type==='childList'&&[...change.addedNodes,...change.removedNodes].every(node=>(node.classList?.contains(drawingClass)||node.classList?.contains(contentClass))))continue;
      if(change.target.classList?.contains(contentClass)||change.target.classList?.contains(drawingClass))continue;
      schedule(change.target);
    }});
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['style','data-region-selected','data-region-overlay-active','data-region-overlay-dragging','data-region-group-active','data-region-keyboard-active','data-pdf-preview','class','data-merge-span','data-pdf-advance-em','data-text-overflow','data-source-appearance','data-original-lines']});
    scan();
    return Object.freeze({formatWidth,resize:resizeFrame,move:moveFrame,rect:element=>contentBoxes.get(element)?.isConnected?contentBoxes.get(element).getBoundingClientRect():null,refresh:(page=root)=>scan(page),capture:(page=root)=>{syncDocument();if([...page.querySelectorAll('.textLayer [data-id]')].some(el=>!el.matches('.is-json-replaced,[data-json-replacement]')&&!savedFrames.get(frameId(el))?.has(frameKey(frameId(el)))))scan(page,true);},freeze:freezeFrames,snapshot:frameSnapshot,restore:restoreFrames,destroy(){observer.disconnect();clearTimeout(timer);dirty.clear();root.querySelectorAll('.'+drawingClass+',.'+contentClass).forEach(box=>box.remove());root.querySelectorAll('[data-content-boundary]').forEach(span=>{delete span.dataset.contentBoundary;delete span.dataset.contentFrame;});root.querySelectorAll('[data-span-boundary],[data-covered-required-star],[data-form-boundary-member]').forEach(span=>{delete span.dataset.spanBoundary;delete span.dataset.coveredRequiredStar;delete span.dataset.formBoundaryMember;maskMergeOverlap(span,{},1,1,[]);props.forEach(side=>span.style.removeProperty('--glyph-frame-'+side));});}});
  }});
