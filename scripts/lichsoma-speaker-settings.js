/** Persisted keys/scopes stay stable; callers supply the existing speaker host. */
import {createCssSettingEditorClass} from './lichsoma-css-setting-editor.js';
import {registerChatThemeSetting} from './lichsoma-chat-theme.js';
import {activeSystemSuppressesGenericPortraitSetting} from './lichsoma-system-loader.js';
import {ChatSystemBridge} from './lichsoma-chat-system-registry.js';
import {ChatRenderLimiter} from './lichsoma-chat-render-limiter.js';
export const SPEAKER_SETTINGS = {
        SHOW_PORTRAIT: 'showPortrait',
        PORTRAIT_SIZE: 'portraitSize',
        ALWAYS_USE_CHARACTER: 'alwaysUseCharacter',
        ALWAYS_USE_ACTOR: 'alwaysUseActor',
        PREVENT_OTHER_USER_CHARACTER: 'preventOtherUserCharacter',
        APPLY_USER_COLOR: 'applyUserColor',
        ENABLE_CHAT_MERGE: 'enableChatMerge',
        CHAT_RENDER_LIMIT: 'chatRenderLimit',
        ACTOR_GRID_ACTORS: 'actorGridActors',
        CHAT_HEADER_WEBFONT_CSS: 'chatHeaderWebfontCSS',
        CHAT_HEADER_FONT_SIZE: 'chatHeaderFontSize',
        CHAT_MESSAGE_WEBFONT_CSS: 'chatMessageWebfontCSS',
        CHAT_DICE_WEBFONT_CSS: 'chatDiceWebfontCSS',
        CHAT_MESSAGE_FONT_SIZE: 'chatMessageFontSize',
        NARRATOR_WEBFONT_CSS: 'narratorWebfontCSS',
        NARRATOR_FONT_SIZE: 'narratorFontSize',
        NARRATOR_TYPING_SOUND: 'narratorTypingSound',
        NARRATOR_TYPING_SPEED: 'narratorTypingSpeed',
        NARRATOR_CHAT_CARD: 'narratorChatCard',
        CHAT_LOG_EXPORT_BASE_PATH: 'chatLogExportBasePath',
        CHAT_LOG_EXPORT_USE_BASE64: 'chatLogExportUseBase64',
        CHAT_LOG_EXPORT_CUSTOM_CSS: 'chatLogExportCustomCSS',
        CHAT_LOG_EXPORT_SHOW_DICE_TOOLTIP: 'chatLogExportShowDiceTooltip',
        CHAT_LOG_EXPORT_HIDE_TIMESTAMPS: 'chatLogExportHideTimestamps',
        CHAT_LOG_EXPORT_HIDE_CORE_BUTTON: 'chatLogExportHideCoreButton',
        CHAT_LOG_SAVE_HTML_ON_DELETE: 'chatLogSaveHtmlOnDelete',
    };

export function _getDefaultDataPath(host) {
        try {
            // FoundryVTT 모듈 경로에서 Data 폴더 경로 추론
            // 모듈의 실제 파일 경로를 가져오기 위해 스크립트 URL 확인
            const scripts = document.querySelectorAll('script[src*="lichsoma-speaker-selector"]');
            if (scripts.length > 0) {
                const scriptUrl = scripts[0].src;
                const url = new URL(scriptUrl);
                
                // file:// 프로토콜인 경우 (로컬 파일 직접 실행)
                if (url.protocol === 'file:') {
                    // 경로에서 /modules/ 부분을 찾아서 Data 폴더까지 경로 추출
                    // 예: file:///G:/FoundryVTT/Data/modules/lichsoma-speaker-selector/scripts/...
                    let pathname = url.pathname;
                    
                    // Windows 경로 처리: hostname이 드라이브 문자인 경우
                    if (url.hostname && url.hostname.length === 1) {
                        // file:///G:/path 형식
                        pathname = `${url.hostname}:${pathname}`;
                    }
                    
                    const pathParts = pathname.split(/[/\\]/).filter(p => p);
                    const modulesIndex = pathParts.indexOf('modules');
                    
                    if (modulesIndex > 0) {
                        // modules 앞까지가 Data 폴더 경로
                        const dataPathParts = pathParts.slice(0, modulesIndex);
                        const dataPath = dataPathParts.join('/');
                        
                        // Windows 경로인 경우 드라이브 문자 확인
                        if (dataPathParts[0] && dataPathParts[0].match(/^[A-Za-z]:$/)) {
                            // 이미 드라이브 문자 포함: G:/FoundryVTT/Data
                            return `file:///${dataPath}`.replace(/\\/g, '/');
                        } else {
                            // 일반 Unix/Mac 경로 또는 Windows 경로 (드라이브가 hostname에 있는 경우)
                            return `file:///${dataPath}`.replace(/\\/g, '/');
                        }
                    }
                }
            }
            
            // HTTP 서버 환경에서는 실제 파일 경로를 직접 얻을 수 없음
            // 빈 문자열 반환하여 사용자가 설정에서 직접 입력하도록 함
            return '';
        } catch (e) {
            // 오류 시 빈 문자열 반환
            return '';
        }
    }

