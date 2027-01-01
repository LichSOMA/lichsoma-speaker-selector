// Generated from standalone-build/src/lichsoma-speaker-selector by build.mjs
import { narratorPortrait, combatRole } from './lichsoma-chat-merge-meta.js';
import { stripRuby } from './lichsoma-ruby.js';
import * as speakerSettings from './lichsoma-speaker-settings.js';
import {formatFonts} from './lichsoma-font-profiles.js';
import {createSpeakerFonts} from './lichsoma-speaker-fonts.js';
import {createActorGridController} from './lichsoma-speaker-grid.js';
import {createNarratorController} from './lichsoma-narrator-controller.js';
/**
 * LichSOMA Speaker Selector
 * 토큰에 구애 받지 않고 스피커를 선택할 수 있는 모듈
 */

import {ChatUI} from './lichsoma-chat-ui.js';

import {getRegisteredChatRenderProcessors, initializeChatRenderPipeline, registerChatRenderProcessor} from './lichsoma-chat-render-pipeline.js';
import {getRegisteredSocketTypes} from './lichsoma-socket-router.js';
import {getChatTheme} from './lichsoma-chat-theme.js';
import {installModuleApi} from './lichsoma-module-api.js';
import {ChatSystemBridge, registerChatSystemModule, unregisterChatSystemModule} from './lichsoma-chat-system-registry.js';
import {ActorEmotions} from './lichsoma-actor-emotions.js';
import {ChatMerge} from './lichsoma-chat-merge.js';
import {ChatRubyHandler} from './lichsoma-chat-handler.js';
import {LichsomaChatDom} from './lichsoma-chat-dom.js';
import {classifyLichsomaChatPayload} from './lichsoma-chat-payload-classifier.js';
import {ChatRenderLimiter} from './lichsoma-chat-render-limiter.js';
import {chatMessageDeletion} from './lichsoma-chat-delete.js';
import {getMessageAuthorColor} from './lichsoma-shared-utils.js';
import {activeSystemSuppressesGenericPortraitSetting} from './lichsoma-system-loader.js';

export class SpeakerSelector {
    static SETTINGS = speakerSettings.SPEAKER_SETTINGS;
    
    static _chatInputPendingText = '';
    static _chatInputPendingUntil = 0;
    static _chatInputPendingUserId = null;
    static _chatInputGlobalListenersRegistered = false;
    static _postProcessedChatLogs = new WeakSet();
    static _pendingCreatedMessageUpdates = new Map();

    static _getChatInputElement(root = document) {
        return LichsomaChatDom.getChatInput(root) || LichsomaChatDom.getChatInput(document);
    }

    static _getChatFormElement(root = document) {
        return LichsomaChatDom.getChatForm(root) || LichsomaChatDom.getSidebarChatForm(document) || LichsomaChatDom.getChatForm(document);
    }

    static _getSidebarChatFormElement(root = document) {
        return LichsomaChatDom.getSidebarChatForm(root) || LichsomaChatDom.getSidebarChatForm(document);
    }

    static _getChatInputText(chatInput) {
        if (!chatInput) return '';
        if (typeof chatInput.value === 'string') return chatInput.value;
        const pmRoot = LichsomaChatDom.getProseMirrorRoot(chatInput);
        return (pmRoot?.innerText ?? pmRoot?.textContent ?? chatInput.textContent ?? '').trim();
    }

    static _replaceTextEllipsesInHtml(content) {
        if (typeof content !== 'string' || !content.includes('...')) return content;

        const replaceEllipses = (text) => String(text ?? '').replace(/\.\.\./g, '…');

        // HTML 태그가 없는 일반 텍스트는 그대로 치환한다.
        if (!/[<>&]/.test(content)) {
            return replaceEllipses(content);
        }

        const wrapper = document.createElement('div');
        wrapper.innerHTML = content;

        const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        while (walker.nextNode()) {
            textNodes.push(walker.currentNode);
        }

        let changed = false;
        for (const node of textNodes) {
            const nextValue = replaceEllipses(node.nodeValue);
            if (nextValue !== node.nodeValue) {
                node.nodeValue = nextValue;
                changed = true;
            }
        }

        return changed ? wrapper.innerHTML : content;
    }

    static _isChatInputFocused(chatInput) {
        const active = document.activeElement;
        return !!chatInput && (active === chatInput || chatInput.contains?.(active));
    }

    static _getSpeakerSelectorElement(root = document) {
        return LichsomaChatDom.query('.lichsoma-speaker-selector', root)
            || LichsomaChatDom.query('.lichsoma-speaker-selector', document);
    }

    static _escapeHTML(value) {
        const text = String(value ?? '');
        if (foundry?.utils?.escapeHTML) return foundry.utils.escapeHTML(text);
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    static _getActorSpeakerDisplayName(actor) {
        if (!actor) return '';
        const savedEmotion = ActorEmotions.getSavedEmotion(actor.id);
        return savedEmotion
            ? `${actor.name}(${savedEmotion.emotionName})`
            : actor.name;
    }

    static _createSpeakerOptionHTML(value, label) {
        return `<option value="${this._escapeHTML(value)}">${this._escapeHTML(label)}</option>`;
    }

    static _createActorSpeakerOptionHTML(actor, value = null) {
        if (!actor) return '';
        return this._createSpeakerOptionHTML(value ?? `actor:${actor.id}`, this._getActorSpeakerDisplayName(actor));
    }

    static _setSenderElementDisplayName(senderElement, name) {
        if (!senderElement?.length) return;
        const el = senderElement[0];
        if (!el) return;
        // Some systems place roll context inside the sender itself. Keep the original nodes and listeners.
        const keep = [...el.children].filter(child => child.matches('.flavor-text,.whisper-to,button,[role=button]')
            || child.querySelector('.flavor-text,.whisper-to,button,[role=button]'));
        el.replaceChildren(name || '', ...keep);
    }

    static _getShowPortraitSetting() {
        if (activeSystemSuppressesGenericPortraitSetting()
            || ChatSystemBridge.presentation.suppressGenericPortraitSetting()) return false;
        return game.settings.get('lichsoma-speaker-selector', this.SETTINGS.SHOW_PORTRAIT);
    }

    static _getAlwaysUseActorSetting() {
        return game.settings.get('lichsoma-speaker-selector', this.SETTINGS.ALWAYS_USE_ACTOR);
    }

    static _getRenderedChatMessageElement(message) {
        const messageId = message?.id || message?._id || null;
        if (!messageId) return null;

        return document.querySelector(`[data-message-id="${messageId}"]`)
            || document.querySelector(`li.chat-message[data-message-id="${messageId}"]`)
            || null;
    }

    /**
     * Apply only the presentation changes needed by standalone HTML export.
     *
     * This deliberately avoids live-ChatLog side effects: no updateSource(), no timers,
     * no DOM lookup fallback, no delete-button listeners, no portrait-preview listeners,
     * and no scroll manipulation. The supplied element may remain detached throughout.
     */
    static async prepareMessageElementForExport(message, html) {
        const messageElement = LichsomaChatDom.getChatMessageElement(html);
        if (!messageElement || !message) return messageElement || null;

        const $html = $(messageElement);
        const flags = message.flags?.['lichsoma-speaker-selector'] || {};

        if (message.author?.id) messageElement.dataset.authorId = message.author.id;

        const headerElement = messageElement.querySelector(':scope > .message-header');
        const actorId = flags.actorId || message.speaker?.actor || null;
        if (headerElement && actorId) headerElement.dataset.actorId = actorId;

        const systemHandled = await ChatSystemBridge.presentation.prepareExport(message, messageElement, { host: this });
        if (systemHandled) {
            this._processNarratorChatCard(message, $html);
            classifyLichsomaChatPayload(message, messageElement);
            return messageElement;
        }

        // Historical export must not depend on the current selected speaker. Prefer a
        // senderAlias persisted with the message; otherwise retain the core-rendered alias.
        const storedAlias = flags.senderAlias;
        const senderElement = this._getSenderElement($html);
        if (senderElement.length) senderElement[0].dataset.lichsomaFont ??= 'header';
        if (storedAlias && senderElement.length) {
            this._setSenderElementDisplayName(senderElement, storedAlias);
        } else if (message.speaker?.actor && senderElement.length) {
            const actor = game.actors?.get(message.speaker.actor);
            ChatSystemBridge.speaker.applySenderPresentation(senderElement, actor, message.speaker, { host: this });
        }
        this._applyUserColorToSender(message, $html);

        // Export header layout must survive omission of the speaker image.
        headerElement?.classList.add('lichsoma-chat-header');
        if (this._getShowPortraitSetting() && this._usesSpeakerPortrait(message, messageElement)) {
            try {
                const portraitData = await this._getMessageImage(message);
                if (portraitData?.src && headerElement) {
                    headerElement.querySelectorAll('.lichsoma-chat-portrait-container').forEach((el) => el.remove());
                    const portraitContainer = this._createPortraitElement(message, portraitData.src, portraitData);
                    headerElement.insertBefore(portraitContainer, headerElement.firstChild || null);
                }
            } catch (_error) {
                // Export keeps the core message usable even when portrait resolution fails.
            }
        }

        this._processNarratorChatCard(message, $html);
        classifyLichsomaChatPayload(message, messageElement);
        return messageElement;
    }

    static _normalizeFontFamilyName(...args) { return speakerFonts._normalizeFontFamilyName(...args); }

    static _extractFirstFontFamily(...args) { return speakerFonts._extractFirstFontFamily(...args); }

    static _getWebfontCSS(...args) { return speakerFonts._getWebfontCSS(...args); }

    static _getWebfontFamily(...args) { return speakerFonts._getWebfontFamily(...args); }

    static _getWebfontPresentation(...args) { return speakerFonts._getWebfontPresentation(...args); }

    static _escapeCssString(...args) { return speakerFonts._escapeCssString(...args); }

    static _quoteFontFamily(...args) { return speakerFonts._quoteFontFamily(...args); }

    static initialize() {
        initializeChatRenderPipeline();
        installModuleApi({
            SpeakerSelector,
            ActorEmotions,
            ChatMerge,
            ChatRenderLimiter,
            ChatSystemBridge,
            registerChatSystemModule,
            unregisterChatSystemModule,
            getChatTheme,
            formatChatText: element => ChatRubyHandler.processFormatting(element),
            getRegisteredChatRenderProcessors,
            getRegisteredSocketTypes
        });
        this.registerSettings();
        this.registerKeybindings();
        
        // ActorEmotions 초기화
        ActorEmotions.initialize();
        
        // ChatMerge 초기화
        ChatMerge.initialize();

        // 렌더된 채팅 수 제한 초기화
        ChatRenderLimiter.initialize();
        
        // ChatRubyHandler 초기화
        ChatRubyHandler.initialize();

        // Token HUD 스피커 토글 버튼 초기화
        this._registerTokenHUDHooks();

        // 채팅 메시지 렌더링 훅 추가
        registerChatRenderProcessor('speaker-presentation', 100, (message, html, data) => {
            // html이 HTMLElement이므로 jQuery로 변환
            const $html = $(html);
            let systemPortraitOverride = null;

            // 메시지 요소에 author.id를 data 속성으로 저장 (챗 머지 기능용)
            const messageElement = LichsomaChatDom.getChatMessageElement(html);
            if (messageElement && message.author?.id) {
                messageElement.dataset.authorId = message.author.id;
            }
            
            // 플래그에 portraitSrc와 userId가 없으면 저장 (머지 기능을 위해 필요)
            const flags = message.flags?.['lichsoma-speaker-selector'] || {};
            
            // speaker가 actor라면 헤더에 data-actor-id 추가
            const headerElement = $html.children('.message-header');
            if (headerElement.length) {
                const actorId = flags.actorId || message.speaker?.actor || null;
                if (actorId) {
                    headerElement.attr('data-actor-id', actorId);
                }
            }
            if (!flags.portraitSrc || !flags.userId || !flags.mergeSpeakerId || !flags.mergeSpeakerType) {
                let speakerData = message.speaker;
                if (speakerData && speakerData.token) {
                    // speaker가 이미 있지만 token이 설정된 경우: "항상 액터로 말하기" 적용 (본인 메시지만)
                    const alwaysUseActor = this._getAlwaysUseActorSetting();
                    if (alwaysUseActor && message.author?.id === game.user.id) {
                        const tokenFromSpeaker = canvas.tokens?.placeables?.find(t => t.id === speakerData.token);
                        if (tokenFromSpeaker?.actor) {
                            speakerData = this._buildActorSpeakerData(tokenFromSpeaker.actor, { scene: speakerData.scene || game.scenes.active?.id || null });
                        }
                    }
                }
                if (!speakerData) {
                    // speaker가 없으면 선택한 토큰에서 가져오기
                    const selectedTokens = canvas.tokens?.controlled || [];
                    if (selectedTokens.length > 0) {
                        const token = selectedTokens[0];
                        const alwaysUseActor = this._getAlwaysUseActorSetting();
                        const preventOtherUserCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.PREVENT_OTHER_USER_CHARACTER);
                        
                        // preventOtherUserCharacter 체크를 가장 먼저 수행 (alwaysUseActor와 독립적으로)
                        if (preventOtherUserCharacter && token.actor && this._isActorAssignedToOtherUser(token.actor)) {
                            // 다른 사용자에게 할당된 액터이므로 해당 토큰/액터로 말하지 않음
                            // 할당된 캐릭터로 설정
                            if (game.user.character) {
                                const character = game.user.character instanceof Actor 
                                    ? game.user.character 
                                    : game.actors.get(game.user.character);
                                if (this._canSelectActor(character)) {
                                    speakerData = this._buildActorSpeakerData(character);
                                }
                            }
                        } else if (alwaysUseActor && token.actor) {
                            // 설정이 활성화되어 있으면 액터로 말하기 (token: null)
                            speakerData = this._buildTokenSpeakerData(token, { forceActor: true });
                        } else {
                            // 기본 동작: 토큰으로 말하기
                            speakerData = this._buildTokenSpeakerData(token);
                        }
                    } else if (game.user.character) {
                        // 토큰도 없으면 할당된 캐릭터 사용
                        const character = game.user.character instanceof Actor 
                            ? game.user.character 
                            : game.actors.get(game.user.character);
                        if (this._canSelectActor(character)) {
                            speakerData = this._buildActorSpeakerData(character);
                        }
                    }
                }
                
                if (speakerData) {
                    const portraitData = this._getMessageImageSync(speakerData, message.author?.id);
                    const actorId = speakerData.actor || null;
                    const extraFlags = this._addMergeSpeakerFlags(
                        { portraitSrc: portraitData.src, userId: message.author?.id, actorId, senderAlias: speakerData.alias },
                        speakerData,
                        message.author?.id
                    );
                    const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                    const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                    message.updateSource({ flags: { 'lichsoma-speaker-selector': mergedFlags } });
                    systemPortraitOverride = portraitData.src;
                }
            }
            
            const systemHandled = ChatSystemBridge.presentation.prepareLive(message, messageElement, {
                host: this,
                portraitSrc: systemPortraitOverride
            });

            // A system adapter may own its native message header. Generic sender/color/portrait
            // processing runs only when the active adapter declines the message.
            if (!systemHandled) {
                // 스피커 이름 수정 (항상 할당된 캐릭터로 말하기 설정 확인)
                this._fixMessageSenderName(message, $html);

                // 유저 색상 적용 (다른 훅이 실행된 후에 적용하기 위해 약간의 지연)
                setTimeout(() => {
                    this._applyUserColorToSender(message, $html);
                }, 10);

                // 포트레잇 추가
                this._addPortraitToMessage(message, $html, data);

                // 삭제 버튼은 포트레잇 표시 설정과 독립적인 기능이다.
                this._addDeleteButton(message, $html);
            }

            // 나레이터 변환까지 끝난 최종 DOM 기준으로 payload 소유권을 한 번만 분류한다.
            this._processNarratorChatCard(message, $html);
            if (messageElement) classifyLichsomaChatPayload(message, messageElement);
        }, { runInExport: false });

        // 스피커 셀렉터 초기화
        this.setupSpeakerSelector();
        
        // 나레이터 모드 초기화
        this.setupNarratorMode();
        
        // 채팅 입력 필드 이벤트 리스너 설정
        this._setupChatInputListener();
        
        // 액터 격자 데이터 불러오기
        Hooks.once('ready', () => {
            setTimeout(() => {
                this._loadActorGridData();
                // 폰트 설정 적용
                this._applyChatFonts();
            }, 200);
        });
    }
    
    static _getDefaultDataPath(...args) { return speakerSettings._getDefaultDataPath(this, ...args); }

    static registerKeybindings(...args) { return speakerSettings.registerKeybindings(this, ...args); }

    static registerSettings(...args) { return speakerSettings.registerSettings(this, ...args); }

