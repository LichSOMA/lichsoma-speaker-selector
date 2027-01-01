/**
 * LichSOMA Chat Reviser
 * 채팅 메시지 수정 기능
 */

import { LichsomaChatDom } from './lichsoma-chat-dom.js';
import { registerChatRenderProcessor } from './lichsoma-chat-render-pipeline.js';

export class ChatReviser {
    static _session = null;
    static _editingMessageId = null;
    static _overlayElement = null;
    static _overlayInputElement = null;
    static _overlayTargetElement = null;
    static _positionObserver = null;
    static _resizeObserver = null;
    static _resizeHandler = null;
    static _lastEditClick = null;
    static EDIT_DOUBLE_CLICK_WINDOW_MS = 300;

    static initialize() {
        // 더블클릭으로 수정 모드 시작
        this._setupDoubleClickHandler();

        // 메시지 렌더링 시 편집 상태 하이라이트 적용
        this._setupRenderHook();
    }

    static _getMessageElement(element) {
        return LichsomaChatDom.getChatMessageElement(element);
    }

    static _findMessageElementById(messageId) {
        return LichsomaChatDom.findRenderedMessageById(messageId);
    }

    static _getChatInput() {
        return LichsomaChatDom.getChatInput();
    }

    static _getOverlayTarget(chatInput) {
        return LichsomaChatDom.getChatEditorContainer(chatInput)
            ?? chatInput?.querySelector?.('.editor-container')
            ?? chatInput;
    }

    static _getChatFormForElement(element) {
        const el = LichsomaChatDom.asElement(element);
        return el?.closest?.('.chat-form')
            ?? LichsomaChatDom.getChatForm()
            ?? null;
    }

    // 메시지 렌더링 훅 설정
    static _setupRenderHook() {
        registerChatRenderProcessor('editing-state', 300, (message, html, data) => {
            try {
                const li = this._getMessageElement(html);
                if (!li) return;

                // 편집 상태 플래그 확인
                const editingBy = message.flags?.['lichsoma-speaker-selector']?.editingBy;
                if (editingBy) {
                    li.classList.add('lichsoma-editing-message');
                } else {
                    li.classList.remove('lichsoma-editing-message');
                }
            } catch (e) {
                // 오류 발생 시 무시
            }
        }, { runInExport: false });
    }

    // 클릭 대상이 메시지 편집보다 자체 상호작용을 우선해야 하는 영역인지 확인
    static _isInteractiveEditTarget(target, messageContent) {
        if (!(target instanceof Element) || !messageContent?.contains?.(target)) return false;

        return !!target.closest([
            'a',
            'button',
            'input',
            'select',
            'textarea',
            'label',
            'summary',
            'details',
            '[contenteditable="true"]',
            '[data-action]',
            '[role="button"]',
            '.collapsible',
            '.rollable'
        ].join(','));
    }

    // 더블클릭 이벤트 핸들러 설정
    static _setupDoubleClickHandler() {
        // OS/브라우저의 dblclick 간격 대신 짧은 모듈 전용 간격을 사용한다.
        // 또한 펼치기/접기, 버튼, 링크 등 자체 상호작용 영역은 편집 트리거에서 제외한다.
        $(document)
            .off('.lichsoma-chat-reviser', '.chat-message .message-content')
            .on('click.lichsoma-chat-reviser', '.chat-message .message-content', (ev) => {
                try {
                    const messageContent = ev.currentTarget;
                    const clickTarget = ev.target instanceof Element ? ev.target : messageContent;

                    if (this._isInteractiveEditTarget(clickTarget, messageContent)) {
                        this._lastEditClick = null;
                        return;
                    }

                    const li = this._getMessageElement(messageContent);
                    if (!li) return;

                    // overflow 내부의 메시지는 제외
                    if (li.closest('.overflow')) {
                        this._lastEditClick = null;
                        return;
                    }

                    // 일반 채팅 로그 내부의 메시지만 처리
                    if (!LichsomaChatDom.isInMainChatLog(li)) {
                        this._lastEditClick = null;
                        return;
                    }

                    const messageId = LichsomaChatDom.getMessageId(li);
                    if (!messageId) return;

                    const now = globalThis.performance?.now?.() ?? Date.now();
                    const previous = this._lastEditClick;
                    const isEditDoubleClick = !!previous
                        && previous.messageId === messageId
                        && previous.target === clickTarget
                        && (now - previous.time) <= this.EDIT_DOUBLE_CLICK_WINDOW_MS;

                    this._lastEditClick = isEditDoubleClick
                        ? null
                        : { messageId, target: clickTarget, time: now };

                    if (!isEditDoubleClick) return;

                    const message = game.messages.get(messageId);
                    if (!message) return;

                    // 권한 체크: 소유자 또는 GM만 수정 가능
                    const canEdit = game.user.isGM || (message.author?.id === game.user.id);
                    if (!canEdit) {
                        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.ChatReviser.Notifications.EditOwnOnly'));
                        return;
                    }

                    // 수정 모드 시작
                    this._startEditingMode(message);
                } catch (e) {
                    // 오류 발생 시 무시
                }
            });
    }

