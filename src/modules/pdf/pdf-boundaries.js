
/** 蓝色边界仅标记非空、未合并的文字 span；不改变原文本和合并记录。 */

  export const PDFBoundaries =Object.freeze({create:(root, scope)=>{
    const { document, window, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, MutationObserver } = scope;
    const dirty=new Set();let timer=null,all=false;
    const eligible=span=>!!span.closest('.page')&&!!span.textContent.replace(/[\s\u200B-\u200D\u2060\uFEFF]/gu,'')
      &&!span.closest('.is-merged,[data-merge-span],.edit-cover')&&!span.querySelector('span');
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
    };
    const schedule=target=>{
      const element=target?.nodeType===3?target.parentElement:target,page=element?.closest?.('.page');
      if(page)dirty.add(page);else all=true;
      if(timer!==null)return;
      timer=setTimeout(()=>{timer=null;if(all)scan();else dirty.forEach(scan);dirty.clear();all=false;},0);
    };
    const observer=new MutationObserver(changes=>{for(const change of changes)schedule(change.target);});
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-merge-span']});
    scan();
    return Object.freeze({refresh:()=>scan(),destroy(){observer.disconnect();clearTimeout(timer);dirty.clear();root.querySelectorAll('[data-span-boundary],[data-covered-required-star]').forEach(span=>{delete span.dataset.spanBoundary;delete span.dataset.coveredRequiredStar;});}});
  }});