    // 메시지 센더 이름 수정
    static _fixMessageSenderName(message, html) {
        const senderElement = this._getSenderElement(html);
        if (!senderElement.length) {
            // 유저 색상 적용 (sender 요소가 없어도)
            this._applyUserColorToSender(message, html);
            return;
        }

        // Font runs are compiled before the optional async portrait adds its header class.
        senderElement[0].dataset.lichsomaFont ??= 'header';

        // 스피커 수정 기능은 actor가 없는 OOC/유저 발화도 수정할 수 있으므로,
        // actor 존재 여부보다 저장된 senderAlias를 먼저 적용한다.
        const storedAlias = message.flags?.['lichsoma-speaker-selector']?.senderAlias;
        if (storedAlias) {
            this._setSenderElementDisplayName(senderElement, storedAlias);
            this._applyUserColorToSender(message, html);
            return;
        }

        if (!message.speaker || !message.speaker.actor) {
            // 유저 색상 적용 (speaker가 없어도)
            this._applyUserColorToSender(message, html);
            return;
        }
        
        const actorId = message.speaker.actor;
        const actor = game.actors.get(actorId);

        if (actor && ChatSystemBridge.speaker.applySenderPresentation(senderElement, actor, message.speaker, { host: this })) {
            this._applyUserColorToSender(message, html);
            return;
        }
        
        if (!actor) {
            // 유저 색상 적용 (actor가 없어도)
            this._applyUserColorToSender(message, html);
            return;
        }
        
        // 할당된 캐릭터 확인
        if (game.user.character) {
            const character = game.user.character instanceof Actor 
                ? game.user.character 
                : game.actors.get(game.user.character);
            
            if (character && message.speaker.actor === character.id) {
                // 메시지의 스피커가 할당된 캐릭터와 일치하는 경우:
                // 1. "항상 할당된 캐릭터로 말하기" 설정이 활성화되어 있거나
                // 2. 스피커 셀렉터에서 할당된 캐릭터를 선택한 경우
                const alwaysUseCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.ALWAYS_USE_CHARACTER);
                const isCharacterSelected = this._selectedSpeaker === 'character';
                
                if (alwaysUseCharacter || isCharacterSelected) {
                    // 메시지 센더 이름을 캐릭터 이름으로 수정
                    this._setSenderElementDisplayName(senderElement, character.name);
                    // 유저 색상 적용
                    this._applyUserColorToSender(message, html);
                    return;
                }
            }
        }
        
        // 등록된 액터 확인
        const isRegisteredActorSelected = this._selectedSpeaker && this._selectedSpeaker.startsWith('actor:');
        if (isRegisteredActorSelected) {
            const selectedActorId = this._selectedSpeaker.replace('actor:', '');
            if (selectedActorId === actorId) {
                // 메시지 센더 이름을 액터 이름으로 수정
                this._setSenderElementDisplayName(senderElement, actor.name);
            }
        }
        
