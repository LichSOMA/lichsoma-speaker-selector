import {fetchTextAsset} from './lichsoma-shared-utils.js';

const systemHook = 'lichsoma-speaker-selector.chatLogExportSystemV1';
const extensionHook = 'lichsoma-speaker-selector.chatLogExportAdditionalCSS';

// The system owns one ordered set of public card styles. Adapters for older
// systems supply a fallback. Theme patches remain additive extension hooks.
export async function collectChatStyles(systemId, hooks, getCallback, fetchCSS = fetchTextAsset) {
    let provider, fallback;
    hooks.callAll?.(systemHook, spec => {
        if (!systemId || spec?.systemId !== systemId) return;
        if (typeof spec.fallback === 'function') fallback ??= spec.fallback;
        else if (Array.isArray(spec.styles) && spec.styles.length) provider ??= spec;
    });

    const styles = [];
    if (provider) {
        try {
            const paths = [...new Set(provider.styles)];
            if (!/^[a-z0-9_-]+$/i.test(systemId) || paths.some(path =>
                typeof path !== 'string' || !/^(?:[\w-]+\/)*[\w.-]+\.css$/i.test(path))) {
                throw new Error('Invalid system chat CSS path');
            }
            const assets = await Promise.all(paths.map(path =>
                fetchCSS('systems/' + systemId + '/' + path, {label: systemId + ' chat CSS'})));
            if (!assets.every(css => typeof css === 'string' && css.trim())) throw new Error('Missing system chat CSS');
            styles.push(...assets);
        } catch (error) {
            console.warn('[Speaker Selector] Cannot load card styles:', systemId, error);
        }
    }
    if (!styles.length && fallback) {
        try { styles.push(await fallback()); }
        catch (error) { console.warn('[Speaker Selector] Card fallback failed:', systemId, error); }
    }

    const callbacks = (hooks.events[extensionHook] || []).map(getCallback)
        .filter(fn => fn && !(styles.length && fn === provider?.legacyCSS));
    const extras = await Promise.all(callbacks.map(async fn => {
        try { return await fn(); }
        catch (error) { console.warn('[Speaker Selector] CSS hook failed:', error); }
    }));
    // Separate blocks preserve @import at the beginning of each file.
    return [...styles, ...extras].filter(css => typeof css === 'string' && css.trim())
        .map(css => '<style>\n' + css.replace(/<\/style/gi, '<\\/style') + '\n</style>').join('\n');
}
