import { combatRole, canMerge, getNarratorMergeMeta, getMergeLabel, getMergeScope, getQuestMergeMeta, isValidMergeMeta, resolveMergeSpeaker, isHiddenQuestCopy } from './lichsoma-chat-merge-meta.js';
/**
 * LichSOMA Chat Merge
 * 채팅 메시지 머지 기능 (같은 유저, 같은 포트레잇, 같은 화자 키일 때 헤더 숨김)
 */

import { ChatSystemBridge } from './lichsoma-chat-system-registry.js';
import { LichsomaChatDom } from './lichsoma-chat-dom.js';
import { ActorEmotions } from './lichsoma-actor-emotions.js';
import { getMessageAuthorId } from './lichsoma-shared-utils.js';
import { registerChatRenderProcessor } from './lichsoma-chat-render-pipeline.js';

export class ChatMerge {
    static SETTING_KEY = 'enableChatMerge';
    static _mainFollowers = new WeakSet();
    static _processedChatLogs = new WeakSet();

    static initialize() {
        // 새 메시지가 렌더링될 때 머지 처리.
        // prepend batch의 경계 보정을 위해 현재 메시지뿐 아니라 바로 다음 메시지도 재검사한다.
        registerChatRenderProcessor('chat-merge', 400, (message, html, data) => {
            const messageElement = LichsomaChatDom.getChatMessageElement(html);

            setTimeout(() => {
                this._checkAndMergeMessage(message, messageElement);
                this.recheckNextMessage(messageElement);
            }, 0);
        }, { runInExport: false });

        // 채팅 로그가 렌더링될 때 전체 순회는 chat-log DOM 인스턴스당 1회로 제한한다.
        // 이후 같은 로그에서 발생하는 렌더 훅은 경계 메시지만 재검사한다.
        Hooks.on('renderChatLog', (app, html, data) => {
            setTimeout(() => {
                const chatLog = this._getChatLogFromRoot(html) || LichsomaChatDom.getMainChatLog(document);
                if (!chatLog) return;

                if (!this._processedChatLogs.has(chatLog)) {
                    this._processedChatLogs.add(chatLog);
                    this._processAllMessages(chatLog);
                } else {
                    this.recheckVisibleBoundaries(chatLog);
                }
            }, 0);
        });

        // 메시지 삭제 후 다음 메시지의 머지 조건 재확인
        Hooks.on('deleteChatMessage', (message, options, userId) => {
            this._scheduleRecheckAfterDelete(message);
        });
    }

    static _isMergeEnabled() {
        try {
            return game.settings.get('lichsoma-speaker-selector', ChatMerge.SETTING_KEY) === true;
        } catch (e) {
            return false;
        }
    }

