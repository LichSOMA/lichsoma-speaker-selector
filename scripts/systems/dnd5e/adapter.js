import { registerChatSystemModule } from '../../lichsoma-chat-system-registry.js';
import {markCardRoles} from '../card-roles.js';
import {formatFonts} from '../../lichsoma-font-profiles.js';
import { LichsomaChatDom } from '../../lichsoma-chat-dom.js';
import { ActorEmotions } from '../../lichsoma-actor-emotions.js';
import {
    fetchTextAsset,
    getMessageAuthorColor,
    getMessageAuthorName
} from '../../lichsoma-shared-utils.js';
import {
    applyDnd5eTitleAlias,
    getDnd5eTitleAlias,
    isDnd5eMessageElement
} from './header.js';

const MODULE_ID = 'lichsoma-speaker-selector';
const SYSTEM_ID = 'dnd5e';
const EXPORT_CSS_PATH = `modules/${MODULE_ID}/styles/systems/dnd5e/export.css`;
const headerJobs = new Map();
let initialized = false;

function isActive() {
    return game.system?.id === SYSTEM_ID;
}

function getSettingSafe(key, fallback = '') {
    try {
        return game.settings.get(MODULE_ID, key) ?? fallback;
    } catch (_error) {
        return fallback;
    }
}

function getRenderedMessageElement(message) {
    const messageId = message?.id || message?._id || null;
    if (!messageId) return null;
    return document.querySelector(`[data-message-id="${messageId}"]`)
        || document.querySelector(`li.chat-message[data-message-id="${messageId}"]`)
        || null;
}

function prepareNativeHeader(message, html) {
    const messageElement = LichsomaChatDom.getChatMessageElement(html);
    if (!isDnd5eMessageElement(messageElement)) return false;

    messageElement.classList.add('lichsoma-dnd5e-native-header');
    const header = messageElement.querySelector(':scope > .message-header');
    if (!header) return true;

    header.classList.remove('lichsoma-chat-header');
    header.querySelectorAll('.lichsoma-chat-portrait-container').forEach((element) => element.remove());
    header.querySelectorAll('.message-sender[data-lichsoma-sender="true"]').forEach((element) => element.remove());
    header.querySelectorAll('.lichsoma-dnd5e-original-sender').forEach((element) => {
        element.classList.remove('lichsoma-dnd5e-original-sender');
    });
    return true;
}

function getSubtitleFallback(message) {
    return getMessageAuthorName(message) || '\u00A0';
}

function getAvatarPortraitSrc(message, fallbackSrc = null, host = null) {
    if (!message) return fallbackSrc || null;
    const flags = message.flags?.[MODULE_ID] || {};

    try {
        const emotionPortrait = ActorEmotions?.getEmotionPortraitForMessage?.(message);
        if (emotionPortrait) return emotionPortrait;
    } catch (_error) {
        // Continue through persisted portrait flags.
    }

    if (flags.emotionPortrait) return flags.emotionPortrait;
    if (flags.portraitSrc) return flags.portraitSrc;
    if (fallbackSrc) return fallbackSrc;

    const portraitData = host?._getMessageImageSync?.(message.speaker, message.author?.id);
    return portraitData?.src || null;
}

function applyAvatarPortrait(message, html, srcOverride = null, host = null) {
    const messageElement = LichsomaChatDom.getChatMessageElement(html);
    if (!isDnd5eMessageElement(messageElement)) return;

    const avatar = messageElement.querySelector(':scope > .message-header .message-sender .avatar');
    const img = avatar?.querySelector?.('img');
    if (!avatar || !img) return;

    const portraitSrc = getAvatarPortraitSrc(message, srcOverride, host);
    if (!portraitSrc) return;

    if (!img.dataset.lichsomaOriginalSrc) img.dataset.lichsomaOriginalSrc = img.getAttribute('src') || '';
    if (img.getAttribute('src') !== portraitSrc) img.setAttribute('src', portraitSrc);

    img.dataset.lichsomaPortraitSrc = portraitSrc;
    avatar.dataset.lichsomaPortraitSrc = portraitSrc;
    avatar.dataset.lichsomaPortraitPreview = 'true';

    const alias = getDnd5eTitleAlias(message) || message?.speaker?.alias || '';
    if (alias) img.setAttribute('alt', alias);
}

