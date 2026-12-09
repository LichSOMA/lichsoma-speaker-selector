import {registerChatSystemModule} from '../../lichsoma-chat-system-registry.js';
import {LICHSOMA_SYSTEM_PAYLOAD_CLASS} from '../../lichsoma-chat-payload-classifier.js';
import {fetchTextAsset} from '../../lichsoma-shared-utils.js';
import {initializeOrdemFonts, buildOrdemFontCSS, getOrdemFontSettings} from './fonts.js';

export const SYSTEM_ID = 'lichsoma-ordem';
export const MESSAGE_CLASS = 'lichsoma-ordem-message';
export const DICE_CLASS = 'lichsoma-ordem-dice';
const CHAT_CSS = 'modules/lichsoma-speaker-selector/styles/systems/lichsoma-ordem/chat.css';
const SYSTEM_STYLES = Object.freeze(['css/ui-foundation.css', 'css/chat-cards.css']);

function presentationAPI() {
    if (game.system?.id !== SYSTEM_ID) return null;
    const api = game.system.api?.ui;
    return api?.contract?.version === 1 && typeof api.isNativeChatPayload === 'function'
        && typeof api.decorateChatPresentation === 'function' ? api : null;
}

/** Rendered, permitted content only. Never resolve source documents or copy flags. */
export function prepareOrdemPresentation({message, element}, {exporting=false}={}) {
    if (!element || message?.isContentVisible === false || message?.flags?.core?.external) return false;
    const api = presentationAPI();
    if (!api || !api.isNativeChatPayload(message, element)) return false;
    if (!api.decorateChatPresentation(message, element, {exporting})) return false;
    element.classList.add(MESSAGE_CLASS);
    const content = element.querySelector(':scope > .message-content');
    content?.classList.add(LICHSOMA_SYSTEM_PAYLOAD_CLASS);
    // The generic classifier intentionally rejects system cards. Give owned dice
    // their own marker, stable across core hooks, final hooks and export cleanup.
    for (const roll of content?.querySelectorAll('.ordem-chat-card.dice-roll') ?? []) {
        roll.classList.add(DICE_CLASS);
        roll.classList.remove('lichsoma-core-dice');
    }
    return false; // Keep the generic sender, portrait and merge pipeline.
}

/** Export only the public payload styles, never sheets, dialogs or arbitrary paths. */
export async function buildOrdemExportCSS(fetchCSS = fetchTextAsset) {
    const api = presentationAPI();
    if (!api) return '';
    const paths = SYSTEM_STYLES.filter(path => api.contract.styles?.includes(path));
    if (paths.length !== SYSTEM_STYLES.length) throw new Error('Unsupported LichSOMA Ordem chat style contract');
    const assets = await Promise.all([
        ...paths.map(path => fetchCSS(`systems/${SYSTEM_ID}/${path}`, {label: 'LichSOMA Ordem payload CSS'})),
        fetchCSS(CHAT_CSS, {label: 'LichSOMA Ordem chat theme CSS'})
    ]);
    if (assets.some(css => !String(css ?? '').trim())) throw new Error('LichSOMA Ordem export stylesheet missing');
    return [buildOrdemFontCSS(getOrdemFontSettings()), ...assets].filter(Boolean).join('\n\n');
}

let initialized = false;
export function initializeSystemAdapter() {
    if (initialized || game.system?.id !== SYSTEM_ID) return;
    initialized = true;
    initializeOrdemFonts();
    registerChatSystemModule(SYSTEM_ID, {
        prepareLivePresentation: prepareOrdemPresentation,
        prepareExportPresentation: context => prepareOrdemPresentation(context, {exporting:true}),
        exportBodyClasses: () => [`system-${SYSTEM_ID}`]
    });
    Hooks.on(`${SYSTEM_ID}.renderChatMessage`, (message, html) => {
        prepareOrdemPresentation({message, element: html?.jquery ? html[0] : html});
    });
    Hooks.on('lichsoma-speaker-selector.chatLogExportAdditionalCSS', () => buildOrdemExportCSS());
}