export function registerKeybindings(host) {
        game.keybindings.register('lichsoma-speaker-selector', 'toggleNarratorMode', {
            name: game.i18n.localize('SPEAKERSELECTOR.Narrator.Keybinding.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Narrator.Keybinding.Hint'),
            editable: [
                {
                    key: 'Space',
                    modifiers: ['SHIFT']
                }
            ],
            onDown: context => {
                if (!game.user?.isGM) return false;
                const event = context?.event;
                if (event?.isComposing || context?.repeat) return false;

                // 편집 요소는 Foundry의 일반 Keybinding 처리에서 제외한다.
                // 실제 채팅 입력창은 아래 capture fallback이 현재 사용자 바인딩으로 처리한다.
                if (event?.target instanceof Element) {
                    const editable = event.target.closest([
                        'input',
                        'textarea',
                        'select',
                        '[contenteditable="true"]',
                        '[contenteditable=""]',
                        'prose-mirror',
                        '.cm-editor',
                        '.CodeMirror'
                    ].join(','));
                    if (editable) return false;
                }

                void host._toggleNarratorMode();
                return true;
            },
            restricted: true,
            precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL
        });
    }

export function registerSettings(host) {
        registerChatThemeSetting();
        // 채팅 로그 Export 커스텀 CSS 설정 (메뉴 버튼)
        game.settings.registerMenu('lichsoma-speaker-selector', 'chatLogExportCustomCSSMenu', {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.Name'),
            label: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.EditButton'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.Hint'),
            icon: 'fas fa-code',
            type: ChatLogExportCSSEditor,
            restricted: true
        });

        // 채팅 로그 Export 커스텀 CSS 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_EXPORT_CUSTOM_CSS, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.Hint'),
            scope: 'world',
            config: false, // 설정 화면에서 숨기고 버튼으로 열기
            type: String,
            default: '',
            onChange: () => {
                // CSS 변경 시 특별한 처리는 필요 없음 (내보낼 때만 사용)
            }
        });

        const registerWebfontCSSSetting = ({
            menuKey,
            settingKey,
            i18nKey,
            icon,
            editorType,
            showMenu = true,
            onChange = null
        }) => {
            if (showMenu) {
                game.settings.registerMenu('lichsoma-speaker-selector', menuKey, {
                    name: game.i18n.localize(`SPEAKERSELECTOR.Settings.${i18nKey}.Name`),
                    label: game.i18n.localize(`SPEAKERSELECTOR.Settings.${i18nKey}.EditButton`),
                    hint: game.i18n.localize(`SPEAKERSELECTOR.Settings.${i18nKey}.Hint`),
                    icon,
                    type: editorType,
                    restricted: true
                });
            }

            game.settings.register('lichsoma-speaker-selector', settingKey, {
                name: game.i18n.localize(`SPEAKERSELECTOR.Settings.${i18nKey}.Name`),
                hint: game.i18n.localize(`SPEAKERSELECTOR.Settings.${i18nKey}.Hint`),
                scope: 'world',
                config: false,
                restricted: true,
                type: String,
                default: '',
                onChange: value => {
                    host._applyChatFonts();
                    onChange?.(value);
                }
            });
        };

        registerWebfontCSSSetting({
            menuKey: 'chatHeaderWebfontCSSMenu',
            settingKey: host.SETTINGS.CHAT_HEADER_WEBFONT_CSS,
            i18nKey: 'ChatHeaderWebfontCSS',
            icon: 'fas fa-heading',
            editorType: ChatHeaderWebfontCSSEditor
        });
        registerWebfontCSSSetting({
            menuKey: 'chatMessageWebfontCSSMenu',
            settingKey: host.SETTINGS.CHAT_MESSAGE_WEBFONT_CSS,
            i18nKey: 'ChatMessageWebfontCSS',
            icon: 'fas fa-font',
            editorType: ChatMessageWebfontCSSEditor
        });
        registerWebfontCSSSetting({
            menuKey: 'chatDiceWebfontCSSMenu',
            settingKey: host.SETTINGS.CHAT_DICE_WEBFONT_CSS,
            i18nKey: 'ChatDiceWebfontCSS',
            icon: 'fas fa-dice-d20',
            editorType: ChatDiceWebfontCSSEditor
        });
        registerWebfontCSSSetting({
            menuKey: 'narratorWebfontCSSMenu',
            settingKey: host.SETTINGS.NARRATOR_WEBFONT_CSS,
            i18nKey: 'NarratorWebfontCSS',
            icon: 'fas fa-comment-dots',
            editorType: NarratorWebfontCSSEditor,
            onChange: () => host._applyNarratorFont()
        });

        // 채팅 로그 Export 경로 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_EXPORT_BASE_PATH, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportBasePath.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportBasePath.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: String,
            default: host._getDefaultDataPath()
        });

        // 채팅 로그 Export Base64 변환 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_EXPORT_USE_BASE64, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportUseBase64.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportUseBase64.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            onChange: () => {
                // 설정 변경 시 특별한 처리는 필요 없음 (내보낼 때만 사용)
            }
        });

        // 채팅 로그 Export 주사위 툴팁 표시 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_EXPORT_SHOW_DICE_TOOLTIP, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportShowDiceTooltip.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportShowDiceTooltip.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            onChange: () => {
                // 설정 변경 시 특별한 처리는 필요 없음 (내보낼 때만 사용)
            }
        });

        // HTML 채팅 로그의 개별 메시지 타임스탬프 숨김 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_EXPORT_HIDE_TIMESTAMPS, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportHideTimestamps.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportHideTimestamps.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: true
        });

        // 기본 FVTT 채팅 로그 출력 버튼 숨김 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_EXPORT_HIDE_CORE_BUTTON, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportHideCoreButton.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogExportHideCoreButton.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            onChange: () => {
                // 기존 FVTT 로그 출력 버튼의 표시 상태를 즉시 갱신한다.
                document.dispatchEvent(new CustomEvent('lichsoma-speaker-selector:updateChatExportButtons'));
            }
        });

        // 채팅 로그 삭제 전 HTML 백업 저장 설정
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_LOG_SAVE_HTML_ON_DELETE, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogSaveHtmlOnDelete.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatLogSaveHtmlOnDelete.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: true
        });

        const suppressGenericPortraitSetting = activeSystemSuppressesGenericPortraitSetting()
            || ChatSystemBridge.presentation.suppressGenericPortraitSetting();

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.SHOW_PORTRAIT, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ShowPortrait.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ShowPortrait.Hint'),
            scope: 'world',
            config: !suppressGenericPortraitSetting,
            restricted: true,
            type: Boolean,
            default: !suppressGenericPortraitSetting,
            requiresReload: true
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.PORTRAIT_SIZE, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.PortraitSize.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.PortraitSize.Hint'),
            scope: 'world',
            config: !suppressGenericPortraitSetting,
            restricted: true,
            type: Number,
            default: 36,
            range: {
                min: 20,
                max: 100,
                step: 4
            }
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.ALWAYS_USE_CHARACTER, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.AlwaysUseCharacter.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.AlwaysUseCharacter.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            requiresReload: true
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.ALWAYS_USE_ACTOR, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.AlwaysUseActor.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.AlwaysUseActor.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            requiresReload: true
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.PREVENT_OTHER_USER_CHARACTER, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.PreventOtherUserCharacter.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.PreventOtherUserCharacter.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            requiresReload: true
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.APPLY_USER_COLOR, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ApplyUserColor.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ApplyUserColor.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: true,
            requiresReload: true
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.ENABLE_CHAT_MERGE, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.EnableChatMerge.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.EnableChatMerge.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: true,
            requiresReload: true
        });

        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_RENDER_LIMIT, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatRenderLimit.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatRenderLimit.Hint'),
            scope: 'client',
            config: true,
            restricted: false,
            type: String,
            choices: {
                '0': game.i18n.localize('SPEAKERSELECTOR.Settings.ChatRenderLimit.Choices.Disabled'),
                '100': game.i18n.localize('SPEAKERSELECTOR.Settings.ChatRenderLimit.Choices.Keep100'),
                '200': game.i18n.localize('SPEAKERSELECTOR.Settings.ChatRenderLimit.Choices.Keep200')
            },
            default: '0',
            onChange: () => {
                ChatRenderLimiter.onSettingChanged?.();
            }
        });
        // 3. 헤더 폰트 크기
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_HEADER_FONT_SIZE, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatHeaderFontSize.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatHeaderFontSize.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Number,
            default: 20,
            range: {
                min: 20,
                max: 30,
                step: 1
            },
            onChange: () => {
                setTimeout(() => {
                    host._applyChatFonts();
                }, 100);
            }
        });

        // 9. 메시지 폰트 크기
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.CHAT_MESSAGE_FONT_SIZE, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatMessageFontSize.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ChatMessageFontSize.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Number,
            default: 15,
            range: {
                min: 12,
                max: 18,
                step: 1
            },
            onChange: () => {
                setTimeout(() => {
                    host._applyChatFonts();
                }, 100);
            }
        });

        // 11. 나레이터 폰트 크기
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_FONT_SIZE, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorFontSize.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorFontSize.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Number,
            default: 18,
            range: {
                min: 12,
                max: 36,
                step: 1
            },
            onChange: () => {
                setTimeout(() => {
                    host._applyNarratorFont();
                }, 100);
            }
        });

        // 13. 나레이터 타이핑 속도
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_TYPING_SPEED, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorTypingSpeed.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorTypingSpeed.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Number,
            default: 100,
            range: {
                min: 10,
                max: 200,
                step: 10
            },
            onChange: () => {
                // 설정 변경 시 특별한 처리 없음
            }
        });

        // 14. 나레이터 채팅 카드
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_CHAT_CARD, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorChatCard.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorChatCard.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: Boolean,
            default: false,
            onChange: () => {
                // 설정 변경 시 채팅 로그 새로고침
                setTimeout(() => {
                    if (ui.chat) {
                        ui.chat.render();
                    }
                }, 100);
            }
        });

        // 15. 나레이터 타이핑 사운드
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.NARRATOR_TYPING_SOUND, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorTypingSound.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.NarratorTypingSound.Hint'),
            scope: 'world',
            config: true,
            restricted: true,
            type: String,
            default: '',
            filePicker: 'audio',
            onChange: () => {
                // 설정 변경 시 특별한 처리 없음
            }
        });
        
        game.settings.register('lichsoma-speaker-selector', host.SETTINGS.ACTOR_GRID_ACTORS, {
            name: game.i18n.localize('SPEAKERSELECTOR.Settings.ActorGridActors.Name'),
            hint: game.i18n.localize('SPEAKERSELECTOR.Settings.ActorGridActors.Hint'),
            scope: 'world',
            config: false,
            type: Array,
            default: []
        });
    }

