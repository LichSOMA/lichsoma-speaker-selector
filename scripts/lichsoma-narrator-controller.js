/** Owns narrator presentation state and cleanup; message creation stays in the host. */
import {getPublicNarratorText,isNarratorStateUpdate} from './lichsoma-narrator-policy.js';
import {LichsomaChatDom} from './lichsoma-chat-dom.js';
export function createNarratorController(host) {
  const state = {
    modeActive: false,
    lineElement: null,
    textElement: null,
    lineVisible: false,
    typingInterval: null,
    typingCompleteTimeout: null,
    fadeTimeout: null,
    lineRemovalTimeout: null,
    lineEnterFrame: null,
    lineEnterSecondFrame: null,
    lastNarratorSoundAt: 0,
    synchronizationInitialized: false,
    shortcutInitialized: false,
    shortcutHandler: null,
  };
  const controller = {
    state,
    _isNarratorShortcutAllowedTarget(target) {
        if (!(target instanceof Element)) return true;

        const editable = target.closest([
            'input',
            'textarea',
            'select',
            '[contenteditable="true"]',
            '[contenteditable=""]',
            'prose-mirror',
            '.cm-editor',
            '.CodeMirror'
        ].join(','));

        if (!editable) return true;

        // 일반 설정 창, 검색창, CodeMirror 등에서는 나레이터 단축키 입력을 가로채지 않는다.
        // 다만 실제 Foundry 채팅 입력창에서는 단축키를 사용할 수 있게 허용한다.
        const chatForm = target.closest('form.chat-form, .chat-form');
        if (!chatForm) return false;

        const chatInput = LichsomaChatDom.getChatInput(chatForm);
        if (!chatInput) return false;

        const proseMirrorRoot = LichsomaChatDom.getProseMirrorRoot(chatInput);
        return target === chatInput
            || chatInput.contains(target)
            || target === proseMirrorRoot
            || proseMirrorRoot?.contains(target) === true;
    },
    _eventMatchesNarratorKeybinding(event) {
        const bindings = game.keybindings.get('lichsoma-speaker-selector', 'toggleNarratorMode') || [];
        if (!bindings.length) return false;

        const pressedModifiers = new Set();
        if (event.shiftKey) pressedModifiers.add('SHIFT');
        if (event.altKey) pressedModifiers.add('ALT');
        if (event.ctrlKey || event.metaKey) pressedModifiers.add('CONTROL');

        return bindings.some(binding => {
            if (!binding?.key || binding.key !== event.code) return false;
            const requiredModifiers = new Set(
                (binding.modifiers || []).map(modifier => String(modifier).toUpperCase())
            );
            if (requiredModifiers.size !== pressedModifiers.size) return false;
            for (const modifier of requiredModifiers) {
                if (!pressedModifiers.has(modifier)) return false;
            }
            return true;
        });
    },
    _setupNarratorKeyboardShortcut() {
        if (state.shortcutInitialized) return;
        state.shortcutInitialized = true;

        state.shortcutHandler = event => {
            if (!game.user?.isGM) return;
            if (event.defaultPrevented || event.repeat || event.isComposing) return;

            // Foundry의 Keybindings는 일반 화면 입력을 담당한다. 포커스된 편집 요소에서는
            // 기존 UX를 보존하되, 실제 채팅 입력창에 한해서 현재 Configure Controls 바인딩을 사용한다.
            const target = event.target;
            if (!(target instanceof Element)) return;
            const editable = target.closest([
                'input',
                'textarea',
                'select',
                '[contenteditable="true"]',
                '[contenteditable=""]',
                'prose-mirror',
                '.cm-editor',
                '.CodeMirror'
            ].join(','));
            if (!editable) return;
            if (!controller._isNarratorShortcutAllowedTarget(target)) return;
            if (!controller._eventMatchesNarratorKeybinding(event)) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            void controller._toggleNarratorMode();
        };

        // 채팅 ProseMirror가 입력을 처리하기 전에, 현재 사용자 Keybinding과 일치하는 경우만 가로챈다.
        document.addEventListener('keydown', state.shortcutHandler, true);
    },
    _syncNarratorButtons() {
        const pressed = state.modeActive ? 'true' : 'false';
        document.querySelectorAll('.lichsoma-speaker-selector .narrator-btn').forEach(button => {
            button.setAttribute('aria-pressed', pressed);
        });
    },
    async _toggleNarratorMode() {
        if (!game.user.isGM) return;
        state.modeActive = !state.modeActive;
        
        // 메인 채팅과 팝아웃에 존재하는 모든 나레이터 버튼 상태 업데이트
        controller._syncNarratorButtons();
        
        // 유저 플래그에 상태 저장 (새로고침 시 복원용)
        try {
            await game.user.setFlag('lichsoma-speaker-selector', 'narratorModeActive', state.modeActive);
        } catch (e) {
        }
        
        // 로컬에서 나레이터 라인 표시/숨김
        controller._updateNarratorLine(state.modeActive);
        
    },
    _clearNarratorLineTransition() {
        if (state.lineRemovalTimeout) {
            clearTimeout(state.lineRemovalTimeout);
            state.lineRemovalTimeout = null;
        }
        if (state.lineEnterFrame) {
            cancelAnimationFrame(state.lineEnterFrame);
            state.lineEnterFrame = null;
        }
        if (state.lineEnterSecondFrame) {
            cancelAnimationFrame(state.lineEnterSecondFrame);
            state.lineEnterSecondFrame = null;
        }
    },
    _updateNarratorLine(active, text = '') {
        state.lineVisible = active === true;

        if (active) {
            // 진행 중인 제거 예약을 취소해 빠르게 다시 켜도 새 라인이 사라지지 않게 한다.
            controller._clearNarratorLineTransition();

            // 나레이터 라인이 없으면 초기 opacity 0 상태로 생성하고 다음 프레임부터 페이드인한다.
            if (!state.lineElement) {
                controller._createNarratorLine();
            } else {
                state.lineElement.style.opacity = '1';
            }

            // 텍스트 업데이트
            if (state.textElement) {
                state.textElement.textContent = text;
            }
        } else {
            // 나레이터 라인이 사라질 때 진행 중인 타이핑과 지연 작업도 함께 정리한다.
            controller._clearNarratorTypingTimers();
            controller._clearNarratorLineTransition();

            // 나레이터 라인 페이드아웃 후 제거
            const line = state.lineElement;
            if (line) {
                line.style.opacity = '0';
                state.lineRemovalTimeout = setTimeout(() => {
                    state.lineRemovalTimeout = null;
                    if (state.lineVisible || state.lineElement !== line) return;

                    line.remove();
                    state.lineElement = null;
                    state.textElement = null;
                }, 500);
            }
        }
    },
    _createNarratorLine() {
        controller._clearNarratorLineTransition();

        // 기존 요소 제거
        if (state.lineElement) {
            state.lineElement.remove();
        }
        
        // 나레이터 라인 컨테이너 생성
        state.lineElement = document.createElement('div');
        state.lineElement.className = 'lichsoma-narrator-line';
        state.lineElement.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 80%;
            max-width: 80%;
            height: 50px;
            pointer-events: none;
            z-index: 10000;
            display: flex;
            align-items: center;
            justify-content: center;
            opacity: 0;
            transition: opacity 0.5s ease-in-out;
        `;
        
        // 배경 바 (좌우로 투명해지는 그라데이션)
        const bgBar = document.createElement('div');
        bgBar.style.cssText = `
            position: absolute;
            width: 100%;
            height: 100%;
            background: linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.7) 20%, rgba(0, 0, 0, 0.7) 80%, transparent 100%);
            border-radius: 20px;
        `;
        
        // 텍스트 요소
        state.textElement = document.createElement('div');
        state.textElement.className = 'lichsoma-narrator-text';
        state.textElement.style.cssText = `
            position: relative;
            color: white;
            text-align: center;
            padding: 0 20px;
            text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.8);
            white-space: nowrap;
            overflow: hidden;
            max-width: 100%;
            opacity: 1;
            transition: opacity 0.5s ease-in-out;
        `;
        state.textElement.textContent = '';
        
        // 폰트 설정 적용
        host._applyNarratorFont();
        
        state.lineElement.appendChild(bgBar);
        state.lineElement.appendChild(state.textElement);
        document.body.appendChild(state.lineElement);
        
        // 첫 화면에는 opacity 0 상태가 실제로 그려지도록 두 프레임을 분리한 뒤 페이드인한다.
        // 단순 setTimeout은 첫 페인트 이전에 opacity 1이 적용되어 transition이 생략될 수 있다.
        const line = state.lineElement;
        line.getBoundingClientRect();
        state.lineEnterFrame = requestAnimationFrame(() => {
            state.lineEnterFrame = null;
            state.lineEnterSecondFrame = requestAnimationFrame(() => {
                state.lineEnterSecondFrame = null;
                if (state.lineVisible && state.lineElement === line) {
                    line.style.opacity = '1';
                }
            });
        });
        
    },
    _setupNarratorSynchronization() {
        if (state.synchronizationInitialized) return;
        state.synchronizationInitialized = true;

        Hooks.on('updateUser', (user, changes, options, userId) => {
            if (!isNarratorStateUpdate(user, changes, userId, game.users)) return;
            const active = game.users.some(u => u.isGM && u.active
                && u.getFlag('lichsoma-speaker-selector', 'narratorModeActive') === true);
            controller._updateNarratorLine(active);
        });

        Hooks.on('createChatMessage', (message, options, userId) => {
            const text = getPublicNarratorText(message, userId, game.users);
            if (text === null) return;
            const wrapper = document.createElement('div');
            wrapper.innerHTML = text;
            const plainText = (wrapper.textContent || '').trim().slice(0, 20000);
            if (plainText) controller._startNarratorTyping(plainText);
        });
    },
    _splitNarratorGraphemes(value) {
        const text = String(value ?? '');
        if (!text) return [];

        try {
            if (typeof Intl?.Segmenter === 'function') {
                const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
                return Array.from(segmenter.segment(text), (entry) => entry.segment);
            }
        } catch (_) {
            // Intl.Segmenter를 사용할 수 없는 환경에서는 코드 포인트 단위로 폴백한다.
        }

        return Array.from(text);
    },
    _parseNarratorTypingSegments(text) {
        const source = String(text ?? '');
        const segments = [];
        const rubyPattern = /\[\[([^|\]]+?)\|([^\]]+?)\]\]/g;
        let cursor = 0;
        let match;

        const pushPlain = (value) => {
            if (!value) return;
            const graphemes = controller._splitNarratorGraphemes(value);
            if (graphemes.length) segments.push({ type: 'text', graphemes });
        };

        while ((match = rubyPattern.exec(source)) !== null) {
            pushPlain(source.slice(cursor, match.index));

            const base = controller._splitNarratorGraphemes(match[1]);
            const reading = controller._splitNarratorGraphemes(match[2]);
            if (base.length) {
                segments.push({ type: 'ruby', base, reading });
            } else {
                pushPlain(match[0]);
            }

            cursor = match.index + match[0].length;
        }

        pushPlain(source.slice(cursor));
        return segments;
    },
    _buildNarratorTypingPlan(text) {
        const fragment = document.createDocumentFragment();
        const steps = [];
        const segments = controller._parseNarratorTypingSegments(text);

        for (const segment of segments) {
            if (segment.type === 'text') {
                const node = document.createTextNode('');
                fragment.appendChild(node);

                for (const grapheme of segment.graphemes) {
                    steps.push({ type: 'text', node, grapheme });
                }
                continue;
            }

            const ruby = document.createElement('ruby');
            ruby.classList.add('lichsoma-ruby', 'lichsoma-narrator-ruby-progress');

            const rb = document.createElement('rb');
            rb.textContent = '';

            const rt = document.createElement('rt');
            rt.setAttribute('aria-label', segment.reading.join(''));

            // 완성된 루비 전체 폭을 처음부터 확보하되, 실제 문자는 한 덩어리로 점진 노출한다.
            const readingShell = document.createElement('span');
            readingShell.className = 'lichsoma-narrator-ruby-reading-shell';
            readingShell.setAttribute('aria-hidden', 'true');

            const readingGhost = document.createElement('span');
            readingGhost.className = 'lichsoma-narrator-ruby-reading-ghost';
            readingGhost.textContent = segment.reading.join('');

            const readingVisible = document.createElement('span');
            readingVisible.className = 'lichsoma-narrator-ruby-reading-visible';
            readingVisible.textContent = '';

            readingShell.append(readingGhost, readingVisible);
            rt.appendChild(readingShell);
            ruby.append(rb, rt);
            fragment.appendChild(ruby);

            const baseLength = segment.base.length;
            const readingLength = segment.reading.length;
            for (let index = 0; index < baseLength; index += 1) {
                const baseVisible = index + 1;
                const readingVisibleCount = readingLength > 0
                    ? Math.max(1, Math.min(readingLength, Math.round((baseVisible * readingLength) / baseLength)))
                    : 0;

                steps.push({
                    type: 'ruby',
                    rb,
                    readingVisible,
                    baseText: segment.base.slice(0, baseVisible).join(''),
                    readingText: segment.reading.slice(0, readingVisibleCount).join(''),
                    grapheme: segment.base[index]
                });
            }
        }

        return { fragment, steps };
    },
    _clearNarratorTypingTimers() {
        if (state.typingInterval) {
            clearInterval(state.typingInterval);
            state.typingInterval = null;
        }
        if (state.typingCompleteTimeout) {
            clearTimeout(state.typingCompleteTimeout);
            state.typingCompleteTimeout = null;
        }
        if (state.fadeTimeout) {
            clearTimeout(state.fadeTimeout);
            state.fadeTimeout = null;
        }
    },
    _playNarratorTypingSoundThrottled(grapheme) {
        if (!grapheme || !String(grapheme).trim()) return;

        const now = globalThis.performance?.now?.() ?? Date.now();
        const minimumInterval = 55;
        if ((now - (state.lastNarratorSoundAt || 0)) < minimumInterval) return;

        state.lastNarratorSoundAt = now;
        controller._playNarratorTypingSound();
    },
    _startNarratorTyping(text) {
        controller._clearNarratorTypingTimers();
        state.lastNarratorSoundAt = 0;

        if (!state.lineElement) {
            controller._createNarratorLine();
        }
        if (!state.textElement) return;

        const { fragment, steps } = controller._buildNarratorTypingPlan(text);
        const typingSpeed = Math.max(
            1,
            Number(game.settings.get('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_TYPING_SPEED)) || 100
        );
        const duration = 3;

        state.textElement.replaceChildren(fragment);
        state.textElement.style.opacity = '1';

        if (!steps.length) {
            state.typingCompleteTimeout = setTimeout(() => controller._stopNarratorTyping(), duration * 1000);
            return;
        }

        let currentIndex = 0;
        const advance = () => {
            const step = steps[currentIndex];
            if (!step) return;

            if (step.type === 'text') {
                step.node.appendData(step.grapheme);
            } else {
                step.rb.textContent = step.baseText;
                step.readingVisible.textContent = step.readingText;
            }

            controller._playNarratorTypingSoundThrottled(step.grapheme);
            currentIndex += 1;

            if (currentIndex >= steps.length) {
                clearInterval(state.typingInterval);
                state.typingInterval = null;
                state.typingCompleteTimeout = setTimeout(() => {
                    state.typingCompleteTimeout = null;
                    controller._stopNarratorTyping();
                }, duration * 1000);
            }
        };

        state.typingInterval = setInterval(advance, typingSpeed);
        advance();
    },
    _stopNarratorTyping() {
        controller._clearNarratorTypingTimers();

        if (state.textElement) {
            state.textElement.style.opacity = '0';
            state.fadeTimeout = setTimeout(() => {
                state.fadeTimeout = null;
                if (state.textElement) {
                    state.textElement.replaceChildren();
                    state.textElement.style.opacity = '1';
                }
            }, 500);
        }
    },
    _playNarratorTypingSound() {
        try {
            const soundPath = game.settings.get('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_TYPING_SOUND);
            
            // 사운드 경로가 설정되어 있으면 재생
            if (soundPath && soundPath.trim() !== '') {
                if (foundry && foundry.audio && foundry.audio.AudioHelper) {
                    foundry.audio.AudioHelper.play({
                        src: soundPath,
                        volume: 0.5,
                        loop: false,
                        autoplay: true
                    }, false); // 각 클라이언트가 동일한 타이핑 진행에 맞춰 로컬에서 재생
                }
            }
        } catch (e) {
            // 사운드 재생 실패 시 무시
            console.warn('나레이터 타이핑 사운드 재생 실패:', e);
        }
    }
  };
  return controller;
}