    /**
     * 삭제된 메시지의 바로 다음 메시지를 재검사.
     * DOM 직접 querySelector 대신 LichsomaChatDom helper를 사용한다.
     */
    static _scheduleRecheckAfterDelete(message) {
        const deletedTimestamp = message.timestamp ?? 0;
        const nextMessage = game.messages.contents
            .filter(m => (m.timestamp ?? 0) > deletedTimestamp && !isHiddenQuestCopy(m, game.user.isGM))
            .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))[0];

        if (!nextMessage) return;

        const nextMessageId = nextMessage.id;
        const deletedMessageId = message.id;

        const checkAndUpdate = (attempt = 0) => {
            const maxAttempts = 10;

            const deletedElement = LichsomaChatDom.findRenderedMessageById(deletedMessageId);
            if (deletedElement && attempt < maxAttempts) {
                setTimeout(() => checkAndUpdate(attempt + 1), 100);
                return;
            }

            const nextMsg = game.messages.get(nextMessageId);
            if (!nextMsg) return;

            const nextMessageElement = LichsomaChatDom.findRenderedMessageById(nextMessageId);
            if (!nextMessageElement) return;

            this._checkAndMergeMessage(nextMsg, nextMessageElement);
        };

        setTimeout(() => checkAndUpdate(0), 100);
    }

    /**
     * 메시지 컨텐츠가 <hr> 뿐인지 확인
     */
    static _isOnlyHrMessage(messageElement) {
        return LichsomaChatDom.isOnlyHrMessage(messageElement);
    }

    /**
     * 메신저 메시지인지 확인 (lichsoma-fvtt-smartphone 모듈)
     */
    static _isMessengerMessage(message) {
        const flags = message?.flags?.['lichsoma-fvtt-smartphone'];
        return flags && (flags.type === 'messenger-message' || flags.type === 'sns-dm-message');
    }

    /**
     * narrator-card 포함 여부.
     * 기존 문자열 검색 대신 DOM query를 사용한다.
     */
    static _hasNarratorCard(messageElement) {
        return LichsomaChatDom.hasNarratorCard(messageElement);
    }

    /**
     * DOM 요소에서 ChatMessage 문서 찾기.
     */
    static _getMessageFromElement(messageElement) {
        const messageId = LichsomaChatDom.getMessageId(messageElement);
        if (!messageId) return null;
        return game.messages.get(messageId) || null;
    }

    /**
     * root 자신이 chat-log인 경우까지 포함해서 채팅 로그를 찾는다.
     */
    static _getChatLogFromRoot(root) {
        const el = LichsomaChatDom.asElement(root);

        if (el && el !== document && el.matches?.('ol.chat-log, .chat-log')) {
            return LichsomaChatDom.isInChatNotifications(el) ? null : el;
        }

        return LichsomaChatDom.getMainChatLog(el || document);
    }

    /**
     * 머지 비교용 메타데이터.
     */
    static _normalizeId(value) {
        if (!value) return null;
        if (typeof value === 'string') return value;
        return value.id || value._id || value.uuid || null;
    }

    static _resolveActor(actorRef) {
        if (!actorRef) return null;
        if (typeof actorRef === 'object') return actorRef;
        return game.actors?.get(actorRef) || null;
    }

    static _resolveToken(tokenRef) {
        if (!tokenRef) return null;
        if (typeof tokenRef === 'object') return tokenRef.document || tokenRef;
        return globalThis.canvas?.tokens?.placeables?.find(t => t.id === tokenRef)?.document
            || globalThis.canvas?.scene?.tokens?.get(tokenRef)
            || game.scenes?.active?.tokens?.get(tokenRef)
            || null;
    }

    static _getFallbackPortraitSrc(message) {
        if (!message) return null;
        const flags = message.flags?.['lichsoma-speaker-selector'] || {};
        if (flags.emotionPortrait) return flags.emotionPortrait;
        if (flags.portraitSrc) return flags.portraitSrc;

        try {
            const emotionPortrait = ActorEmotions?.getEmotionPortraitForMessage?.(message);
            if (emotionPortrait) return emotionPortrait;
        } catch (e) {
            // ignore
        }

        const speaker = message.speaker || {};
        const actorId = this._normalizeId(flags.actorId || speaker.actor || null);
        const actor = this._resolveActor(actorId || speaker.actor);

        try {
            if (actor?.id) {
                const savedEmotion = ActorEmotions?.getSavedEmotion?.(actor.id);
                if (savedEmotion?.emotionPortrait) return savedEmotion.emotionPortrait;
            }
        } catch (e) {
            // ignore
        }

        const tokenId = this._normalizeId(flags.tokenId || speaker.token || null);
        const token = this._resolveToken(tokenId || speaker.token);
        const tokenSrc = token?.texture?.src || token?.document?.texture?.src || null;
        if (tokenSrc) return tokenSrc;
        if (actor?.img) return actor.img;
        if (actor?.prototypeToken?.texture?.src) return actor.prototypeToken.texture.src;

        const authorId = getMessageAuthorId(message);
        return authorId ? game.users?.get(authorId)?.avatar || null : null;
    }

    // Shared by the live log and the detached export, before image embedding.
    static getMergeMeta(message, element) {
        const quest = getQuestMergeMeta(message);
        if (quest) return quest;
        const flags = message.flags?.['lichsoma-speaker-selector'] || {};
        const userId = flags.userId || getMessageAuthorId(message);
        const alwaysUseActor = game.settings.get('lichsoma-speaker-selector', 'alwaysUseActor') === true;
        const portraitSrc = flags.portraitSrc || flags.emotionPortrait
            || element?.querySelector(':scope > .message-header .lichsoma-chat-portrait')?.getAttribute('src')
            || ChatSystemBridge.export.mergePortraitSrc(message, element)
            || this._getFallbackPortraitSrc(message);
        const source = globalThis.DX3rdRefs?.source(message);
        const individual = source?.startsWith("Scene.") ? source : null;
        return {
            scope: getMergeScope(message),
            label: getMergeLabel(message, element),
            userId, portraitSrc,
            actorId: individual || message.speaker?.actor || flags.actorId,
            authorId: getMessageAuthorId(message),
            ...resolveMergeSpeaker(flags, message.speaker || {}, userId, alwaysUseActor),
            ...(individual ? {mergeSpeakerType: "token", mergeSpeakerId: individual} : {})
        };
    }

    static _visibleSibling(element, next = false) {
        const step = node => next ? LichsomaChatDom.getNextChatMessageElement(node)
            : LichsomaChatDom.getPreviousChatMessageElement(node);
        let sibling = step(element);
        while (sibling && isHiddenQuestCopy(this._getMessageFromElement(sibling), game.user.isGM)) {
            sibling = step(sibling);
        }
        return sibling;
    }

    // One pair of directional rules for incremental rendering, history and export.
    // A current-only exclusion must still allow the next row to follow this one.
    static mergeState(message, element, enabled = true) {
        const hr = this._isOnlyHrMessage(element);
        const narrator = this._hasNarratorCard(element);
        const messenger = !!this._isMessengerMessage(message);
        element.classList.toggle('lichsoma-hr-only', hr);
        element.classList.toggle('lichsoma-narrator-card', narrator);
        element.classList.toggle('lichsoma-messenger-message', messenger);
        const meta = narrator ? getNarratorMergeMeta(message) : this.getMergeMeta(message, element);
        element.classList.toggle('lichsoma-quest-card', !!meta.isQuest);
        // DX3rd renders both sheet checks and system notices inside .dx3rd-info.
        const dx = message.flags?.['dx3rd-fvtt'];
        const sheetRoll = message.rolls?.length || dx?.sheetRollKind || dx?.sheetJudgmentLabel
            || element.classList.contains('dx3rd-sheet-roll-message');
        const notice = element.classList.contains('dx3rd-system-message')
            || (!sheetRoll && !dx?.actionDeclaration && !dx?.actionResult && (element.classList.contains('dx3rd-info-message')
                || !!element.querySelector(':scope > .message-content > .dx3rd-info')))
            || !!element.querySelector(':scope > .message-content > :is(.dx3rd-system,.cain-alter-track-notice-wrap,.cain-alter-track-notice-card)');
        meta.followsMain = this._mainFollowers.has(element);
        meta.combatRole = combatRole(message, element);
        element.classList.toggle('lichsoma-dx-phase', meta.combatRole === 'phase');
        const regular = !hr && !narrator && !messenger && !meta.isQuest;
        element.classList.toggle('lichsoma-system-notice', regular && notice);
        const conversation = regular && !notice;
        element.classList.toggle('lichsoma-conversation', conversation);
        element.classList.toggle('lichsoma-private', conversation && !!(message.blind || message.whisper?.length || message.whisper?.size));
        if (!enabled || hr || messenger || notice || !isValidMergeMeta(meta)) {
            return { meta, current: null, previous: null };
        }
        const { merge, export: legacy } = ChatSystemBridge;
        return {
            meta,
            current: merge.excludeCurrent(message, element) || legacy.excludeCurrent(message, element) ? null : meta,
            previous: merge.excludePrevious(message, element) || legacy.excludePrevious(message, element) ? null : meta
        };
    }

    static applyMerge(message, element, previous, enabled = true, exporting = false) {
        const state = this.mergeState(message, element, enabled);
        if (exporting) element.classList.toggle('lichsoma-own-message', state.meta.userId === game.user.id);
        const merged = canMerge(state.current, previous);
        state.meta.followsMain = merged && (previous.combatRole === 'actor' || !!previous.followsMain);
        if (state.meta.followsMain) this._mainFollowers.add(element);
        else this._mainFollowers.delete(element);
        element.classList.toggle('lichsoma-merged', merged);
        return state.previous;
    }

    static _checkAndMergeMessage(message, html) {
        const element = LichsomaChatDom.getChatMessageElement(html);
        if (!element || !message) return;
        const hiddenCopy = isHiddenQuestCopy(message, game.user.isGM);
        element.classList.toggle('lichsoma-hidden-copy', hiddenCopy);
        if (hiddenCopy || LichsomaChatDom.isInChatNotifications(element) || !LichsomaChatDom.getChatLogForMessage(element)) {
            element.classList.remove('lichsoma-merged');
            return;
        }
        const sibling = this._visibleSibling(element);
        const prev = sibling && this._getMessageFromElement(sibling);
        const enabled = this._isMergeEnabled();
        let previous = prev ? this.mergeState(prev, sibling).previous : null;
        // After insertion or deletion, propagate only as far as group membership changes.
        let row = element;
        while (row && message) {
            const followed = this._mainFollowers.has(row);
            previous = this.applyMerge(message, row, previous, enabled);
            if (followed === this._mainFollowers.has(row)) break;
            row = this._visibleSibling(row, true);
            message = row && this._getMessageFromElement(row);
        }
    }

    static recheckMessageElement(messageElement) {
        const element = LichsomaChatDom.getChatMessageElement(messageElement);
        if (!element) return;
        const message = this._getMessageFromElement(element);
        if (!message) {
            element.classList.remove('lichsoma-merged');
            return;
        }
        this._checkAndMergeMessage(message, element);
    }

    static recheckNextMessage(messageElement) {
        const nextElement = this._visibleSibling(messageElement, true);
        if (nextElement) this.recheckMessageElement(nextElement);
    }

    static recheckMessageAndNext(messageElement) {
        const element = LichsomaChatDom.getChatMessageElement(messageElement);
        if (!element) return;
        this.recheckMessageElement(element);
        this.recheckNextMessage(element);
    }

    static recheckMessageElements(messageElements = []) {
        const seen = new Set();
        for (const candidate of messageElements) {
            const element = LichsomaChatDom.getChatMessageElement(candidate);
            if (!element) continue;
            const id = LichsomaChatDom.getMessageId(element) || element;
            if (seen.has(id)) continue;
            seen.add(id);
            this.recheckMessageAndNext(element);
        }
    }

    static recheckVisibleBoundaries(root = document) {
        const chatLog = this._getChatLogFromRoot(root) || LichsomaChatDom.getMainChatLog(document);
        if (!chatLog) return;
        // Only the first two and the last row can straddle the loaded range.
        const isRow = el => el.matches?.('.chat-message[data-message-id]') && !LichsomaChatDom.isInChatNotifications(el);
        const boundary = [];
        for (let el = chatLog.firstElementChild; el && boundary.length < 2; el = el.nextElementSibling) {
            if (isRow(el)) boundary.push(el);
        }
        if (!boundary.length) return;
        for (let el = chatLog.lastElementChild; el && el !== boundary.at(-1); el = el.previousElementSibling) {
            if (isRow(el)) {
                boundary.push(el);
                break;
            }
        }
        this.recheckMessageElements(boundary);
    }

    /**
     * 채팅 로그의 모든 메시지에 대해 머지 처리.
     *
     * 기존의 테마/표시 클래스까지 포함한 과도한 채팅 로그 selector 의존을 제거하고,
     * `ol.chat-log, .chat-log` 기반으로 완화한다.
     */
    static _processAllMessages(html) {
        const chatLog = this._getChatLogFromRoot(html) || LichsomaChatDom.getMainChatLog(document);
        if (!chatLog) return;

        const allMessages = Array.from(chatLog.querySelectorAll(':scope > .chat-message[data-message-id]'))
            .filter(messageEl => !LichsomaChatDom.isInChatNotifications(messageEl));

        const enabled = this._isMergeEnabled();

        let prevMeta = null;

        allMessages.forEach((messageElement) => {
            const message = this._getMessageFromElement(messageElement);
            if (!message) {
                messageElement.classList.remove('lichsoma-merged');
                prevMeta = null;
                return;
            }

            const hiddenCopy = isHiddenQuestCopy(message, game.user.isGM);
            messageElement.classList.toggle('lichsoma-hidden-copy', hiddenCopy);
            if (hiddenCopy) {
                messageElement.classList.remove('lichsoma-merged');
                return;
            }
            prevMeta = this.applyMerge(message, messageElement, prevMeta, enabled);
        });
    }
}
