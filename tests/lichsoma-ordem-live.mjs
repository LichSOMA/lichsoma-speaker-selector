/** Explicit disposable-baseline checks. Never imported by the module entry point. */
import {prepareOrdemPresentation,buildOrdemExportCSS} from '../scripts/systems/lichsoma-ordem/adapter.js';
import {SpeakerSelector} from '../scripts/lichsoma-speaker-selector.js';
import {renderSystemChatMessage} from '../scripts/lichsoma-chat-message-render.js';
import {withChatRenderContext} from '../scripts/lichsoma-chat-render-pipeline.js';
import {newDefinition} from '/systems/lichsoma-ordem/module/automation/authoring.mjs';
import {chatHeader} from '/systems/lichsoma-ordem/module/ui/chat-header.mjs';
const NS='lichsoma-speaker-selector',SYS='lichsoma-ordem',FLAG='ordemSupportFixture20261118';
const ActorDoc=CONFIG.Actor.documentClass,MessageDoc=CONFIG.ChatMessage.documentClass;
let rows=[];
const copy=value=>structuredClone(value);
const check=(name,actual,expected=true)=>rows.push({name,actual,expected,pass:JSON.stringify(actual)===JSON.stringify(expected)});
const worldDocs=()=>Object.fromEntries(['actors','items','scenes','combats','users','messages'].map(key=>[key,game[key].filter(d=>!d.flags?.[NS]?.[FLAG]).map(d=>d.toObject())]));
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function guard(gm=true){if(game.world.id!=='lichsoma-ordem-baseline'||game.system.id!==SYS||gm&&!game.user.isGM)throw Error('Disposable Ordem baseline only');}
function show(phase,extra={}) {
    const report={phase,core:game.version,moduleVersion:game.modules.get(NS)?.version,passed:rows.filter(x=>x.pass).length,failed:rows.filter(x=>!x.pass).length,rows,...extra};
    new foundry.applications.api.DialogV2({window:{title:'Selector Ordem 검증 결과'},position:{width:680,height:600},content:`<p>${report.passed}개 통과 / ${report.failed}개 실패</p><textarea id="selector-ordem-report" rows="20" readonly>${escape(JSON.stringify(report,null,2))}</textarea>`,buttons:[{action:'close',label:'닫기'}]}).render({force:true});
    return report;
}
function testActor(type){return game.actors.find(a=>a.flags?.[NS]?.[FLAG]?.kind===type);}
const moduleSettings=['chatTheme','ordemCardHeadingFontCSS','ordemCardBodyFontCSS','chatDiceWebfontCSS'];
async function restoredSettings(snapshot){for(const [key,value]of Object.entries(snapshot))await game.settings.set(NS,key,value);}
async function tagNewMessages(previous){for(const m of game.messages.filter(m=>!previous.has(m.id)))if(!m.flags[NS]?.[FLAG])await m.setFlag(NS,FLAG,{kind:'message'});}

async function validatePresentation(message,label){
    const el=await message.renderHTML();
    check(label+' native marker',el.classList.contains('lichsoma-ordem-message'));
    const button=el.querySelector('button'),disabled=button?.disabled,hidden=button?.hidden;
    const titles=el.querySelectorAll('.ordem-card-header').length;
    prepareOrdemPresentation({message,element:el});prepareOrdemPresentation({message,element:el});
    check(label+' header count retained',el.querySelectorAll('.ordem-card-header').length,titles);
    check(label+' button identity',el.querySelector('button')===button);
    if(button){check(label+' disabled unchanged',button.disabled,disabled);check(label+' hidden unchanged',button.hidden,hidden);}
    const exported=await withChatRenderContext(message,{mode:'export'},async()=>{
        const result=await renderSystemChatMessage(message);await SpeakerSelector.prepareMessageElementForExport(message,result);return result;
    });
    check(label+' export native marker',exported.classList.contains('lichsoma-ordem-message'));
    check(label+' export title matches',exported.querySelector('.ordem-card-title')?.textContent,el.querySelector('.ordem-card-title')?.textContent);
    if(message.rolls.length){check(label+' dice stable after export classification',!!exported.querySelector('.lichsoma-ordem-dice'));}
    return el;
}

