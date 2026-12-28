
/** 蓝色边界仅标记非空、未合并的文字 span；不改变原文本和合并记录。 */

  export const PDFBoundaries =Object.freeze({create:(root, scope)=>{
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
    const scan=(scope=root)=>{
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
    };
    const schedule=target=>{
      const element=target?.nodeType===3?target.parentElement:target,page=element?.closest?.('.page');
      if(page)dirty.add(page);else all=true;
      if(timer!==null)return;
      timer=setTimeout(()=>{timer=null;if(all)scan();else dirty.forEach(scan);dirty.clear();all=false;},0);
    };
    const observer=new MutationObserver(changes=>{for(const change of changes){
      if(change.type==='childList'&&[...change.addedNodes,...change.removedNodes].every(node=>node.classList?.contains(drawingClass)))continue;
      schedule(change.target);
    }});
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-merge-span','data-pdf-advance-em','data-text-overflow','data-source-appearance','data-original-lines']});
    scan();
    return Object.freeze({refresh:(page=root)=>scan(page),destroy(){observer.disconnect();clearTimeout(timer);dirty.clear();root.querySelectorAll('.'+drawingClass).forEach(box=>box.remove());root.querySelectorAll('[data-span-boundary],[data-covered-required-star],[data-form-boundary-member]').forEach(span=>{delete span.dataset.spanBoundary;delete span.dataset.coveredRequiredStar;delete span.dataset.formBoundaryMember;maskMergeOverlap(span,{},1,1,[]);props.forEach(side=>span.style.removeProperty('--glyph-frame-'+side));});}});
  }});
