/** 框选使用可见边框，不使用可能更宽的透明文字布局盒。 */
export const PDFRegionHit=Object.freeze({
  rect(element,css,visible=false){
    if(visible&&element.dataset.contentFrame){
      try{const [x,y,width,height]=JSON.parse(element.dataset.contentFrame),raw=element.getBoundingClientRect();
        if([x,y,width,height].every(Number.isFinite)&&width>0&&height>0)return {left:raw.left+x,top:raw.top+y,right:raw.left+x+width,bottom:raw.top+y+height,width,height};
      }catch{}
    }
    const raw=element.getBoundingClientRect(),match=/^matrix\(([^)]+)\)$/.exec(css.transform||'');
    const m=match?match[1].split(',').map(Number):[1,0,0,1,0,0];
    if(!m.every(Number.isFinite))return raw;
    const [a,b,c,d]=m,sx=Math.hypot(a,b)||1,sy=Math.hypot(c,d)||1;
    const w=parseFloat(css.width)||raw.width/sx,h=parseFloat(css.height)||raw.height/sy;
    const length=(value,total,fallback)=>value.trim()?parseFloat(value)*(value.trim().endsWith('%')?total/100:1):fallback;
    const custom=element.dataset.regionCustom==='1';
    const left=custom?0:length(css.getPropertyValue('--span-boundary-left'),w,0),width=custom?w:length(css.getPropertyValue('--span-boundary-width'),w,w);
    const originX=raw.left-Math.min(0,a*w,c*h,a*w+c*h),originY=raw.top-Math.min(0,b*w,d*h,b*w+d*h);
    const top=length(css.getPropertyValue('--span-boundary-top'),h,-2);
    const bottom=h+length(css.getPropertyValue('--region-frame-bottom-gap'),h,0);
    const points=[[left,top],[left+width,top],[left,bottom],[left+width,bottom]].map(([x,y])=>({x:originX+a*x+c*y,y:originY+b*x+d*y}));
    const x0=Math.min(...points.map(p=>p.x)),x1=Math.max(...points.map(p=>p.x)),y0=Math.min(...points.map(p=>p.y)),y1=Math.max(...points.map(p=>p.y));
    return {left:x0,right:x1,top:y0,bottom:y1,width:x1-x0,height:y1-y0};
  },
  contains(rect,x,y){
    return rect.width>0&&rect.height>0&&x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
  },
  intersects(rect,box){
    const width=Math.min(rect.right,box.right)-Math.max(rect.left,box.left),height=Math.min(rect.bottom,box.bottom)-Math.max(rect.top,box.top);
    return width>=Math.min(2,rect.width/2)&&height>=Math.min(2,rect.height/2);
  }
});

