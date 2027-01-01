// Mark only system-decorated, visible cards. The shared profile compiler
// handles inheritance, script runs and font definitions in both outputs.
export function markOrdemFonts(element, content) {
    if (!content) return;
    content.dataset.lichsomaFont ??= 'body';
    for (const body of content.querySelectorAll('.ordem-chat-card,.ordem-card-subtitle'))
        body.dataset.lichsomaFont ??= 'body';
    for (const title of element.querySelectorAll(
        ':scope > .message-header .ordem-message-title, :scope > .message-content :is(.ordem-card-title,.ordem-notice-eyebrow)'
    )) title.dataset.lichsomaFont ??= 'title';
    for (const dice of content.querySelectorAll('.lichsoma-ordem-dice :is(.dice-formula,.dice-total,.dice-tooltip,.dice-flavor)'))
        dice.dataset.lichsomaFont ??= 'dice';
}
