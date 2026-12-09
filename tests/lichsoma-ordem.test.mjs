import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
globalThis.foundry = {applications:{api:{ApplicationV2:class {}}}};
const {prepareOrdemPresentation, initializeSystemAdapter, buildOrdemExportCSS, MESSAGE_CLASS, DICE_CLASS} = await import('../scripts/systems/lichsoma-ordem/adapter.js');
const {buildOrdemFontCSS, ORDEM_FONT_ROLES} = await import('../scripts/systems/lichsoma-ordem/fonts.js');
const {ChatSystemBridge, unregisterChatSystemModule} = await import('../scripts/lichsoma-chat-system-registry.js');
const classes = initial => ({values:new Set(initial),add(...names){names.forEach(n=>this.values.add(n));},remove(...names){names.forEach(n=>this.values.delete(n));},contains(name){return this.values.has(name);}});
function fixture(native = true) {
    const roll = {classList:classes(['ordem-chat-card','dice-roll','lichsoma-core-dice'])};
    const content = {classList:classes([]),querySelectorAll:()=>[roll]};
    const element = {classList:classes([]),dataset:{},querySelector:()=>content};
    let reads=0,decorations=0;
    const api={contract:{version:1,styles:['css/ui-foundation.css','css/chat-cards.css','private/not-exported.css']},
        isNativeChatPayload(){reads++;return native;},decorateChatPresentation(){decorations++;element.dataset.ordemChat='1';return true;}};
    globalThis.game={system:{id:'lichsoma-ordem',api:{ui:api}},settings:{get:()=>''}};
    return {element,content,roll,api,counts:()=>({reads,decorations})};
}

test('late/native/export passes are idempotent and retain generic speaker processing', () => {
    const f=fixture();
    for(let i=0;i<3;i++)assert.equal(prepareOrdemPresentation({message:{},element:f.element}),false);
    assert.ok(f.element.classList.contains(MESSAGE_CLASS));assert.ok(f.content.classList.contains('lichsoma-system-payload'));
    assert.ok(f.roll.classList.contains(DICE_CLASS));assert.equal(f.roll.classList.contains('lichsoma-core-dice'),false);
    assert.deepEqual(f.counts(),{reads:3,decorations:3});
});
for(const name of ['hidden','external','foreign','original-system','unsupported-contract','missing-api'])test(name+' content is never claimed',()=>{
    const f=fixture(name!=='foreign');let message={};
    if(name==='hidden')message.isContentVisible=false;
    if(name==='external')message.flags={core:{external:true}};
    if(name==='original-system')game.system.id='ordemparanormal';
    if(name==='unsupported-contract')f.api.contract.version=2;
    if(name==='missing-api')delete game.system.api;
    assert.equal(prepareOrdemPresentation({message,element:f.element}),false);
    assert.equal(f.element.classList.contains(MESSAGE_CLASS),false);
    assert.equal(f.counts().decorations,0);
});

