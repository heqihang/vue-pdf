/** Split text objects crossing real table dividers before rendering or assigning IDs. */
export const PDFCellText=(()=>{
  const identity=()=>[1,0,0,1,0,0];
  const mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
  const point=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
  const analyze=(operators,OPS)=>{
    let state={matrix:identity(),text:identity(),line:identity(),font:'',size:0,spacing:0,word:0,scale:1,leading:0,rise:0},path=[],cursor=null,start=null;
    const stack=[],edges=[],glyphs=[];
    const segment=(a,b)=>{if(a&&b)path.push([point(state.matrix,...a),point(state.matrix,...b)]);};
    const move=(x,y)=>{state.line=mul(state.line,[1,0,0,1,x,y]);state.text=state.line.slice();};
    const paints=new Set(['stroke','closeStroke','fillStroke','eoFillStroke','closeFillStroke','closeEOFillStroke'].map(name=>OPS[name]).filter(n=>n!==undefined));
    const closes=new Set(['closeStroke','closeFillStroke','closeEOFillStroke'].map(name=>OPS[name]).filter(n=>n!==undefined));
    const ends=new Set(['fill','eoFill','endPath'].map(name=>OPS[name]).filter(n=>n!==undefined));
    for(let i=0;i<operators.fnArray.length;i++){
      const op=operators.fnArray[i],a=operators.argsArray[i];
      if(op===OPS.save)stack.push({...state,matrix:state.matrix.slice(),text:state.text.slice(),line:state.line.slice()});
      else if(op===OPS.restore)state=stack.pop()||state;
      else if(op===OPS.transform)state.matrix=mul(state.matrix,a);
      else if(op===OPS.constructPath){
        let at=0;
        for(const command of a[0]){
          if(command===OPS.rectangle){const [x,y,w,h]=a[1].slice(at,at+4);at+=4;const pts=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];for(let k=0;k<4;k++)segment(pts[k],pts[(k+1)%4]);cursor=start=[x,y];}
          else if(command===OPS.moveTo){cursor=start=a[1].slice(at,at+2);at+=2;}
          else if(command===OPS.lineTo){const next=a[1].slice(at,at+2);at+=2;segment(cursor,next);cursor=next;}
          else if(command===OPS.closePath){segment(cursor,start);cursor=start;}
          else {const count=command===OPS.curveTo?6:4;cursor=a[1].slice(at+count-2,at+count);at+=count;}
        }
      }else if(paints.has(op)){if(closes.has(op))segment(cursor,start);edges.push(...path);path=[];cursor=start=null;}
      else if(ends.has(op)){path=[];cursor=start=null;}
      else if(op===OPS.beginText)state.text=state.line=identity();
      else if(op===OPS.setTextMatrix)state.text=state.line=Array.from(a);
      else if(op===OPS.setFont)[state.font,state.size]=a;
      else if(op===OPS.setCharSpacing)state.spacing=a[0];
      else if(op===OPS.setWordSpacing)state.word=a[0];
      else if(op===OPS.setHScale)state.scale=a[0]/100;
      else if(op===OPS.setLeading)state.leading=-a[0];
      else if(op===OPS.setTextRise)state.rise=a[0];
      else if(op===OPS.moveText)move(a[0],a[1]);
      else if(op===OPS.setLeadingMoveText){state.leading=a[1];move(a[0],a[1]);}
      else if(op===OPS.nextLine)move(0,state.leading);
      else if(op===OPS.showText){
        let advance=0;const m=mul(state.matrix,state.text);
        for(const glyph of a[0]){
          if(typeof glyph==='number'){advance-=glyph*state.size*state.scale/1000;continue;}
          if(!glyph)continue;
          const width=((glyph.width||0)*state.size/1000+state.spacing+(glyph.isSpace?state.word:0))*state.scale;
          const from=point(m,advance,state.rise),to=point(m,advance+width,state.rise);
          if(Math.abs(from[1]-to[1])<.05&&to[0]>from[0])glyphs.push({text:glyph.unicode||'',x:from[0],end:to[0],y:from[1],font:state.font});
          advance+=width;
        }
        state.text=mul(state.text,[1,0,0,1,advance,0]);
      }
    }
    const horizontal=edges.filter(([a,b])=>Math.abs(a[1]-b[1])<.1&&Math.abs(a[0]-b[0])>2).map(([a,b])=>({y:a[1],left:Math.min(a[0],b[0]),right:Math.max(a[0],b[0])}));
    const capped=(x,y)=>horizontal.some(h=>Math.abs(h.y-y)<.5&&h.left<x-1&&h.right>=x-.5)&&horizontal.some(h=>Math.abs(h.y-y)<.5&&h.right>x+1&&h.left<=x+.5);
    const dividers=edges.filter(([a,b])=>Math.abs(a[0]-b[0])<.1&&Math.abs(a[1]-b[1])>3&&capped(a[0],a[1])&&capped(a[0],b[1]))
      .map(([a,b])=>({x:a[0],bottom:Math.min(a[1],b[1]),top:Math.max(a[1],b[1])}));
    return {dividers,glyphs:dividers.length?glyphs.filter(g=>dividers.some(d=>g.y>=d.bottom-.5&&g.y<=d.top+.5)):[]};
  };
  const splitContent=(content,geometry)=>{
    if(!geometry.dividers.length)return content;
    const items=[];
    for(const item of content.items){
      const m=item.transform;
      if(!item.str?.trim()||!m||item.dir==='rtl'||item.vertical||Math.abs(m[1])>.01||Math.abs(m[2])>.01||m[0]<=0){items.push(item);continue;}
      const left=m[4],right=left+item.width,height=Math.abs(m[3]),middle=m[5]+height*.35;
      const cuts=[...new Set(geometry.dividers.filter(d=>d.x>left+.5&&d.x<right-.5&&d.bottom<middle&&d.top>middle).map(d=>d.x))].sort((a,b)=>a-b);
      if(!cuts.length){items.push(item);continue;}
      const glyphs=geometry.glyphs.filter(g=>g.font===item.fontName&&Math.abs(g.y-m[5])<.2&&g.x>=left-.2&&g.end<=right+.5).sort((a,b)=>a.x-b.x);
      const chars=glyphs.flatMap((g,index)=>[...g.text].map((text,k,all)=>({text,x:g.x+(g.end-g.x)*k/all.length,end:g.x+(g.end-g.x)*(k+1)/all.length,glyph:index})));
      // Unknown encodings, ligatures or geometry must not cause missing text.
      if(chars.map(c=>c.text).join('').replace(/\s/gu,'')!==item.str.replace(/\s/gu,'')){items.push(item);continue;}
      const groups=[];let group=[];
      for(const char of chars){
        const column=cuts.filter(x=>x<=((char.x+char.end)/2)).length;
        if(group.length&&group[0].column!==column){groups.push(group);group=[];}
        group.push({...char,column});
      }
      if(group.length)groups.push(group);
      const parts=groups.map(part=>{while(part.length&&/\s/u.test(part[0].text))part.shift();while(part.length&&/\s/u.test(part.at(-1).text))part.pop();return part;}).filter(part=>part.length);
      if(parts.length<2||parts.some(part=>cuts.some(x=>part[0].x<x-.2&&part.at(-1).end>x+.2))){items.push(item);continue;}
      // Split only between glyphs; never bisect a glyph lying on a rule.
      if(parts.some(part=>part.some(c=>cuts.some(x=>c.x<x-.2&&c.end>x+.2)))){items.push(item);continue;}
      parts.forEach((part,index)=>items.push({...item,str:part.map(c=>c.text).join(''),transform:[...m.slice(0,4),part[0].x,m[5]],width:part.at(-1).end-part[0].x,hasEOL:index===parts.length-1&&item.hasEOL}));
    }
    return {...content,items};
  };
  const installed=new WeakSet(),pages=new WeakSet();
  const install=(doc,OPS)=>{
    if(installed.has(doc))return doc;installed.add(doc);
    const originalGetPage=doc.getPage.bind(doc);
    doc.getPage=number=>originalGetPage(number).then(page=>{
      if(pages.has(page))return page;pages.add(page);
      const stream=page.streamTextContent.bind(page),cache=new Map();let geometry;
      const read=options=>{
        const key=JSON.stringify([!!options.includeMarkedContent,!!options.disableNormalization]);
        if(!cache.has(key))cache.set(key,(async()=>{
          const reader=stream(options).getReader(),content={items:[],styles:Object.create(null),lang:null};
          try{for(;;){const {value,done}=await reader.read();if(done)break;content.items.push(...value.items);Object.assign(content.styles,value.styles);content.lang??=value.lang;}}finally{reader.releaseLock();}
          geometry??=page.getOperatorList().then(ops=>analyze(ops,OPS)).catch(error=>{console.warn('无法读取表格分隔线，保留原文字结构。',error);return {dividers:[],glyphs:[]};});
          return splitContent(content,await geometry);
        })().catch(error=>{cache.delete(key);throw error;}));
        return cache.get(key);
      };
      page.getTextContent=(options={})=>read(options);
      page.streamTextContent=(options={})=>new ReadableStream({async start(controller){try{controller.enqueue(await read(options));controller.close();}catch(error){try{controller.error(error);}catch{}}}});
      return page;
    });
    return doc;
  };
  return Object.freeze({install,analyze,splitContent});
})();
