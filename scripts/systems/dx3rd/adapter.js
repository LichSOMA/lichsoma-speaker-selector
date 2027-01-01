/**
 * DX3rd 등 — `lichsoma-chat-system-registry.js`에 머지/내보내기 규칙을 등록합니다.
 * 다른 게임 시스템도 `scripts/systems/<id>/adapter.js` 패턴으로 분리합니다.
 */
import { registerChatSystemModule } from '../../lichsoma-chat-system-registry.js';
import { fetchTextAsset } from '../../lichsoma-shared-utils.js';

/** `.chat-message` 루트에 붙는 시스템 메시지 클래스 (시스템 모듈과 맞춤) */
export const DX3RD_CHAT_MESSAGE_CLASS = 'dx3rd-system-message';

/** @param {{ message: *, element: HTMLElement }} ctx */
function isDx3rdSystemMessage(ctx) {
    return ctx.element?.classList?.contains(DX3RD_CHAT_MESSAGE_CLASS) ?? false;
}

const DX3RD_FVTT_SYSTEM_ID = 'dx3rd-fvtt';
/** @see styles/systems/dx3rd/export.css */
const DX3RD_EXPORT_CSS_PATH = 'modules/lichsoma-speaker-selector/styles/systems/dx3rd/export.css';
// Shared card theme rules retain the existing asset path.
const DX3RD_CARD_THEME_CSS_PATH = 'modules/lichsoma-speaker-selector/styles/systems/dx3rd/light-cards.css';
export const DX3RD_LIGHT_PATCH_SETTING = 'dx3rdLightCardPatch';
export const DX3RD_LIGHT_PATCH_CLASS = 'lichsoma-dx3rd-light-card-patch';
export const DX3RD_TERMINAL_PATCH_SETTING = 'dx3rdTerminalCardPatch';
export const DX3RD_TERMINAL_PATCH_CLASS = 'lichsoma-dx3rd-terminal-card-patch';
const CARD_PATCHES = [
    {setting: DX3RD_LIGHT_PATCH_SETTING, className: DX3RD_LIGHT_PATCH_CLASS, label: 'Dx3rdLightCardPatch'},
    {setting: DX3RD_TERMINAL_PATCH_SETTING, className: DX3RD_TERMINAL_PATCH_CLASS, label: 'Dx3rdTerminalCardPatch'}
];

function isCardPatchEnabled(patch) {
    return game.settings.get('lichsoma-speaker-selector', patch.setting) === true;
}

function applyCardPatches() {
    for (const patch of CARD_PATCHES) document.body?.classList.toggle(patch.className, isCardPatchEnabled(patch));
}

// A native summary takes phrasing content. Keep DX3rd's spans, ruby and icon.
function inlineHeading(node) {
    if (node.tagName !== 'DIV') return node;
    const span = document.createElement('span');
    for (const attr of node.attributes) span.setAttribute(attr.name, attr.value);
    span.append(...node.childNodes);
    node.replaceWith(span);
    return span;
}

// Keep Foundry's already redacted DOM. Never reconstruct an item from a flag,
// an Actor, or message.content when building a standalone log.
export function prepareDx3rdExport({message, element}) {
    if (message?.isContentVisible === false) return false;
    const content = element.querySelector(':scope > .message-content');
    for (const box of content?.querySelectorAll('.dx3rd-box') ?? []) {
        const description = box.querySelector(':scope > .item-description');
        const head = box.querySelector(':scope > .dx3rd-box__head, :scope > .item-name');
        const title = head?.matches('.item-name') ? head : head?.querySelector(':scope > .item-name');
        if (!title || !description || !description.hasChildNodes()) continue;
        if (description.closest('[hidden], .hidden, [aria-hidden="true"], .secret:not(.revealed)') ||
            description.style.display === 'none' || head.hidden || title.hidden) continue;
        if (title.querySelector('a, button, input, select, textarea')) continue;

        const details = document.createElement('details');
        details.className = 'lss-dx3rd-details';
        details.open = true;
        const summary = document.createElement('summary');
        head.before(details);
        // Native summary handles focus, keyboard activation and expanded state.
        for (const attr of ['role', 'tabindex', 'aria-expanded', 'aria-controls']) title.removeAttribute(attr);
        if (head !== title) inlineHeading(title);
        summary.append(inlineHeading(head));
        details.append(summary);
        const table = box.querySelector(':scope > .item-table');
        if (table) details.append(table);
        details.append(description);
        box.classList.add('dx3rd-box--expanded');
    }
    // Generic sender, portrait and merge processing must still run.
    return false;
}

