import {registerChatSystemModule} from '../../lichsoma-chat-system-registry.js';
import {LICHSOMA_SYSTEM_PAYLOAD_CLASS} from '../../lichsoma-chat-payload-classifier.js';
import {fetchTextAsset} from '../../lichsoma-shared-utils.js';
import {markCardRoles} from '../card-roles.js';

const cssPath = 'modules/lichsoma-speaker-selector/styles/systems/bitd/export.css';

function prepare({message, element}) {
    if (message?.isContentVisible === false) return false;
    const content = element?.querySelector('.message-content');
    const card = content?.querySelector(':scope > .roll-message');
    if (!card?.querySelector(':scope > .roll-header .roll-name.bitd-header') ||
        !card.querySelector(':scope > .roll-results,:scope > .item-description')) return false;
    content.classList.add(LICHSOMA_SYSTEM_PAYLOAD_CLASS);
    card.classList.add('lichsoma-bitd-card');
    markCardRoles(card, {
        title: '.roll-name,.roll-results h4,.roll-results h5',
        body: '.roll-subheader,.roll-subheader h4',
        dice: '.roll-dice,.roll-dice > .dice'
    });
    return false;
}

let initialized = false;
export function initializeSystemAdapter() {
    if (initialized || game.system?.id !== 'bitd') return;
    initialized = true;
    registerChatSystemModule('bitd', {
        prepareLivePresentation: prepare,
        prepareExportPresentation: prepare
    });
    Hooks.on('lichsoma-speaker-selector.chatLogExportAdditionalCSS', () =>
        fetchTextAsset(cssPath, {label:'Blades in the Dark chat CSS'}));
}
