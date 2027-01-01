// Filter grouping rules recursively so a single chat selector cannot pull
// an entire @layer or @media block of sheet styles into a saved log.
export function collectCardRules(rules, matches) {
    const parts = [];
    for (const rule of rules ?? []) {
        const text = rule.cssText || '';
        if (!rule.selectorText && rule.cssRules && /^@(media|layer|supports|container)\b/i.test(text)) {
            const children = collectCardRules(rule.cssRules, matches);
            if (children) parts.push(text.slice(0, text.indexOf('{') + 1) + children + '}');
            continue;
        }
        const selector = rule.selectorText || '';
        if (/(?:\.sheet\b|#measurement\b|#token-hud\b|\.sheet-navigation\b)/.test(selector)
            && !/\.(?:chat-message|chat-card|message-content)\b/.test(selector)) continue;
        if (matches(text)) parts.push(text);
    }
    return parts.join('\n');
}