export async function run(){guard();rows=[];
    if(testActor('threat'))throw Error('Inspect or clean the previous explicit fixture first');
    const previous=new Set(game.messages.map(m=>m.id));
    const saved=Object.fromEntries(moduleSettings.map(k=>[k,copy(game.settings.get(NS,k))]));
    const original=copy(worldDocs());
    const player=game.users.find(u=>!u.isGM);
    const threat=await ActorDoc.create({name:'[SS 검수] 미공개 위협',type:'threat',ownership:{default:0},flags:{[NS]:{[FLAG]:{kind:'threat',saved,original}}},system:{attributes:{hp:{value:43,max:50}}}});
    try{
        const agent=await ActorDoc.create({name:'[SS 검수] 요원',type:'agent',ownership:{default:0,...(player?{[player.id]:3}:{})},flags:{[NS]:{[FLAG]:{kind:'agent'}}},system:{NEX:{value:40},PV:{value:20,max:30},SAN:{value:20,max:20},PE:{value:10,max:10}}});
        const items=await agent.createEmbeddedDocuments('Item',[
            {name:'[SS 검수] 곤봉',img:'icons/weapons/clubs/club-simple-barbed.webp',type:'armament',system:{description:'테스트용 무기 설명',formulas:{attack:{attr:'str',skill:'fighting',bonus:'0'},damage:{formula:'1d6',type:'impactDamage'},extraFormula:'1d4'}}},
            {name:'[SS 검수] 의식',img:'icons/svg/fire.svg',type:'ritual',system:{description:'테스트용 의식 설명'}},
            {name:'[SS 검수] 회복 능력',img:'icons/svg/regen.svg',type:'ability',system:{automation:newDefinition('ability','heal')}}
        ]);
        const weapon=items.find(i=>i.type==='armament'),ritual=items.find(i=>i.type==='ritual'),ability=items.find(i=>i.type==='ability');
        const card=await weapon._rollLegacy();check('actual item card attack button',!!(await card.renderHTML()).querySelector('[data-action="attack"]'));
        await weapon.rollAttack({_forcedTarget:null,messageMode:'public'});await weapon.rollDamage({legacy:true});await weapon.rollFormula({legacy:true});
        await ritual._rollLegacy();
        const result=await ability.use({useId:'base',choices:{},messageMode:'public'});await game.system.api.automation.items.whenSettled();
        check('actual ability execution completes',result.status,'completed');check('actual HP recovery applies once',agent.system.PV.value,21);
        const [healing]=await threat.createEmbeddedDocuments('Item',[{name:'[SS 검수] 비공개 회복',type:'ability',img:'icons/svg/regen.svg',system:{automation:newDefinition('ability','heal')}}]);
        const recovery=await healing.use({useId:'base',choices:{},messageMode:'public'});await game.system.api.automation.items.whenSettled();
        check('threat recovery completes',recovery.status,'completed');check('threat HP changes once',threat.system.attributes.hp.value,44);
        const source=chatHeader({name:'[SS 검수] 카드 양식',img:'icons/svg/item-bag.svg'},'효과 / 판정 결과');
        for(const type of ['dt-card','oposto-request','oposto-results','check-result','automation-result','weapon-result','weapon-reaction','reroll-prompt','trigger-prompt','reaction-result','item-description']){
            await MessageDoc.create({content:`<div class="op ${type}">${source}<p>${type} · 결과 본문</p><button type="button" hidden>표시 금지</button><button type="button" disabled>사용 불가</button></div>`,speaker:MessageDoc.getSpeaker({actor:agent}),flags:{[NS]:{[FLAG]:{kind:'message'}},[SYS]:{presentationProbe:true}}});
        }
        await MessageDoc.create({content:'[SS_PRIVATE_BALANCE] 현재 44/50',whisper:game.users.filter(u=>u.isGM).map(u=>u.id),flags:{[NS]:{[FLAG]:{kind:'message',private:true}}}});
        await tagNewMessages(previous);
        for(const m of game.messages.filter(m=>m.flags[NS]?.[FLAG]&&!m.flags[NS][FLAG].private)){
            if(!m.isContentVisible)continue;
            await validatePresentation(m,'message '+m.id);
        }
        const privacy=game.messages.filter(m=>m.flags[NS]?.[FLAG]&&m.flags[SYS]?.informationKind==='resource-change'&&m.content.includes('[SS 검수] 비공개 회복'));
        check('GM receives private HP projection',privacy.some(m=>m.content.includes('44/50 · 비공개')&&m.whisper.includes(game.user.id)));
        check('public projection excludes private HP balance',privacy.filter(m=>!m.whisper.includes(game.user.id)).every(m=>!m.content.includes('44/50')&&!m.content.includes('현재')));
        // Use a genuine native roll element in a detached preview; values are not serialized.
        const rollMessage=game.messages.find(m=>m.flags[NS]?.[FLAG]&&m.rolls.length);
        const el=await rollMessage.renderHTML(),preview=document.createElement('div');preview.id='selector-ordem-live-preview';preview.className='chat-sidebar';preview.style.cssText='position:fixed;left:20px;top:50px;width:300px;z-index:200;max-height:760px;overflow:auto;';preview.append(el);document.body.append(preview);
        const projection=[];
        try{
            for(const theme of ['dark-simple','simple-light','retro-terminal','terminal-red']){
                await game.settings.set(NS,'chatTheme',theme);
                await game.settings.set(NS,'ordemCardHeadingFontCSS','.lichsoma-webfont-settings{font-family:Georgia;}');
                await game.settings.set(NS,'ordemCardBodyFontCSS','.lichsoma-webfont-settings{font-family:Verdana;}');
                await game.settings.set(NS,'chatDiceWebfontCSS','.lichsoma-webfont-settings{font-family:"Courier New";font-weight:700;}');
                await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                const heading=getComputedStyle(el.querySelector('.ordem-card-title')).fontFamily,dice=getComputedStyle(el.querySelector('.dice-total')).fontFamily;
                check(theme+' heading custom family',heading.includes('Georgia'));check(theme+' existing dice setting applied live',dice.includes('Courier New'));
                const css=await buildOrdemExportCSS();check(theme+' real export CSS includes payload contract',css.includes('.ordem-chat-card')&&css.includes('--ordem-card-heading-font'));
                projection.push({theme,heading,dice});
            }
        }finally{preview.remove();await restoredSettings(saved);}
        check('original OP settings are not registered',game.settings.settings.has(NS+'.opCardHeaderFontCSS'),false);
        return show('gm-native',{projection,playerId:player?.id,fixtureMessages:game.messages.filter(m=>m.flags[NS]?.[FLAG]).length});
    }catch(error){await tagNewMessages(previous);await restoredSettings(saved);check('native exception',String(error.stack??error),'none');return show('gm-native');}
}