function applyHeaderEnhancementsOnce(message, html, srcOverride = null, host = null) {
    const messageElement = LichsomaChatDom.getChatMessageElement(html);
    if (!message || !isDnd5eMessageElement(messageElement)) return false;

    prepareNativeHeader(message, messageElement);
    applyDnd5eTitleAlias(message, messageElement, {
        ensureSubtitle: true,
        subtitleFallback: getSubtitleFallback(message)
    });
    applyAvatarPortrait(message, messageElement, srcOverride, host);
    const header = messageElement.querySelector(':scope > .message-header');
    if (header) formatFonts(header);
    return true;
}

function cancelHeaderJob(jobKey) {
    const job = headerJobs.get(jobKey);
    if (!job) return;
    job.cancelled = true;
    if (job.rafId != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(job.rafId);
    for (const timer of job.timers || []) clearTimeout(timer);
    headerJobs.delete(jobKey);
}

function scheduleHeaderEnhancements(message, html = null, srcOverride = null, host = null, { lookupRendered = false } = {}) {
    if (!message) return;
    const jobKey = message.id || message._id || message;
    cancelHeaderJob(jobKey);

    const initialElement = LichsomaChatDom.getChatMessageElement(html);
    const job = { cancelled: false, rafId: null, timers: [] };
    headerJobs.set(jobKey, job);

    const apply = () => {
        if (job.cancelled) return;
        const element = lookupRendered ? getRenderedMessageElement(message) : initialElement;
        if (!element) return;
        applyHeaderEnhancementsOnce(message, element, srcOverride, host);
    };

    apply();
    if (typeof requestAnimationFrame === 'function') job.rafId = requestAnimationFrame(apply);
    job.timers.push(setTimeout(apply, 100));
    job.timers.push(setTimeout(() => {
        apply();
        headerJobs.delete(jobKey);
    }, 300));
}

function applyUserColor(message, messageElement) {
    const header = messageElement.querySelector(':scope > .message-header');
    if (getSettingSafe('applyUserColor', false)) {
        const userColor = getMessageAuthorColor(message);
        if (userColor) {
            messageElement.style.setProperty('--lichsoma-dnd5e-title-color', userColor);
            header?.style.setProperty('--lichsoma-dnd5e-title-color', userColor);
            return;
        }
    }
    messageElement.style.removeProperty('--lichsoma-dnd5e-title-color');
    header?.style.removeProperty('--lichsoma-dnd5e-title-color');
}

function markDndCards(element) {
    for (const card of element.querySelectorAll('.message-content .chat-card')) {
        markCardRoles(card, {
            title: '.name-stacked .title,.card-header h3,.card-title',
            body: '.subtitle,.details,.pill,.card-buttons button',
            dice: '.dice-roll'
        });
    }
}

function prepareExportCards(element) {
    for (const section of element.querySelectorAll('.chat-card section.description.collapsible')) {
        const header = section.querySelector(':scope > header.summary');
        const content = section.querySelector(':scope > .details');
        if (!header || !content || section.hasAttribute('data-concealed') || content.hidden) continue;
        // Native disclosure also works in saved logs without Foundry scripts.
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        for (const {name, value} of section.attributes) details.setAttribute(name, value);
        details.removeAttribute('aria-expanded');
        details.classList.remove('collapsed');
        for (const {name, value} of header.attributes) summary.setAttribute(name, value);
        summary.removeAttribute('aria-expanded');
        summary.append(...header.childNodes);
        header.replaceWith(summary);
        content.removeAttribute('aria-hidden');
        details.append(...section.childNodes);
        section.replaceWith(details);
    }
}

function prepareLivePresentation({ message, element, host, portraitSrc = null }) {
    const messageElement = LichsomaChatDom.getChatMessageElement(element);
    if (!isDnd5eMessageElement(messageElement)) return false;

    markDndCards(messageElement);
    scheduleHeaderEnhancements(message, messageElement, portraitSrc, host);
    applyUserColor(message, messageElement);
    host?._addDeleteButton?.(message, messageElement);
    return true;
}

async function prepareExportPresentation({ message, element, host }) {
    const messageElement = LichsomaChatDom.getChatMessageElement(element);
    if (!isDnd5eMessageElement(messageElement)) return false;

    prepareNativeHeader(message, messageElement);
    applyDnd5eTitleAlias(message, messageElement, {
        ensureSubtitle: true,
        subtitleFallback: getSubtitleFallback(message)
    });
    const avatar = messageElement.querySelector(':scope > .message-header .message-sender .avatar img');
    applyAvatarPortrait(message, messageElement, avatar?.getAttribute?.('src') || null, host);
    applyUserColor(message, messageElement);
    markDndCards(messageElement);
    prepareExportCards(messageElement);
    return true;
}

function getExportMergePortraitSrc({ element }) {
    const messageElement = LichsomaChatDom.getChatMessageElement(element);
    if (!isDnd5eMessageElement(messageElement)) return null;
    return messageElement
        .querySelector(':scope > .message-header .message-sender .avatar img')
        ?.getAttribute?.('src') || null;
}

function placeDeleteButton({ element, button }) {
    const messageElement = LichsomaChatDom.getChatMessageElement(element);
    if (!isDnd5eMessageElement(messageElement) || !button) return false;

    button.classList.add('lichsoma-dnd5e-metadata-delete');
    const header = messageElement.querySelector(':scope > .message-header');
    if (!header) return true;

    let metadata = header.querySelector('.message-metadata');
    if (!metadata) {
        metadata = document.createElement('span');
        metadata.classList.add('message-metadata');
        header.appendChild(metadata);
    }

    // Foundry의 native delete control은 공통 CSS에서 숨긴다. 존재 여부와 무관하게
    // Speaker Selector의 hover delete control을 하나만 배치한다.
    const additionalControls = metadata.querySelector('.chat-control[data-context-menu], [data-context-menu]');
    if (additionalControls) additionalControls.insertAdjacentElement('beforebegin', button);
    else metadata.appendChild(button);
    return true;
}

async function fetchExportAdditionalCss() {
    const exportCss = await fetchTextAsset(EXPORT_CSS_PATH, { label: 'dnd5e additional CSS' });
    return exportCss;
}

function registerExportHooks() {
    Hooks.on('lichsoma-speaker-selector.chatLogExportAdditionalCSS', () => fetchExportAdditionalCss());
}

function onReady() {
    if (!game.user?.isGM) return;
    try {
        if (game.settings.get(MODULE_ID, 'showPortrait') !== false) {
            void game.settings.set(MODULE_ID, 'showPortrait', false);
        }
    } catch (_error) {
        // Generic runtime suppression remains active even if persistence fails.
    }
}

export function initializeSystemAdapter() {
    if (initialized || !isActive()) return;
    initialized = true;

    registerChatSystemModule('dnd5e', {
        isNativeHeader: ({ element }) => isDnd5eMessageElement(LichsomaChatDom.getChatMessageElement(element)),
        prepareLivePresentation,
        prepareExportPresentation,
        afterMessageCreated: ({ message, host }) => {
            scheduleHeaderEnhancements(message, null, null, host, { lookupRendered: true });
            return true;
        },
        placeDeleteButton,
        getExportMergePortraitSrc,
        suppressGenericPortraitSetting: () => true,
        deferGenericPortrait: () => true
    });

    if (game.ready) {
        registerExportHooks();
        onReady();
    } else {
        Hooks.once('ready', () => {
            registerExportHooks();
            onReady();
        });
    }
}
