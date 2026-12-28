/** 以原始几何位置及版式角色识别重复组合；文案仅作辅助，目标文字始终保留。 */
const contentKey=text=>String(text??'').normalize('NFKC').replace(/[\u200b\ufeff\u00ad]/g,'')
  .replace(/\s+/gu,' ').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1').replace(/[\s_]+$/u,'').trim().toLowerCase();
const validRow=row=>row.anchor&&Number.isFinite(row.anchor.x)&&Number.isFinite(row.anchor.y);
const basicRole=(a,b)=>{
  if(!a.role||!b.role)return true;
  const angle=Math.abs((a.role.angle||0)-(b.role.angle||0))%(Math.PI*2);
  return a.role.kind===b.role.kind&&Math.min(angle,Math.PI*2-angle)<.06;
};
const sameCell=(a,b)=>['left','right','top','bottom'].every(key=>Math.abs(a[key]-b[key])<1);
const cellTopology=pairs=>{
  for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){
    const [a,b,c,d]=[pairs[i].template.role?.cell,pairs[j].template.role?.cell,pairs[i].row.role?.cell,pairs[j].row.role?.cell];
    if(a&&b&&c&&d&&sameCell(a,b)!==sameCell(c,d))return false;
  }
  return true;
};
const structuralRole=(a,b)=>{
  const x=a.role,y=b.role;
  if(!x||!y||!basicRole(a,b)||!(x.size>0)||!(y.size>0)||Math.abs(x.size-y.size)>Math.max(.6,x.size*.12))return false;
  if(!!x.cell!==!!y.cell)return false;
  if(x.cell){
    for(const [start,end,ratio]of [['left','right',.1],['top','bottom',.25]]){
      const length=x.cell[end]-x.cell[start],other=y.cell[end]-y.cell[start];
      if(Math.abs(length-other)>Math.max(4,length*ratio))return false;
    }
  }else if(Math.abs((x.lines||1)-(y.lines||1))>1)return false;
  return true;
};
export const PDFRegionGroup=Object.freeze({
  key:contentKey,
  // 同文单选必须属于相同版式槽位；仅文字相同不能证明是同一区域。
  sameRegion(a,b){
    if(!validRow(a)||!validRow(b)||!structuralRole(a,b))return false;
    const x=a.role?.region,y=b.role?.region;
    if(!x||!y)return false;
    if(Math.abs(x.x-y.x)>.018||Math.abs(x.y-y.y)>.045)return false;
    if(!!x.cell!==!!y.cell)return false;
    if(x.cell){
      for(const [key,tolerance]of [['left',.018],['right',.018],['top',.045],['bottom',.045]])
        if(Math.abs(x.cell[key]-y.cell[key])>tolerance)return false;
    }
    return true;
  },
  // 单选也保留原始同排上下文；只用于定位，不扩大实际修改范围。
  context(id,rows){
    const source=rows.find(row=>row.id===id);
    if(!source||!validRow(source))return [];
    const size=source.role?.size||12;
    const line=rows.filter(row=>validRow(row)&&basicRole(source,row)
      &&Math.abs(row.anchor.y-source.anchor.y)<=Math.max(2,size*.25)
      &&(!source.role?.cell||row.role?.cell&&sameCell(source.role.cell,row.role.cell)))
      .sort((a,b)=>a.anchor.x-b.anchor.x);
    const index=line.findIndex(row=>row.id===id);if(index<0)return [];
    const connected=(a,b)=>b.anchor.x-a.anchor.x-(a.role?.width||a.role?.size||12)<=Math.max(12,size*2);
    let start=index,end=index;
    while(start>0&&index-start<8&&connected(line[start-1],line[start]))start--;
    while(end+1<line.length&&end-index<8&&connected(line[end],line[end+1]))end++;
    const result=line.slice(start,end+1);
    return result.length>1?result:[];
  },
  analyze(templates,rows,tolerance=4){
    const reasons=new Map(),groups=PDFRegionGroup.match(templates,rows,tolerance,reasons);
    return {groups,reasons:Object.fromEntries(reasons)};
  },
  match(templates,rows,tolerance=4,reasons=null){
    if(templates.length<2||templates.some(row=>!validRow(row)))return [];
    templates=templates.map(row=>({...row,key:contentKey(row.key)}));
    rows=rows.filter(validRow).map(row=>({...row,key:contentKey(row.key)}));
    const byKey=new Map(),grid=new Map(),step=Math.max(1,tolerance),cellKey=(x,y)=>`${x},${y}`;
    for(const row of rows){
      if(!byKey.has(row.key))byKey.set(row.key,[]);byKey.get(row.key).push(row);
      const key=cellKey(Math.floor(row.anchor.x/step),Math.floor(row.anchor.y/step));
      if(!grid.has(key))grid.set(key,[]);grid.get(key).push(row);
    }
    // 空间索引只访问预期位置附近的区域，避免任意文案匹配退化成全页两两比较。
    const nearby=(x,y)=>{
      const result=[],gx=Math.floor(x/step),gy=Math.floor(y/step);
      for(let i=gx-1;i<=gx+1;i++)for(let j=gy-1;j<=gy+1;j++)result.push(...grid.get(cellKey(i,j))||[]);
      return result;
    };
    const origin=[...templates].sort((a,b)=>(byKey.get(a.key)?.length||Infinity)-(byKey.get(b.key)?.length||Infinity))[0];
    const proposals=new Map();
    for(const anchor of rows){
      // 诊断只统计与源锚点同文的候选位置，不能将全页无关文字计为漏配。
      const reject=code=>{if(reasons&&anchor.key===origin.key)reasons.set(code,(reasons.get(code)||0)+1);};
      if(anchor.key!==origin.key&&!basicRole(origin,anchor))continue;
      const choices=templates.map(template=>{
        const x=anchor.anchor.x+template.anchor.x-origin.anchor.x,y=anchor.anchor.y+template.anchor.y-origin.anchor.y;
        return {template,options:(template.id===origin.id?[anchor]:nearby(x,y))
          .map(row=>({row,distance:Math.hypot(row.anchor.x-x,row.anchor.y-y),exact:row.key===template.key}))
          .filter(item=>item.distance<=tolerance&&(item.exact||basicRole(template,item.row)))
          .sort((a,b)=>a.distance-b.distance||Number(b.exact)-Number(a.exact))};
      });
      if(choices.some(choice=>!choice.options.length)){reject('missing');continue;}
      choices.sort((a,b)=>a.options.length-b.options.length);
      const used=new Set(),pairs=[];let ambiguous=false;
      for(const {template,options}of choices){
        const candidates=options.filter(({row})=>!used.has(row.id)),first=candidates[0],second=candidates[1];
        if(!first)break;
        if(second&&Math.abs(second.distance-first.distance)<.25&&first.exact===second.exact){ambiguous=true;break;}
        used.add(first.row.id);pairs.push({template,...first});
      }
      if(pairs.length!==templates.length){reject(ambiguous?'ambiguous':'missing');continue;}
      if(!cellTopology(pairs)||pairs.some(pair=>pair.template.role&&pair.row.role&&!structuralRole(pair.template,pair.row))){reject('structure');continue;}
      const exactCount=pairs.filter(pair=>pair.exact).length,anchors=new Set(pairs.filter(pair=>pair.exact).map(pair=>pair.template.key));
      const fullStructure=pairs.every(pair=>structuralRole(pair.template,pair.row))
        &&(templates.length>=3||templates.every(row=>row.role?.cell));
      if(exactCount!==templates.length&&anchors.size<2&&!fullStructure){reject('structure');continue;}
      const proposal={pairs,exactCount,distance:pairs.reduce((sum,pair)=>sum+pair.distance,0)},key=[...used].sort().join('|'),old=proposals.get(key);
      if(!old||proposal.exactCount>old.exactCount||proposal.exactCount===old.exactCount&&proposal.distance<old.distance)proposals.set(key,proposal);
    }
    // 文案相同的完整组合优先；每个目标只归属于一个组合。
    const consumed=new Set(),groups=[];
    for(const {pairs}of [...proposals.values()].sort((a,b)=>b.exactCount-a.exactCount||a.distance-b.distance)){
      if(pairs.some(pair=>consumed.has(pair.row.id)))continue;
      for(const pair of pairs)consumed.add(pair.row.id);
      groups.push(pairs.map(({template,row})=>({sourceId:template.id,targetId:row.id,variable:row.key!==template.key})));
    }
    return groups;
  }
});
