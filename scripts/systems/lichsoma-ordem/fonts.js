import {createCssSettingEditorClass} from '../../lichsoma-css-setting-editor.js';
import {extractWebfontPresentation, quoteFontFamily} from '../../lichsoma-shared-utils.js';
// Pure CSS parsing is shared; no original OP adapter, settings or styles are loaded.
import {readFontProfile} from '../ordemparanormal/font-profile.js';

const MODULE_ID = 'lichsoma-speaker-selector';
const ROOT = 'body.system-lichsoma-ordem .lichsoma-ordem-message[data-ordem-chat="1"]';
export const ORDEM_FONT_ROLES = Object.freeze([
    {key: 'ordemCardHeadingFontCSS', role: 'heading', label: 'Header'},
    {key: 'ordemCardBodyFontCSS', role: 'body', label: 'Body'}
]);
export const DICE_SETTING = 'chatDiceWebfontCSS';

export function getOrdemFontSettings() {
    return Object.fromEntries([...ORDEM_FONT_ROLES.map(entry => entry.key), DICE_SETTING].map(key => {
        try { return [key, game.settings.get(MODULE_ID, key)]; }
        catch { return [key, '']; }
    }));
}

/** Same font builder for live chat and exports. No fallback between font roles. */
export function buildOrdemFontCSS(settings, supports = () => true) {
    const definitions = new Set(), output = [];
    for (const {key, role} of ORDEM_FONT_ROLES) {
        const profile = readFontProfile(settings[key]);
        const values = Object.entries(profile.declarations).filter(([p,v]) => supports(p,v));
        const family = values.find(([p]) => p === 'font-family');
        if (!family) continue;
        profile.definitions.forEach(rule => definitions.add(rule));
        output.push(`${ROOT} { --ordem-card-${role}-font: ${family[1]}; }`);
        const selector = role === 'heading'
            ? `${ROOT} .ordem-card-title, ${ROOT} > .message-header .ordem-message-title`
            : `${ROOT} > .ordem-chat-content`;
        const other = values.filter(([p]) => p !== 'font-family');
        output.push(`${selector} { font-family: var(--ordem-card-${role}-font); ${other.map(([p,v]) => `${p}: ${v};`).join(' ')} }`);
    }
    // Reuse the existing shared dice setting and its established parsing rules.
    const dice = extractWebfontPresentation(settings[DICE_SETTING]);
    const declarations = [];
    if (dice.family) declarations.push(['font-family', `${quoteFontFamily(dice.family)}, sans-serif`]);
    if (dice.weight) declarations.push(['font-weight', dice.weight]);
    if (dice.style) declarations.push(['font-style', dice.style]);
    if (dice.variationSettings) declarations.push(['font-variation-settings', dice.variationSettings]);
    const valid = declarations.filter(([p,v]) => supports(p,v));
    if (valid.length) {
        readFontProfile(settings[DICE_SETTING]).definitions.forEach(rule => definitions.add(rule));
        output.push(`${ROOT} .dice-roll.lichsoma-ordem-dice :is(.dice-formula, .dice-total, .dice-tooltip, .dice-flavor) { ${valid.map(([p,v]) => `${p}: ${v};`).join(' ')} }`);
    }
    const imports = [...definitions].filter(rule => /^@import\b/i.test(rule));
    const faces = [...definitions].filter(rule => !/^@import\b/i.test(rule));
    return [...imports, ...faces, ...output].join('\n\n');
}

export function refreshOrdemFonts() {
    const css = buildOrdemFontCSS(getOrdemFontSettings(), (p,v) => CSS.supports(p,v));
    let style = document.getElementById('lichsoma-ordem-chat-fonts');
    if (!css) { style?.remove(); return; }
    if (!style) { style = document.createElement('style'); style.id = 'lichsoma-ordem-chat-fonts'; document.head.append(style); }
    style.textContent = css;
}

export function initializeOrdemFonts() {
    for (const {key, label} of ORDEM_FONT_ROLES) {
        const titleKey = `SPEAKERSELECTOR.LichsomaOrdem.Font.${label}.Name`;
        game.settings.register(MODULE_ID, key, {
            name: titleKey, scope: 'client', config: false, restricted: false,
            type: String, default: '', onChange: refreshOrdemFonts
        });
        game.settings.registerMenu(MODULE_ID, `${key}Menu`, {
            name: titleKey, label: `SPEAKERSELECTOR.LichsomaOrdem.Font.${label}.Edit`,
            hint: `SPEAKERSELECTOR.LichsomaOrdem.Font.${label}.Hint`, icon: 'fa-solid fa-font', restricted: false,
            type: createCssSettingEditorClass({settingKey: key, titleKey,
                savedKey: 'SPEAKERSELECTOR.LichsomaOrdem.Font.Saved', defaultId: `lichsoma-${key}-editor`})
        });
    }
    Hooks.on('updateSetting', setting => {
        if (setting.key === `${MODULE_ID}.${DICE_SETTING}`) refreshOrdemFonts();
    });
    if (game.ready) refreshOrdemFonts();
    else Hooks.once('ready', refreshOrdemFonts);
}
