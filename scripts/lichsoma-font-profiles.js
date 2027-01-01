import {inspectFontCSS} from './lichsoma-font-validation.js';
import {extractWebfontPresentation} from './lichsoma-shared-utils.js';

export const ID='lichsoma-speaker-selector';
export const KEY='fontProfilesV1';
export const inherits={header:'message',title:'header',body:'message',dice:'message',narrator:'message'};
export const slots=['base','ko','en','ja','han'];
const roles=['message', ...Object.keys(inherits)];
const old={message:'chatMessage',header:'chatHeader',dice:'chatDice',narrator:'narrator'};
export const sizes={message:15,header:20,narrator:18};
export function readProfiles(get=k=>game.settings.get(ID,k)){
    const saved=get(KEY)||{};
    const result={ruby:saved.ruby??60};
    for(const role of roles){
        const key=old[role], base=key?get(key+'WebfontCSS')||'':'';
        result[role]={base,inherit:!!inherits[role]&&!base,
            size:sizes[role]?get(key+'FontSize')||sizes[role]:0,...saved[role]};
    }
    return result;
}

// Route characters independently, including in ruby and partially revealed dialogue.
// Numbers, punctuation and unassigned scripts stay in the role's base font.
const token=/(?:\p{Script=Hangul}\p{M}*)+|(?:[A-Za-z]\p{M}*)+|(?:[\p{Script=Han}々〆]\p{M}*)+|(?:[\p{Script=Katakana}\p{Script=Hiragana}ーｰﾞﾟ]\p{M}*)+/gu;
export function runs(text){
    const parts=[];
    let end=0;
    for(const match of text.matchAll(token)){
        if(match.index>end)parts.push([text.slice(end,match.index),'']);
        const value=match[0];
        const kind=/^\p{Script=Hangul}/u.test(value)?'ko':/^[A-Za-z]/.test(value)?'en':/^[\p{Script=Han}々〆]/u.test(value)?'han':'ja';
        parts.push([value,kind]);
        end=match.index+value.length;
    }
    if(end<text.length)parts.push([text.slice(end),'']);
    return parts;
}

export function slotCSS(item,key){
    return item[key==='han'&&item.hanSameAsJa?'ja':key] || '';
}

