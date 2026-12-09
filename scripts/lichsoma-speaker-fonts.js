/** Font parsing and DOM font styles; no persisted setting writes. */
import {normalizeFontFamilyName,extractFirstFontFamily,extractWebfontPresentation,escapeCssString,quoteFontFamily} from './lichsoma-shared-utils.js';
export function createSpeakerFonts(host) {
  return {
    _normalizeFontFamilyName(name) {
        return normalizeFontFamilyName(name);
    },
    _extractFirstFontFamily(cssText) {
        return extractFirstFontFamily(cssText);
    },
    _getWebfontCSS(settingKey) {
        try {
            return String(game.settings.get('lichsoma-speaker-selector', settingKey) ?? '');
        } catch (_error) {
            return '';
        }
    },
    _getWebfontFamily(settingKey) {
        return host._extractFirstFontFamily(host._getWebfontCSS(settingKey));
    },
    _getWebfontPresentation(settingKey) {
        return extractWebfontPresentation(host._getWebfontCSS(settingKey));
    },
    _escapeCssString(value) {
        return escapeCssString(value);
    },
    _quoteFontFamily(font) {
        return quoteFontFamily(font);
    },
    _applyNarratorFont() {
        if (!host._narratorTextElement) return;

        try {
            const profile = host._getWebfontPresentation(host.SETTINGS.NARRATOR_WEBFONT_CSS);
            const narratorFontSize = game.settings.get('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_FONT_SIZE);
            const style = host._narratorTextElement.style;

            // 웹폰트 CSS가 비어 있으면 Foundry의 기존 폰트 패밀리를 그대로 상속한다.
            if (profile.family) {
                style.setProperty('font-family', `${host._quoteFontFamily(profile.family)}, sans-serif`);
            } else {
                style.removeProperty('font-family');
            }

            style.setProperty('font-size', `${narratorFontSize || 18}px`);
            style.setProperty('font-weight', profile.weight || '900');
            style.setProperty('font-style', profile.style || 'italic');

            if (profile.variationSettings) {
                style.setProperty('font-variation-settings', profile.variationSettings);
            } else {
                style.removeProperty('font-variation-settings');
            }
        } catch (_error) {
            // 설정이 아직 로드되지 않은 경우 무시
        }
    },
    _applyChatFonts: function() {
    try {
        if (!game.settings || !game.settings.settings) {
            setTimeout(() => host._applyChatFonts(), 100);
            return;
        }

        document.getElementById('lichsoma-chat-fonts')?.remove();

        const settingKeys = [
            host.SETTINGS.CHAT_HEADER_WEBFONT_CSS,
            host.SETTINGS.CHAT_MESSAGE_WEBFONT_CSS,
            host.SETTINGS.CHAT_DICE_WEBFONT_CSS,
            host.SETTINGS.NARRATOR_WEBFONT_CSS
        ];
        const cssByKey = Object.fromEntries(settingKeys.map(key => [key, host._getWebfontCSS(key)]));
        const profileByKey = Object.fromEntries(settingKeys.map(key => [key, extractWebfontPresentation(cssByKey[key])]));

        let headerFontSize = 20;
        let messageFontSize = 15;
        try {
            headerFontSize = game.settings.get('lichsoma-speaker-selector', host.SETTINGS.CHAT_HEADER_FONT_SIZE);
            messageFontSize = game.settings.get('lichsoma-speaker-selector', host.SETTINGS.CHAT_MESSAGE_FONT_SIZE);
        } catch (_error) {
            setTimeout(() => host._applyChatFonts(), 100);
            return;
        }

        const rawWebfontCSS = [...new Set(Object.values(cssByKey).map(css => css.trim()).filter(Boolean))];
        const rules = [];
        const buildDeclarations = (profile, defaults = {}, { includeFamily = true } = {}) => {
            const declarations = [];
            if (includeFamily && profile?.family) {
                declarations.push(`font-family: ${host._quoteFontFamily(profile.family)}, sans-serif`);
            }
            const weight = profile?.weight || defaults.weight || '';
            const style = profile?.style || defaults.style || '';
            const variationSettings = profile?.variationSettings || '';
            if (weight) declarations.push(`font-weight: ${weight}`);
            if (style) declarations.push(`font-style: ${style}`);
            if (variationSettings) declarations.push(`font-variation-settings: ${variationSettings}`);
            return declarations;
        };
        const addRule = (selector, declarations, { important = true } = {}) => {
            if (!declarations.length) return;
            const suffix = important ? ' !important' : '';
            rules.push(`${selector} { ${declarations.map(value => `${value}${suffix}`).join('; ')}; }`);
        };

        const headerProfile = profileByKey[host.SETTINGS.CHAT_HEADER_WEBFONT_CSS];
        const headerDeclarations = buildDeclarations(headerProfile, { weight: '900', style: 'normal' });
        if (headerFontSize) headerDeclarations.push(`font-size: ${headerFontSize}px`);
        addRule('.lichsoma-chat-header .message-sender', headerDeclarations);

        const messageProfile = profileByKey[host.SETTINGS.CHAT_MESSAGE_WEBFONT_CSS];
        const messageDeclarations = buildDeclarations(messageProfile, { weight: '500', style: 'normal' });
        if (messageFontSize) messageDeclarations.push(`font-size: ${messageFontSize}px`);
        addRule('.lichsoma-simple-text-payload > .message-content', messageDeclarations);

        addRule(
            '.dice-roll.lichsoma-core-dice :where(.dice-formula, .dice-total, .dice-tooltip, .dice-flavor)',
            buildDeclarations(profileByKey[host.SETTINGS.CHAT_DICE_WEBFONT_CSS]),
            { important: false }
        );

        addRule(
            '.lichsoma-narrator-card .narrator-card',
            buildDeclarations(profileByKey[host.SETTINGS.NARRATOR_WEBFONT_CSS], { weight: '500', style: 'italic' })
        );

        const style = document.createElement('style');
        style.id = 'lichsoma-chat-fonts';
        style.textContent = [
            ...rawWebfontCSS.map((css, index) => `/* LichSOMA webfont ${index + 1} */\n${css}`),
            ...rules
        ].join('\n\n');
        document.head.appendChild(style);
    } catch (_error) {
        // 폰트 CSS 적용 실패는 채팅 렌더링을 중단하지 않는다.
    }
    }
  };
}
