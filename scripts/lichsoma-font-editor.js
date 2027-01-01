import {SpeakerSelectorCompat} from './lichsoma-speaker-selector-compat.js';
import {monitorFontPreview,prepareFontSave} from './lichsoma-font-validation.js';
import {slotCSS,googleFamily,ID,KEY,slots,readProfiles,buildFonts,formatFonts,inherits,sizes,resolveProfile} from './lichsoma-font-profiles.js';

const t=k=>game.i18n.localize('SPEAKERSELECTOR.FontEditor.'+k);
const legacy=['chatHeader','chatMessage','chatDice','narrator'];
export function registerFonts(host){
    // Existing CSS remains the initial value until a role is explicitly saved.
    for(const key of legacy)game.settings.register(ID,key+'WebfontCSS',{
        scope:'world',config:false,restricted:true,type:String,default:'',
        onChange:()=>host._applyChatFonts()
    });
    game.settings.register(ID,KEY,{scope:'world',config:false,restricted:true,type:Object,default:{},
        onChange:()=>host._applyChatFonts()});
    for(const mode of ['chat','narrator']){
        game.settings.registerMenu(ID,mode+'Typography',{
            name:t(mode),label:t('edit'),hint:t(mode+'Hint'),restricted:true,
            icon:'fas fa-font',type:class extends FontEditor{
                static DEFAULT_OPTIONS={...FontEditor.DEFAULT_OPTIONS,id:'lss-font-'+mode,window:{title:t(mode),resizable:true}};
                mode=mode;
            }
        });
    }
}
// The isolated preview cannot inherit the parent document's faces or theme tokens.
export function installPreviewFonts(doc) {
    const style = getComputedStyle(document.body);
    const families = new Set();
    for (const key of ['--lss-reading','--lss-heading','--speaker-terminal-font']) {
        const value = style.getPropertyValue(key).trim();
        if (value) doc.body.style.setProperty(key, value);
        for (const part of value.split(',')) families.add(part.trim().replace(/["']/g,'').toLowerCase());
    }
    const faces = new Set(), visited = new Set();
    function visit(sheet) {
        if (!sheet || visited.has(sheet)) return;
        visited.add(sheet);
        let rules;
        try { rules = sheet.cssRules; } catch { return; } // cross-origin user fonts have their own CSS
        for (const rule of rules) {
            if (rule.type === CSSRule.IMPORT_RULE) visit(rule.styleSheet);
            else if (rule.type === CSSRule.FONT_FACE_RULE) {
                const name = rule.style.fontFamily.replace(/["']/g,'').toLowerCase();
                if (!families.has(name)) continue;
                const base = rule.parentStyleSheet.href || document.baseURI;
                faces.add(rule.cssText.replace(/url\("([^"]+)"\)/g, (_,url)=>'url("'+new URL(url,base).href+'")'));
            } else if (rule.cssRules && !rule.selectorText) visit(rule);
        }
    }
    for (const sheet of document.styleSheets) visit(sheet);
    const css=doc.createElement('style');
    css.textContent=[...faces].join('\n');
    doc.head.append(css);
}

class FontEditor extends SpeakerSelectorCompat.ApplicationV2 {
    static DEFAULT_OPTIONS={classes:['lss-font-editor'],position:{width:850,height:508},tag:'div'};
    async _renderHTML(){
        const panel=document.createElement('div');
        panel.className='lss-panel';
        const draft=readProfiles(), original=structuredClone(draft), initial=JSON.stringify(game.settings.get(ID,KEY));
        const tabs=this.mode==='chat'?['message','header','title','body','dice','ruby']:['narrator'];
        let role=tabs[0],slot='base',timer,revision=0;
        panel.innerHTML=`
          ${tabs.length>1?'<nav>'+tabs.map(k=>'<button type="button" data-role="'+k+'">'+t(k)+'</button>').join('')+'</nav>':''}
          <div class="lss-work">
            <section></section>
            <aside>
              <div class="lss-caption"><b>${t('preview')}</b><span data-preview-role></span></div>
              <div class="lss-proof"></div>
              <small role="status"></small>
            </aside>
          </div>
          <footer><button data-reset>${t('reset')}</button><button data-cancel>${t('cancel')}</button><button data-save><i class="fas fa-check"></i>${t('save')}</button></footer>`;
        const $=s=>panel.querySelector(s),area=$('section'),status=$('small');
        const proof=$('.lss-proof');
        const defaultLabel=()=>{
            if(role==='ruby')return draft.ruby+'%';
            if(role==='dice' && document.body.matches('.lichsoma-speaker-theme-terminal-green,.lichsoma-speaker-theme-terminal-red'))return 'Mona12';
            if(role==='header'||role==='title')return '';
            return 'Pretendard';
        };
        function preview(){
            const serial=++revision;
            $('[data-preview-role]').textContent=t(role);
            const current=role==='ruby'?'message':role;
            const frame=document.createElement('iframe');
            frame.title=t('preview');
            frame.setAttribute('sandbox','allow-same-origin');
            frame.onload=()=>{
            if(serial!==revision||!frame.contentDocument)return;
            const doc=frame.contentDocument,shadow=doc.body;
            shadow.style.cssText='margin:0;overflow-wrap:anywhere;font:15px/1.55 system-ui,sans-serif';
            const theme=getComputedStyle(document.body);
            shadow.style.color=theme.getPropertyValue('--lss-ink')||getComputedStyle(proof).color;
            doc.documentElement.lang=game.i18n.lang;
            installPreviewFonts(doc);
            const terminal=document.body.matches('.lichsoma-speaker-theme-terminal-green,.lichsoma-speaker-theme-terminal-red');
            const sample=doc.createElement('div');
            sample.className='lss-sample';
            shadow.append(sample);
            if(role==='dice'){
                const label=doc.createElement('div');
                label.textContent=t('sampleRoll');
                shadow.prepend(label);
                sample.innerHTML='<div>4dx10 + 3</div><strong>12</strong>';
            }else if(role==='ruby'){
                sample.innerHTML='<ruby class="lichsoma-ruby">츠바메가에시<rt>燕返し</rt></ruby>　<ruby class="lichsoma-ruby">燕返し<rt>つばめがえし</rt></ruby>';
            }else{
                sample.textContent=t(['title','header'].includes(role)?'sampleTitle':'sampleLine');
            }
            const scripts=doc.createElement('div');
            scripts.className='lss-sample scripts';
            scripts.textContent='마지막 판정\nArchive 07 · HP 20/20\n東京駅で待つ。\n漢字 · 调查 · 調查';
            sample.after(scripts);
            const style=doc.createElement('style');
            style.textContent=buildFonts(draft,current)+`
                body { font-family:var(--lss-reading,sans-serif) }
                .scripts { white-space:pre-line; border-top:1px solid currentColor; margin-top:12px; padding-top:10px }
                .lss-sample > :is(div,strong) { display:block; text-align:center; line-height:28px; border:1px solid currentColor; margin-top:4px; font-size:14px }
                .lss-sample strong { font-size:18px }
                ${terminal&&role==='dice' ? '.lss-sample{font-family:var(--lss-core-dice-font,var(--speaker-terminal-font))}' : ''}
            `;
            monitorFontPreview(status,doc,style,slotCSS(resolveProfile(draft,current),slot),slot,googleFamily,()=>serial===revision);
            if(!slotCSS(resolveProfile(draft,current),slot).trim() && slot==='base' && !resolveProfile(draft,current).base?.trim()){
                status.textContent=[t('fallback'),defaultLabel()].filter(Boolean).join(' · ');
            }
            doc.head.append(style);
            formatFonts(sample,true);
            formatFonts(scripts,true);
            };
            proof.replaceChildren(frame);
        }
        function draw(){
            clearTimeout(timer);
            const item=draft[role],parent=inherits[role],enabled=!item.inherit;
            panel.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.role===role));
            const check=(key,label)=>'<label><input type="checkbox" data-key="'+key+'" '+(item[key]?'checked':'')+'>'+label+'</label>';
            if(role==='ruby'){
                area.innerHTML='<label>'+t('rubySize')+' <input type="range" min="50" max="80" step="1" value="'+item+'"><output>'+item+'%</output></label><p>'+t('rubyHint')+'</p>';
                area.querySelector('input').oninput=e=>{draft.ruby=Number(e.target.value);$('output').value=draft.ruby+'%';preview()};
            }else{
                area.innerHTML=`
                ${parent?'<label class="lss-source">'+t('source')+'<select data-key="inherit"><option value="true">'+t(parent)+' · '+t('inherit')+'</option><option value="false">'+t('customize')+'</option></select></label>':''}
                <div class="lss-row">
                ${sizes[role]?'<label>'+t('size')+' <input data-key="size" type="number" min="10" max="54" value="'+item.size+'"> px</label>':''}
                <label>${t('weight')} <select data-key="weight"><option value="">${t('auto')}</option>${Array.from({length:9},(_,i)=>'<option>'+(i+1)*100+'</option>').join('')}</select></label>
                <label>${t('style')} <select data-key="style"><option value="">${t('auto')}</option><option value="normal">${t('normal')}</option><option value="italic">${t('italic')}</option></select></label>
                </div>
                ${enabled?`<div class="lss-row lss-slots"><label>${t('script')}<select data-slot>${slots.map(k=>'<option value="'+k+'">'+t(k)+(slotCSS(item,k)?' •':'')+'</option>').join('')}</select></label>
                <select data-reuse aria-label="${t('reuse')}"><option value="">${t('reuse')}</option></select></div>
                ${slot==='han'?check('hanSameAsJa',t('hanSameAsJa')):''}
                <details class="lss-css" ${slotCSS(item,slot)?'open':''}>
                  <summary>${t('custom')} · CSS</summary>
                  <small>${t('cssHint')}</small>
                  <textarea spellcheck="false" aria-label="${t(slot)} CSS"></textarea>
                </details>`:'<p>'+t('linked')+'</p>'}`;
                area.querySelectorAll('[data-key]').forEach(input=>{
                    const key=input.dataset.key;
                    if(input.tagName==='SELECT')input.value=item[key]??'';
                    input.onchange=()=>{
                        if(key==='size')input.value=Math.min(54,Math.max(10,Number(input.value)||sizes[role]));
                        item[key]=key==='inherit'?input.value==='true':key==='size'?Number(input.value):input.type==='checkbox'?input.checked:input.value;
                        if(input.type==='checkbox'||key==='inherit'){slot=key==='inherit'?'base':slot;draw()}else preview();
                    };
                });
                if(enabled){
                    const css=$('textarea'),reuse=$('[data-reuse]'),options=[];
                    css.placeholder="font-family: 'My Font', sans-serif;";
                    css.value=slotCSS(item,slot);
                    css.disabled=reuse.disabled=slot==='han'&&!!item.hanSameAsJa;
                    for(const k of ['message',...Object.keys(inherits)])for(const s of slots){
                        const value=slotCSS(draft[k],s);
                        if(!value||options.includes(value)||value===css.value)continue;
                        options.push(value);
                        reuse.add(new Option(t(k)+' · '+t(s),String(options.length)));
                    }
                    reuse.hidden=!options.length;
                    if(css.disabled)$('.lss-css').open=false;
                    const picker=$('[data-slot]');
                    picker.value=slot;
                    picker.onchange=()=>{slot=picker.value;draw()};
                    reuse.onchange=()=>{if(reuse.value){item[slot]=options[Number(reuse.value)-1];draw()}};
                    css.oninput=()=>{revision++;status.textContent=t("checking");item[slot]=css.value;picker.selectedOptions[0].textContent=t(slot)+(css.value?' •':'');clearTimeout(timer);timer=setTimeout(preview,350)};
                }
            }
            preview();
        }
        panel.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>{role=b.dataset.role;slot='base';draw()});
        $('[data-reset]').onclick=()=>{
            draft[role]=readProfiles(()=>null)[role];slot='base';draw();
        };
        $('[data-cancel]').onclick=()=>{clearTimeout(timer);this.close()};
        $('[data-save]').onclick=async e=>{
            const btn=e.currentTarget;
            if(initial!==JSON.stringify(game.settings.get(ID,KEY)))return ui.notifications.warn(t('conflict'));
            if(!prepareFontSave(draft,tabs,slots,original,(r,s)=>{role=r;slot=s;draw()}))return;
            btn.disabled=true;
            try{
                const next=structuredClone(game.settings.get(ID,KEY));
                for(const k of tabs)next[k]=draft[k];
                await game.settings.set(ID,KEY,next);
                clearTimeout(timer);
                await this.close();
            }catch(error){btn.disabled=false;ui.notifications.error(error.message)}
        };
        draw();
        return panel;
    }
    _replaceHTML(result,content){content.replaceChildren(result)}
}