    // 수정 모드 시작
    static _startEditingMode(message) {
        // 이미 편집 중이면 종료
        if (this._editingMessageId) {
            this._stopEditingMode({ focusChatInput: false });
        }

        this._session = { saving: false };
        this._editingMessageId = message.id;

        // 편집 대상 메시지에 하이라이트 클래스 추가
        try {
            const li = this._findMessageElementById(message.id);
            if (li) {
                li.classList.add('lichsoma-editing-message');
            }
            // 모든 클라이언트에 편집 상태 전달
            message.setFlag('lichsoma-speaker-selector', 'editingBy', game.user.id).catch(() => {});
        } catch (e) {
            // 오류 발생 시 무시
        }

        // chat-input 요소 찾기
        const chatInput = this._getChatInput();
        if (!chatInput) {
            // chat-input이 아직 없으면 잠시 후 재시도
            const pending = this._session;
            setTimeout(() => {
                if (pending === this._session) {
                    this._startEditingMode(message);
                }
            }, 100);
            return;
        }

        // 오버레이 생성 및 위치 설정
        this._createOverlay(chatInput, message);
    }

    // 오버레이 생성
    static _createOverlay(chatInput, message) {
        // 기존 오버레이 제거
        this._removeOverlay();

        // 오버레이 요소 생성
        const overlay = document.createElement('div');
        overlay.className = 'lichsoma-chat-reviser-overlay';

        // Foundry v14 채팅 입력은 ProseMirror로 구성되며 menu-container + editor-container를 포함함.
        // 오버레이는 편집 영역(editor-container)만 덮어야 하므로 타깃을 분리한다.
        const overlayTarget = this._getOverlayTarget(chatInput);
        // Keep the original input surface; hide only its draft while editing.
        this._overlayInputElement = chatInput;
        chatInput.classList.add('lichsoma-chat-input-editing');
        overlayTarget.classList.add('lichsoma-chat-reviser-source');

        // 편집 가능한 contenteditable div 생성
        const contentEditable = document.createElement('div');
        contentEditable.className = 'lichsoma-chat-reviser-content';
        contentEditable.contentEditable = true;

        // HTML 내용을 그대로 설정
        contentEditable.innerHTML = message.content || '';

        // Enter 키 이벤트 처리 (Enter: 저장, Shift+Enter: 줄바꿈)
        let composing = false;
        contentEditable.addEventListener('compositionstart', () => { composing = true; });
        contentEditable.addEventListener('compositionend', () => { composing = false; });
        contentEditable.addEventListener('keydown', (ev) => {
            if (composing || ev.isComposing || ev.keyCode === 229) {
                ev.stopPropagation();
                return;
            }
            if (ev.key === 'Enter' && !ev.shiftKey) {
                ev.preventDefault();
                ev.stopPropagation();
                this._saveMessage(message, contentEditable.innerHTML);
            }
        });

        overlay.appendChild(contentEditable);

        // chat-input의 부모 form에 추가 (같은 위치에 배치하기 위해)
        const chatForm = this._getChatFormForElement(chatInput);
        if (chatForm) {
            chatForm.appendChild(overlay);
        } else if (chatInput.parentElement) {
            chatInput.parentElement.appendChild(overlay);
        } else {
            document.body.appendChild(overlay);
        }

        this._overlayElement = overlay;
        this._overlayTargetElement = overlayTarget;

        // 위치 및 크기 설정
        this._updateOverlayPosition(overlayTarget);

        // 위치 변경 감지 (ResizeObserver + MutationObserver)
        this._setupPositionObservers(overlayTarget);

        // 포커스 설정
        setTimeout(() => {
            if (this._overlayElement !== overlay) return;
            contentEditable.focus();

            // 커서를 끝으로 이동
            const range = document.createRange();
            const selection = window.getSelection();
            range.selectNodeContents(contentEditable);
            range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
        }, 10);
    }

    // 오버레이 위치 및 크기 업데이트
    static _updateOverlayPosition(targetElement) {
        if (!this._overlayElement || !targetElement) return;

        const rect = targetElement.getBoundingClientRect();
        const chatForm = this._getChatFormForElement(targetElement);
        const formRect = chatForm?.getBoundingClientRect?.();

        if (formRect) {
            // chat-form 기준 상대 위치 계산
            const relativeTop = rect.top - formRect.top;
            const relativeLeft = rect.left - formRect.left;

            this._overlayElement.style.position = 'absolute';
            this._overlayElement.style.top = `${relativeTop}px`;
            this._overlayElement.style.left = `${relativeLeft}px`;
            this._overlayElement.style.width = `${rect.width}px`;
            this._overlayElement.style.height = `${rect.height}px`;
        } else {
            // 절대 위치 사용 (fallback)
            this._overlayElement.style.position = 'fixed';
            this._overlayElement.style.top = `${rect.top}px`;
            this._overlayElement.style.left = `${rect.left}px`;
            this._overlayElement.style.width = `${rect.width}px`;
            this._overlayElement.style.height = `${rect.height}px`;
        }
    }

