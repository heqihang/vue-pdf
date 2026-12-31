/** 按原始几何位置及内容识别重复组合；多选必须逐项同文，目标文字始终保留。 */
const contentKey=text=>String(text??'').normalize('NFKC').replace(/[\u200b\ufeff\u00ad]/g,'')
  .replace(/\s+/gu,' ').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1').replace(/[\s_]+$/u,'').trim().toLowerCase().replace(/^[*＊∗]\s*(?=indicates a required field$)/u,'');
const exactKey=text=>String(text??'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/\s+/gu,' ').trim();
// Fuzzy matching is limited to a few character edits, never a wildcard
// for arbitrary text in the same cell. Multi-selection does not use it.
const similarText=(a,b)=>{
  a=contentKey(a);b=contentKey(b);
  if(!a||!b)return false;
  if(a===b)return true;
  const x=Array.from(a),y=Array.from(b),length=Math.max(x.length,y.length);
  // Same-format identifiers may differ in up to three digit positions.
  // Literal text and separators must stay identical; multi-select stays exact.
  if(x.length===y.length&&/[0-9]/.test(a)&&a.replace(/[0-9]/g,'#')===b.replace(/[0-9]/g,'#')){
    let changed=0;
    for(let i=0;i<x.length;i++)if(x[i]!==y[i]&&++changed>3)return false;
    return true;
  }
  if(Math.min(x.length,y.length)<4)return false;
  const limit=Math.min(3,Math.max(1,Math.floor(length*.15)));
  if(Math.abs(x.length-y.length)>limit)return false;
  let start=0,endX=x.length,endY=y.length;
  while(start<endX&&start<endY&&x[start]===y[start])start++;
  while(endX>start&&endY>start&&x[endX-1]===y[endY-1]){endX--;endY--;}
  const left=x.slice(start,endX),right=y.slice(start,endY);
  if(!left.length||!right.length)return Math.max(left.length,right.length)<=limit;
  let previous=Array(right.length+1).fill(limit+1),next=Array(right.length+1).fill(limit+1);
  for(let j=0;j<=Math.min(right.length,limit);j++)previous[j]=j;
  for(let i=1;i<=left.length;i++){
    const low=Math.max(1,i-limit),high=Math.min(right.length,i+limit);
    next[0]=i;if(low>1)next[low-1]=limit+1;if(high<right.length)next[high+1]=limit+1;
    let minimum=limit+1;
    for(let j=low;j<=high;j++){
      next[j]=Math.min(previous[j]+1,next[j-1]+1,previous[j-1]+(left[i-1]===right[j-1]?0:1));
      minimum=Math.min(minimum,next[j]);
    }
    if(minimum>limit)return false;
    [previous,next]=[next,previous];
  }
  return previous[right.length]<=limit;
};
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
// Header text may have different lengths and indentation inside identical cells.
const headerSlot=row=>row.role?.cell&&row.role?.region?.y<.2
  &&row.role.cell.bottom-row.role.cell.top<65;
const slotAnchor=row=>headerSlot(row)?{...row,anchor:{x:(row.role.cell.left+row.role.cell.right)/2,y:(row.role.cell.top+row.role.cell.bottom)/2}}:row;
const structuralRole=(a,b,{allowExtendedCell=false}={})=>{
  const x=a.role,y=b.role;
  if(!x||!y||!basicRole(a,b)||!(x.size>0)||!(y.size>0)||Math.abs(x.size-y.size)>Math.max(.6,x.size*.12))return false;
  if(!!x.cell!==!!y.cell)return false;
  if(x.cell){
    for(const [start,end,ratio]of (allowExtendedCell?[['left','right',.1]]:[['left','right',.1],['top','bottom',.25]])){
      const length=x.cell[end]-x.cell[start],other=y.cell[end]-y.cell[start];
      if(Math.abs(length-other)>Math.max(4,length*ratio))return false;
    }
  }else if(Math.abs((x.lines||1)-(y.lines||1))>1)return false;
  return true;
};
export const PDFRegionGroup=Object.freeze({
  key:contentKey,
  similarText,
  single(template,rows){return rows.filter(row=>similarText(template.text??template.key,row.text??row.key)&&PDFRegionGroup.sameRegion(template,row));},
  // 同文单选必须属于相同版式槽位；仅文字相同不能证明是同一区域。
  sameRegion(a,b){
    if(!validRow(a)||!validRow(b))return false;
    const required=value=>String(value||'').replace(/^[*＊∗\s]+/u,'').trim();
    if(required(a.key)==='indicates a required field'&&required(b.key)==='indicates a required field'){
      const x=a.role?.region,y=b.role?.region;
      return !!x&&!!y&&x.x<.3&&y.x<.3&&Math.abs(x.x-y.x)<.025
        &&Math.abs((a.role?.size||0)-(b.role?.size||0))<1;
    }
    if(!structuralRole(a,b,{allowExtendedCell:true}))return false;
    const x=a.role?.region,y=b.role?.region;
    if(!x||!y)return false;
    const footer=a.key===b.key&&x.y>.65&&y.y>.65&&!x.cell&&!y.cell;
    if(Math.abs(x.x-y.x)>.018||!footer&&Math.abs(x.y-y.y)>.045)return false;
    if(!!x.cell!==!!y.cell)return false;
    if(x.cell){
      // Later fields can extend the enclosing cell downward. Match the
      // same original text slot and cell top/sides, not that unrelated bottom.
      for(const [key,tolerance]of [['left',.018],['right',.018],['top',.045]])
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
  analyze(templates,rows,tolerance=4,{strictContent=true}={}){
    const reasons=new Map(),groups=PDFRegionGroup.match(templates,rows,tolerance,reasons,strictContent);
    return {groups,reasons:Object.fromEntries(reasons)};
  },
  match(templates,rows,tolerance=4,reasons=null,strictContent=true){
    if(templates.length<2||templates.some(row=>!validRow(row)))return [];
    if(strictContent)tolerance=Math.min(tolerance,.5); // PDF coordinate rounding only.
    const prepare=row=>{const item={...row,key:strictContent?exactKey(row.text??row.key):contentKey(row.key)};return strictContent?item:slotAnchor(item);};
    templates=templates.map(prepare);
    rows=rows.filter(validRow).map(prepare);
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
      if(strictContent?(anchor.key!==origin.key||Math.hypot(anchor.anchor.x-origin.anchor.x,anchor.anchor.y-origin.anchor.y)>tolerance):(anchor.key!==origin.key&&!basicRole(origin,anchor)))continue;
      const choices=templates.map(template=>{
        const x=strictContent?template.anchor.x:anchor.anchor.x+template.anchor.x-origin.anchor.x,y=strictContent?template.anchor.y:anchor.anchor.y+template.anchor.y-origin.anchor.y;
        return {template,options:(template.id===origin.id?[anchor]:nearby(x,y))
          .map(row=>({row,distance:Math.hypot(row.anchor.x-x,row.anchor.y-y),exact:row.key===template.key}))
          .filter(item=>item.distance<=tolerance&&(strictContent?item.exact: item.exact||basicRole(template,item.row)))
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