const DISCLOSURE_CSS = `
body.system-dx3rd-fvtt .lss-dx3rd-details:not([open]) > :not(summary) { display: none; }
body.system-dx3rd-fvtt .lss-dx3rd-details .item-description > p:first-child { margin-block-start: 0; }
body.system-dx3rd-fvtt .lss-dx3rd-details .item-description > p:last-child { margin-block-end: 0; }
body.system-dx3rd-fvtt .dx3rd-box > .lss-dx3rd-details > summary {
    display: flex;
    align-items: center;
    gap: .4em;
    cursor: pointer;
    list-style: none;
    min-width: 0;
}
body.system-dx3rd-fvtt .lss-dx3rd-details > summary::-webkit-details-marker { display: none; }
body.system-dx3rd-fvtt .lss-dx3rd-details > summary::before {
    content: "";
    flex: none;
    width: .4em;
    height: .4em;
    border-right: 2px solid currentColor;
    border-bottom: 2px solid currentColor;
    transform: rotate(-45deg);
}
body.system-dx3rd-fvtt .lss-dx3rd-details[open] > summary::before { transform: rotate(45deg); }
body.system-dx3rd-fvtt .lss-dx3rd-details > summary:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
body.system-dx3rd-fvtt .dx3rd-box .lss-dx3rd-details > summary :is(.dx3rd-box__head, .item-name) {
    cursor: inherit;
    min-width: 0;
    overflow-wrap: anywhere;
}
body.system-dx3rd-fvtt .chat-log .message-content .dx3rd-box .lss-dx3rd-details .item-description {
    font-size: .95em;
    line-height: 1.45;
    color: inherit;
    overflow-wrap: anywhere;
}
`;

let initialized = false;

export function initializeSystemAdapter() {
    if (initialized || game.system?.id !== DX3RD_FVTT_SYSTEM_ID) return;
    initialized = true;

    for (const patch of CARD_PATCHES) {
        game.settings.register('lichsoma-speaker-selector', patch.setting, {
            name: `SPEAKERSELECTOR.Settings.${patch.label}.Name`,
            hint: `SPEAKERSELECTOR.Settings.${patch.label}.Hint`,
            scope: 'world', config: true, restricted: true, type: Boolean, default: true,
            onChange: value => document.body?.classList.toggle(patch.className, value === true)
        });
    }
    applyCardPatches();
    if (!game.ready) Hooks.once('ready', applyCardPatches);

    registerChatSystemModule('dx3rd', {
        prepareExportPresentation: prepareDx3rdExport,
        mergeExcludeCurrent: isDx3rdSystemMessage,
        mergeExcludePrevious: isDx3rdSystemMessage,
        exportExcludeCurrent: isDx3rdSystemMessage,
        exportExcludePrevious: isDx3rdSystemMessage,
        exportBodyClasses: () => CARD_PATCHES.filter(isCardPatchEnabled).map(patch => patch.className)
    });

    Hooks.on('lichsoma-speaker-selector.chatLogExportSystemV1', register => register({
        systemId: DX3RD_FVTT_SYSTEM_ID,
        fallback: () => fetchTextAsset(DX3RD_EXPORT_CSS_PATH, {label:'DX3rd legacy CSS'})
    }));
    Hooks.on('lichsoma-speaker-selector.chatLogExportAdditionalCSS', () => DISCLOSURE_CSS);
    Hooks.on('lichsoma-speaker-selector.chatLogExportAdditionalCSS', () =>
        fetchTextAsset(DX3RD_CARD_THEME_CSS_PATH, {label:'DX3rd 카드 테마 CSS'}));
}
