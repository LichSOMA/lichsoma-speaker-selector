// Embed complete local files only. Ranges choose faces, never individual glyphs.
const base = new URL('../fonts/', import.meta.url);
const titleSelector = '.message-sender,[data-lichsoma-font="header"],[data-lichsoma-font="title"],.lqt-title';

export function collectArchiveText(root, usage) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for(let node; (node=walker.nextNode());) {
    const parent = node.parentElement;
    if (!parent || parent.closest('script,style,template,noscript')) continue;
    const target = parent.closest(titleSelector) ? usage.title : usage.body;
    const dice=parent.closest('.lichsoma-core-dice') &&
      (parent.closest('.dice-total') ? (usage.total ??= new Set()) : (usage.dice ??= new Set()));
    for (const ch of node.data) {
      target.add(ch);
      if(dice) dice.add(ch);
    }
  }
}

async function asset(path) {
  const response = await fetch(new URL(path,base));
  if (!response.ok) throw Error('Missing archive font asset '+path);
  return response;
}
function dataURL(bytes,type) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(new Blob([bytes],{type}));
  });
}
function codepoints(chars,range) {
  const intervals=Array.from(range.matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/gi),
    ([,a,b])=>[parseInt(a,16),parseInt(b||a,16)]);
  return Array.from(chars,c=>c.codePointAt(0)).filter(n=>n>=32 &&
    (!intervals.length||intervals.some(([a,b])=>a<=n&&n<=b)));
}
const headings = {
  'orbital':'LSConsole', detective:'LSDetective', neon:'LSNeon',
  'gothic-horror':'LichRoh, LichBoku, LichBakudai',
  'fantasy':'LSAstral, var(--ls-astral-han)'
};

export async function embedArchiveFonts(css,theme,usage,systemId) {
  const terminal=theme==='terminal-green'||theme==='terminal-red';
  const body='LSSReading, LSSHan, LSSReadingJP, sans-serif';
  const title=(terminal?'LSSTerminal, ':headings[theme]?headings[theme]+', ':'')+body;
  const all=new Set([...usage.body,...usage.title]);
  const rules=[], notices=new Set(), embedded=[];
  function extract(source,folder='') {
    return source.replace(/@font-face\s*\{[^{}]*\}/gi,rule=>{
      const file=rule.match(/url\("(?:\.\.\/fonts\/|\.\/)?([\w/-]+\.(?:woff2?|ttf|otf))"\)/)?.[1];
      if(!file)return rule;
      const family=rule.match(/font-family:\s*([\w-]+)/)?.[1];
      const reading=['LSSReading','LSSReadingJP','LSSHan'].includes(family);
      if(!reading && folder!=='astral/' && !(terminal && family==='LSSTerminal') &&
         !headings[theme]?.split(', ').includes(family))return '';
      const range=rule.match(/unicode-range:\s*([^;}]+)/i)?.[1]||'';
      const points=codepoints(reading||family==='LSSTerminal'?all:usage.title,range);
      if(points.length)rules.push({rule,path:folder+file});
      return '';
    });
  }
  if(!terminal) {
    const dice = new Set();
    if(usage.dice?.size) dice.add(systemId==='dnd5e'?'Roboto':'Signika');
    if(usage.total?.size) dice.add('Signika');
    for(const name of dice) {
      const path='archive/'+name+'.ttf';
      const weight=name==='Signika'?'300 700':'400';
      const rule='@font-face{font-family:LSSDice;src:url("'+path+'");font-weight:'+weight+';}';
      rules.push({rule,path});
    }
  }
  let result=extract(css.replace(/@import\s+url\("\.\.\/(?:lichsoma-theme-tokens|fonts\/astral\/astral)\.css"\);/g,''));
  const failures=[];
  // Read the same ranges and font files as the chat window, without importing live styles.
  try {
    extract(await (await asset('../styles/chat-reading.css')).text());
    extract(await (await asset('reading/han.css')).text(),'reading/');
  } catch(error){ failures.push(error); }
  async function embed({rule,path},licenses) {
    const original=path==='titles/roh.ttf';
    // Do not transform Roh Hoe-chan. Its redistribution terms require the original bytes.
    const roboto=path==='archive/Roboto.ttf';
    const license=roboto?'archive/Roboto-Apache.txt':path==='reading/NotoSansCJKkr-Regular.otf'?'reading/Noto-OFL.txt':path.startsWith('astral/')?'astral/licenses.txt':
      path.replace(/(\.woff2?|\.ttf|\.otf)$/,'').replace(/Variable$|-Bold$|-Black$/,'')+
      (path.startsWith('titles/')?'.txt':'-OFL.txt');
    if(!licenses.has(license))licenses.set(license,await (await asset(license)).text());
    const text=licenses.get(license);
    if(!text || (!original&&!(roboto?/Apache License\s+Version 2\.0/i:/SIL OPEN FONT LICENSE/i).test(text)))throw Error('Missing license '+license);

    const bytes=await (await asset(path)).arrayBuffer();
    const type=path.endsWith('.otf')?'font/otf':path.endsWith('.ttf')?'font/ttf':'font/woff2';
    const url=await dataURL(bytes,type);
    notices.add(text);
    embedded.push(rule.replace(/url\("[^"]+"\)(?:\s*format\("[^"]+"\))?/,()=> 'url("'+url+'")'));
  }
  if(theme==='fantasy'){
    try {result+='\n'+extract(await (await asset('astral/astral.css')).text(),'astral/');}
    catch(error){failures.push(error);}
  }
  const licenses=new Map();
  for(const face of rules){
    try {await embed(face,licenses);}
    catch(error){
      failures.push([face.path,error]);
    }
  }
  if(failures.length){
    console.warn('[lichsoma-speaker-selector] Incomplete archive fonts',failures);
    globalThis.ui?.notifications?.warn?.(game.i18n.localize('SPEAKERSELECTOR.ChatLogExport.Warning.FontFallback'));
  }
  const credit=[...notices].join('\n').replaceAll('*/','* /').replace(/<\/style/gi,'< /style');
  return result+'\n/* Complete embedded fonts. Original notices and applicable licenses follow.\n'+credit+' */\n'+embedded.join('\n')+
    '\nbody.lichsoma-chat-log-export{--lss-reading:'+body+';--lss-heading:'+title+';--lss-archive-body:'+body+';--font-primary:'+body+';font-family:'+body+'}'+
    '\nbody.lichsoma-chat-log-export :is(.log-title,#chat-log .message-sender,[data-lichsoma-font="header"],[data-lichsoma-font="title"]){--lss-name-tail:'+title+';font-family:var(--lss-name-tail)}';
}