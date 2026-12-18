
/** 蓝色边界仅标记非空、未合并的文字 span；不改变原文本和合并记录。 */

  export const PDFBoundaries =Object.freeze({create:(root, scope)=>{
    const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
    const dirty=new Set();let timer=null,all=false;
    const eligible=span=>!!span.closest('.page')&&!!span.textContent.replace(/[\s\u200B-\u200D\u2060\uFEFF]/gu,'')
      &&!span.closest('.is-merged,[data-merge-span],.edit-cover')&&!span.querySelector('span');
    const drawingClass='pdf-form-boundary';
    const isPart=span=>span.matches('span[data-id]')&&eligible(span)&&!span.matches('.is-json-replaced,[data-text-overflow="1"]');
    const scanFormFields=layer=>{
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
      for(const group of groups){
        const rects=group.map(span=>span.getBoundingClientRect());
        const l=Math.min(...rects.map(r=>r.left)),r=Math.max(...rects.map(r=>r.right));
        const t=Math.min(...rects.map(r=>r.top)),b=Math.max(...rects.map(r=>r.bottom));
        const box=root.ownerDocument.createElement('div');box.className=drawingClass;
        box.setAttribute('aria-hidden','true');
        if(paragraphs.has(group))box.dataset.formParagraph='1';
        Object.assign(box.style,{left:(l-area.left)/area.width*100+'%',top:(t-area.top)/area.height*100+'%',
          width:(r-l)/area.width*100+'%',height:(b-t)/area.height*100+'%'});
        layer.append(box);
      }
    };
    const scan=(scope=root)=>{
      if(!scope.isConnected)return;
      const mergeFrames=new Map();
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
        }else if(span.dataset.spanBoundary)delete span.dataset.spanBoundary;
      }
      scope.querySelectorAll('.textLayer').forEach(scanFormFields);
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
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-merge-span']});
    scan();
    return Object.freeze({refresh:()=>scan(),destroy(){observer.disconnect();clearTimeout(timer);dirty.clear();root.querySelectorAll('.'+drawingClass).forEach(box=>box.remove());root.querySelectorAll('[data-span-boundary],[data-covered-required-star],[data-form-boundary-member]').forEach(span=>{delete span.dataset.spanBoundary;delete span.dataset.coveredRequiredStar;delete span.dataset.formBoundaryMember;});}});
  }});