    // 위치 변경 감지 설정
    static _setupPositionObservers(targetElement) {
        // 기존 observer 정리
        this._cleanupObservers();

        if (!targetElement) return;

        // ResizeObserver: 타깃(editor-container) 크기 변경 감지
        this._resizeObserver = new ResizeObserver(() => {
            if (this._overlayElement && targetElement) {
                this._updateOverlayPosition(targetElement);
            }
        });
        this._resizeObserver.observe(targetElement);

        // MutationObserver: chat-form 구조 변경 감지
        const chatForm = this._getChatFormForElement(targetElement);
        if (chatForm) {
            this._positionObserver = new MutationObserver(() => {
                if (this._overlayElement && targetElement) {
                    this._updateOverlayPosition(targetElement);
                }
            });
            this._positionObserver.observe(chatForm, {
                childList: true,
                attributes: true,
                attributeFilter: ['style', 'class']
            });
        }

        // window resize 이벤트
        const handleResize = () => {
            if (this._overlayElement && targetElement) {
                this._updateOverlayPosition(targetElement);
            }
        };
        window.addEventListener('resize', handleResize);

        // 정리 함수에 저장 (나중에 제거하기 위해)
        this._resizeHandler = handleResize;
    }

    // Observer 정리
    static _cleanupObservers() {
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
        if (this._positionObserver) {
            this._positionObserver.disconnect();
            this._positionObserver = null;
        }
        if (this._resizeHandler) {
            window.removeEventListener('resize', this._resizeHandler);
            this._resizeHandler = null;
        }
    }

    // 오버레이 제거
    static _removeOverlay() {
        this._overlayTargetElement?.classList.remove('lichsoma-chat-reviser-source');
        this._overlayInputElement?.classList.remove('lichsoma-chat-input-editing');
        this._overlayInputElement = null;
        if (this._overlayElement) {
            this._overlayElement.remove();
            this._overlayElement = null;
        }
        this._overlayTargetElement = null;
        this._cleanupObservers();
    }

    // 수정 완료/취소 후 기본 채팅 입력창으로 포커스 복귀
    static _focusChatInput() {
        requestAnimationFrame(() => {
            if (this._session) return;
            const chatInput = this._getChatInput();
            if (!chatInput) return;

            const proseMirrorRoot = LichsomaChatDom.getProseMirrorRoot(chatInput);
            const nativeInput = chatInput.matches?.('textarea, input, [contenteditable="true"]')
                ? chatInput
                : chatInput.querySelector?.('textarea, input, [contenteditable="true"]');
            const focusTarget = proseMirrorRoot ?? nativeInput ?? chatInput;

            try {
                focusTarget.focus({ preventScroll: true });
            } catch (e) {
                focusTarget.focus?.();
            }
        });
    }

    // 메시지 저장
    static async _saveMessage(message, newContent) {
        if (!message || !this._editingMessageId || message.id !== this._editingMessageId) {
            return;
        }

        const session = this._session;
        if (!session || session.saving) return;
        session.saving = true;
        try {
            const result = await message.update({ content: newContent });
            if (!result) throw new Error('Edit cancelled');
            if (session !== this._session) return;
            const editor = this._overlayElement?.querySelector('.lichsoma-chat-reviser-content');
            if (!editor || editor.innerHTML === newContent) this._stopEditingMode();
            ui.notifications.info(game.i18n.localize('SPEAKERSELECTOR.ChatReviser.Notifications.Success'));
        } catch (e) {
            ui.notifications.error(game.i18n.localize('SPEAKERSELECTOR.ChatReviser.Notifications.Error'));
        } finally {
            session.saving = false;
        }
    }

    // 수정 모드 종료
    static _stopEditingMode({ focusChatInput = true } = {}) {
        this._session = null;
        // 편집 하이라이트 제거
        try {
            if (this._editingMessageId) {
                const li = this._findMessageElementById(this._editingMessageId);
                if (li) {
                    li.classList.remove('lichsoma-editing-message');
                }

                const msg = game.messages.get(this._editingMessageId);
                if (msg) {
                    msg.unsetFlag('lichsoma-speaker-selector', 'editingBy').catch(() => {});
                }
            }
        } catch (e) {
            // 오류 발생 시 무시
        }

        this._editingMessageId = null;
        this._removeOverlay();

        if (focusChatInput) {
            this._focusChatInput();
        }
    }

    // ESC 키로 수정 취소
    static _setupEscapeHandler() {
        $(document).on('keydown.lichsoma-chat-reviser-escape', (ev) => {
            if (!ev.originalEvent?.isComposing && ev.key === 'Escape' && this._editingMessageId) {
                ev.stopPropagation();
                this._stopEditingMode();
            }
        });
    }
}

// 모듈 초기화
Hooks.once('ready', () => {
    ChatReviser.initialize();
    ChatReviser._setupEscapeHandler();
});
