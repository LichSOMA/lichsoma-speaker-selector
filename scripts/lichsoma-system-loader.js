const MODULE_ID = 'lichsoma-speaker-selector';

const SYSTEM_ADAPTERS = {
    bitd: {module: './systems/bitd/adapter.js', style: null},
    'lichsoma-ordem': {
        module: './systems/lichsoma-ordem/adapter.js',
        style: 'styles/systems/lichsoma-ordem/chat.css'
    },
    ordemparanormal: {
        module: './systems/ordemparanormal/adapter.js',
        style: 'styles/systems/ordemparanormal/chat.css'
    },
    dnd5e: {
        module: './systems/dnd5e/adapter.js',
        style: 'styles/systems/dnd5e/chat.css',
        suppressGenericPortraitSetting: true
    },
    'dx3rd-fvtt': {
        module: './systems/dx3rd/adapter.js',
        style: 'styles/systems/dx3rd/chat.css',
        extraStyles: ['styles/systems/dx3rd/light-cards.css']
    },
    lancer: {
        module: './systems/lancer/adapter.js',
        style: 'styles/systems/lancer/chat.css'
    },
    pf1: {
        module: './systems/pf1/adapter.js',
        style: 'styles/systems/pf1/chat.css'
    },
    pf2e: {
        module: './systems/pf2e/adapter.js',
        style: 'styles/systems/pf2e/chat.css'
    },
    'cain-alter': {
        module: './systems/cain-alter/adapter.js',
        style: null
    }
};

export function activeSystemSuppressesGenericPortraitSetting() {
    const systemId = game.system?.id;
    return SYSTEM_ADAPTERS[systemId]?.suppressGenericPortraitSetting === true;
}

const assetPath=path=>`modules/${MODULE_ID}/${path}`;
const matchesAsset=(url,path)=>url?.split(/[?#]/)[0].endsWith(assetPath(path));
/** FVTT 14 puts manifest styles in layered CSS imports; FVTT 13 can use links. */
function stylesheetImports(){
    const result=[],seen=new Set();
    function visit(sheet){
        if(seen.has(sheet))return;seen.add(sheet);
        let rules;try{rules=[...sheet.cssRules];}catch{return;}
        for(const [index,rule]of rules.entries()){
            if(rule.href)result.push({sheet,index,rule});
            if(rule.styleSheet)visit(rule.styleSheet);
        }
    }
    for(const sheet of document.styleSheets??[])visit(sheet);
    return result;
}

export function loadSystemStylesheet(path, systemId, {afterCommon=false}={}) {
    if (!path || [...document.querySelectorAll('link[rel="stylesheet"]')].some(link=>
        matchesAsset(link.href,path))||stylesheetImports().some(({rule})=>matchesAsset(rule.href,path))) return;

    if(afterCommon){
        const last=stylesheetImports().filter(({rule})=>rule.href?.includes(`modules/${MODULE_ID}/styles/`)).at(-1);
        if(last){
            const layer=last.rule.layerName;
            const suffix=typeof layer==='string'&&/^[\w.-]+$/.test(layer)?` layer(${layer})`:'';
            last.sheet.insertRule(`@import ${JSON.stringify(assetPath(path))}${suffix};`,last.index+1);
            return;
        }
    }

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `modules/${MODULE_ID}/${path}`;
    link.dataset.lichsomaSystemStyle = systemId;
    link.dataset.lichsomaStylePath = path;

    // Base adapters precede UI layers. The optional DX3rd patch keeps its former
    // manifest position after the module's common/theme/editor styles.
    if(afterCommon){
        const last=[...document.querySelectorAll('link[rel="stylesheet"]')]
            .filter(element=>element.href?.includes(`/modules/${MODULE_ID}/styles/`)).at(-1);
        if(last?.parentNode){last.parentNode.insertBefore(link,last.nextSibling);return;}
    }
    const followingStyle = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
        .find((element) => element.href?.includes(`/modules/${MODULE_ID}/styles/lichsoma-chat-sender-edit.css`));
    if (followingStyle?.parentNode) followingStyle.parentNode.insertBefore(link, followingStyle);
    else document.head.appendChild(link);
}

export function loadActiveSystemStyles(systemId=game.system?.id) {
    // An already-running server may still advertise the old manifest stylesheet.
    // Fresh starts no longer request it; remove that legacy link in other systems.
    if(systemId!=='dx3rd-fvtt'){
        const path='styles/systems/dx3rd/light-cards.css';
        for(const link of document.querySelectorAll('link[rel="stylesheet"]'))if(matchesAsset(link.href,path))link.remove();
        // Delete matching import rules backwards so other indexes stay valid.
        for(const {sheet,index,rule}of stylesheetImports().reverse())if(matchesAsset(rule.href,path))sheet.deleteRule(index);
    }
    const config = SYSTEM_ADAPTERS[systemId];
    if (!config) return;
    loadSystemStylesheet(config.style, systemId);
    for(const style of config.extraStyles??[])loadSystemStylesheet(style,systemId,{afterCommon:true});
}

export async function loadActiveSystemAdapter() {
    const systemId = game.system?.id;
    const config = SYSTEM_ADAPTERS[systemId];
    loadActiveSystemStyles(systemId);
    if (!config) return;

    try {
        const adapter = await import(config.module);
        adapter.initializeSystemAdapter?.();
    } catch (error) {
        console.error(`[${MODULE_ID}] ${systemId} system adapter load failed`, error);
    }
}

Hooks.once('init', () => {
    void loadActiveSystemAdapter();
});