// Keep named webfonts ahead of generic fallbacks, including names with quoted commas.
function fontStack(isName,archive,...families){
    const names=new Set(),generics=new Set();
    for(const family of families){
        for(const part of family?.match(/(?:[^,"']|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')+/g)??[]){
            const name=part.trim();
            if(!name)continue;
            if(/^(?:serif|sans-serif|monospace|system-ui|cursive|fantasy|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong)$/i.test(name))generics.add(name);
            else names.add(name);
        }
    }
    // Partial webfonts (e.g. CJK subsets) may lack the entire Latin and digit range.
    // Preserve explicit fallback choices, but use the reading family before browser defaults.
    if(names.size&&!generics.size&&!isName&&!archive)
        return [...names,'var(--lss-reading, sans-serif)'].join(', ');
    if(names.size&&!generics.size)generics.add('sans-serif');
    // Nameplates and chat headers share the same script > base > theme order.
    // Keep generic families last so they cannot swallow the theme's glyphs.
    if(isName && generics.size){
        return [...names,'var(--lss-name-tail, '+[...generics].join(', ')+')'].join(', ');
    }
    if(archive && names.size)return [...names,'var(--lss-archive-body, '+[...generics].join(', ')+')'].join(', ');
    return [...names,...generics].join(', ');
}
const targets={
    message:'.lichsoma-simple-text-payload > .message-content,.lichsoma-narrator-card .narrator-card,body.lichsoma-chat-log-export .lichsoma-export-fallback > .message-content',
    header:'[data-lichsoma-font="header"],.lichsoma-chat-header .message-sender,body.lichsoma-chat-log-export .lichsoma-export-fallback > .message-header .message-sender',
    narrator:'.lichsoma-narrator-text',
    dice:'.dice-roll.lichsoma-core-dice :where(.dice-formula,.dice-total,.dice-tooltip,.dice-flavor),[data-lichsoma-font="dice"]',
    // Older quest messages were saved without font roles.
    title:'[data-lichsoma-font="title"],:where(.lqt-chat) > .lqt-title:not([data-lichsoma-font])',
    body:'[data-lichsoma-font="body"],.lqt-chat:not([data-lichsoma-font]),.chat-message > .message-header > .flavor-text:not([data-lichsoma-font]),.message-content [data-lichsoma-font="body"] button:not([data-lichsoma-font],.icon,.fa,.fas,.far,.fab,[class*="fa-"])'
};
const roots=Object.values(targets).join(',')+',.lichsoma-export-fallback > .message-content,.lichsoma-export-fallback > .message-header .message-sender';
const skip='code,pre,svg,.action-glyph,.icon-pf,.pf2-icon,script,style,input,textarea,select,[contenteditable=true],[data-lichsoma-font=ignore],.fas,.far,.fab,.fa,[class*="fa-"],[data-lss-script]';
export function appendRuns(parent,text){
    for(const [part,kind] of runs(text)){
        if(!kind){parent.append(part);continue}
        const span=document.createElement('span');
        span.dataset.lssScript=kind;
        if(kind==='ja'||kind==='ko')span.lang=kind;
        span.textContent=part;
        parent.append(span);
    }
}
export function formatFonts(root,preview=false){
    if(root.matches?.('.chat-message') && !root.hasAttribute('lang')){
        const locale=globalThis.game?.i18n?.lang;
        if(locale)root.lang=locale.replaceAll('_','-');
    }
    const seen=new Set();
    for(const parent of preview?[root]:root.querySelectorAll(roots)){
        const cursor=document.createTreeWalker(parent,NodeFilter.SHOW_TEXT);
        while(cursor.nextNode()){
            const n=cursor.currentNode;
            if(!n.parentElement.closest(skip)&&n.data.trim())seen.add(n);
        }
    }
    for(const n of seen){
        if(n.data.search(token)<0)continue;
        const fragment=document.createDocumentFragment();
        appendRuns(fragment,n.data);
        n.replaceWith(fragment);
    }
}

export function resolveProfile(config,role){
    const own=config[role];
    return own.inherit&&inherits[role]?resolveProfile(config,inherits[role]):own;
}

export function buildFonts(config,previewRole=null,{chatOnly=false}={}){
    const imports=new Set(),definitions=new Set(),rules=[],cache=new Map();
    function parse(input=''){
        const css=inspectFontCSS(input).css;
        if(cache.has(css))return cache.get(css);
        const profile=extractWebfontPresentation(css);
        const raw=css.replace(/\/\*[\s\S]*?\*\//g,'').replace(/@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/gi,m=>{
            imports.add(m);return '';
        });
        for(const face of raw.matchAll(/@font-face\s*\{[^}]*\}/gi))definitions.add(face[0]);
        if(!profile.stack){
            profile.stack=googleFamily(css);
        }
        cache.set(css,profile);
        return profile;
    }
    for(const role of previewRole?[previewRole]:roles){
        if(chatOnly && role==='narrator')continue;
        const own=config[role], source=resolveProfile(config,role);
        const p=parse(source.base);
        const isName=role==='header'||role==='characterName'||role==='title';
        const base=fontStack(isName,chatOnly,p.stack);
        const list={};
        for(const key of slots.slice(1)){
            const family=parse(slotCSS(source,key)).stack;
            list[key]=family?fontStack(isName,chatOnly,family,p.stack):base;
        }
        const selector=previewRole?'.lss-sample':':is('+targets[role]+')';
        const declarations=[];
        const set=(key,value)=>{if(value)declarations.push(key+':'+value+(role==='dice'?'':' !important'))};
        const defaults={header:'900',message:'500',narrator:'500'};
        const chat=!config.characterName;
        const reading='var(--lss-reading, sans-serif)';
        const heading='var(--lss-heading, '+reading+')';
        if(chat && isName)declarations.push('--lss-name-tail:'+heading);
        const fallback=role==='dice' ? `var(--speaker-terminal-font, ${reading})` : isName?heading:reading;
        set('font-family',base || (chat ? fallback : ''));
        if(chat)declarations.push('--lss-auto-han:'+(!base&&!isName?'LSSReadingJP,LSSHan,sans-serif':'initial'));
        if(chat && (role==='message'||role==='body'))set('line-height','1.55');
        if(chat && role==='title' && !base)set('font-size','16px');
        if(role==='dice' && base) declarations.push('--lss-core-dice-font:'+base);
        set('font-size',sizes[role]&&own.size+'px');
        set('font-weight',own.weight||(!own.inherit&&p.weight)||defaults[role]);
        set('font-style',own.style||(!own.inherit&&p.style)||(role==='narrator'?'italic':defaults[role]?'normal':''));
        set('font-variation-settings',!own.inherit&&p.variationSettings);
        for(const [kind,family] of Object.entries(list)){
            declarations.push('--lss-'+kind+':'+(family&&family!==base?family:'initial'));
        }
        rules.push(selector+'{'+declarations.join(';')+'}');
    }
    if(!config.characterName)rules.push('[data-lss-script="han"]:lang(ja){font-family:var(--lss-han,var(--lss-auto-han,inherit)) !important}');
    if(!previewRole)rules.push(':is('+targets.message+').narrator-card{font-style:italic !important}');
    for(const k of slots.slice(1)){
        rules.push('[data-lss-script="'+k+'"]{font-family:var(--lss-'+k+',inherit) !important}');
    }
    // Chromium's rt defaults can reset emphasis even when the base is italic.
    rules.push(':is(.chat-message,.lichsoma-narrator-text,.lichsoma-chat-log-export,.lss-sample) ruby.lichsoma-ruby :is(rt,rt span){font-style:inherit !important;font-weight:inherit !important}');
    rules.push((previewRole?'.lss-sample':':is(.chat-message,.lichsoma-narrator-text,.lichsoma-chat-log-export)')+
        ' ruby.lichsoma-ruby rt{font-size:'+config.ruby+'% !important;opacity:1;letter-spacing:0;line-height:1;ruby-align:center}');
    return [...imports,...definitions,...rules].join('\n');
}

export function googleFamily(css){
            const name=css.match(/fonts\.googleapis\.com\/[^'")\s]*?[?&]family=([^:&'")\s]+)/i)?.[1];
            if(name)try{return JSON.stringify(decodeURIComponent(name.replaceAll('+',' ')))}catch{}
    return '';
}
