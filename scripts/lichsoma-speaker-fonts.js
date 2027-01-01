import {readProfiles,buildFonts,formatFonts} from './lichsoma-font-profiles.js';
import {registerChatRenderProcessor} from './lichsoma-chat-render-pipeline.js';
/** Font parsing and DOM font styles; no persisted setting writes. */
import {normalizeFontFamilyName,extractFirstFontFamily,extractWebfontPresentation,escapeCssString,quoteFontFamily} from './lichsoma-shared-utils.js';
export function createSpeakerFonts(host) {
  registerChatRenderProcessor('font-runs',990,(_message,element)=>formatFonts(element));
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
        // Both the animated line and the static chat card use the same stylesheet.
        if (!document.getElementById('lichsoma-chat-fonts')) host._applyChatFonts();
    },
    _applyChatFonts() {
        const profile=readProfiles();
        const style=document.getElementById('lichsoma-chat-fonts') || document.createElement('style');
        style.id='lichsoma-chat-fonts';
        style.textContent=buildFonts(profile);
        if(!style.isConnected) document.head.append(style);
        for(const message of document.querySelectorAll('.chat-message'))formatFonts(message);
    }
  };
}