export async function player(){guard(false);if(game.user.isGM)throw Error('Player session required');rows=[];
    const fixtures=game.messages.filter(m=>m.flags[NS]?.[FLAG]&&m.visible!==false);
    check('player sees public fixture messages',fixtures.length>0);
    let privateText=false,healingCards=0;
    for(const m of fixtures){
        const el=await withChatRenderContext(m,{mode:'export'},async()=>{const e=await renderSystemChatMessage(m);await SpeakerSelector.prepareMessageElementForExport(m,e);return e;});
        privateText ||= el.textContent.includes('SS_PRIVATE_BALANCE');
        if(m.flags[SYS]?.informationKind==='resource-change'&&m.content.includes('[SS 검수] 비공개 회복')){
            healingCards++;check('player threat healing hides current/max',/현재|44\/50|· 비공개/.test([...el.querySelectorAll('.resource-result > p')].map(p=>p.textContent).join(' ')),false);
            check('player still sees healing delta',el.textContent.includes('HP 1점 회복'));
        }
        check('player export card keeps native buttons visibility',![...el.querySelectorAll('button[hidden]')].some(button=>!button.hidden));
    }
    check('GM whisper not in player export',privateText,false);check('player receives a permitted threat healing card',healingCards>0);
    return show('player-native',{fixtureMessages:fixtures.length});
}

export async function cleanup(){guard();rows=[];const threat=testActor('threat');if(!threat)throw Error('Fixture context missing');
    const context=copy(threat.flags[NS][FLAG]);await game.system.api.automation.items.whenSettled();
    await restoredSettings(context.saved);
    const actors=game.actors.filter(a=>a.flags?.[NS]?.[FLAG]),ids=new Set(actors.map(a=>a.uuid));
    for(const app of [...foundry.applications.instances.values()])if(ids.has(app.document?.uuid)||ids.has(app.document?.parent?.uuid))await app.close();
    const keep=[];
    for(const entry of game.settings.get(SYS,'automationExecutionRegistry')){
        const doc=await fromUuid(entry.uuid);const record=JSON.parse(doc.flags[SYS].executionRecord.json);
        if(ids.has(record.source.actorUuid))await doc.delete();else keep.push(entry);
    }
    await game.settings.set(SYS,'automationExecutionRegistry',keep);
    for(const message of game.messages.filter(m=>m.flags[NS]?.[FLAG]))await message.delete();
    for(const actor of actors)await actor.delete();
    check('original documents preserved',JSON.stringify(worldDocs()),JSON.stringify(context.original));
    check('temporary fixture messages removed',game.messages.some(m=>m.flags[NS]?.[FLAG]),false);
    check('temporary fixture actors removed',game.actors.some(a=>a.flags[NS]?.[FLAG]),false);
    for(const [key,value] of Object.entries(context.saved))check('setting restored '+key,game.settings.get(NS,key),value);
    return show('cleanup');
}

