import { getMessageAuthorId } from './lichsoma-shared-utils.js';

// Foundry stores public messages with no whisper recipients. Reject malformed lists.
export function getMergeScope(message) {
    const recipients = message.whisper ?? [];
    if (!Array.isArray(recipients) && !(recipients instanceof Set)) return null;
    const ids = Array.from(recipients, user => typeof user === 'string' ? user : user?.id);
    if (ids.some(id => typeof id !== 'string' || !id)) return null;
    return JSON.stringify([!!message.blind, [...new Set(ids)].sort()]);
}

// Compare what this viewer actually sees, including native system subtitles.
// textContent works for detached exports and previously collapsed senders.
export function getMergeLabel(message, element) {
    const sender = element?.querySelector(':scope > .message-header > .message-sender');
    // In D&D a private roll replaces the recipient subtitle with the GM name.
    // The recipient IDs are already compared separately in getMergeScope.
    const title = element?.classList?.contains('lichsoma-dnd5e-native-header') &&
        message.whisper?.length && sender?.querySelector('.name-stacked > .title');
    let identity = title || sender;
    if (identity?.querySelector?.('.flavor-text, .whisper-to')) {
        identity = identity.cloneNode(true);
        identity.querySelectorAll('.flavor-text, .whisper-to').forEach(node => node.remove());
    }
    const label = identity?.textContent?.trim() || message.flags?.['lichsoma-speaker-selector']?.senderAlias
        || message.speaker?.alias || message.alias || '';
    return String(label).trim().replace(/\s+/g, ' ');
}

export function getQuestMergeMeta(message) {
    if (!message?.flags?.['lichsoma-quest-tracker']?.kind) return null;
    const { questId, kind } = message.flags['lichsoma-quest-tracker'];
    return { userId: getMessageAuthorId(message), isQuest: true, scope: getMergeScope(message),
        questId: typeof questId === 'string' ? questId.trim() : '', kind };
}

// Older narrator messages persisted the GM avatar with userId, including /desc.
export function narratorPortrait(message) {
    const flags = message?.flags?.['lichsoma-speaker-selector'] ?? {};
    if (flags.emotionPortrait) return flags.emotionPortrait;
    if (flags.explicitPortrait || (!flags.narratorTyping && !flags.explicitDesc && !flags.userId)) {
        return flags.portraitSrc || '';
    }
    return '';
}

// DX3rd uses the same markup for GM phases and an actor's main process.
// Use the original speaker, not the selected speaker or a translated phase name.
export function combatRole(message, element) {
    if (!element?.querySelector?.(':scope > .message-content > :is(.dx3rd-combat-msg,.dx3rd-combat-start-msg,.dx3rd-combat-end-msg):only-child')) return null;
    if (message.speaker?.actor || message.speaker?.token) return 'actor';
    if (message.whisper?.length || message.whisper?.size || message.blind || message.rolls?.length || message.flavor) return null;
    return 'phase';
}

export function getNarratorMergeMeta(message) {
    return { userId: getMessageAuthorId(message), isNarrator: true, narratorPortrait: narratorPortrait(message), scope: getMergeScope(message) };
}

export function isValidMergeMeta(meta) {
    return !!(meta?.scope && (meta.isQuest || (meta.isNarrator && meta.userId) ||
        (meta.userId && meta.portraitSrc && meta.mergeSpeakerType && meta.mergeSpeakerId)));
}

const questUpdates = new Set(['started', 'revealed', 'updated', 'soon', 'progress']);

export function canMerge(current, previous) {
    if (!isValidMergeMeta(current) || !isValidMergeMeta(previous)) return false;
    if (current.scope !== previous.scope || current.combatRole === 'actor') return false;
    // A main process opens a new group. Its actor-only speaker can hand off to a token.
    if (previous.combatRole === 'actor' || previous.followsMain) {
        return !current.combatRole && !current.isQuest && !current.isNarrator &&
            !!previous.actorId && previous.actorId === current.actorId &&
            !!previous.authorId && previous.authorId === current.authorId;
    }
    if (current.combatRole !== previous.combatRole) return false;
    if (current.isNarrator || previous.isNarrator) {
        return current.isNarrator === previous.isNarrator && current.userId === previous.userId
            && current.narratorPortrait === previous.narratorPortrait;
    }
    if (current.isQuest || previous.isQuest) {
        // Only updates can continue a known quest. Announcements start a group.
        return !!(current.isQuest && previous.isQuest && current.questId
            && current.questId === previous.questId
            && questUpdates.has(current.kind)
            && (questUpdates.has(previous.kind) || previous.kind === 'newQuest'));
    }
    return current.label === previous.label &&
        current.userId === previous.userId &&
        current.portraitSrc === previous.portraitSrc &&
        current.mergeSpeakerType === previous.mergeSpeakerType &&
        current.mergeSpeakerId === previous.mergeSpeakerId;
}

// Persisted keys win. Legacy messages resolve token, actor and user in the
// same order as newly created messages, even when the portrait is hidden.
export function resolveMergeSpeaker(flags, speaker, userId, alwaysUseActor) {
    const id = value => typeof value === 'string' ? value : value?.id || value?._id || value?.uuid;
    const token = id(flags.tokenId) || id(speaker.token);
    const actor = id(flags.actorId) || id(speaker.actor);
    const saved = id(flags.mergeSpeakerId);
    const useToken = !alwaysUseActor && !!token;
    const mergeSpeakerId = saved || (useToken ? token : actor || userId);
    const mergeSpeakerType = saved && flags.mergeSpeakerType ||
        (token && mergeSpeakerId === token ? 'token' : actor && mergeSpeakerId === actor ? 'actor' : 'user');
    return { mergeSpeakerId, mergeSpeakerType };
}

export function isHiddenQuestCopy(message, isGM) {
    return !!(isGM && message?.flags?.['lichsoma-quest-tracker']?.playerCopy);
}