// ===== CSS setting editor classes =====

const ChatLogExportCSSEditor = createCssSettingEditorClass({
    settingKey: SPEAKER_SETTINGS.CHAT_LOG_EXPORT_CUSTOM_CSS,
    titleKey: 'SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.Name',
    savedKey: 'SPEAKERSELECTOR.Settings.ChatLogExportCustomCSS.Saved',
    defaultId: 'lichsoma-chat-log-export-css-editor'
});

const ChatHeaderWebfontCSSEditor = createCssSettingEditorClass({
    settingKey: SPEAKER_SETTINGS.CHAT_HEADER_WEBFONT_CSS,
    titleKey: 'SPEAKERSELECTOR.Settings.ChatHeaderWebfontCSS.Name',
    savedKey: 'SPEAKERSELECTOR.Settings.ChatHeaderWebfontCSS.Saved',
    defaultId: 'lichsoma-chat-header-webfont-css-editor'
});

const ChatMessageWebfontCSSEditor = createCssSettingEditorClass({
    settingKey: SPEAKER_SETTINGS.CHAT_MESSAGE_WEBFONT_CSS,
    titleKey: 'SPEAKERSELECTOR.Settings.ChatMessageWebfontCSS.Name',
    savedKey: 'SPEAKERSELECTOR.Settings.ChatMessageWebfontCSS.Saved',
    defaultId: 'lichsoma-chat-message-webfont-css-editor'
});

const ChatDiceWebfontCSSEditor = createCssSettingEditorClass({
    settingKey: SPEAKER_SETTINGS.CHAT_DICE_WEBFONT_CSS,
    titleKey: 'SPEAKERSELECTOR.Settings.ChatDiceWebfontCSS.Name',
    savedKey: 'SPEAKERSELECTOR.Settings.ChatDiceWebfontCSS.Saved',
    defaultId: 'lichsoma-chat-dice-webfont-css-editor'
});

const NarratorWebfontCSSEditor = createCssSettingEditorClass({
    settingKey: SPEAKER_SETTINGS.NARRATOR_WEBFONT_CSS,
    titleKey: 'SPEAKERSELECTOR.Settings.NarratorWebfontCSS.Name',
    savedKey: 'SPEAKERSELECTOR.Settings.NarratorWebfontCSS.Saved',
    defaultId: 'lichsoma-narrator-webfont-css-editor'
});

