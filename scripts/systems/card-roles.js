// Only call after the active adapter has recognized a rendered card.
// Explicit system roles and icon fonts take precedence over adapter defaults.
export function markCardRoles(root, {title, body, dice, ignore} = {}) {
    if (!root || root.closest('[data-lichsoma-font="ignore"]')) return;
    const mark = (selector, role) => {
        if (!selector) return;
        for (const el of root.querySelectorAll(selector)) {
            if (el.matches('svg,i.fa,.fas,.far,.fab,[class*="fa-"]') ||
                el.closest('[data-lichsoma-font="ignore"]')) continue;
            el.dataset.lichsomaFont ??= role;
        }
    };
    mark(ignore, 'ignore');
    mark(title, 'title');
    mark(dice, 'dice');
    mark('.dice-formula,.dice-total,.dice-tooltip,.dice-flavor', 'dice');
    mark(body, 'body');
    root.dataset.lichsomaFont ??= 'body';
}
