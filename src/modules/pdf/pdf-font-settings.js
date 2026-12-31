/** JSON 导入自动统一字体；保留旧工程字体设置的读取兼容性。 */
const createFontSettings = () => {
  const defaults=()=>({enabled:false,chinese:'simsun',other:'nsimsun',allText:false});
  const automatic=()=>({enabled:true,chinese:'times-new-roman',other:'times-new-roman',allText:true});
  const valid=key=>['simsun','nsimsun','sans-serif','times-new-roman'].includes(key);
  let state=defaults();
  return Object.freeze({
    get enabled(){return state.enabled;},get chinese(){return state.chinese;},get other(){return state.other;},get allText(){return state.allText;},
    snapshot:()=>({...state}),automatic,
    restore:value=>{if(!value||!valid(value.chinese)||!valid(value.other))throw new Error('无效的字体设置');state={enabled:!!value.enabled,chinese:value.chinese,other:value.other,allText:!!value.allText};},
    choose:async()=>automatic(),reset:()=>{state=defaults();}
  });
};
export const PDFFontSettings=Object.freeze({create:createFontSettings});