        // 유저 색상 적용
        this._applyUserColorToSender(message, html);
    }
    
    // 유저 색상을 sender에 적용
    static _applyUserColorToSender(message, html) {
        // 설정이 꺼져있으면 종료
        if (!game.settings.get('lichsoma-speaker-selector', this.SETTINGS.APPLY_USER_COLOR)) {
            return;
        }
        
        const senderElement = this._getSenderElement(html);
        if (!senderElement.length) {
            return;
        }
        
        const userColor = getMessageAuthorColor(message);
        if (userColor) {
            // Keep the author's configured header color, including delete-hover.
            senderElement[0].style.setProperty('--lichsoma-sender-color', userColor);
            senderElement[0].style.setProperty('--lss-author-ink', userColor);
            senderElement[0].style.setProperty('color', 'var(--lss-card-ink, var(--lichsoma-sender-color))', 'important');
        }
    }
    
    // 나레이터 채팅 카드 처리
    static _processNarratorChatCard(message, $html) {
        // 나레이터 채팅 카드 설정 확인
        const narratorChatCard = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.NARRATOR_CHAT_CARD);
        if (!narratorChatCard && !message.flags?.['lichsoma-speaker-selector']?.explicitDesc) return;
        
        // 나레이터 모드에서 생성된 메시지인지 확인 (플래그 확인)
        const flags = message.flags?.['lichsoma-speaker-selector'] || {};
        const isNarratorMode = flags.isNarratorMode === true;
        
        // 나레이터 모드 플래그가 명시적으로 true인 경우에만 처리
        if (!isNarratorMode) {
            return;
        }
        
        const messageContent = $html.find('.message-content');
        if (!messageContent.length) return;
        
        // 이미 narrator-card로 감싸져 있는지 확인
        const htmlContent = messageContent.html() || '';
        if (htmlContent.includes('narrator-card')) {
            const messageElement = LichsomaChatDom.getChatMessageElement($html);
            if (messageElement) {
                messageElement.classList.add('lichsoma-narrator-card');
            }
            return;
        }
        
        // narrator-card로 감싸기
        const innerContent = messageContent.html();
        if (innerContent && innerContent.trim()) {
            // narrator-card로 감싸기
            messageContent.html(`<div class="narrator-card">${innerContent}</div>`);
            
            // 클래스 추가
            const messageElement = LichsomaChatDom.getChatMessageElement($html);
            if (messageElement) {
                messageElement.classList.add('lichsoma-narrator-card');
            }
        }
    }

    static _getSenderElement(html) {
        if (!html) return $();
        const $root = html.jquery ? html : $(html);
        const messageElement = LichsomaChatDom.getChatMessageElement($root);
        if (ChatSystemBridge.presentation.isNativeHeader(null, messageElement)) return $();
        const customSender = $root.children('.message-header').children('.message-sender[data-lichsoma-sender="true"]');
        if (customSender.length) return customSender;
        return $root.children('.message-header').children('.message-sender').first();
    }

    static async _addPortraitToMessage(message, html, data) {
        if (ChatSystemBridge.presentation.isNativeHeader(message, LichsomaChatDom.getChatMessageElement(html))) return;

        // 설정이 꺼져있으면 종료
        if (!this._getShowPortraitSetting()) return;
        if (!this._usesSpeakerPortrait(message, LichsomaChatDom.getChatMessageElement(html))) {
            html.children('.message-header').removeClass('lichsoma-chat-header').find('.lichsoma-chat-portrait-container').remove();
            return;
        }
        
        // 처리할 메시지 타입 확인
        const messageStyle = message.style;
        // ROLL 스타일은 message.rolls 배열로 확인 (v13+)
        const isRollMessage = message.rolls && message.rolls.length > 0 && !message.flags?.["core"]?.external;
        // WHISPER는 message.whisper 배열로 확인 (v12+)
        const isWhisperMessage = message.whisper && Array.isArray(message.whisper) && message.whisper.length > 0;
        const isOurMessage = 
            (messageStyle === CONST.CHAT_MESSAGE_STYLES.IC) ||
            (messageStyle === CONST.CHAT_MESSAGE_STYLES.EMOTE) ||
            (messageStyle === CONST.CHAT_MESSAGE_STYLES.OOC) ||
            (isRollMessage) ||
            (isWhisperMessage);
        
        // speaker가 없으면 종료
        if (!message.speaker) return;
        
        // 메시지 스타일이 위 조건에 맞거나, speaker에 actor가 있거나, author가 있으면 처리
        // (액터 시트에서 아이템 출력 등, 또는 액터가 없어도 플레이어 아바타/할당된 캐릭터 이미지 사용)
        const hasActor = message.speaker?.actor || null;
        const hasAuthor = message.author?.id || null;
        if (!isOurMessage && !hasActor && !hasAuthor) return;

        if (ChatSystemBridge.presentation.deferGenericPortrait()) {
            setTimeout(async () => {
                try {
                    await this._processPortrait(message, html);
                } catch (_error) {
                    // System-deferred portrait failure does not block chat rendering.
                } finally {
                    ui.chat.scrollBottom();
                }
            }, 0);
            return;
        }

        try {
            await this._processPortrait(message, html);
        } catch (_error) {
            // Portrait failure does not block chat rendering.
        }
    }

    static async _processPortrait(message, html) {
        const portraitData = await this._getMessageImage(message);
        if (!portraitData || !portraitData.src) return;
        const imgSrc = portraitData.src;

        const header = html.children('.message-header');
        if (!header.length) return;

        // 기존 포트레잇 제거 (중복 방지)
        const existingPortrait = header.find('.lichsoma-chat-portrait-container');
        if (existingPortrait.length) {
            existingPortrait.remove();
        }

        const portraitContainer = this._createPortraitElement(message, imgSrc, portraitData);

        const headerElement = header[0]; // jQuery 객체에서 DOM 요소 추출
        if (headerElement.firstChild) {
            headerElement.insertBefore(portraitContainer, headerElement.firstChild);
        } else {
            headerElement.appendChild(portraitContainer);
        }

        // 헤더에 클래스 추가 (CSS 스타일링용)
        header.addClass('lichsoma-chat-header');
        
        // 포트레잇 프리뷰 연결 (ChatUI가 사용 가능한 경우)
        if (ChatUI && typeof ChatUI._attachPortraitPreview === 'function') {
            const img = portraitContainer.querySelector('.lichsoma-chat-portrait');
            if (img && img.src) {
                ChatUI._attachPortraitPreview(portraitContainer, img.src);
            }
        }
    }

    static _addDeleteButton(message, html) {
        // chat-message 요소 찾기
        const messageElement = LichsomaChatDom.getChatMessageElement(html);
        if (!messageElement) return;

        // notifications 영역이 아닌 일반 채팅에만 추가
        if (LichsomaChatDom.isInChatNotifications(messageElement)) return;

        const $message = $(messageElement);

        // 기존 스피커 셀렉터 삭제 버튼 제거 (중복 방지)
        $message.find('.lichsoma-delete-btn').remove();

        // 권한 체크: 삭제 가능한지 확인
        const canDelete = this._canDeleteMessage(message);
        if (!canDelete) {
            // 권한이 없으면 버튼을 추가하지 않음
            return;
        }

        const deleteAriaLabel = game.i18n.localize('SPEAKERSELECTOR.DeleteButton.AriaLabel');
        const deleteTitle = game.i18n.localize('SPEAKERSELECTOR.DeleteButton.Title');
        const $deleteBtn = $(`
            <a class="lichsoma-delete-btn" aria-label="${deleteAriaLabel}" title="${deleteTitle}">
                <i class="fa-solid fa-trash"></i>
            </a>
        `);

        // 클릭 이벤트 바인딩
        $deleteBtn.on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();

            void chatMessageDeletion.request(message.id, current => this._canDeleteMessage(current));
        });

        if (ChatSystemBridge.presentation.placeDeleteButton(message, messageElement, $deleteBtn[0], { host: this })) {
            return;
        }

        // 일반 시스템에서는 기존처럼 메시지 루트에 absolute 버튼 추가
        $message.append($deleteBtn);
    }

    // 메시지 삭제 권한 확인
    static _canDeleteMessage(message) {
        if (!message || !game.user) return false;

        // GM은 모든 메시지를 삭제할 수 있다.
        if (game.user.isGM) return true;

        // 일반 사용자는 자신이 작성한 ChatMessage만 삭제할 수 있다.
        if (message.author?.id !== game.user.id) return false;

        // Foundry의 문서 권한 판정도 함께 존중한다.
        if (typeof message.canUserModify === 'function') {
            try {
                return message.canUserModify(game.user, 'delete');
            } catch (_error) {
                return false;
            }
        }

        // 구형/비표준 ChatMessage 구현에 대한 보수적 fallback.
        return true;
    }

    // 액터가 다른 사용자에게 할당되어 있는지 확인
    static _isActorAssignedToOtherUser(actor) {
        if (!actor) return false;
        
        // 모든 사용자를 확인하여 현재 사용자가 아닌 다른 사용자에게 할당되어 있는지 확인
        for (const user of game.users.values()) {
            if (user.id === game.user.id) continue; // 현재 사용자는 제외
            
            const userCharacter = user.character;
            if (!userCharacter) continue;
            
            const characterId = userCharacter instanceof Actor ? userCharacter.id : userCharacter;
            if (characterId === actor.id) {
                return true; // 다른 사용자에게 할당되어 있음
            }
        }
        
        return false; // 다른 사용자에게 할당되어 있지 않음
    }

    static _createPortraitElement(message, imgSrc, portraitData = {}) {
        const portraitSize = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.PORTRAIT_SIZE);

        const portraitContainer = document.createElement('div');
        portraitContainer.classList.add('lichsoma-chat-portrait-container');
        portraitContainer.style.setProperty('--portrait-size', `${portraitSize}px`);
        portraitContainer.style.setProperty('--portrait-scale', 1);
        portraitContainer.style.setProperty('--portrait-scale-x', 1);
        portraitContainer.style.setProperty('--portrait-scale-y', 1);

        const img = document.createElement('img');
        img.src = imgSrc;
        img.classList.add('lichsoma-chat-portrait');
        img.alt = 'actor';
        img.draggable = false;

        const cp = portraitData.chatPortrait;
        if (cp) {
            img.classList.add('lichsoma-chat-portrait--token-framed');
            img.style.setProperty('--lichsoma-cp-anchor-x', `${cp.ax * 100}%`);
            img.style.setProperty('--lichsoma-cp-anchor-y', `${cp.ay * 100}%`);
            img.style.setProperty('--lichsoma-cp-scale', String(cp.scale));
        }

        portraitContainer.appendChild(img);

        return portraitContainer;
    }
    

    /**
     * ChatMessage speaker data를 공식 API를 우선 사용해 생성한다.
     * - token이 있으면 token speaker
     * - forceActor가 true면 actor speaker(token null)
     * - actor/token이 없으면 OOC speaker(actor/token null)
     *
     * 반환값은 기존 모듈 로직과 호환되도록 항상
     * { alias, scene, actor, token } 형태로 정규화한다.
     */
    static _buildSpeakerData({ alias = null, actor = null, token = null, scene = null, forceActor = false, user = game.user } = {}) {
        const sceneDoc = this._resolveSceneDocument(scene);
        const tokenDoc = forceActor ? null : this._resolveTokenDocument(token);
        const tokenObject = tokenDoc || token || null;
        const actorDoc = this._resolveActorDocument(actor || tokenObject?.actor || tokenObject?.document?.actor || null);
        const fallbackAlias = alias || actorDoc?.name || tokenObject?.name || user?.name || game.user?.name || '';
        const sceneId = typeof scene === 'string'
            ? scene
            : sceneDoc?.id || tokenDoc?.parent?.id || game.scenes?.active?.id || canvas?.scene?.id || null;

        let speaker = null;
        try {
            if (typeof ChatMessage?.getSpeaker === 'function') {
                const speakerOptions = {};
                if (sceneDoc) speakerOptions.scene = sceneDoc;
                if (actorDoc) speakerOptions.actor = actorDoc;
                if (tokenDoc && !forceActor) speakerOptions.token = tokenDoc;
                if (fallbackAlias) speakerOptions.alias = fallbackAlias;
                speaker = ChatMessage.getSpeaker(speakerOptions);
            }
        } catch (e) {
            speaker = null;
        }

        return {
            alias: speaker?.alias || fallbackAlias,
            scene: speaker?.scene || sceneId,
            actor: actorDoc?.id || speaker?.actor || null,
            token: (!forceActor && tokenDoc) ? (tokenDoc.id || speaker?.token || null) : null
        };
    }

    static _buildOocSpeakerData(user = game.user, { alias = null, scene = null } = {}) {
        const speaker = this._buildSpeakerData({
            alias: alias || user?.name || game.user?.name || 'Unknown',
            scene,
            user
        });
        // ChatMessage.getSpeaker()는 인자가 비어 있으면 선택 토큰을 추론할 수 있으므로 OOC는 명시적으로 비운다.
        speaker.actor = null;
        speaker.token = null;
        return speaker;
    }

    static _buildActorSpeakerData(actor, { alias = null, token = null, useToken = false, scene = null } = {}) {
        const actorDoc = this._resolveActorDocument(actor);
        if (!actorDoc) return this._buildOocSpeakerData(game.user, { alias, scene });
        return this._buildSpeakerData({
            alias: alias || actorDoc.name,
            actor: actorDoc,
            token: useToken ? token : null,
            scene,
            forceActor: !useToken
        });
    }

    static _buildTokenSpeakerData(token, { alias = null, forceActor = false, scene = null } = {}) {
        const tokenDoc = this._resolveTokenDocument(token);
        const tokenObject = tokenDoc || token;
        const actor = this._resolveActorDocument(tokenObject?.actor || tokenObject?.document?.actor || null);
        if (forceActor && actor) {
            return this._buildActorSpeakerData(actor, { alias: alias || actor.name, scene });
        }
        return this._buildSpeakerData({
            alias: alias || actor?.name || tokenObject?.name || '',
            actor,
            token: tokenDoc || tokenObject,
            scene,
            forceActor
        });
    }

    static _resolveSceneDocument(scene = null) {
        if (!scene) return game.scenes?.active || canvas?.scene || null;
        if (typeof scene !== 'string') return scene;
        return game.scenes?.get(scene) || null;
    }

    static _resolveActorDocument(actor = null) {
        if (!actor) return null;
        if (typeof actor === 'string') return game.actors?.get(actor) || null;
        return actor;
    }

    static _resolveTokenDocument(token = null) {
        if (!token) return null;
        if (typeof token === 'string') {
            return canvas?.scene?.tokens?.get(token) || game.scenes?.active?.tokens?.get(token) || null;
        }
        return token.document || token;
    }

    static _normalizeSpeakerDataForModule(speakerData, user = game.user) {
        const speaker = speakerData || {};
        const tokenDoc = this._resolveTokenDocument(speaker.token || null);
        const actorDoc = this._resolveActorDocument(
            speaker.actor ||
            tokenDoc?.actor ||
            tokenDoc?.document?.actor ||
            speaker.token?.actor ||
            speaker.token?.document?.actor ||
            null
        );
        const sceneDoc = this._resolveSceneDocument(speaker.scene || tokenDoc?.parent || null);
        const sceneId = typeof speaker.scene === 'string'
            ? speaker.scene
            : sceneDoc?.id || tokenDoc?.parent?.id || game.scenes?.active?.id || canvas?.scene?.id || null;
        const alias = speaker.alias || tokenDoc?.name || actorDoc?.name || user?.name || game.user?.name || '';

        return {
            alias,
            scene: sceneId,
            actor: actorDoc?.id || (typeof speaker.actor === 'string' ? speaker.actor : null),
            token: tokenDoc?.id || (typeof speaker.token === 'string' ? speaker.token : null)
        };
    }

    // 공통: 문서/데이터에 스피커 정보와 센더 이름 플래그 저장
    static _applySpeakerData(doc, data, speakerData, extraFlags = {}) {
        const normalizedSpeakerData = this._normalizeSpeakerDataForModule(speakerData, game.user);
        doc.updateSource({ speaker: normalizedSpeakerData });
        if (!data.speaker) {
            data.speaker = {};
        }
        Object.assign(data.speaker, normalizedSpeakerData);
        this._applySenderFlagsToDoc(doc, data, normalizedSpeakerData.alias, extraFlags, normalizedSpeakerData);
    }
    
    static _applySenderFlagsToDoc(doc, data, alias, extraFlags = {}, speakerData = null) {
        const normalizedSpeakerData = this._normalizeSpeakerDataForModule(speakerData || data?.speaker || doc?.speaker || {}, game.user);
        const moduleFlags = foundry.utils.mergeObject(extraFlags || {}, {}, { inplace: false });
        const userId = moduleFlags.userId || data?.user || doc?.user?.id || doc?.user || game.user?.id || null;

        // 머지 비교 키 저장
        // - 토큰 발화는 token 기준
        // - 액터 발화는 actor 기준
        // - FVTT v14 기본 Public as User처럼 actor/token이 없는 발화는 user 기준
        this._addMergeSpeakerFlags(moduleFlags, normalizedSpeakerData, userId);

        const systemAlias = ChatSystemBridge.speaker.getSenderAlias(normalizedSpeakerData, { host: this });
        if (systemAlias) {
            moduleFlags.senderAlias = systemAlias;
        } else if (alias) {
            moduleFlags.senderAlias = alias;
        }
        if (normalizedSpeakerData.actor && !moduleFlags.actorId) moduleFlags.actorId = normalizedSpeakerData.actor;
        if (normalizedSpeakerData.token && !moduleFlags.tokenId) moduleFlags.tokenId = normalizedSpeakerData.token;
        if (!Object.keys(moduleFlags).length) return;

        const existingDocFlags = foundry.utils.getProperty(doc, 'flags.lichsoma-speaker-selector') || {};
        const mergedDocFlags = foundry.utils.mergeObject(existingDocFlags, moduleFlags, { inplace: false });
        doc.updateSource({ flags: { 'lichsoma-speaker-selector': mergedDocFlags } });

        if (!data.flags) data.flags = {};
        const existingDataFlags = data.flags['lichsoma-speaker-selector'] || {};
        data.flags['lichsoma-speaker-selector'] = Object.assign({}, existingDataFlags, moduleFlags);
    }

    static _addMergeSpeakerFlags(flags, speakerData, userId = null) {
        if (!flags || flags.mergeSpeakerId) return flags;

        const mergeKey = this._getMergeSpeakerKey(speakerData, userId);
        if (mergeKey.mergeSpeakerId) {
            flags.mergeSpeakerId = mergeKey.mergeSpeakerId;
            flags.mergeSpeakerType = mergeKey.mergeSpeakerType;
        }
        if (mergeKey.tokenId) {
            flags.tokenId = mergeKey.tokenId;
        }
        return flags;
    }

    /**
     * 채팅 머지용 비교 키 계산
     * - "항상 액터로 말하기"가 꺼져 있고 speaker.token 이 있으면 token 기준
     * - actor가 있으면 actor 기준
     * - actor/token이 없으면 FVTT v14 기본 Public as User 병합을 위해 user 기준
     */
    static _getMergeSpeakerKey(speakerData, userId = null) {
        const speaker = speakerData || {};
        const alwaysUseActor = this._getAlwaysUseActorSetting();
        const tokenId = speaker.token || null;
        const actorId = speaker.actor || null;

        if (!alwaysUseActor && tokenId) {
            return { mergeSpeakerId: tokenId, mergeSpeakerType: 'token', tokenId, actorId };
        }
        if (actorId) {
            return { mergeSpeakerId: actorId, mergeSpeakerType: 'actor', tokenId, actorId };
        }
        return { mergeSpeakerId: userId || null, mergeSpeakerType: 'user', tokenId: null, actorId: null };
    }

    // 동기 버전의 이미지 주소 가져오기 (플래그 저장용)
    static _getMessageImageSync(speaker, authorId) {
        const speakerObj = this._normalizeSpeakerDataForModule(speaker || {}, game.users?.get(authorId) || game.user);
        let img = null;

        // 최우선: 감정 포트레잇 (액터 기반으로 현재 선택된 감정 확인)
        if (ActorEmotions && speakerObj.actor) {
            const savedEmotion = ActorEmotions.getSavedEmotion(speakerObj.actor);
            if (savedEmotion && savedEmotion.emotionPortrait) {
                img = savedEmotion.emotionPortrait;
            }
        }
        
        // 감정 포트레잇이 없으면 기본 우선순위: 토큰 이미지 > 액터 이미지 > 유저 아바타 > 할당된 캐릭터 이미지
        if (!img) {
            if (speakerObj.token) {
                const token = canvas?.tokens?.placeables?.find(t => t.id === speakerObj.token);
                if (token) {
                    img = token?.document?.texture?.src || token?.texture?.src || null;
                }
            }
            
            if (!img && speakerObj.actor) {
                const actor = game.actors.get(speakerObj.actor);
                img = actor?.img || actor?.prototypeToken?.texture?.src || null;
            }
            
            // 액터가 없을 경우 메시지 작성자의 아바타 사용
            if (!img && authorId) {
                const messageAuthor = game.users.get(authorId);
                img = messageAuthor?.avatar || null;
            }
            
            // 아바타도 없을 경우 할당된 캐릭터 이미지 사용
            if (!img && authorId) {
                const messageAuthor = game.users.get(authorId);
                if (messageAuthor?.character) {
                    const character = messageAuthor.character instanceof Actor 
                        ? messageAuthor.character 
                        : game.actors.get(messageAuthor.character);
                    if (character) {
                        img = character?.img || character?.prototypeToken?.texture?.src || null;
                    }
                }
            }
        }

        // 폴백 이미지
        if (!img) {
            img = 'icons/svg/mystery-man.svg';
        }

        return { src: img, scale: 1, scaleX: 1, scaleY: 1 };
    }
    
    static _queueCreatedMessageUpdate(message, changes) {
        if (!message?.id || !changes || typeof changes !== 'object') return;

        // updateSource() may mutate the supplied changes object. Preserve the intended
        // database payload first, including fields which are already present only because
        // another local post-create correction ran earlier in this same hook.
        const persistenceChanges = foundry.utils.deepClone(changes);

        // Keep the just-created document synchronized immediately so the current render
        // sees the corrected speaker/flags before the persistence round-trip finishes.
        message.updateSource(changes);

        const messageId = message.id;
        const existing = this._pendingCreatedMessageUpdates.get(messageId) || {
            changes: {},
            scheduled: false
        };
        existing.changes = foundry.utils.mergeObject(existing.changes, persistenceChanges, { inplace: false });
        this._pendingCreatedMessageUpdates.set(messageId, existing);

        if (existing.scheduled) return;
        existing.scheduled = true;

        const flush = async () => {
            const pending = this._pendingCreatedMessageUpdates.get(messageId);
            if (!pending) return;
            this._pendingCreatedMessageUpdates.delete(messageId);

            try {
                // updateSource() is local-only. Persist the coalesced post-create correction
                // explicitly; diff:false ensures the already-synchronized local source does
                // not cause Foundry to discard the database update as a no-op.
                await message.update(pending.changes, { diff: false });
            } catch (error) {
                console.error('[lichsoma-speaker-selector] Failed to persist post-create chat corrections', error);
            }
        };

        if (typeof queueMicrotask === 'function') queueMicrotask(() => void flush());
        else Promise.resolve().then(() => flush());
    }

    static _ensureMessageSenderAlias(message, alias) {
        if (!alias) return;
        const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
        const mergedFlags = foundry.utils.mergeObject(existingFlags, { senderAlias: alias }, { inplace: false });
        message.updateSource({ flags: { 'lichsoma-speaker-selector': mergedFlags } });
    }

    /**
     * 토큰 스피커로 말할 때, 프로토타입 토큰에 저장된 Chat Portrait(스케일·앵커)를 채팅 포트레잇에 적용할지 판별.
     * @returns {{ scale: number; ax: number; ay: number } | null}
     */
    static _resolveChatPortraitTokenTransform(message, imgSrc) {
        const speaker = message.speaker || {};
        const flags = message.flags?.['lichsoma-speaker-selector'] || {};
        const actorId = speaker.actor || flags.actorId;
        if (!speaker.token || !actorId || !imgSrc) return null;

        const actor = game.actors.get(actorId);
        if (!actor) return null;

        const useActorForPortrait =
            this._getAlwaysUseActorSetting() &&
            message.author?.id === game.user.id &&
            speaker.token &&
            actorId;
        if (useActorForPortrait) return null;

        const emotionPortrait = ActorEmotions.getEmotionPortraitForMessage(message);
        const norm = (s) => (s ? String(s).split('?')[0].trim() : '');
        if (emotionPortrait && norm(emotionPortrait) === norm(imgSrc)) return null;

        let tokenTex = null;
        if (speaker.token && canvas?.ready) {
            const t = canvas.tokens.get(speaker.token);
            if (t) tokenTex = t.document?.texture?.src || t.texture?.src;
        }
        if (!tokenTex) tokenTex = actor.prototypeToken?.texture?.src;
        if (!tokenTex || norm(tokenTex) !== norm(imgSrc)) return null;

        const f = actor.prototypeToken.flags?.['lichsoma-speaker-selector'] ?? {};
        let scale = Number(f.chatPortraitScale);
        if (!Number.isFinite(scale)) scale = 1;
        scale = Math.min(3, Math.max(1, scale));
        let ax = Number(f.chatPortraitAnchorX);
        let ay = Number(f.chatPortraitAnchorY);
        if (!Number.isFinite(ax)) ax = 0.5;
        if (!Number.isFinite(ay)) ay = 0.5;
        ax = Math.round(Math.min(1, Math.max(0, ax)) * 100) / 100;
        ay = Math.round(Math.min(1, Math.max(0, ay)) * 100) / 100;
        return { scale, ax, ay };
    }

    // Shared by live rendering, sender refresh and the standalone HTML exporter.
    static _usesSpeakerPortrait(message, element) {
        const flags = message.flags ?? {};
        const local = flags['lichsoma-speaker-selector'] ?? {};
        const dx = flags['dx3rd-fvtt'] ?? flags.dx3rd;
        const contains = selector => element?.querySelector(':scope > .message-content > ' + selector);
        if (flags['lichsoma-quest-tracker']?.kind || contains(':is(.lqt-chat,.dx3rd-system)') || combatRole(message, element) === 'phase' || dx?.systemChat) return false;
        if (local.isNarratorMode || contains('.narrator-card')) {
            return !!narratorPortrait(message);
        }
        if (message.speaker?.actor || message.speaker?.token || message.rolls?.length ||
            dx?.sheetRollKind || dx?.sheetJudgmentLabel) return true;
        return !(dx?.infoChat || contains(':is(.dx3rd-info,.cain-alter-track-notice-wrap,.cain-alter-track-notice-card)'));
    }

    static async _getMessageImage(message) {
        const speaker = message.speaker || {};
        const flags = message.flags?.['lichsoma-speaker-selector'] || {};
        // 플래그에 actorId가 있으면 사용 (speaker.actor가 없을 때 대비)
        const actorId = speaker.actor || flags.actorId || null;
        let img = null;

        // 최우선: 저장된 플래그의 portraitSrc (새로 고침 시 저장된 이미지 주소 사용)
        if (flags.isNarratorMode && narratorPortrait(message)) {
            img = narratorPortrait(message);
        } else if (flags.portraitSrc) {
            img = flags.portraitSrc;
        }

        // 최우선: 감정 포트레잇 (플래그에 저장된 경우, portraitSrc가 없을 때만)
        if (!img) {
            const emotionPortrait = ActorEmotions.getEmotionPortraitForMessage(message);
            if (emotionPortrait) {
                img = emotionPortrait;
            }
        }
        
        // 감정 포트레잇이 없으면 기본 우선순위: 토큰 이미지 > 액터 이미지 > 유저 아바타 > 할당된 캐릭터 이미지
        // "항상 액터로 말하기" 설정 시 본인 메시지는 토큰 대신 액터 이미지 사용
        if (!img) {
            const useActorForPortrait = this._getAlwaysUseActorSetting()
                && message.author?.id === game.user.id
                && speaker.token
                && actorId;
            if (speaker.token && !useActorForPortrait) {
                const token = canvas?.tokens?.placeables?.find(t => t.id === speaker.token);
                if (token) {
                    img = token?.document?.texture?.src || token?.texture?.src || null;
                }
            }
            
            if (!img && actorId) {
                const actor = game.actors.get(actorId);
                img = actor?.img || actor?.prototypeToken?.texture?.src || null;
            }
            
            // 액터가 없을 경우 메시지 작성자의 아바타 사용
            if (!img && message.author?.id) {
                const messageAuthor = game.users.get(message.author.id);
                img = messageAuthor?.avatar || null;
            }
            
            // 아바타도 없을 경우 할당된 캐릭터 이미지 사용
            if (!img && message.author?.id) {
                const messageAuthor = game.users.get(message.author.id);
                if (messageAuthor?.character) {
                    const character = messageAuthor.character instanceof Actor 
                        ? messageAuthor.character 
                        : game.actors.get(messageAuthor.character);
                    if (character) {
                        img = character?.img || character?.prototypeToken?.texture?.src || null;
                    }
                }
            }
        }

        // 폴백 이미지
        if (!img) {
            img = 'icons/svg/mystery-man.svg';
        }

        const chatPortrait = this._resolveChatPortraitTokenTransform(message, img);
        return { src: img, scale: 1, scaleX: 1, scaleY: 1, chatPortrait };
    }

    // 사이드바 상태 체크 함수 (ChatUI로 위임)
    static _isSidebarCollapsed() {
        return ChatUI.isSidebarCollapsed();
    }

    static _getChatFormFromEventTarget(target) {
        const element = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
        return element?.closest?.('#chat-form, .chat-form, form[data-application-part="chat-form"], form') || null;
    }

    static _isChatInputEventTarget(target) {
        const element = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
        if (!element) return false;

        if (element.closest?.('.app.window-app.actor, .application.actor, .actor.sheet, .item.sheet')) {
            return false;
        }

        const chatForm = this._getChatFormFromEventTarget(element);
        if (chatForm) {
            return !!chatForm.closest?.('#sidebar, #chat, .chat-sidebar, [data-tab="chat"], .chat-popout')
                || chatForm.id === 'chat-form'
                || chatForm.classList?.contains('chat-form')
                || chatForm.matches?.('form[data-application-part="chat-form"]');
        }

        return LichsomaChatDom.isInChatForm?.(element)
            || !!element.closest?.('#chat-message, prose-mirror[name="message"], .chat-form');
    }

    static _htmlToPlainText(html) {
        if (html == null) return '';
        const value = String(html);
        if (!/<[a-z][\s\S]*>/i.test(value)) return value;

        const div = document.createElement('div');
        div.innerHTML = value;
        div.querySelectorAll('rt').forEach((rt) => rt.remove());
        return div.textContent || div.innerText || '';
    }

    static _normalizeChatInputComparableText(text) {
        return stripRuby(this._htmlToPlainText(text)
            .replace(/\u00a0/g, ' ')
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
        )
            .replace(/\*\*\*([^*]+?)\*\*\*/g, '$1')
            .replace(/\*\*([^*]+?)\*\*/g, '$1')
            .replace(/\*([^*]+?)\*/g, '$1')
            .replace(/~~([^~]+?)~~/g, '$1')
            .replace(/~([^~]+?)~/g, '$1')
            .replace(/[`_]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    static _chatInputTextMatchesMessage(inputText, messageContent) {
        const inputComparable = this._normalizeChatInputComparableText(inputText);
        const messageComparable = this._normalizeChatInputComparableText(messageContent);

        if (!inputComparable || !messageComparable) return false;

        return inputComparable === messageComparable
            || inputComparable.includes(messageComparable)
            || messageComparable.includes(inputComparable);
    }

    static _setChatInputPending(text, { userId = game.user?.id, durationMs = 3000 } = {}) {
        if (!text || !String(text).trim()) return;

        this._fromChatInput = true;
        this._chatInputPendingText = String(text);
        this._chatInputPendingUntil = Date.now() + durationMs;
        this._chatInputPendingUserId = userId || game.user?.id || null;
    }

    static _markChatInputPending(target = null, options = {}) {
        const delayMs = Number(options.delayMs || 0);
        if (delayMs > 0) {
            setTimeout(() => this._markChatInputPending(target, { ...options, delayMs: 0 }), delayMs);
            return;
        }

        if (target && !this._isChatInputEventTarget(target)) return;

        const scopedRoot = target?.closest?.('.chat-form, #chat-form') || document;
        const chatInput = this._getChatInputElement(scopedRoot) || this._getChatInputElement();
        const text = this._getChatInputText(chatInput);

        if (!text || !text.trim()) return;

        this._setChatInputPending(text, {
            userId: options.userId || game.user?.id,
            durationMs: options.durationMs || 3000
        });
    }

    static _consumeChatInputPendingForMessage(messageContent, userId = game.user?.id) {
        const now = Date.now();
        const pendingText = this._chatInputPendingText;

        if (!pendingText || now > this._chatInputPendingUntil) return false;
        if (this._chatInputPendingUserId && userId && this._chatInputPendingUserId !== userId) return false;
        if (!this._chatInputTextMatchesMessage(pendingText, messageContent)) return false;

        this._chatInputPendingText = '';
        this._chatInputPendingUntil = 0;
        this._chatInputPendingUserId = null;
        this._fromChatInput = true;
        return true;
    }

    static _isMessageFromChatInput(messageContent, chatInput = null, userId = game.user?.id) {
        if (this._consumeChatInputPendingForMessage(messageContent, userId)) {
            return true;
        }

        const input = chatInput || this._getChatInputElement();
        if (this._isChatInputFocused(input)) {
            const inputText = this._getChatInputText(input);
            if (this._chatInputTextMatchesMessage(inputText, messageContent)) {
                this._setChatInputPending(inputText, { userId, durationMs: 1000 });
                this._consumeChatInputPendingForMessage(messageContent, userId);
                return true;
            }
        }

        return false;
    }

    // 채팅 입력 필드 이벤트 리스너 설정
    static _setupChatInputListener() {
        if (!SpeakerSelector._chatInputDescHotkeyHookRegistered) {
            SpeakerSelector._chatInputDescHotkeyHookRegistered = true;
            Hooks.on('chatInput', SpeakerSelector._onChatInputHookForDescPrefix);
        }

        if (!SpeakerSelector._chatInputGlobalListenersRegistered) {
            SpeakerSelector._chatInputGlobalListenersRegistered = true;

            document.addEventListener('submit', (event) => {
                if (SpeakerSelector._isChatInputEventTarget(event.target)) {
                    SpeakerSelector._markChatInputPending(event.target);
                }
            }, true);

            document.addEventListener('click', (event) => {
                const button = event.target?.closest?.('button, a, [role="button"]');
                if (!button || !SpeakerSelector._isChatInputEventTarget(button)) return;

                const action = button.dataset?.action || '';
                const looksLikeSend =
                    action === 'send' ||
                    action === 'sendMessage' ||
                    action === 'createMessage' ||
                    button.classList?.contains('chat-submit') ||
                    !!button.querySelector?.('.fa-paper-plane, .fa-comment, .fa-message');

                if (looksLikeSend) {
                    SpeakerSelector._markChatInputPending(button);
                }
            }, true);
        }

        // 채팅 입력 필드 찾기 및 이벤트 리스너 추가
        const setupListener = () => {
            const chatInput = this._getChatInputElement();
            if (!chatInput) {
                // 입력 필드가 아직 없으면 잠시 후 다시 시도
                setTimeout(setupListener, 500);
                return;
            }

            // 기존 리스너 제거 (중복 방지)
            chatInput.removeEventListener('focus', this._handleChatInputFocus);
            chatInput.removeEventListener('input', this._handleChatInputInput);
            chatInput.removeEventListener('beforeinput', this._handleChatInputBeforeInput);
            chatInput.removeEventListener('paste', this._handleChatInputPaste);
            chatInput.removeEventListener('blur', this._handleChatInputBlur);
            chatInput.removeEventListener('keydown', this._handleChatInputKeyDown);

            // 포커스 시 플래그 설정
            chatInput.addEventListener('focus', this._handleChatInputFocus);

            // 입력/붙여넣기/ProseMirror beforeinput에도 pending 기록
            chatInput.addEventListener('input', this._handleChatInputInput);
            chatInput.addEventListener('beforeinput', this._handleChatInputBeforeInput);
            chatInput.addEventListener('paste', this._handleChatInputPaste);

            // Enter 키 감지 (메시지 전송 직전 플래그 유지)
            chatInput.addEventListener('keydown', this._handleChatInputKeyDown);

            // 포커스 아웃 시 플래그 초기화
            chatInput.addEventListener('blur', this._handleChatInputBlur);
        };

        // 초기 설정
        setupListener();

        // 사이드바가 다시 렌더될 때 리스너 재설정
        Hooks.on('renderSidebarTab', (app) => {
            if (app?.id === 'chat') {
                setTimeout(setupListener, 100);
            }
        });
    }

    static _playComposerSend(chatInput) {
        const scope = '#chat-message, prose-mirror[name="message"], .chat-input';
        const input = document.activeElement?.closest(scope) || chatInput?.closest?.(scope);
        if (!input?.isConnected || !input.animate || !input.closest('#chat.chat-sidebar,#chat-popout,.chat-popout,#chat-notifications')) return;
        const themed = name => document.body.classList.contains('lichsoma-speaker-theme-' + name);
        if (themed('gothic-horror')) {
            input.animate([{boxShadow:'inset 0 0 24px #8f132458'}, {}], {duration:320, easing:'ease-out'});
            return;
        }
        const crt = themed('terminal-green') || themed('terminal-red');
        if (crt || themed('orbital') || themed('fantasy')) {
            input.animate([{'--lss-sweep':'-40%'}, {'--lss-sweep':'140%'}],
                crt ? {duration:180, easing:'steps(6)'} : {duration:440, easing:'ease-out'});
        }
    }

    static _handleChatInputFocus(event) {
        SpeakerSelector._fromChatInput = true;
        SpeakerSelector._markChatInputPending(event?.target);
    }

    // 채팅 입력 필드 입력 핸들러
    static _handleChatInputInput(event) {
        SpeakerSelector._markChatInputPending(event?.target);
    }

    // ProseMirror beforeinput 핸들러
    static _handleChatInputBeforeInput(event) {
        // 실제 DOM 반영은 이벤트 직후 이뤄질 수 있으므로 다음 틱에서도 갱신한다.
        SpeakerSelector._markChatInputPending(event?.target, { delayMs: 0 });
        SpeakerSelector._markChatInputPending(event?.target, { delayMs: 25 });
    }

    // 붙여넣기 핸들러
    static _handleChatInputPaste(event) {
        SpeakerSelector._fromChatInput = true;
        SpeakerSelector._markChatInputPending(event?.target, { delayMs: 0 });
        SpeakerSelector._markChatInputPending(event?.target, { delayMs: 25 });
    }

    // 채팅 입력 필드 키다운 핸들러
    static _handleChatInputKeyDown(event) {
        // Enter 키를 누르면 메시지 전송 직전이므로 pending 텍스트를 기록한다.
        if (event.key === 'Enter' && !event.shiftKey) {
            SpeakerSelector._markChatInputPending(event?.target);
        }

        // ↑ 키는 Foundry의 직전 메시지 불러오기 이후 입력값이 바뀌므로 지연 갱신한다.
        // Shift+↑ 는 chatInput 훅에서 `/desc ` 삽입으로 처리한다.
        if (event.key === 'ArrowUp' && !event.shiftKey) {
            SpeakerSelector._fromChatInput = true;
            SpeakerSelector._markChatInputPending(event?.target, { delayMs: 0 });
            SpeakerSelector._markChatInputPending(event?.target, { delayMs: 50 });
        }
    }

    /** @type {boolean} */
    static _chatInputDescHotkeyHookRegistered = false;

    /**
     * Shift+↑ : 채팅 입력에 `/desc ` 삽입 (Foundry chatInput 훅 — 코어 ChatInputPlugin보다 먼저 호출됨)
     * @param {KeyboardEvent} event
     * @returns {false|void}
     */
    static _onChatInputHookForDescPrefix(event) {
        if (event.key !== 'ArrowUp' || !event.shiftKey) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (!LichsomaChatDom.isInChatForm(event.target) && !event.target?.closest?.('#chat-message, prose-mirror[name="message"]')) return;
        event.preventDefault();
        SpeakerSelector._insertDescSlashPrefixIntoChatInput();
        SpeakerSelector._markChatInputPending(event.target, { delayMs: 25 });
        return false;
    }

    /** 채팅 입력(ProseMirror) 커서 위치에 `/desc ` 삽입 */
    static _insertDescSlashPrefixIntoChatInput() {
        const PREFIX = '/desc ';
        const el = this._getChatInputElement();
        if (!el) return;
        el.focus();
        if (document.execCommand?.('insertText', false, PREFIX)) return;

        const pmRoot = LichsomaChatDom.getProseMirrorRoot(el);
        const View = foundry.prosemirror?.EditorView;
        if (View && typeof View.findFromDOM === 'function' && pmRoot) {
            const view = View.findFromDOM(pmRoot);
            if (view?.state && view.dispatch) {
                const { state } = view;
                const { from, to } = state.selection;
                view.dispatch(state.tr.insertText(PREFIX, from, to));
            }
        }
    }

    // 채팅 입력 필드 블러 핸들러
    static _handleChatInputBlur() {
        // 전송 버튼 클릭/Enter 직후 blur가 먼저 올 수 있으므로 pending 유효시간이 남아 있으면 즉시 지우지 않는다.
        setTimeout(() => {
            if (Date.now() > SpeakerSelector._chatInputPendingUntil) {
                SpeakerSelector._fromChatInput = false;
            }
        }, 100);
    }

    static _postProcessRenderedChatMessage(messageElement) {
        const element = LichsomaChatDom.getChatMessageElement(messageElement);
        if (!element) return;
        const messageId = LichsomaChatDom.getMessageId(element);
        if (!messageId) return;

        const message = game.messages.get(messageId);
        if (!message) return;

        this._refreshRenderedMessageSender(message, element);
    }

    static _refreshRenderedMessageSender(message, messageElement = null, { portraitSrc = null } = {}) {
        const element = LichsomaChatDom.getChatMessageElement(messageElement) || this._getRenderedChatMessageElement(message);
        if (!element || !message) return;

        if (message.author?.id) {
            element.dataset.authorId = message.author.id;
        }

        const headerElement = LichsomaChatDom.getMessageHeader(element);
        if (headerElement) {
            const flags = message.flags?.['lichsoma-speaker-selector'] || {};
            const actorId = flags.actorId || message.speaker?.actor || null;
            if (actorId) headerElement.dataset.actorId = actorId;
            else delete headerElement.dataset.actorId;
        }

        const $messageElement = $(element);
        const systemHandled = ChatSystemBridge.presentation.prepareLive(message, element, { host: this, portraitSrc });
        if (!systemHandled) {
            this._fixMessageSenderName(message, $messageElement);
            // A post-render alias/portrait refresh can replace the script spans
            // created by the chat pipeline. Only reprocess our own sender.
            const sender = LichsomaChatDom.getMessageSender(element);
            if (sender?.dataset.lichsomaFont === 'header') formatFonts(sender, true);
        }
    }

    static async _refreshRenderedMessageSpeakerPresentation(message, { portraitSrc = null } = {}) {
        const element = this._getRenderedChatMessageElement(message);
        if (!element || !message) return;

        const $messageElement = $(element);
        const systemOwnsHeader = ChatSystemBridge.presentation.isNativeHeader(message, element);
        this._refreshRenderedMessageSender(message, element, { portraitSrc });
        if (!systemOwnsHeader) {
            await this._addPortraitToMessage(message, $messageElement, {});
        }

        ChatMerge.recheckMessageAndNext?.(element);
    }

    static _postProcessChatLogMessages(root, { forceAll = false } = {}) {
        const chatLog = LichsomaChatDom.getMainChatLog(root) || LichsomaChatDom.getMainChatLog(document);
        if (!chatLog) return;

        const allMessages = Array.from(chatLog.children || [])
            .filter(el => el?.matches?.('.chat-message[data-message-id]') && !LichsomaChatDom.isInChatNotifications(el));
        if (!allMessages.length) return;

        const shouldProcessAll = forceAll || !this._postProcessedChatLogs.has(chatLog);
        if (shouldProcessAll) this._postProcessedChatLogs.add(chatLog);

        const targets = shouldProcessAll
            ? allMessages
            : [allMessages[0], allMessages[1], allMessages[allMessages.length - 2], allMessages[allMessages.length - 1]].filter(Boolean);

        const seen = new Set();
        for (const messageElement of targets) {
            const id = LichsomaChatDom.getMessageId(messageElement) || messageElement;
            if (seen.has(id)) continue;
            seen.add(id);
            this._postProcessRenderedChatMessage(messageElement);
        }
    }

    // 스피커 셀렉터 설정
    static setupSpeakerSelector() {
        const refresh = () => {
            this._syncSpeakerSelection(this._selectedSpeaker);
            this._renderSpeakerSelector(document);
        };
        Hooks.on('updateActor', (actor, change) => {
            if ('ownership' in change || 'name' in change) refresh();
        });
        Hooks.on('deleteActor', refresh);
        Hooks.on('updateUser', (user, change) => {
            if (user.id === game.user.id && ('character' in change || 'role' in change)) refresh();
        });
        // 채팅 로그 렌더링 시 스피커 셀렉터 추가
        Hooks.on('renderChatLog', (app, html, data) => {
            this._renderSpeakerSelector(html);

            // 전체 메시지 순회는 chat-log DOM 인스턴스당 1회로 제한한다.
            // 같은 로그에서 반복 렌더가 발생하면 경계 메시지만 보정한다.
            setTimeout(() => {
                const root = LichsomaChatDom.asElement(html) || document;
                this._postProcessChatLogMessages(root);
            }, 50);
        });

        // 사이드바 렌더링 시도
        Hooks.on('renderSidebarTab', (app, html, data) => {
            if (app.tabName === 'chat') {
                // DOM이 완전히 준비될 때까지 여러 번 시도
                let attempts = 0;
                const maxAttempts = 5;
                const checkAndRender = () => {
                    attempts++;
                    const chatFormElement = this._getSidebarChatFormElement();
                    const chatControls = chatFormElement ? LichsomaChatDom.getChatControls(chatFormElement) : null;
                    const chatInput = chatFormElement ? LichsomaChatDom.getChatInput(chatFormElement) : null;
                    
                    if (chatFormElement && (chatControls || chatInput)) {
                        this._renderSpeakerSelector(document);
                    } else if (attempts < maxAttempts) {
                        setTimeout(checkAndRender, 100);
                    } else {
                    }
                };
                checkAndRender();
            }
        });

        // 사이드바 상태 변경 시 처리
        Hooks.on('collapseSidebar', () => {
            setTimeout(() => {
                if (this._isSidebarCollapsed()) {
                    this._getSidebarChatFormElement()?.querySelector('.lichsoma-speaker-selector')?.remove();
                } else {
                    this._renderSpeakerSelector(document);
                }
            }, 100);
        });

        Hooks.on('expandSidebar', () => {
            setTimeout(() => {
                if (!this._isSidebarCollapsed()) {
                    this._renderSpeakerSelector(document);
                } else {
                    this._getSidebarChatFormElement()?.querySelector('.lichsoma-speaker-selector')?.remove();
                }
            }, 100);
        });

        // ready 훅에서 초기 렌더링은 모듈 초기화 부분에서 처리
    }

    static _canSelectActor(actor) {
        return !!actor && (game.user.isGM || actor.isOwner || actor.testUserPermission(game.user, 'OWNER'));
    }

    static _syncSpeakerSelection(value, selector = null) {
        let actorId = null;
        if (value === 'character') actorId = game.user.character?.id ?? game.user.character;
        else if (value?.startsWith('actor:')) actorId = value.slice(6);
        if ((value === 'character' || value?.startsWith('actor:')) &&
            !this._canSelectActor(game.actors.get(actorId))) {
            value = '';
            actorId = null;
        }
        this._selectedSpeaker = value || '';
        const active = actorId ? ActorEmotions.restoreEmotionForActor(actorId) : false;
        if (!actorId) ActorEmotions.clearEmotion();
        const roots = selector ? [selector] : document.querySelectorAll('.lichsoma-speaker-selector');
        for (const root of roots) {
            const select = root.querySelector('.speaker-dropdown');
            if (select) select.value = this._selectedSpeaker;
            root.querySelector('.emotion-btn')?.classList.toggle('active', active);
        }
    }

    // 스피커 셀렉터 렌더링
    static _renderSpeakerSelector(html) {
        // 중복 실행 방지 플래그 (간단한 버전)
        if (this._isRenderingSelector) {
            return;
        }
        this._isRenderingSelector = true;
        
        // 플래그를 자동으로 해제하는 타이머 설정
        setTimeout(() => {
            this._isRenderingSelector = false;
        }, 1000);

        const rootElement = LichsomaChatDom.asElement(html) || document;

        // 렌더된 앱 루트(사이드바/팝아웃 등)에서 chat-form 우선 탐색
        // - document가 넘어오면 사이드바 chat-form을 먼저 사용
        let chatFormElement = rootElement === document
            ? this._getSidebarChatFormElement(rootElement)
            : this._getChatFormElement(rootElement);
        if (!chatFormElement) chatFormElement = this._getSidebarChatFormElement(document) || this._getChatFormElement(document);

        if (!chatFormElement) {
            this._isRenderingSelector = false;
            return;
        }

        // FVTT v14는 chat-form 전체가 아니라 chat input/controls를 #chat-notifications로 이동시킬 수 있다.
        // 실제로 form 자체가 notification 안에 들어온 환경에서는 Speaker Selector 관련 클래스/버튼을 추가하지 않는다.
        if (LichsomaChatDom.isInChatNotifications(chatFormElement)) {
            this._isRenderingSelector = false;
            return;
        }

        const chatForm = $(chatFormElement);

        // FVTT v14 ProseMirror의 이미지 삽입 기능이 있는 환경에서만 별도 이미지 버튼을 추가한다.
        // FVTT v13에는 해당 이미지 삽입 기능이 없으므로 버튼을 만들지 않는다.
        try {
            if (this._supportsChatEditorImageInsert()) {
                // ProseMirror 상단 메뉴는 기본 숨김
                chatForm.addClass('lichsoma-hide-chat-editor-menu');
                this._renderChatInsertImageButton(chatForm);
            } else {
                chatForm.removeClass('lichsoma-hide-chat-editor-menu');
                chatForm.find('button.lichsoma-insert-image-btn').remove();
            }
        } catch (e) {
            // 무시 (채팅 입력/UI는 시스템/테마에 따라 다를 수 있음)
        }

        // 사이드바 내부일 때만 접힘 상태를 고려 (팝아웃은 사이드바와 무관하게 표시)
        if (chatForm.closest('#sidebar').length > 0) {
            const sidebarCollapsed = this._isSidebarCollapsed();
            if (sidebarCollapsed) {
                chatForm.find('.lichsoma-speaker-selector').remove();
                this._isRenderingSelector = false;
                return;
            }
        }
        
        // chat-controls와 chat-input 사이에 삽입할 위치 찾기
        const chatControls = $(LichsomaChatDom.getChatControls(chatFormElement));
        const chatInput = $(LichsomaChatDom.getChatInput(chatFormElement));

        // 스피커 셀렉터 HTML 생성
        const selectorLabel = game.i18n.localize('SPEAKERSELECTOR.Selector.Label');
        const oocLabel = game.i18n.localize('SPEAKERSELECTOR.Selector.OOC');
        const narratorTitle = game.i18n.localize('SPEAKERSELECTOR.Narrator.Button.Title');
        const narratorAriaLabel = game.i18n.localize('SPEAKERSELECTOR.Narrator.Button.AriaLabel');
        
        // 옵션 생성 함수
        const generateOptions = () => {
            // 항상 액터로 말하기 설정 확인
            const alwaysUseActor = this._getAlwaysUseActorSetting();
            // 항상 할당된 캐릭터로 말하기 설정 확인
            const alwaysUseCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.ALWAYS_USE_CHARACTER);
            
            // 할당된 캐릭터 ID 가져오기
            const assignedCharacterId = game.user.character instanceof Actor 
                ? game.user.character?.id 
                : game.user.character;
            const assignedCharacter = assignedCharacterId
                ? (game.user.character instanceof Actor ? game.user.character : game.actors.get(assignedCharacterId))
                : null;
            
            // 설정에 따라 OOC 옵션 추가
            let oocOption = '';
            if (alwaysUseActor || alwaysUseCharacter) {
                // "항상 액터로 말하기" 또는 "항상 할당된 캐릭터로 말하기" 설정이 켜져 있으면 OOC 옵션 추가
                oocOption = this._createSpeakerOptionHTML('ooc', oocLabel);
            }
            
            const actorEntries = [];
            if (this._canSelectActor(assignedCharacter)) actorEntries.push({ actor: assignedCharacter, value: 'character' });

            if (!game.user.isGM) {
                const ownedActors = game.actors.filter(actor => {
                    if (actor.id === assignedCharacterId) return false;
                    return this._canSelectActor(actor);
                });
                ownedActors.forEach(actor => actorEntries.push({ actor, value: `actor:${actor.id}` }));
            } else {
                this._actorGridActors.forEach(actorId => {
                    const actor = game.actors.get(actorId);
                    if (actor && actor.id !== assignedCharacterId) {
                        actorEntries.push({ actor, value: `actor:${actorId}` });
                    }
                });
            }

            const systemOptions = ChatSystemBridge.speaker.renderOptions(actorEntries, { host: this });
            if (systemOptions !== null) {
                return `${oocOption}${systemOptions}`;
            }

            return `${oocOption}${actorEntries.map(entry => this._createActorSpeakerOptionHTML(entry.actor, entry.value)).join('')}`;
        };
        
        const selectorHTML = $(`
            <div class="lichsoma-speaker-selector">
                <select class="speaker-dropdown">
                    <option value="">${selectorLabel}</option>
                    ${generateOptions()}
                </select>
                <button type="button" class="emotion-btn ui-control icon" title="${game.i18n.localize('SPEAKERSELECTOR.Emotion.SelectTitle')}" aria-label="${game.i18n.localize('SPEAKERSELECTOR.Emotion.SelectTitle')}">
                    <i class="fa-solid fa-face-smile"></i>
                </button>
                ${game.user.isGM ? `
                <button type="button" class="speaker-setting-btn ui-control icon" title="${game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Button.Title')}" aria-label="${game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Button.AriaLabel')}">
                    <i class="fa-solid fa-masks-theater"></i>
                </button>
                <button type="button" class="narrator-btn ui-control icon" title="${narratorTitle}" aria-label="${narratorAriaLabel}" aria-pressed="${this._narratorModeActive ? 'true' : 'false'}">
                    <i class="fa-solid fa-microphone"></i>
                </button>
                ` : ''}
            </div>
        `);
        
        // 드롭다운이 열릴 때마다 옵션 업데이트 (권한 재확인)
        const updateDropdownOptions = (e) => {
            const dropdown = $(e.target);
            const currentValue = dropdown.val();
            
            // 옵션 업데이트 (권한 재확인)
            const newOptions = generateOptions();
            dropdown.children(':not(:first)').remove();
            dropdown.append(newOptions);
            
            dropdown.val(currentValue || '');
            this._syncSpeakerSelection(dropdown.val(), dropdown[0].closest('.lichsoma-speaker-selector'));
        };
        
        const bindDropdown = root => {
            const dropdown = root.find('.speaker-dropdown');
            dropdown.off('.lssSpeaker')
                .on('mousedown.lssSpeaker focus.lssSpeaker', updateDropdownOptions)
                .on('change.lssSpeaker', e => this._syncSpeakerSelection(e.currentTarget.value));
            dropdown.val(this._selectedSpeaker || '');
            this._syncSpeakerSelection(dropdown.val(), root[0]);
        };
        bindDropdown(selectorHTML);
        
        // 감정 버튼 클릭 이벤트 설정
        selectorHTML.find('.emotion-btn').on('click', (e) => {
            e.preventDefault();
            
            // 액터가 선택되어 있어야 함
            if (!this._selectedSpeaker || this._selectedSpeaker === 'ooc') {
                ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.Notifications.SelectActorFirst'));
                return;
            }
            
            let actorId = null;
            if (this._selectedSpeaker.startsWith('actor:')) {
                actorId = this._selectedSpeaker.replace('actor:', '');
            } else if (this._selectedSpeaker.startsWith('character:')) {
                actorId = this._selectedSpeaker.replace('character:', '');
            } else if (this._selectedSpeaker === 'character' && game.user.character) {
                actorId = game.user.character instanceof Actor ? game.user.character.id : game.user.character;
            }
            
            if (actorId) {
                void ActorEmotions.showEmotionSelector(selectorHTML, actorId);
            }
        });
        
        // 저장된 스피커 선택 값 복원
        if (this._selectedSpeaker) {
            selectorHTML.find('.speaker-dropdown').val(this._selectedSpeaker);
        }
        
        // 스피커 설정 버튼 이벤트 설정
        if (game.user.isGM) {
            selectorHTML.find('.speaker-setting-btn').on('click', (e) => {
                e.preventDefault();
                this._showActorGridDialog();
            });
            
            // 나레이터 버튼 이벤트 설정
            selectorHTML.find('.narrator-btn').on('click', (e) => {
                e.preventDefault();
                this._toggleNarratorMode();
            });
            
            // 나레이터 모드 상태에 따라 버튼 활성화
            selectorHTML.find('.narrator-btn').attr('aria-pressed', this._narratorModeActive ? 'true' : 'false');
        }
        
        try {
            // 이미 스피커 셀렉터가 올바른 위치에 있는지 확인
            const existingSelector = chatForm.find('.lichsoma-speaker-selector');
            if (existingSelector.length > 0) {
                const selectorElement = existingSelector[0];
                
                // chat-controls와 chat-input 사이에 있는지 확인
                let isCorrectlyPositioned = false;
                
                if (chatControls.length && chatInput.length) {
                    const isAfterControls = selectorElement.previousElementSibling === chatControls[0];
                    const isBeforeInput = selectorElement.nextElementSibling === chatInput[0];
                    isCorrectlyPositioned = isAfterControls && isBeforeInput;
                } else if (chatInput.length) {
                    isCorrectlyPositioned = selectorElement.nextElementSibling === chatInput[0];
                }
                
                if (isCorrectlyPositioned) {
                    // 기존 셀렉터가 있으면 이벤트와 드롭다운 옵션을 최신 상태로 재설정
                    const $existingSelector = $(existingSelector);
                    if (game.user.isGM) {
                        $existingSelector.find('.narrator-btn').off('click').on('click', (e) => {
                            e.preventDefault();
                            this._toggleNarratorMode();
                        });
                        
                        // 나레이터 모드 상태에 따라 버튼 활성화
                        const $existingBtn = $existingSelector.find('.narrator-btn');
                        $existingBtn.attr('aria-pressed', this._narratorModeActive ? 'true' : 'false');
                    }
                    $existingSelector.find('.speaker-dropdown').children(':not(:first)').remove();
                    $existingSelector.find('.speaker-dropdown').append(generateOptions());
                    bindDropdown($existingSelector);
                    this._isRenderingSelector = false;
                    return;
                } else {
                    existingSelector.remove();
                }
            }
            
            if (chatControls.length && chatInput.length) {
                // 실제 DOM은 chat-input 바로 앞에 삽입하고, 시각적 순서는 chat-form 범위의 CSS가 담당한다.
                // inline order는 FVTT가 동일한 chat input/controls를 notification으로 re-parent할 때 함께 이동하므로 사용하지 않는다.
                try {
                    chatInput[0].insertAdjacentElement('beforebegin', selectorHTML[0]);
                } catch (error) {
                    // chat-input 앞 삽입 실패 시 fallback으로 chat-controls 다음에 삽입
                    chatControls[0].insertAdjacentElement('afterend', selectorHTML[0]);
                }
            } else if (chatInput.length) {
                // chat-controls가 없으면 chat-input 앞에 삽입
                chatInput[0].insertAdjacentElement('beforebegin', selectorHTML[0]);
            } else {
                // 최후 fallback: chat-form 맨 앞에 추가
                chatForm.prepend(selectorHTML);
            }
            
        } catch (error) {
            // 스피커 셀렉터 HTML 추가 실패 (무시)
        } finally {
            // 플래그 리셋
            this._isRenderingSelector = false;
        }
    }

    static _getFoundryGeneration() {
        const generation = Number(game?.release?.generation);
        return Number.isFinite(generation) ? generation : 14;
    }

    static _supportsChatEditorImageInsert() {
        return this._getFoundryGeneration() >= 14;
    }

    static _renderChatInsertImageButton(chatForm) {
        if (!this._supportsChatEditorImageInsert()) return;
        const chatFormElement = LichsomaChatDom.asElement(chatForm) || this._getChatFormElement();
        const $chatForm = chatFormElement ? $(chatFormElement) : $(chatForm ?? document);
        // GM은 보통 #chat-controls .control-buttons 를 가지지만,
        // 플레이어 화면은 해당 영역이 없을 수 있어(#chat-controls만 존재) 폴백을 둔다.
        let $controls = $(LichsomaChatDom.getChatControlButtons(chatFormElement));
        let $controlsRoot = $(LichsomaChatDom.getChatControls(chatFormElement));

        // control-buttons도 chat-controls도 없으면 삽입 불가
        if (!$controls.length && !$controlsRoot.length) return;
        if (!$controls.length) $controls = $controlsRoot;

        // 중복 삽입 방지
        if ($controls.find('button.lichsoma-insert-image-btn').length) return;
        // (GM/플레이어 DOM 차이로 다른 컨테이너에 들어갔던 경우도 방지)
        if ($controlsRoot.length && $controlsRoot.find('button.lichsoma-insert-image-btn').length) return;

        const localizedLabel =
            (game?.i18n?.localize && game.i18n.localize('EDITOR.InsertImage')) || 'Insert Image';

        const $btn = $(`
            <button
                type="button"
                class="ui-control icon fa-solid fa-image lichsoma-insert-image-btn"
                data-tooltip="EDITOR.InsertImage"
                aria-label="${localizedLabel}"
            ></button>
        `);

        $btn.on('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            this._triggerChatEditorInsertImage($chatForm);
        });

        // control-buttons가 있는 환경(GM)은 Export(저장) 버튼 왼쪽에 삽입.
        // 그 외(플레이어 등)는 chat-controls 맨 앞에 삽입.
        const isControlButtons = LichsomaChatDom.getChatControlButtons(chatFormElement) === $controls[0];
        if (isControlButtons) {
            const $exportBtn = $controls
                .find('button[data-action="export"], button.ui-control.icon.fa-solid.fa-floppy-disk')
                .first();

            if ($exportBtn.length) $exportBtn.before($btn);
            else $controls.prepend($btn);
        } else {
            // 플레이어 화면 등: chat-controls의 우측 끝에 위치시키기
            $controls.append($btn);
        }
    }

    static _triggerChatEditorInsertImage(chatForm) {
        const chatFormElement = LichsomaChatDom.asElement(chatForm) || this._getChatFormElement();
        const $chatForm = chatFormElement ? $(chatFormElement) : $(chatForm ?? document);

        // 채팅 입력 에디터 루트 탐색 (사이드바/팝아웃 모두 대응)
        const editorRoot = LichsomaChatDom.getChatInput(chatFormElement) || this._getChatInputElement();

        if (!editorRoot) {
            ui?.notifications?.warn?.(game.i18n.localize('SPEAKERSELECTOR.Notifications.ChatInputNotFound'));
            return;
        }

        // Foundry v14 ProseMirror 툴바의 "Insert Image" 버튼을 찾아 클릭
        // - 드롭다운 내부의 li[data-action="image"]가 아니라, 상단 툴바의 실제 버튼을 정확히 타겟팅
        const imageButton =
            editorRoot.querySelector('.menu-container button[data-action="image"][data-menu="insert"]') ??
            editorRoot.querySelector('.editor-menu button[data-action="image"][data-menu="insert"]') ??
            editorRoot.querySelector('button[data-action="image"][data-menu="insert"]') ??
            editorRoot.querySelector('button[data-action="image"]');

        if (!imageButton) {
            ui?.notifications?.warn?.(game.i18n.localize('SPEAKERSELECTOR.Notifications.InsertImageMenuNotFound'));
            return;
        }

        // 메뉴가 display:none 이면 드롭다운이 좌측 상단에 뜰 수 있어
        // 클릭 순간에만 잠깐 표시하고 바로 다시 숨김
        const wasHiddenByClass = $chatForm.hasClass('lichsoma-hide-chat-editor-menu');
        if (wasHiddenByClass) $chatForm.removeClass('lichsoma-hide-chat-editor-menu');

        // 에디터에 포커스 보장
        try {
            editorRoot.focus?.();
            const pm = editorRoot.querySelector('.ProseMirror');
            pm?.focus?.();
        } catch (e) {
            // ignore
        }

        // 레이아웃 계산 후 클릭
        window.setTimeout(() => {
            try {
                // 실제 사용자 클릭처럼 동작하도록 MouseEvent로 트리거
                imageButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            } finally {
                if (wasHiddenByClass) {
                    window.setTimeout(() => $chatForm.addClass('lichsoma-hide-chat-editor-menu'), 50);
                }
            }
        }, 0);
    }
    
    // 나레이터 모드 설정
    static setupNarratorMode() {
        // Synchronize only through Foundry's completed document operations.
        this._setupNarratorSynchronization();
        this._setupNarratorKeyboardShortcut();
        
        // 나레이터 모드 상태 복원
        Hooks.once('ready', async () => {
            // 자신이 GM이면 나레이터 모드 플래그 삭제 (새로고침 시 항상 꺼진 상태로 시작)
            if (game.user.isGM) {
                try {
                    await game.user.unsetFlag('lichsoma-speaker-selector', 'narratorModeActive');
                } catch (e) {
                }
            }
            
            // 다른 접속 중인 GM의 나레이터 모드 확인 (플레이어만)
            if (!game.user.isGM) {
                const gmUsers = game.users.filter(u => u.isGM && u.active && u.id !== game.user.id);
                for (const gm of gmUsers) {
                    const gmNarratorActive = gm.getFlag('lichsoma-speaker-selector', 'narratorModeActive');
                    if (gmNarratorActive) {
                        this._updateNarratorLine(true, '');
                        break;
                    }
                }
            }
        });
        
        // 채팅 메시지 생성 전 나레이터 모드 처리
        // 우선순위를 매우 높게 설정하여(낮은 숫자) 다른 모듈들보다 먼저 실행되도록 함
        // 하지만 실제로는 마지막에 실행되어야 하므로 createChatMessage 훅도 사용
        Hooks.on('preCreateChatMessage', (doc, data, options, userId) => {
            // 현재 사용자가 생성하는 메시지에만 적용
            if (userId !== game.user.id) {
                return;
            }
            
            // Preserve the original DX3rd subject even if the display setting hides its token.
            if (globalThis.DX3rdRefs && doc.speaker?.token && !doc.flags?.['dx3rd-fvtt']?.sourceRef) {
                const ref = DX3rdRefs.source(doc);
                if (ref?.startsWith('Scene.')) doc.updateSource({ 'flags.dx3rd-fvtt.sourceRef': ref });
            }

            // 채팅 입력 필드가 포커스되어 있고, 입력 필드의 값이 메시지 내용과 일치하면 _fromChatInput을 true로 설정
            // (↑ 키로 이전 메시지 불러올 때 대응)
            const chatInput = this._getChatInputElement();
            const chatInputFocused = this._isChatInputFocused(chatInput);
            const messageContent = typeof data.content === 'string' ? data.content : '';
            const chatInputValue = this._getChatInputText(chatInput);
            
            // HTML 태그 제거하여 순수 텍스트만 비교
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = messageContent;
            const plainMessageContent = (tempDiv.textContent || tempDiv.innerText || '').trim();
            const plainChatInputValue = chatInputValue.trim();
            // Determine the origin before changing content. A draft must never
            // replace a message created independently by a sheet or macro.
            this._fromChatInput = this._isMessageFromChatInput(messageContent, chatInput, userId) || options?.lichsomaDesc === true;
            
            // 채팅 입력으로 제출한 "---"만 <hr>로 변환한다.
            // 입력 필드 값과 원본 메시지 내용 모두 확인
            let shouldConvertToHr = false;
            if (typeof data.content === 'string' && data.content) {
                // 원본 메시지 내용 확인
                const tempDiv2 = document.createElement('div');
                tempDiv2.innerHTML = data.content;
                const plainText = (tempDiv2.textContent || tempDiv2.innerText || '').trim();
                if (plainText.replace(/\s+/g, '') === '---') {
                    shouldConvertToHr = true;
                }
            }
            // 입력 필드 값도 확인 (변환 전 원본 확인)
            if (this._fromChatInput && !shouldConvertToHr && plainChatInputValue && plainChatInputValue.replace(/\s+/g, '') === '---') {
                shouldConvertToHr = true;
            }
            
            if (this._fromChatInput && shouldConvertToHr) {
                // data.content와 doc 데이터 모두 업데이트
                data.content = '<hr>';
                if (doc) {
                    doc.updateSource({ content: '<hr>' });
                }
            } else {
                // 텍스트 노드의 세 점(...)을 말줄임표(…)로 변환한다.
                // HTML 태그/속성은 건드리지 않고 실제 표시 텍스트만 처리한다.
                const ellipsisContent = this._replaceTextEllipsesInHtml(data.content);
                if (ellipsisContent !== data.content) {
                    data.content = ellipsisContent;
                    if (doc) {
                        doc.updateSource({ content: ellipsisContent });
                    }
                }
            }
            
            // 채팅 인풋으로 직접 입력한 메시지가 아니면 플래그만 저장하고 나머지는 무시
            // (액터 시트 등에서 생성한 메시지는 나레이터 모드나 할당된 캐릭터 설정을 적용하지 않음)
            if (!this._fromChatInput) {
                // 플래그에 이미지 주소 저장 (머지 기능을 위해 필요)
                let speakerData = data.speaker || doc.speaker;
                let needsSpeakerUpdate = false;
                
                // speaker가 없을 때만 보완 (actor만 비어 있는 경우는 건드리지 않음)
                if (!speakerData) {
                    // 선택한 토큰에서 가져오기
                    const selectedTokens = canvas.tokens?.controlled || [];
                    if (selectedTokens.length > 0) {
                        const token = selectedTokens[0];
                        const preventOtherUserCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.PREVENT_OTHER_USER_CHARACTER);
                        
                        // preventOtherUserCharacter 체크를 가장 먼저 수행
                        if (preventOtherUserCharacter && token.actor && this._isActorAssignedToOtherUser(token.actor)) {
                            // 다른 사용자에게 할당된 액터이므로 해당 토큰/액터로 말하지 않음
                            // 할당된 캐릭터로 설정
                            if (game.user.character) {
                                const character = game.user.character instanceof Actor 
                                    ? game.user.character 
                                    : game.actors.get(game.user.character);
                                if (this._canSelectActor(character)) {
                                    speakerData = this._buildActorSpeakerData(character);
                                    needsSpeakerUpdate = true;
                                }
                            }
                        } else if (token.actor) {
                            speakerData = this._buildTokenSpeakerData(token);
                            needsSpeakerUpdate = true;
                        }
                    } else if (game.user.character) {
                        // 토큰도 없으면 할당된 캐릭터 사용
                        const character = game.user.character instanceof Actor 
                            ? game.user.character 
                            : game.actors.get(game.user.character);
                        if (this._canSelectActor(character)) {
                            speakerData = this._buildActorSpeakerData(character);
                            needsSpeakerUpdate = true;
                        }
                    }
                }
                
                if (speakerData) {
                    speakerData = this._normalizeSpeakerDataForModule(speakerData, game.users?.get(userId) || game.user);
                    const portraitData = this._getMessageImageSync(speakerData, userId);
                    const actorId = speakerData.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId, actorId, senderAlias: speakerData.alias };
                    
                    // speaker를 보완한 경우 또는 시스템이 Actor/Token 객체를 speaker에 넣은 경우 실제 메시지에도 정규화된 speaker를 적용한다.
                    if (needsSpeakerUpdate || data.speaker !== speakerData) {
                        this._applySpeakerData(doc, data, speakerData, extraFlags);
                    } else {
                        this._applySenderFlagsToDoc(doc, data, null, extraFlags, speakerData);
                    }
                }
                return;
            }
            
            // "/desc …" 명령 처리 (나레이터 모드와 무관하게)
            const content = typeof data.content === 'string' ? data.content : '';
            const tempDivForDesc = document.createElement('div');
            tempDivForDesc.innerHTML = content;
            const plainTextForDesc = (tempDivForDesc.textContent || tempDivForDesc.innerText || '').trim();
            const descCmdMatch = plainTextForDesc.match(/^\/desc(?:\s+(.*))?$/is);
            
            // Explicit /desc always requests a card. The world preference only styles mode-based narration.
            if (descCmdMatch?.[1]?.trim()) {
                const body = content.replace(/\/desc\s*/i, '');
                data.content = '<div class="narrator-card">' + body + '</div>';
                doc.updateSource({ content: data.content });
                const speaker = this._buildOocSpeakerData(game.user);
                const explicit = data.flags?.['lichsoma-speaker-selector']?.portraitSrc;
                this._applySpeakerData(doc, data, speaker, {
                    ...(explicit ? {portraitSrc: explicit, explicitPortrait: true} : {}), userId, actorId: speaker.actor || null,
                    isNarratorMode: true, explicitDesc: true, narratorTyping: game.user.isGM === true
                });
                return;
            }

            // "#"로 시작하는 메시지 처리 (OOC로 전환)
            if (plainTextForDesc.startsWith('#')) {
                // "#" 부분 제거
                const oocRemovedText = plainTextForDesc.substring(1).trim();
                
                if (oocRemovedText) {
                    // HTML 태그가 있는 경우 처리
                    let processedContent = content;
                    // HTML에서도 "#" 부분 제거 시도
                    if (content.startsWith('#')) {
                        // HTML 태그를 유지하면서 "#" 부분만 제거
                        processedContent = content.replace(/^#\s*/, '');
                    } else {
                        // HTML이 없으면 순수 텍스트 사용
                        processedContent = oocRemovedText;
                    }
                    
                    data.content = processedContent;
                    if (doc) {
                        doc.updateSource({ content: processedContent });
                    }
                    
                    // OOC로 설정
                    const oocSpeakerData = this._buildOocSpeakerData(game.user);
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(oocSpeakerData, userId);
                    const actorId = oocSpeakerData.actor || null;
                    // # 처리된 메시지임을 표시하는 플래그 추가
                    const extraFlags = { portraitSrc: portraitData.src, userId, actorId, isAtOOC: true };
                    this._applySpeakerData(doc, data, oocSpeakerData, extraFlags);
                    return; // "#" 처리 완료
                }
            }
            
            // 나레이터 모드 체크 (최우선)
            if (this._narratorModeActive && game.user.isGM) {
                // 나레이터 채팅 카드 설정 확인
                const narratorChatCard = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.NARRATOR_CHAT_CARD);
                if (narratorChatCard && content) {
                    // narrator-card로 감싸기
                    // 이미 감싸져 있지 않은 경우에만 감싸기
                    if (!content.includes('narrator-card')) {
                        data.content = `<div class="narrator-card">${content}</div>`;
                        doc.updateSource({ content: data.content });
                    }
                }
                
                const narratorSpeakerData = this._buildOocSpeakerData(game.user);
                const explicit = data.flags?.['lichsoma-speaker-selector']?.portraitSrc;
                const actorId = narratorSpeakerData.actor || null;
                // 나레이터 모드에서 생성된 메시지임을 표시하는 플래그 추가
                const extraFlags = { ...(explicit ? {portraitSrc: explicit, explicitPortrait: true} : {}), userId, actorId, isNarratorMode: true, narratorTyping: true };
                this._applySpeakerData(doc, data, narratorSpeakerData, extraFlags);
                return; // 나레이터 모드가 활성화되어 있으면 여기서 종료
            }
            
            // OOC 또는 할당된 캐릭터 선택 확인 (2순위, 선택한 토큰보다 우선)
            if (this._selectedSpeaker === 'ooc') {
                // OOC 선택
                const oocSpeakerData = this._buildOocSpeakerData(game.user);
                // 이미지 주소 계산 및 플래그에 저장
                const portraitData = this._getMessageImageSync(oocSpeakerData, userId);
                const actorId = oocSpeakerData.actor || null;
                const extraFlags = { portraitSrc: portraitData.src, userId, actorId };
                this._applySpeakerData(doc, data, oocSpeakerData, extraFlags);
                return; // OOC 선택이 있으면 여기서 종료
            } else if (this._selectedSpeaker === 'character' && game.user.character) {
                // 할당된 캐릭터 선택
                const character = game.user.character instanceof Actor 
                    ? game.user.character 
                    : game.actors.get(game.user.character);
                
                if (this._canSelectActor(character)) {
                    // "항상 액터로 말하기" 설정 확인
                    const alwaysUseActor = this._getAlwaysUseActorSetting();
                    
                    // 할당된 캐릭터의 첫 번째 토큰 찾기 (현재 씬에 있으면)
                    const tokens = canvas.tokens?.placeables?.filter(t => t.actor?.id === character.id) || [];
                    const token = tokens.length > 0 ? tokens[0] : null;
                    
                    const characterSpeakerData = this._buildActorSpeakerData(character, { token, useToken: !alwaysUseActor });
                    // 감정 포트레잇이 선택된 경우 플래그에 저장
                    const updateData = { speaker: characterSpeakerData };
                    ActorEmotions.addEmotionFlagsToMessage(updateData);
                    
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(characterSpeakerData, userId);
                    const actorId = characterSpeakerData.actor || null;
                    const extraFlags = foundry.utils.mergeObject(
                        updateData.flags?.['lichsoma-speaker-selector'] || {},
                        { portraitSrc: portraitData.src, userId, actorId, senderAlias: characterSpeakerData.alias },
                        { inplace: false }
                    );
                    this._applySpeakerData(doc, data, characterSpeakerData, extraFlags);
                    return; // 할당된 캐릭터 선택이 있으면 여기서 종료
                }
            } else if (this._selectedSpeaker && this._selectedSpeaker.startsWith('actor:')) {
                // 등록된 액터 선택
                const actorId = this._selectedSpeaker.replace('actor:', '');
                const actor = game.actors.get(actorId);
                
                if (actor) {
                    if (!this._canSelectActor(actor)) {
                        this._syncSpeakerSelection('');
                        return;
                    }
                    
                    const actorSpeakerData = this._buildActorSpeakerData(actor);
                    
                    // 감정 포트레잇이 선택된 경우 플래그에 저장
                    const updateData = { speaker: actorSpeakerData };
                    ActorEmotions.addEmotionFlagsToMessage(updateData);
                    
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(actorSpeakerData, userId);
                    const actorId = actorSpeakerData.actor || null;
                    const extraFlags = foundry.utils.mergeObject(
                        updateData.flags?.['lichsoma-speaker-selector'] || {},
                        { portraitSrc: portraitData.src, userId, actorId, senderAlias: actorSpeakerData.alias },
                        { inplace: false }
                    );
                    this._applySpeakerData(doc, data, actorSpeakerData, extraFlags);
                    return; // 등록된 액터 선택이 있으면 여기서 종료
                }
            }
            
            // 선택한 토큰 확인 (3순위)
            const selectedTokens = canvas.tokens?.controlled || [];
            const hasSelectedToken = selectedTokens.length > 0;
            
            // 선택한 토큰이 있는 경우에도 플래그에 이미지 주소 저장
            if (hasSelectedToken) {
                // "항상 액터로 말하기" 설정 확인
                const alwaysUseActor = this._getAlwaysUseActorSetting();
                // "다른 사용자에게 할당된 액터의 토큰으로 말하지 않기" 설정 확인
                const preventOtherUserCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.PREVENT_OTHER_USER_CHARACTER);
                
                const token = selectedTokens[0];
                
                // preventOtherUserCharacter 체크를 가장 먼저 수행 (alwaysUseActor와 독립적으로)
                if (preventOtherUserCharacter && token.actor && this._isActorAssignedToOtherUser(token.actor)) {
                    // 다른 사용자에게 할당된 액터이므로 해당 토큰/액터로 말하지 않음
                    // 할당된 캐릭터가 있으면 할당된 캐릭터로, 없으면 OOC로 설정
                    let speakerData = null;
                    if (game.user.character) {
                        const character = game.user.character instanceof Actor 
                            ? game.user.character 
                            : game.actors.get(game.user.character);
                        if (this._canSelectActor(character)) {
                            speakerData = this._buildActorSpeakerData(character);
                        }
                    } else {
                        // 할당된 캐릭터가 없으면 OOC로 설정
                        speakerData = this._buildOocSpeakerData(game.user);
                    }
                    
                    if (speakerData) {
                        const portraitData = this._getMessageImageSync(speakerData, userId);
                        const actorId = speakerData.actor || null;
                        const extraFlags = { portraitSrc: portraitData.src, userId, actorId };
                        this._applySpeakerData(doc, data, speakerData, extraFlags);
                    }
                    return; // preventOtherUserCharacter가 적용되면 여기서 종료
                }
                
                // preventOtherUserCharacter 체크를 통과한 경우에만 일반 로직 수행
                // data.speaker가 있으면 사용, 없으면 토큰에서 speaker 정보 구성
                let speakerData = data.speaker || doc.speaker;
                if (!speakerData && selectedTokens.length > 0) {
                    if (alwaysUseActor && token.actor) {
                        // 설정이 활성화되어 있으면 액터로 말하기 (token: null)
                        speakerData = this._buildTokenSpeakerData(token, { forceActor: true });
                    } else {
                        // 기본 동작: 토큰으로 말하기
                        speakerData = this._buildTokenSpeakerData(token);
                    }
                } else if (speakerData && alwaysUseActor && speakerData.token) {
                    // 이미 speakerData가 있지만 토큰이 설정되어 있고, 설정이 활성화되어 있으면 액터로 변경
                    const tokenFromSpeaker = canvas.tokens?.placeables?.find(t => t.id === speakerData.token);
                    if (tokenFromSpeaker && tokenFromSpeaker.actor) {
                        speakerData = this._buildActorSpeakerData(tokenFromSpeaker.actor, { scene: speakerData.scene || game.scenes.active?.id || null });
                    }
                }
                
                if (speakerData) {
                    const portraitData = this._getMessageImageSync(speakerData, userId);
                    const actorId = speakerData.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId, actorId };
                    this._applySpeakerData(doc, data, speakerData, extraFlags);
                }
            }
            
            // 선택한 토큰이 없을 때 "항상 할당된 캐릭터로 말하기" 적용 (4순위)
            if (!hasSelectedToken) {
                // "항상 할당된 캐릭터로 말하기" 설정 확인
                const alwaysUseCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.ALWAYS_USE_CHARACTER);
                // "항상 액터로 말하기" 설정 확인
                const alwaysUseActor = this._getAlwaysUseActorSetting();
                
                if (alwaysUseCharacter && game.user.character) {
                    // game.user.character는 이미 Actor 객체이거나 ID일 수 있음
                    const character = game.user.character instanceof Actor 
                        ? game.user.character 
                        : game.actors.get(game.user.character);
                    
                    if (this._canSelectActor(character)) {
                        // 할당된 캐릭터의 첫 번째 토큰 찾기 (현재 씬에 있으면)
                        const tokens = canvas.tokens?.placeables?.filter(t => t.actor?.id === character.id) || [];
                        const token = tokens.length > 0 ? tokens[0] : null;
                        
                        // 토큰이 없어도 액터만으로 설정 (토큰이 현재 씬에 없어도 할당된 캐릭터로 말하기)
                        const speakerData = this._buildActorSpeakerData(character, { token, useToken: !alwaysUseActor });
                        
                        // 이미지 주소 계산 및 플래그에 저장
                        const portraitData = this._getMessageImageSync(speakerData, userId);
                        const actorId = speakerData.actor || null;
                        const extraFlags = { portraitSrc: portraitData.src, userId, actorId };
                        this._applySpeakerData(doc, data, speakerData, extraFlags);
                        return; // "항상 할당된 캐릭터로 말하기"가 적용되면 여기서 종료
                    }
                }
                
                // 설정이 모두 꺼져 있으면 OOC로 설정 (FoundryVTT 기본 동작 방지)
                // 플레이어가 토큰을 선택하지 않고 셀렉터로도 아무것도 선택하지 않았을 때 OOC로 말하기
                // "항상 액터로 말하기"는 토큰 선택 시에만 적용되므로 여기서는 체크하지 않음
                if (!alwaysUseCharacter) {
                    const oocSpeakerData = this._buildOocSpeakerData(game.user);
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(oocSpeakerData, userId);
                    const actorId = oocSpeakerData.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId, actorId };
                    this._applySpeakerData(doc, data, oocSpeakerData, extraFlags);
                }
            }
        });
        
        // 메시지 생성 후 플래그 초기화 및 스피커 재설정
        // preCreateChatMessage에서 설정한 스피커가 다른 모듈에 의해 덮어씌워질 수 있으므로
        // createChatMessage에서도 확인하고 재설정
        Hooks.on('createChatMessage', (message, options, userId) => {
            // 현재 사용자가 생성한 메시지에만 적용
            if (userId !== game.user.id) {
                return;
            }
            
            // Let the active system adapter re-apply native presentation after creation if required.
            setTimeout(() => ChatSystemBridge.presentation.afterMessageCreated(message, { host: this }), 0);

// 채팅 입력 필드가 포커스되어 있고, 입력 필드의 값이 메시지 내용과 일치하면 _fromChatInput을 true로 설정
            // (↑ 키로 이전 메시지 불러올 때 대응)
            const chatInput = this._getChatInputElement();
            const chatInputFocused = this._isChatInputFocused(chatInput);
            const messageContent = typeof message.content === 'string' ? message.content : '';
            const chatInputValue = this._getChatInputText(chatInput);
            
            // HTML 태그 제거하여 순수 텍스트만 비교
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = messageContent;
            const plainMessageContent = (tempDiv.textContent || tempDiv.innerText || '').trim();
            const plainChatInputValue = chatInputValue.trim();
            if (!this._fromChatInput) {
                this._fromChatInput = this._isMessageFromChatInput(messageContent, chatInput, userId || game.user?.id);
            }
            if (this._fromChatInput && (userId || message.author?.id) === game.user.id) this._playComposerSend(chatInput);
            
            // 채팅 인풋으로 직접 입력한 메시지가 아니면 플래그만 저장하고 나머지는 무시
            // (액터 시트 등에서 생성한 메시지는 나레이터 모드나 할당된 캐릭터 설정을 적용하지 않음)
            if (!this._fromChatInput) {
                // 플래그에 이미지 주소 저장 (머지 기능을 위해 필요)
                let speakerData = message.speaker;
                if (speakerData && speakerData.token && message.author?.id === game.user.id) {
                    // speaker가 이미 있지만 token이 설정된 경우: "항상 액터로 말하기" 적용
                    const alwaysUseActor = this._getAlwaysUseActorSetting();
                    if (alwaysUseActor) {
                        const tokenFromSpeaker = canvas.tokens?.placeables?.find(t => t.id === speakerData.token);
                        if (tokenFromSpeaker?.actor) {
                            speakerData = this._buildActorSpeakerData(tokenFromSpeaker.actor, { scene: speakerData.scene || game.scenes.active?.id || null });
                            // 메시지 speaker도 액터로 업데이트 (다른 클라이언트/재렌더 시 일관성)
                            this._queueCreatedMessageUpdate(message, { speaker: speakerData });
                            this._ensureMessageSenderAlias(message, speakerData.alias);
                        }
                    }
                }
                if (!speakerData) {
                    // speaker가 없으면 선택한 토큰에서 가져오기
                    const selectedTokens = canvas.tokens?.controlled || [];
                    if (selectedTokens.length > 0) {
                        const token = selectedTokens[0];
                        const alwaysUseActor = this._getAlwaysUseActorSetting();
                        const preventOtherUserCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.PREVENT_OTHER_USER_CHARACTER);
                        
                        // preventOtherUserCharacter 체크를 가장 먼저 수행 (alwaysUseActor와 독립적으로)
                        if (preventOtherUserCharacter && token.actor && this._isActorAssignedToOtherUser(token.actor)) {
                            // 다른 사용자에게 할당된 액터이므로 해당 토큰/액터로 말하지 않음
                            // 할당된 캐릭터로 설정
                            if (game.user.character) {
                                const character = game.user.character instanceof Actor 
                                    ? game.user.character 
                                    : game.actors.get(game.user.character);
                                if (this._canSelectActor(character)) {
                                    speakerData = this._buildActorSpeakerData(character);
                                }
                            }
                        } else if (alwaysUseActor && token.actor) {
                            // 설정이 활성화되어 있으면 액터로 말하기 (token: null)
                            speakerData = this._buildTokenSpeakerData(token, { forceActor: true });
                        } else {
                            // 기본 동작: 토큰으로 말하기
                            speakerData = this._buildTokenSpeakerData(token);
                        }
                    } else {
                        // 토큰도 없으면 "항상 액터로 말하기" 또는 할당된 캐릭터 사용
                        const alwaysUseActor = this._getAlwaysUseActorSetting();
                        
                        if (alwaysUseActor && game.user.character) {
                            // "항상 액터로 말하기" 설정이 켜져 있고 할당된 캐릭터가 있으면 액터로 말하기
                            const character = game.user.character instanceof Actor 
                                ? game.user.character 
                                : game.actors.get(game.user.character);
                            if (this._canSelectActor(character)) {
                                speakerData = this._buildActorSpeakerData(character);
                            }
                        } else if (game.user.character) {
                            // 할당된 캐릭터 사용
                            const character = game.user.character instanceof Actor 
                                ? game.user.character 
                                : game.actors.get(game.user.character);
                            if (this._canSelectActor(character)) {
                                speakerData = this._buildActorSpeakerData(character);
                            }
                        }
                    }
                }
                
                if (speakerData) {
                    const portraitData = this._getMessageImageSync(speakerData, message.author?.id);
                    const actorId = speakerData.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId, senderAlias: speakerData.alias };
                    const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                    const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                    this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                }
                this._fromChatInput = false; // 플래그 초기화
                return;
            }
            
            // 나레이터 모드 체크 (최우선)
            if (this._narratorModeActive && game.user.isGM) {
                // 나레이터 모드면 이미 OOC로 설정되어 있어야 함
                const narratorSpeaker = this._buildOocSpeakerData(game.user);
                
                if (message.speaker?.actor || message.speaker?.token) {
                    this._queueCreatedMessageUpdate(message, { speaker: narratorSpeaker });
                    this._ensureMessageSenderAlias(message, game.user.name);
                }
                
                // 이미지 주소 계산 및 플래그에 저장
                const portraitData = this._getMessageImageSync(narratorSpeaker, message.author?.id);
                const actorId = narratorSpeaker.actor || null;
                const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                
                this._fromChatInput = false;
                return;
            }
            
            // "@"로 시작한 메시지 처리 (OOC 강제)
            const isAtOOC = message.flags?.['lichsoma-speaker-selector']?.isAtOOC;
            if (isAtOOC) {
                // OOC로 설정
                const oocSpeaker = this._buildOocSpeakerData(game.user);
                
                if (message.speaker?.actor || message.speaker?.token) {
                    this._queueCreatedMessageUpdate(message, { speaker: oocSpeaker });
                    this._ensureMessageSenderAlias(message, game.user.name);
                }
                
                // 이미지 주소 계산 및 플래그에 저장
                const portraitData = this._getMessageImageSync(oocSpeaker, message.author?.id);
                const actorId = oocSpeaker.actor || null;
                const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId, isAtOOC: true };
                const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                
                this._fromChatInput = false;
                return;
            }
            
            // OOC 또는 할당된 캐릭터 선택 확인 (2순위, 선택한 토큰보다 우선)
            if (this._selectedSpeaker === 'ooc') {
                // OOC 선택
                const oocSpeaker = this._buildOocSpeakerData(game.user);
                
                if (message.speaker?.actor || message.speaker?.token) {
                    this._queueCreatedMessageUpdate(message, { speaker: oocSpeaker });
                    this._ensureMessageSenderAlias(message, game.user.name);
                }
                
                // 이미지 주소 계산 및 플래그에 저장
                const portraitData = this._getMessageImageSync(oocSpeaker, message.author?.id);
                const actorId = oocSpeaker.actor || null;
                const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                
                this._fromChatInput = false;
                return;
            } else if (this._selectedSpeaker === 'character' && game.user.character) {
                // 할당된 캐릭터 선택
                const character = game.user.character instanceof Actor 
                    ? game.user.character 
                    : game.actors.get(game.user.character);
                
                if (this._canSelectActor(character)) {
                    // "항상 액터로 말하기" 설정 확인
                    const alwaysUseActor = this._getAlwaysUseActorSetting();
                    
                    // 할당된 캐릭터의 첫 번째 토큰 찾기 (현재 씬에 있으면)
                    const tokens = canvas.tokens?.placeables?.filter(t => t.actor?.id === character.id) || [];
                    const token = tokens.length > 0 ? tokens[0] : null;
                    
                    const expectedSpeaker = this._buildActorSpeakerData(character, { token, useToken: !alwaysUseActor });
                    
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(expectedSpeaker, message.author?.id);
                    const actorId = expectedSpeaker.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                    
                    // 스피커가 다르면 업데이트
                    if (!message.speaker || 
                        message.speaker.alias !== expectedSpeaker.alias ||
                        message.speaker.actor !== expectedSpeaker.actor) {
                        this._queueCreatedMessageUpdate(message, { speaker: expectedSpeaker });
                        this._ensureMessageSenderAlias(message, character.name);
                    }
                    
                    // 플래그에 이미지 주소 저장
                    const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                    const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                    this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                }
                this._fromChatInput = false;
                return;
            } else if (this._selectedSpeaker && this._selectedSpeaker.startsWith('actor:')) {
                // 등록된 액터 선택
                const actorId = this._selectedSpeaker.replace('actor:', '');
                const actor = game.actors.get(actorId);
                
                if (actor) {
                    if (!this._canSelectActor(actor)) {
                        this._syncSpeakerSelection('');
                        this._fromChatInput = false;
                        return;
                    }
                    
                    const expectedSpeaker = this._buildActorSpeakerData(actor);
                    
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(expectedSpeaker, message.author?.id);
                    const actorId = expectedSpeaker.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                    
                    // 스피커가 다르면 업데이트
                    if (!message.speaker || 
                        message.speaker.alias !== expectedSpeaker.alias ||
                        message.speaker.actor !== expectedSpeaker.actor) {
                        this._queueCreatedMessageUpdate(message, { speaker: expectedSpeaker });
                        this._ensureMessageSenderAlias(message, actor.name);
                    }
                    
                    // 플래그에 이미지 주소 저장
                    const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                    const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                    this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                }
                this._fromChatInput = false;
                return;
            }
            
            // 선택한 토큰 확인 (3순위)
            const selectedTokens = canvas.tokens?.controlled || [];
            const hasSelectedToken = selectedTokens.length > 0;
            
            // 선택한 토큰이 있는 경우에도 플래그에 이미지 주소 저장
            if (hasSelectedToken && message.speaker) {
                // "항상 액터로 말하기" 설정 확인
                const alwaysUseActor = this._getAlwaysUseActorSetting();
                const preventOtherUserCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.PREVENT_OTHER_USER_CHARACTER);
                
                // preventOtherUserCharacter 체크를 가장 먼저 수행 (alwaysUseActor와 독립적으로)
                // 선택한 토큰 확인
                const selectedToken = selectedTokens[0];
                if (preventOtherUserCharacter && selectedToken && selectedToken.actor && this._isActorAssignedToOtherUser(selectedToken.actor)) {
                    // 다른 사용자에게 할당된 액터이므로 해당 토큰/액터로 말하지 않음
                    // 할당된 캐릭터로 변경
                    if (game.user.character) {
                        const character = game.user.character instanceof Actor 
                            ? game.user.character 
                            : game.actors.get(game.user.character);
                        if (this._canSelectActor(character)) {
                            const expectedSpeaker = this._buildActorSpeakerData(character, { scene: message.speaker.scene || game.scenes.active?.id || null });
                            
                            // 스피커 업데이트
                            if (!message.speaker || 
                                message.speaker.alias !== expectedSpeaker.alias ||
                                message.speaker.actor !== expectedSpeaker.actor ||
                                message.speaker.token !== null) {
                                this._queueCreatedMessageUpdate(message, { speaker: expectedSpeaker });
                                this._ensureMessageSenderAlias(message, character.name);
                            }
                            
                            // 이미지 주소 계산 및 플래그에 저장
                            const portraitData = this._getMessageImageSync(expectedSpeaker, message.author?.id);
                            const actorId = expectedSpeaker.actor || null;
                            const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                            const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                            const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                            this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                            return; // preventOtherUserCharacter가 적용되면 여기서 종료
                        }
                    }
                }
                
                // preventOtherUserCharacter 체크를 통과한 경우에만 일반 로직 수행
                // 설정이 활성화되어 있고 토큰이 설정되어 있으면 액터로 변경
                if (alwaysUseActor && message.speaker.token) {
                    const token = canvas.tokens?.placeables?.find(t => t.id === message.speaker.token);
                    if (token && token.actor) {
                        const expectedSpeaker = this._buildTokenSpeakerData(token, { forceActor: true, scene: message.speaker.scene || game.scenes.active?.id || null });
                        
                        // 스피커 업데이트
                        if (message.speaker.alias !== expectedSpeaker.alias ||
                            message.speaker.actor !== expectedSpeaker.actor ||
                            message.speaker.token !== null) {
                            this._queueCreatedMessageUpdate(message, { speaker: expectedSpeaker });
                            this._ensureMessageSenderAlias(message, token.actor.name);
                        }
                        
                        // 이미지 주소 계산 및 플래그에 저장
                        const portraitData = this._getMessageImageSync(expectedSpeaker, message.author?.id);
                        const actorId = expectedSpeaker.actor || null;
                        const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                        const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                        const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                        this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                        return;
                    }
                }
                
                // 기본 동작: 플래그에 이미지 주소 저장
                const portraitData = this._getMessageImageSync(message.speaker, message.author?.id);
                const actorId = message.speaker?.actor || null;
                const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
            }
            
            // 선택한 토큰이 없을 때 "항상 할당된 캐릭터로 말하기" 적용 (4순위)
            if (!hasSelectedToken) {
                // "항상 할당된 캐릭터로 말하기" 설정 확인
                const alwaysUseCharacter = game.settings.get('lichsoma-speaker-selector', this.SETTINGS.ALWAYS_USE_CHARACTER);
                // "항상 액터로 말하기" 설정 확인
                const alwaysUseActor = this._getAlwaysUseActorSetting();
                
                if (alwaysUseCharacter && game.user.character) {
                    const character = game.user.character instanceof Actor 
                        ? game.user.character 
                        : game.actors.get(game.user.character);
                    
                    if (this._canSelectActor(character)) {
                        // 할당된 캐릭터의 첫 번째 토큰 찾기 (현재 씬에 있으면)
                        const tokens = canvas.tokens?.placeables?.filter(t => t.actor?.id === character.id) || [];
                        const token = tokens.length > 0 ? tokens[0] : null;
                        
                        // 메시지의 스피커가 올바르게 설정되었는지 확인
                        const expectedSpeaker = this._buildActorSpeakerData(character, { token, useToken: !alwaysUseActor });
                        
                        // 이미지 주소 계산 및 플래그에 저장
                        const portraitData = this._getMessageImageSync(expectedSpeaker, message.author?.id);
                        const actorId = expectedSpeaker.actor || null;
                        const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                        
                        // 스피커가 다르면 업데이트
                        if (!message.speaker || 
                            message.speaker.alias !== expectedSpeaker.alias ||
                            message.speaker.actor !== expectedSpeaker.actor) {
                            this._queueCreatedMessageUpdate(message, { speaker: expectedSpeaker });
                            this._ensureMessageSenderAlias(message, character.name);
                        }
                        
                        // 플래그에 이미지 주소 저장
                        const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                        const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                        this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                        this._fromChatInput = false;
                        return; // "항상 할당된 캐릭터로 말하기"가 적용되면 여기서 종료
                    }
                }
                
                // 설정이 모두 꺼져 있으면 OOC로 설정 (FoundryVTT 기본 동작 방지)
                // 플레이어가 토큰을 선택하지 않고 셀렉터로도 아무것도 선택하지 않았을 때 OOC로 말하기
                // "항상 액터로 말하기"는 토큰 선택 시에만 적용되므로 여기서는 체크하지 않음
                if (!alwaysUseCharacter) {
                    const oocSpeaker = this._buildOocSpeakerData(game.user);
                    
                    // 스피커가 다르면 업데이트
                    if (!message.speaker || 
                        message.speaker.alias !== oocSpeaker.alias ||
                        message.speaker.actor !== null ||
                        message.speaker.token !== null) {
                        this._queueCreatedMessageUpdate(message, { speaker: oocSpeaker });
                        this._ensureMessageSenderAlias(message, game.user.name);
                    }
                    
                    // 이미지 주소 계산 및 플래그에 저장
                    const portraitData = this._getMessageImageSync(oocSpeaker, message.author?.id);
                    const actorId = oocSpeaker.actor || null;
                    const extraFlags = { portraitSrc: portraitData.src, userId: message.author?.id, actorId };
                    const existingFlags = message.flags?.['lichsoma-speaker-selector'] || {};
                    const mergedFlags = foundry.utils.mergeObject(existingFlags, extraFlags, { inplace: false });
                    this._queueCreatedMessageUpdate(message, { flags: { 'lichsoma-speaker-selector': mergedFlags } });
                    this._fromChatInput = false;
                }
            }
            
            // 플래그 초기화
            this._fromChatInput = false;
        });
    }
    
    static _isNarratorShortcutAllowedTarget(...args) { return narratorController._isNarratorShortcutAllowedTarget(...args); }

    static _eventMatchesNarratorKeybinding(...args) { return narratorController._eventMatchesNarratorKeybinding(...args); }

    static _setupNarratorKeyboardShortcut(...args) { return narratorController._setupNarratorKeyboardShortcut(...args); }

    static _syncNarratorButtons(...args) { return narratorController._syncNarratorButtons(...args); }

    // 나레이터 모드 토글
    static _toggleNarratorMode(...args) { return narratorController._toggleNarratorMode(...args); }
    
    static _clearNarratorLineTransition(...args) { return narratorController._clearNarratorLineTransition(...args); }

    // 나레이터 라인 업데이트
    static _updateNarratorLine(...args) { return narratorController._updateNarratorLine(...args); }
    
    // 나레이터 라인 생성
    static _createNarratorLine(...args) { return narratorController._createNarratorLine(...args); }
    
    static _setupNarratorSynchronization(...args) { return narratorController._setupNarratorSynchronization(...args); }
    
    // 사용자에게 보이는 문자 단위로 문자열을 분리한다.

    // 나레이터 문자열을 최초 한 번만 일반 텍스트와 루비 구간으로 파싱한다.

    // 파싱된 세그먼트로 DOM과 글자별 갱신 계획을 한 번만 만든다.
    static _buildNarratorTypingPlan(...args) { return narratorController._buildNarratorTypingPlan(...args); }

    static _clearNarratorTypingTimers(...args) { return narratorController._clearNarratorTypingTimers(...args); }

    static _playNarratorTypingSoundThrottled(...args) { return narratorController._playNarratorTypingSoundThrottled(...args); }

    // 나레이터 타이핑 효과 시작
    static _startNarratorTyping(...args) { return narratorController._startNarratorTyping(...args); }

    // 나레이터 타이핑 효과 중지
    static _stopNarratorTyping(...args) { return narratorController._stopNarratorTyping(...args); }
    
    // 나레이터 폰트 적용
    static _applyNarratorFont(...args) { return speakerFonts._applyNarratorFont(...args); }

    // 나레이터 타이핑 사운드 재생
    static _playNarratorTypingSound(...args) { return narratorController._playNarratorTypingSound(...args); }
}

// State belongs to feature controllers; existing property names remain compatible.
const speakerFonts=createSpeakerFonts(SpeakerSelector);
const actorGridController=createActorGridController(SpeakerSelector);
const narratorController=createNarratorController(SpeakerSelector);
Object.defineProperties(SpeakerSelector,{
 _actorGridActors: {configurable:true,enumerable:true,get:()=>actorGridController.state.actors,set:value=>{actorGridController.state.actors=value;}},
 _actorGridWindow: {configurable:true,enumerable:true,get:()=>actorGridController.state.window,set:value=>{actorGridController.state.window=value;}},
 _actorGridApp: {configurable:true,enumerable:true,get:()=>actorGridController.state.app,set:value=>{actorGridController.state.app=value;}},
 _actorGridRows: {configurable:true,enumerable:true,get:()=>actorGridController.state.rows,set:value=>{actorGridController.state.rows=value;}},
 _actorGridCols: {configurable:true,enumerable:true,get:()=>actorGridController.state.columns,set:value=>{actorGridController.state.columns=value;}},
 _folderStates: {configurable:true,enumerable:true,get:()=>actorGridController.state.folderStates,set:value=>{actorGridController.state.folderStates=value;}},
 _tokenHUDHooksRegistered: {configurable:true,enumerable:true,get:()=>actorGridController.state.tokenHUDHooksRegistered,set:value=>{actorGridController.state.tokenHUDHooksRegistered=value;}},
 _actorDragPreview: {configurable:true,enumerable:true,get:()=>actorGridController.state.dragPreview,set:value=>{actorGridController.state.dragPreview=value;}},
 _narratorModeActive: {configurable:true,enumerable:true,get:()=>narratorController.state.modeActive,set:value=>{narratorController.state.modeActive=value;}},
 _narratorLineElement: {configurable:true,enumerable:true,get:()=>narratorController.state.lineElement,set:value=>{narratorController.state.lineElement=value;}},
 _narratorTextElement: {configurable:true,enumerable:true,get:()=>narratorController.state.textElement,set:value=>{narratorController.state.textElement=value;}},
 _narratorLineVisible: {configurable:true,enumerable:true,get:()=>narratorController.state.lineVisible,set:value=>{narratorController.state.lineVisible=value;}},
 _narratorTypingInterval: {configurable:true,enumerable:true,get:()=>narratorController.state.typingInterval,set:value=>{narratorController.state.typingInterval=value;}},
 _narratorTypingCompleteTimeout: {configurable:true,enumerable:true,get:()=>narratorController.state.typingCompleteTimeout,set:value=>{narratorController.state.typingCompleteTimeout=value;}},
 _narratorFadeTimeout: {configurable:true,enumerable:true,get:()=>narratorController.state.fadeTimeout,set:value=>{narratorController.state.fadeTimeout=value;}},
 _narratorLineRemovalTimeout: {configurable:true,enumerable:true,get:()=>narratorController.state.lineRemovalTimeout,set:value=>{narratorController.state.lineRemovalTimeout=value;}},
 _narratorLineEnterFrame: {configurable:true,enumerable:true,get:()=>narratorController.state.lineEnterFrame,set:value=>{narratorController.state.lineEnterFrame=value;}},
 _narratorLineEnterSecondFrame: {configurable:true,enumerable:true,get:()=>narratorController.state.lineEnterSecondFrame,set:value=>{narratorController.state.lineEnterSecondFrame=value;}},
 _lastNarratorSoundAt: {configurable:true,enumerable:true,get:()=>narratorController.state.lastNarratorSoundAt,set:value=>{narratorController.state.lastNarratorSoundAt=value;}},
 _narratorSynchronizationInitialized: {configurable:true,enumerable:true,get:()=>narratorController.state.synchronizationInitialized,set:value=>{narratorController.state.synchronizationInitialized=value;}},
 _narratorShortcutInitialized: {configurable:true,enumerable:true,get:()=>narratorController.state.shortcutInitialized,set:value=>{narratorController.state.shortcutInitialized=value;}},
 _narratorShortcutHandler: {configurable:true,enumerable:true,get:()=>narratorController.state.shortcutHandler,set:value=>{narratorController.state.shortcutHandler=value;}}
});

// 정적 변수 초기화
SpeakerSelector._isRenderingSelector = false;

// 채팅 입력 필드 플래그
SpeakerSelector._fromChatInput = false;
SpeakerSelector._chatInputPendingText = '';
SpeakerSelector._chatInputPendingUntil = 0;
SpeakerSelector._chatInputPendingUserId = null;
SpeakerSelector._chatInputGlobalListenersRegistered = false;

// 선택한 스피커 (ooc, 빈 문자열 등)
SpeakerSelector._selectedSpeaker = '';

// ===== Token HUD 스피커 토글 함수들 =====

SpeakerSelector._registerTokenHUDHooks = function(...args) { return actorGridController._registerTokenHUDHooks(...args); };

SpeakerSelector._resolveTokenFromHUD = function(...args) { return actorGridController._resolveTokenFromHUD(...args); };

SpeakerSelector._resolveWorldActorFromToken = function(...args) { return actorGridController._resolveWorldActorFromToken(...args); };

SpeakerSelector._getTokenHUDRootElement = function(...args) { return actorGridController._getTokenHUDRootElement(...args); };

SpeakerSelector._getTokenHUDLeftColumn = function(...args) { return actorGridController._getTokenHUDLeftColumn(...args); };

SpeakerSelector._isActorInSpeakerGrid = function(...args) { return actorGridController._isActorInSpeakerGrid(...args); };

SpeakerSelector._trimActorGridActors = function(...args) { return actorGridController._trimActorGridActors(...args); };

SpeakerSelector._updateTokenHUDSpeakerButtonState = function(...args) { return actorGridController._updateTokenHUDSpeakerButtonState(...args); };

SpeakerSelector._renderTokenHUDSpeakerButton = function(...args) { return actorGridController._renderTokenHUDSpeakerButton(...args); };

SpeakerSelector._toggleTokenHUDSpeakerRegistration = function(...args) { return actorGridController._toggleTokenHUDSpeakerRegistration(...args); };

// 모듈 초기화
Hooks.once('init', () => {
    SpeakerSelector.initialize();
});

Hooks.once('ready', async () => {
    
    // 스피커 셀렉터 초기 렌더링
    setTimeout(() => {
        SpeakerSelector._renderSpeakerSelector($(document));
    }, 500);
});

// ===== 액터 격자 다이얼로그 함수들 =====

SpeakerSelector._showActorGridDialog = function(...args) { return actorGridController._showActorGridDialog(...args); };

SpeakerSelector._closeActorGridWindow = function(...args) { return actorGridController._closeActorGridWindow(...args); };

SpeakerSelector._createActorGridContent = function(...args) { return actorGridController._createActorGridContent(...args); };

SpeakerSelector._createAvailableActorsContent = function(...args) { return actorGridController._createAvailableActorsContent(...args); };

/**
 * 메시지 센더 수정 — 스피커 설정과 동일한 필터·폴더·태그 검색으로 액터 목록 HTML 생성 (본문만)
 */
SpeakerSelector._createActorPickerListBodyHTML = function(...args) { return actorGridController._createActorPickerListBodyHTML(...args); };

SpeakerSelector._syncAvailableActorsInGridVisuals = function(...args) { return actorGridController._syncAvailableActorsInGridVisuals(...args); };

SpeakerSelector._setupActorGridSlotEvents = function(...args) { return actorGridController._setupActorGridSlotEvents(...args); };

SpeakerSelector._setupActorGridListPanelEvents = function(...args) { return actorGridController._setupActorGridListPanelEvents(...args); };

SpeakerSelector._setupActorGridEvents = function(...args) { return actorGridController._setupActorGridEvents(...args); };

SpeakerSelector._handleGridDrop = function(...args) { return actorGridController._handleGridDrop(...args); };

// Native drag snapshots include the hovered row and its transparency. Supply a
// compact, opaque card before fading the source instead of copying that row.
SpeakerSelector._setActorDragPreview = function(...args) { return actorGridController._setActorDragPreview(...args); };

SpeakerSelector._handleGridDragStart = function(...args) { return actorGridController._handleGridDragStart(...args); };

SpeakerSelector._handleGridDragEnd = function(...args) { return actorGridController._handleGridDragEnd(...args); };

SpeakerSelector._handleActorDragStart = function(...args) { return actorGridController._handleActorDragStart(...args); };

SpeakerSelector._handleGridSlotRightClick = function(...args) { return actorGridController._handleGridSlotRightClick(...args); };

SpeakerSelector._updateActorGridWindow = function(...args) { return actorGridController._updateActorGridWindow(...args); };

SpeakerSelector._handleFolderToggle = function(...args) { return actorGridController._handleFolderToggle(...args); };

SpeakerSelector._handleActorSearch = function(...args) { return actorGridController._handleActorSearch(...args); };

// 특정 액터의 드롭다운 옵션만 업데이트 (감정 이름 표시용)
SpeakerSelector._updateActorOptionInDropdown = function(...args) { return actorGridController._updateActorOptionInDropdown(...args); };

SpeakerSelector._updateSpeakerDropdown = function(...args) { return actorGridController._updateSpeakerDropdown(...args); };

SpeakerSelector._saveActorGridData = function(...args) { return actorGridController._saveActorGridData(...args); };

// 채팅 폰트 적용 함수
SpeakerSelector._applyChatFonts = function(...args) { return speakerFonts._applyChatFonts(...args); };

SpeakerSelector._loadActorGridData = function(...args) { return actorGridController._loadActorGridData(...args); };

