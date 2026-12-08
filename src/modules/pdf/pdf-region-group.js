/** 按完整内容及原始相对位置寻找组合；不使用调整后的边框，避免移动后匹配失效。 */
// 同文匹配忽略排版空白、英文大小写、全半角及末尾分隔下划线；保留数字及正文差异。
const contentKey=text=>String(text??'').normalize('NFKC').replace(/[\u200b\ufeff\u00ad]/g,'')
  .replace(/\s+/gu,' ').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1').replace(/[\s_]+$/u,'').trim().toLowerCase();
// 仅组合匹配使用编号结构；单个区域的同文匹配仍严格保留数字。
const numberShape=text=>{
  const key=contentKey(text);
  return key.length<=48&&/\p{Nd}/u.test(key)?key.replace(/\p{Nd}+/gu,'#'):null;
};
export const PDFRegionGroup=Object.freeze({
  key:contentKey,
  numberShape,
  match(templates,rows,tolerance=4){
    if(templates.length<2)return [];
    templates=templates.map(row=>({...row,key:contentKey(row.key)}));
    rows=rows.map(row=>({...row,key:contentKey(row.key)}));
    const byKey=new Map(),byShape=new Map();
    for(const row of rows){
      if(!row.anchor||!Number.isFinite(row.anchor.x)||!Number.isFinite(row.anchor.y))continue;
      if(!byKey.has(row.key))byKey.set(row.key,[]);
      byKey.get(row.key).push(row);
      const shape=numberShape(row.key);
      if(shape){if(!byShape.has(shape))byShape.set(shape,[]);byShape.get(shape).push(row);}
    }
    // 至少两种不含数字的固定文字同时匹配且相对位置一致，才允许编号值不同。
    const fixed=templates.filter(row=>!numberShape(row.key));
    const allowVariables=new Set(fixed.map(row=>row.key)).size>=2;
    const candidatesFor=template=>allowVariables&&numberShape(template.key)?byShape.get(numberShape(template.key))||[]:byKey.get(template.key)||[];
    const origin=[...(allowVariables?fixed:templates)].sort((a,b)=>(byKey.get(a.key)?.length||0)-(byKey.get(b.key)?.length||0))[0];
    const consumed=new Set(),groups=[];
    const anchors=[...(byKey.get(origin.key)||[])].sort((a,b)=>a.anchor.y-b.anchor.y||a.anchor.x-b.anchor.x);
    for(const anchor of anchors){
      if(consumed.has(anchor.id))continue;
      const choices=templates.map(template=>({template,rows:(template.id===origin.id?[anchor]:candidatesFor(template))
        .filter(row=>!consumed.has(row.id))
        .map(row=>({row,distance:Math.hypot(row.anchor.x-anchor.anchor.x-template.anchor.x+origin.anchor.x,row.anchor.y-anchor.anchor.y-template.anchor.y+origin.anchor.y)}))
        .filter(item=>item.distance<=tolerance).sort((a,b)=>a.distance-b.distance)}));
      if(choices.some(choice=>!choice.rows.length))continue;
      choices.sort((a,b)=>a.rows.length-b.rows.length);
      const used=new Set(),pairs=[];
      for(const {template,rows:options}of choices){
        const candidates=options.filter(({row})=>!used.has(row.id));
        // 对无法唯一定位的重叠同名文字采取保守策略，避免同步到错误位置。
        if(!candidates.length||candidates[1]&&Math.abs(candidates[1].distance-candidates[0].distance)<.25)break;
        const row=candidates[0].row;used.add(row.id);pairs.push({sourceId:template.id,targetId:row.id,variable:row.key!==template.key});
      }
      if(pairs.length!==templates.length)continue;
      for(const id of used)consumed.add(id);
      groups.push(pairs);
    }
    return groups;
  }
});
