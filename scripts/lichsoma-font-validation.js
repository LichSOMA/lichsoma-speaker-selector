import {extractWebfontPresentation} from './lichsoma-shared-utils.js';

const t = key => game.i18n.localize('SPEAKERSELECTOR.FontEditor.' + key);
const descriptor = /(?:^|\s)(font-family|font-style|font-weight|font-stretch|font-display|font-variation-settings|font-feature-settings|unicode-range|src|size-adjust|ascent-override|descent-override|line-gap-override)\s*:/gi;

// Keep offsets stable, hiding quoted strings, comments and function arguments.
// In particular, data URLs and local("font-family: ...") are not declarations.
export function inspectFontCSS(css = '') {
    const mask = css.split(''), stack = [], insertions = [];
    const pairs = {')':'(', '}':'{', ']':'['};
    const fail = (error, pos) => ({css,error,line:css.slice(0,pos).split('\n').length});
    for (let i=0; i<css.length; i++) {
        const c=css[i];
        if (css.startsWith('/*',i)) {
            const end=css.indexOf('*/',i+2);
            if (end<0) return fail('unclosed',i);
            mask.fill(' ',i,end+2);
            i=end+1;
        } else if (c==='"' || c==="'") {
            const start=i;
            while (++i<css.length && css[i]!==c) {
                if (css[i]==='\\') i++;
                else if (css[i]==='\n') return fail('unclosed',start);
            }
            if (i>=css.length) return fail('unclosed',start);
            mask.fill('_',start,i+1);
        } else if (c==='\\') {
            mask[i]='_';
            if (++i<css.length) mask[i]='_';
        } else if (c==='(' || c==='{' || c==='[') {
            stack.push([c,i]);
        } else if (')}]'.includes(c)) {
            const open=stack.pop();
            if (!open || open[0]!==pairs[c]) return fail('unclosed',i);
            if (c!=='}') mask.fill('_',open[1],i+1);
        }
    }
    if (stack.length) return fail('unclosed',stack.at(-1)[1]);
    const masked=mask.join('');
    for (const match of masked.matchAll(/[^{};]+(?=[;}]|$)/g)) {
        const part=match[0];
        if (!part.trim() || part.trimStart().startsWith('@')) continue;
        const fields=[...part.matchAll(descriptor)];
        if (!fields.length) {
            if (/^\s*(?:font-[\w-]+|src|unicode-range)\b/i.test(part)) return fail('badDeclaration',match.index+part.search(/\S/));
            continue;
        }
        if (part.slice(0,fields[0].index).trim()) continue;
        for (let j=0; j<fields.length; j++) {
            const field=fields[j], start=field.index+field[0].length;
            const end=fields[j+1]?.index ?? part.length;
            const value=part.slice(start,end).trimEnd();
            if (!value.trim() || value.includes(':')) return fail('badDeclaration',match.index+start);
            if (fields[j+1]) insertions.push(match.index+start+value.length);
        }
    }
    let fixed=css;
    for (const pos of insertions.reverse()) fixed=fixed.slice(0,pos)+';'+fixed.slice(pos);
    return {css:fixed, repaired:insertions.length};
}

// Use the browser's font-face descriptor parser without attaching a stylesheet.
export function validateFontCSS(input) {
    const result=inspectFontCSS(input);
    if (result.error || !result.css.trim()) return result;
    const css=result.css.replace(/\/\*[\s\S]*?\*\//g,m=>m.replace(/[^\n]/g,' '));
    for (const face of css.matchAll(/@font-face\s*\{[^{}]*\}/gi)) {
        const sheet=new CSSStyleSheet();
        sheet.replaceSync(face[0]);
        const rule=sheet.cssRules[0]?.style;
        for (const key of ['font-family','src','font-weight','font-style','font-display','unicode-range']) {
            const present=new RegExp('(?:[;{])\\s*'+key+'\\s*:','i').test(face[0]);
            if ((present || key==='src' || key==='font-family') && !rule?.getPropertyValue(key)) {
                return {...result,error:'badDeclaration',property:key,line:css.slice(0,face.index).split('\n').length};
            }
        }
    }
    return result;
}

function reason(result) {
    return [t(result.error), result.property, 'L'+result.line].filter(Boolean).join(' · ');
}

export function prepareFontSave(draft,roles,slots,original,focus) {
    let repairs=0;
    const changes=[];
    for (const role of roles) {
        const item=draft[role];
        if (!item || item.inherit || role==='ruby') continue;
        for (const slot of slots) {
            if (!item[slot] || (slot==='han' && item.hanSameAsJa)) continue;
            const result=validateFontCSS(item[slot]);
            if (result.error) {
                if (original[role]?.[slot]===item[slot]) continue;
                focus(role,slot);
                ui.notifications.warn(reason(result));
                return false;
            }
            if (result.repaired) {
                changes.push(()=>{item[slot]=result.css});
                repairs+=result.repaired;
            }
        }
    }
    changes.forEach(change=>change());
    if (repairs) ui.notifications.info(t('repaired')+' × '+repairs);
    return true;
}

export function monitorFontPreview(status,doc,style,input,slot,googleFamily,isCurrent) {
    const result=validateFontCSS(input);
    const show=(message,warning=false)=>{
        if (!isCurrent()) return;
        status.textContent=(result.repaired?t('repaired')+' · ':'')+message;
        status.dataset.warning=String(warning);
    };
    if (result.error) return show(reason(result),true);
    const css=result.css;
    if (!css.trim()) return show(t('fallback'));
    const stack=extractWebfontPresentation(css).stack || googleFamily(css);
    if (!stack) return show(t('noFamily'),true);
    const first=stack.match(/^(?:"[^"]*"|'[^']*'|[^,]+)/)?.[0]?.trim();
    const sample={base:'안녕Aaあ漢123',ko:'한글',en:'Ab',ja:'あア',han:'漢字'}[slot];
    const report=(key,warn=false)=>show(first+' · '+t(key),warn);
    report('checking');
    let done=false;
    const finish=(key,warn)=>{
        if (done) return;
        done=true;
        clearTimeout(timeout);
        report(key,warn);
    };
    const timeout=setTimeout(()=>finish('loadTimeout',true),12000);
    async function check(){
        if (done || !isCurrent()) return;
        try {
            const faces=await doc.fonts.load('16px '+first,sample);
            finish(faces.length?'loaded':'unknown',false);
        } catch { finish('loadError',true); }
    }
    style.onerror=()=>finish('loadError',true);
    if (/@import\b/i.test(css)) style.onload=check;
    else requestAnimationFrame(check);
}