export async function exportProfile(){guard();rows=[];const actor=testActor('agent');if(!actor)throw Error('Fixture missing');
    const before=JSON.stringify(actor.toObject());await actor.sheet.render({force:true});
    const dialog=new foundry.applications.api.DialogV2({classes:['ordem-dialog'],window:{title:'시스템 창 독립성 검사'},content:'<input value="시스템 입력값">',buttons:[{action:'close',label:'닫기'}]});await dialog.render({force:true});
    const snapshot=()=>[actor.sheet.element,actor.sheet.element.querySelector('input[name="name"]'),dialog.element,dialog.element.querySelector('input')].map(e=>{const s=getComputedStyle(e);return[s.color,s.backgroundColor,s.fontFamily];});
    const baseline=snapshot(),surfaces=[];
    try{
        for(const theme of ['dark-simple','simple-light','retro-terminal','terminal-red']){
            await game.settings.set(NS,'chatTheme',theme);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const current=snapshot();check(theme+' native sheet/dialog appearance isolated',current,baseline);surfaces.push({theme,current});
        }
    }finally{await dialog.close();await actor.sheet.close();}
    check('opening appearance probes preserves actor',JSON.stringify(actor.toObject()),before);
    await game.settings.set(NS,'chatTheme','retro-terminal');
    await game.settings.set(NS,'ordemCardHeadingFontCSS','.lichsoma-webfont-settings{font-family:Georgia;}');
    await game.settings.set(NS,'ordemCardBodyFontCSS','.lichsoma-webfont-settings{font-family:Verdana;}');
    await game.settings.set(NS,'chatDiceWebfontCSS','.lichsoma-webfont-settings{font-family:"Courier New";font-weight:700;}');
    return show('export-profile',{surfaces});
}

let stopCapture;
/** Observe the exact HTML Blob at the native save boundary; leave its URL/bytes intact. */
export function captureNextExport(){guard(false);stopCapture?.();
    const original=URL.createObjectURL;
    const timeout=setTimeout(()=>stopCapture?.(),30000);
    stopCapture=()=>{clearTimeout(timeout);URL.createObjectURL=original;stopCapture=null;};
    URL.createObjectURL=function(blob){
        const url=original.apply(this,arguments);
        if(String(blob?.type??'').startsWith('text/html')){
            stopCapture();void blob.text().then(html=>{
                new foundry.applications.api.DialogV2({window:{title:'생성된 HTML 로그'},position:{width:700,height:600},content:`<p>실제 저장 함수에 전달된 HTML 원문입니다.</p><textarea id="selector-ordem-export-source" rows="20" readonly>${escape(html)}</textarea>`,buttons:[{action:'close',label:'닫기'}]}).render({force:true});
            });
        }
        return url;
    };
    ui.notifications.info('다음 HTML 로그 저장의 원문을 관찰합니다. 30초 뒤 자동 해제합니다.');
}

export function menu(){guard(false);
    const capture={action:'capture',label:'HTML 저장 관찰',callback:()=>captureNextExport()};
    const buttons=game.user.isGM?[{action:'run',label:'GM 검사 실행',callback:()=>run()},{action:'profile',label:'로그 확인 설정',callback:()=>exportProfile()},capture,{action:'cleanup',label:'임시 데이터 정리',callback:()=>cleanup()}]:[{action:'player',label:'플레이어 검사',callback:()=>player()},capture];
    new foundry.applications.api.DialogV2({window:{title:'Selector Ordem 검사 메뉴'},content:'<p>격리된 개발 월드에서만 실행하는 명시적 검사입니다.</p>',buttons}).render({force:true});
}