test('card heading/body profiles are separate and do not inject user selectors or old OP rules',()=>{
    const heading=buildOrdemFontCSS({ordemCardHeadingFontCSS:'.lichsoma-webfont-settings{font-family:Georgia;font-weight:600;}'});
    assert.match(heading,/--ordem-card-heading-font: Georgia/);assert.doesNotMatch(heading,/--ordem-card-body-font|ordem-dice|sheet|lichsoma-op-/);
    const body=buildOrdemFontCSS({ordemCardBodyFontCSS:'body{font-family:Verdana;color:red;display:none;}'});
    assert.match(body,/--ordem-card-body-font: Verdana/);assert.doesNotMatch(body,/heading-font|color:red|display:none|body\s*\{/);
    assert.equal(buildOrdemFontCSS({}), '');
});

test('native dice reuse the existing font profile without title/body fallback',()=>{
    const css=buildOrdemFontCSS({chatDiceWebfontCSS:'.lichsoma-webfont-settings {font-family: "Courier New";font-weight:700;font-style:italic;font-variation-settings:"wght" 700;}'});
    assert.match(css,/\.dice-roll\.lichsoma-ordem-dice/);assert.match(css,/"Courier New", sans-serif/);assert.match(css,/font-weight: 700/);
    assert.match(css,/font-style: italic/);assert.match(css,/font-variation-settings: "wght" 700/);assert.doesNotMatch(css,/--ordem-card-(heading|body)-font/);
    assert.equal(buildOrdemFontCSS({chatDiceWebfontCSS:'body{font-family:No;}'},()=>false),'');
});

test('font imports precede face definitions and do not duplicate shared definitions',()=>{
    const face='@font-face{font-family:Face;src:url("data:font/woff2;base64,aaa");} .lichsoma-webfont-settings{font-family:Chosen;}';
    const css=buildOrdemFontCSS({ordemCardHeadingFontCSS:face,ordemCardBodyFontCSS:'@import url("https://example.test/font.css");'+face});
    assert.ok(css.startsWith('@import'));assert.equal((css.match(/@font-face/g)??[]).length,1);assert.match(css,/--ordem-card-heading-font: Chosen/);
});

test('export includes only the public card contract and active role fonts',async()=>{
    fixture();game.settings.get=(_id,key)=>key==='ordemCardHeadingFontCSS'?'h1{font-family:Georgia;}':'';
    const paths=[];const css=await buildOrdemExportCSS(async path=>{paths.push(path);return '/* '+path+' */';});
    assert.deepEqual(paths,['systems/lichsoma-ordem/css/ui-foundation.css','systems/lichsoma-ordem/css/chat-cards.css','modules/lichsoma-speaker-selector/styles/systems/lichsoma-ordem/chat.css']);
    assert.match(css,/Georgia/);assert.doesNotMatch(css,/not-exported|system-themes|sheet-layout/);
    await assert.rejects(()=>buildOrdemExportCSS(async()=>''),/stylesheet missing/);
    game.system.api.ui.contract.styles=['../../private.css'];await assert.rejects(()=>buildOrdemExportCSS(async()=>''),/style contract/);
});

test('initializer registers only two new personal menus and refreshes existing world dice settings live',async()=>{
    const f=fixture(),registered=new Map(),menus=new Map(),callbacks=new Map(),values=new Map(),nodes=new Map();
    game.settings={register(_id,key,c){registered.set(key,c);},registerMenu(_id,key,c){menus.set(key,c);},get:(_id,key)=>values.get(key)??'',set(){throw Error('Initializer must not migrate or save settings');}};
    globalThis.CSS={supports:()=>true};
    globalThis.document={getElementById:id=>nodes.get(id),createElement:()=>({remove(){nodes.delete(this.id);}}),head:{append(node){nodes.set(node.id,node);}}};
    globalThis.Hooks={on(name,fn){callbacks.set(name,fn);},once(name,fn){callbacks.set(name,fn);}};
    initializeSystemAdapter();initializeSystemAdapter();
    assert.deepEqual([...registered.keys()],ORDEM_FONT_ROLES.map(x=>x.key));assert.equal(menus.size,2);
    for(const c of registered.values()){assert.equal(c.scope,'client');assert.equal(c.default,'');}
    for(const c of menus.values())assert.equal(c.restricted,false);
    assert.ok(callbacks.has('lichsoma-ordem.renderChatMessage'));assert.equal(callbacks.has('ordemparanormal.renderChatMessage'),false);
    callbacks.get('ready')();assert.equal(nodes.size,0);
    values.set('chatDiceWebfontCSS','h1{font-family:Courier;}');callbacks.get('updateSetting')({key:'lichsoma-speaker-selector.chatDiceWebfontCSS'});
    assert.match(nodes.get('lichsoma-ordem-chat-fonts').textContent,/Courier/);
    values.set('chatDiceWebfontCSS','');callbacks.get('updateSetting')({key:'lichsoma-speaker-selector.chatDiceWebfontCSS'});assert.equal(nodes.size,0);
    assert.deepEqual(ChatSystemBridge.export.bodyClasses(),['system-lichsoma-ordem']);
    assert.equal(ChatSystemBridge.presentation.prepareLive({},f.element),false);assert.ok(f.element.classList.contains(MESSAGE_CLASS));
    const modes=[];f.api.decorateChatPresentation=(_message,_element,options)=>{modes.push(options);return true;};
    ChatSystemBridge.presentation.prepareLive({},f.element);await ChatSystemBridge.presentation.prepareExport({},f.element);
    assert.deepEqual(modes,[{exporting:false},{exporting:true}]);
    unregisterChatSystemModule('lichsoma-ordem');
});

test('loader, palettes and languages expose a distinct system integration',()=>{
    const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
    assert.match(read('scripts/lichsoma-system-loader.js'),/'lichsoma-ordem':/);
    const css=read('styles/systems/lichsoma-ordem/chat.css');
    for(const theme of ['simple-light','retro-terminal','terminal-red'])assert.match(css,new RegExp('lichsoma-speaker-theme-'+theme));
    assert.doesNotMatch(css,/\.ordem-basic-sheet|\.ordem-dialog|!important|display\s*:|padding\s*:|\.lichsoma-op-message/);
    assert.match(read('styles/lichsoma-chat-surfaces.css'),/\.system-lichsoma-ordem \.ordem-dialog/);
    for(const lang of ['ko','en','ja']) {
        const font=JSON.parse(read('lang/'+lang+'.json')).SPEAKERSELECTOR.LichsomaOrdem.Font;
        for(const role of ['Header','Body'])for(const key of ['Name','Edit','Hint'])assert.ok(font[role][key]);
        assert.ok(font.Saved);
    }
});
