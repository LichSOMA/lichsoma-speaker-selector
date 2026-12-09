/** Owns grid registration/order, window lifecycle and token HUD integration. */
import {SpeakerSelectorCompat} from './lichsoma-speaker-selector-compat.js';
import {ActorEmotions} from './lichsoma-actor-emotions.js';
import {getChatTheme} from './lichsoma-chat-theme.js';
import {buildActorFolderTree,getAccessibleActors,renderActorFolderTree} from './lichsoma-actor-tree.js';
export function createActorGridController(host) {
  const state = {
    actors: [],
    window: null,
    app: null,
    rows: 5,
    columns: 4,
    folderStates: new Map(),
    tokenHUDHooksRegistered: false,
    dragPreview: null,
  };
  const controller = {
    state,
  _registerTokenHUDHooks: function() {
    if (state.tokenHUDHooksRegistered) return;
    state.tokenHUDHooksRegistered = true;

    const renderTokenHUDButton = (app, html, data) => {
        controller._renderTokenHUDSpeakerButton(app, html, data);
    };

    Hooks.on('renderTokenHUD', renderTokenHUDButton);
    Hooks.on('renderTokenHUDHTML', renderTokenHUDButton);
  },
  _resolveTokenFromHUD: function(app, data = {}) {
    const object = app?.object ?? app?.document ?? null;
    if (object?.actor) return object;
    if (object?.object?.actor) return object.object;
    if (object?.document?.actor) return object;

    const tokenId = data?._id || data?.id || data?.tokenId || object?.id || object?._id || object?.document?.id || null;
    if (!tokenId) return null;

    return canvas?.tokens?.get?.(tokenId)
        || canvas?.tokens?.placeables?.find?.((token) => token.id === tokenId || token.document?.id === tokenId)
        || null;
  },
  _resolveWorldActorFromToken: function(token) {
    if (!token) return null;
    const actorId = token.document?.actorId || token.actorId || token.actor?.id || null;
    if (!actorId) return null;
    return game.actors?.get?.(actorId) || null;
  },
  _getTokenHUDRootElement: function(app, html) {
    return SpeakerSelectorCompat.asElement(html)
        || SpeakerSelectorCompat.asElement(app)
        || document.querySelector('#token-hud')
        || null;
  },
  _getTokenHUDLeftColumn: function(hudElement) {
    if (!hudElement) return null;
    return hudElement.querySelector('.col.left')
        || hudElement.querySelector('.left.col')
        || hudElement.querySelector('[class~="col"][class~="left"]')
        || null;
  },
  _isActorInSpeakerGrid: function(actorId) {
    if (!actorId) return false;
    return Array.isArray(state.actors) && state.actors.includes(actorId);
  },
  _trimActorGridActors: function() {
    while (state.actors.length > 0 && state.actors[state.actors.length - 1] === null) {
        state.actors.pop();
    }
  },
  _updateTokenHUDSpeakerButtonState: function(button, actorId) {
    if (!button || !actorId) return;
    const isRegistered = controller._isActorInSpeakerGrid(actorId);
    button.classList.toggle('active', isRegistered);
    button.dataset.lichsomaSpeakerRegistered = isRegistered ? 'true' : 'false';
    button.setAttribute('aria-pressed', isRegistered ? 'true' : 'false');
  },
  _renderTokenHUDSpeakerButton: function(app, html, data = {}) {
    if (!game.user?.isGM) return;

    const hudElement = controller._getTokenHUDRootElement(app, html);
    const leftColumn = controller._getTokenHUDLeftColumn(hudElement);
    if (!leftColumn) return;

    const token = controller._resolveTokenFromHUD(app, data);
    const actor = controller._resolveWorldActorFromToken(token);
    if (!actor) return;

    const actorId = actor.id;
    const title = game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.TokenHUD.Title');
    const ariaLabel = game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.TokenHUD.AriaLabel');

    let button = leftColumn.querySelector('.lichsoma-token-hud-speaker-toggle');
    if (!button) {
        button = document.createElement('div');
        button.classList.add('control-icon', 'lichsoma-token-hud-speaker-toggle');
        button.setAttribute('role', 'button');
        button.setAttribute('tabindex', '0');
        button.innerHTML = '<i class="fa-solid fa-masks-theater"></i>';
        leftColumn.appendChild(button);
    }

    button.dataset.actorId = actorId;
    button.title = title;
    button.setAttribute('aria-label', ariaLabel);
    controller._updateTokenHUDSpeakerButtonState(button, actorId);

    button.onmousedown = (event) => {
        event.preventDefault();
        event.stopPropagation();
    };
    button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        void controller._toggleTokenHUDSpeakerRegistration(token, button);
    };
    button.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        void controller._toggleTokenHUDSpeakerRegistration(token, button);
    };
  },
  _toggleTokenHUDSpeakerRegistration: async function(token, button = null) {
    if (!game.user?.isGM) {
        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Notifications.GMOnly'));
        return;
    }

    const actor = controller._resolveWorldActorFromToken(token);
    if (!actor) {
        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Notifications.NoActor'));
        return;
    }

    const actorId = actor.id;
    const maxSlots = state.rows * state.columns;
    const savedData = game.settings.get('lichsoma-speaker-selector', host.SETTINGS.ACTOR_GRID_ACTORS) || [];
    state.actors = Array.isArray(savedData) ? [...savedData] : [];

    const existingIndex = state.actors.indexOf(actorId);
    if (existingIndex !== -1) {
        state.actors = state.actors.filter((id) => id !== actorId);
        controller._trimActorGridActors();
    } else {
        while (state.actors.length < maxSlots) {
            state.actors.push(null);
        }

        const emptyIndex = state.actors.findIndex((id) => id === null || id === undefined || id === '');
        if (emptyIndex === -1) {
            ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Notifications.NoEmptySlot'));
            return;
        }

        state.actors[emptyIndex] = actorId;
        controller._trimActorGridActors();
    }

    const saved = controller._saveActorGridData();
    if (saved && typeof saved.then === 'function') {
        await saved;
    }

    controller._updateActorGridWindow();
    controller._updateSpeakerDropdown();
    controller._updateTokenHUDSpeakerButtonState(button, actorId);
  },
  _showActorGridDialog: async function() {
    if (!game.user.isGM) {
        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Notifications.GMOnly'));
        return;
    }
    if (state.app?.rendered) {
        await controller._closeActorGridWindow();
        return;
    }
    state.app = new LichsomaActorGridSettingApp();
    await state.app.render({ force: true });
  },
  _closeActorGridWindow: async function() {
    if (!state.app) return;
    await state.app.close();
  },
  _createActorGridContent: function() {
    const totalSlots = state.rows * state.columns;
    let gridHTML = `<div class="lichsoma-actor-grid" style="grid-template-columns: repeat(${state.columns}, 1fr); grid-template-rows: repeat(${state.rows}, 1fr);">`;
    
    for (let i = 0; i < totalSlots; i++) {
        const actorId = state.actors[i] || null;
        const actor = actorId ? game.actors.get(actorId) : null;
        const safeName = actor ? foundry.utils.escapeHTML(String(actor.name ?? '')) : '';
        
        gridHTML += `
            <div class="lichsoma-grid-slot" data-slot="${i}" draggable="${actor ? 'true' : 'false'}">
                ${actor ? `
                    <div class="lichsoma-slot-actor">
                        <img src="${actor.img}" alt="${safeName}" title="${safeName}" draggable="false">
                        <span class="actor-name" title="${safeName}">${safeName}</span>
                    </div>
                ` : `
                    <div class="lichsoma-slot-empty">
                        <span class="drop-hint">${game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Dialog.DropHint')}</span>
                    </div>
                `}
            </div>
        `;
    }
    
    gridHTML += '</div>';
    
    return gridHTML;
  },
  _createAvailableActorsContent: function(searchTerm = '') {
    const { actors, hasTaskbarModule } = getAccessibleActors(searchTerm);
    const tree = buildActorFolderTree(actors);
    const placeholder = hasTaskbarModule
        ? game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Dialog.SearchPlaceholderWithTags')
        : game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Dialog.SearchPlaceholder');

    const renderActor = (actor) => {
        const inGrid = state.actors.includes(actor.id);
        const name = foundry.utils.escapeHTML(String(actor.name ?? ''));
        const image = foundry.utils.escapeHTML(String(actor.img ?? ''));
        return `
            <div class="lichsoma-available-actor${inGrid ? ' lichsoma-available-actor-in-grid' : ''}" data-actor-id="${actor.id}" draggable="${inGrid ? 'false' : 'true'}">
                <img src="${image}" alt="${name}" draggable="false">
                <span>${name}</span>
            </div>
        `;
    };

    const treeHTML = renderActorFolderTree({
        ...tree,
        folderStates: state.folderStates,
        renderActor,
        noFolderLabel: game.i18n.localize('SPEAKERSELECTOR.ActorTree.NoFolder')
    });

    return `<div class="lichsoma-available-actors">
        <h3 style="font-size: 12pt; font-weight: bold; margin: 0 0 8px 0;">${game.i18n.localize('SPEAKERSELECTOR.SpeakerSetting.Dialog.AvailableActors')}</h3>
        <div style="margin-bottom: 8px;">
            <input type="text" class="lichsoma-actor-search" placeholder="${foundry.utils.escapeHTML(placeholder)}" value="${foundry.utils.escapeHTML(searchTerm)}" />
        </div>
        ${treeHTML}
    </div>`;
  },
  _createActorPickerListBodyHTML: function(searchTerm = '', selectedActorId = '', folderStates = new Map()) {
    const { actors } = getAccessibleActors(searchTerm);
    const tree = buildActorFolderTree(actors);
    const actorNone = game.i18n.localize('SPEAKERSELECTOR.ChatSenderEdit.ActorNone');
    const oocSelected = !selectedActorId ? ' selected' : '';

    const renderActor = (actor) => {
        const selected = actor.id === selectedActorId ? ' selected' : '';
        const name = foundry.utils.escapeHTML(String(actor.name ?? ''));
        const image = foundry.utils.escapeHTML(String(actor.img ?? ''));
        return `
            <div class="lichsoma-available-actor lichsoma-sender-edit-actor-pick${selected}" data-actor-id="${actor.id}" draggable="false">
                <img src="${image}" alt="${name}" draggable="false">
                <span>${name}</span>
            </div>
        `;
    };

    const treeHTML = renderActorFolderTree({
        ...tree,
        folderStates,
        renderActor,
        noFolderLabel: game.i18n.localize('SPEAKERSELECTOR.ActorTree.NoFolder')
    });

    return `
        <div class="lichsoma-available-actor lichsoma-sender-edit-ooc${oocSelected}" data-actor-id="" draggable="false">
            <i class="fas fa-user-slash" draggable="false"></i>
            <span>${foundry.utils.escapeHTML(actorNone)}</span>
        </div>
        ${treeHTML}
    `;
  },
  _syncAvailableActorsInGridVisuals: function() {
    if (!state.window) return;
    state.window.querySelectorAll('.lichsoma-available-actor[data-actor-id]').forEach(el => {
        const id = el.getAttribute('data-actor-id');
        const inGrid = id && state.actors.includes(id);
        el.classList.toggle('lichsoma-available-actor-in-grid', !!inGrid);
        el.draggable = !inGrid;
    });
  },
  _setupActorGridSlotEvents: function() {
    if (!state.window) return;
    const gridSlots = state.window.querySelectorAll('.lichsoma-grid-slot');
    gridSlots.forEach(slot => {
        slot.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.currentTarget.classList.add('drag-over');
        });
        slot.addEventListener('dragleave', (e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
                e.currentTarget.classList.remove('drag-over');
            }
        });
        slot.addEventListener('drop', (e) => controller._handleGridDrop(e));
        slot.addEventListener('dragstart', (e) => controller._handleGridDragStart(e));
        slot.addEventListener('dragend', (e) => controller._handleGridDragEnd(e));
        slot.addEventListener('contextmenu', (e) => controller._handleGridSlotRightClick(e));
    });
  },
  _setupActorGridListPanelEvents: function() {
    if (!state.window) return;

    const availableActors = state.window.querySelectorAll('.lichsoma-available-actor');
    availableActors.forEach(actor => {
        actor.addEventListener('dragstart', (e) => controller._handleActorDragStart(e));
        actor.addEventListener('dragend', (e) => controller._handleGridDragEnd(e));
    });

    const folderHeaders = state.window.querySelectorAll('.lichsoma-folder-header');
    folderHeaders.forEach(header => {
        header.addEventListener('click', (e) => controller._handleFolderToggle(e));
    });

    const searchInput = state.window.querySelector('.lichsoma-actor-search');
    if (searchInput) {
        const newSearchInput = searchInput.cloneNode(true);
        searchInput.parentNode.replaceChild(newSearchInput, searchInput);

        let searchTimeout = null;
        let isComposing = false;

        newSearchInput.addEventListener('compositionstart', () => {
            isComposing = true;
            clearTimeout(searchTimeout);
        });

        newSearchInput.addEventListener('compositionend', (e) => {
            isComposing = false;
            const searchTerm = e.target.value.trim();
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                controller._handleActorSearch(searchTerm);
            }, 300);
        });

        newSearchInput.addEventListener('input', (e) => {
            if (isComposing) return;
            const searchTerm = e.target.value.trim();
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                controller._handleActorSearch(searchTerm);
            }, 300);
        });
    }
  },
  _setupActorGridEvents: function() {
    if (!state.window) return;
    controller._setupActorGridSlotEvents();
    controller._setupActorGridListPanelEvents();
  },
  _handleGridDrop: function(e) {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-over');
    
    const targetSlotIndex = parseInt(e.currentTarget.dataset.slot);
    const draggedActorId = e.dataTransfer.getData('text/plain');
    const sourceSlotIndexStr = e.dataTransfer.getData('text/slot-index');
    
    if (!draggedActorId) return;
    
    // 기존 위치 찾기
    const sourceIndex = sourceSlotIndexStr !== '' ? parseInt(sourceSlotIndexStr) : state.actors.indexOf(draggedActorId);
    
    // 같은 슬롯에 드롭하면 무시
    if (sourceIndex === targetSlotIndex) return;
    
    if (sourceIndex !== -1) {
        // 격자 내에서 이동/교환하는 경우
        const targetActorId = state.actors[targetSlotIndex];
        
        // 배열 길이를 슬롯 수만큼 확장 (필요한 경우)
        const maxSlots = state.rows * state.columns;
        while (state.actors.length < maxSlots) {
            state.actors.push(null);
        }
        
        // 위치 교환 또는 이동
        if (targetActorId) {
            // 대상 슬롯에 액터가 있으면 교환
            state.actors[sourceIndex] = targetActorId;
            state.actors[targetSlotIndex] = draggedActorId;
        } else {
            // 대상 슬롯이 비어있으면 이동
            state.actors[sourceIndex] = null;
            state.actors[targetSlotIndex] = draggedActorId;
        }
        
        // null 값 제거 (배열 끝부분의 null만)
        while (state.actors.length > 0 && state.actors[state.actors.length - 1] === null) {
            state.actors.pop();
        }
    } else {
        // 새로운 액터를 격자에 추가하는 경우
        const maxSlots = state.rows * state.columns;
        if (state.actors.length < maxSlots) {
            // 배열 길이를 슬롯 수만큼 확장 (필요한 경우)
            while (state.actors.length <= targetSlotIndex) {
                state.actors.push(null);
            }
            
            if (state.actors[targetSlotIndex] === null || state.actors[targetSlotIndex] === undefined) {
                state.actors[targetSlotIndex] = draggedActorId;
            } else {
                // 슬롯이 차있으면 빈 슬롯 찾아서 추가
                const emptyIndex = state.actors.findIndex(id => id === null || id === undefined);
                if (emptyIndex !== -1) {
                    state.actors[emptyIndex] = draggedActorId;
                } else if (state.actors.length < maxSlots) {
                    state.actors.push(draggedActorId);
                }
            }
            
            // null 값 제거 (배열 끝부분의 null만)
            while (state.actors.length > 0 && state.actors[state.actors.length - 1] === null) {
                state.actors.pop();
            }
        }
    }
    
    // UI 업데이트 및 데이터 저장
    controller._saveActorGridData();
    controller._updateActorGridWindow();
    controller._updateSpeakerDropdown();
  },
  _setActorDragPreview: function(e, actorId) {
    if (!['retro-terminal', 'terminal-red'].includes(getChatTheme()) || !e.dataTransfer?.setDragImage) return;
    state.dragPreview?.remove();
    const actor = game.actors.get(actorId);
    const preview = document.createElement('div');
    preview.className = 'lichsoma-speaker-drag-preview';
    const sourceImage = e.currentTarget.querySelector('img');
    if (sourceImage) preview.append(sourceImage.cloneNode(false));
    else if (actor?.img) {
        const image = document.createElement('img');
        image.src = actor.img;
        preview.append(image);
    }
    const name = document.createElement('span');
    name.textContent = actor?.name || e.currentTarget.querySelector('.actor-name, span')?.textContent || '';
    preview.append(name);
    document.body.append(preview);
    state.dragPreview = preview;
    e.dataTransfer.setDragImage(preview, 20, 20);
    // The browser captures the drag bitmap at the end of the dragstart event.
    setTimeout(() => {
        preview.remove();
        if (state.dragPreview === preview) state.dragPreview = null;
    }, 0);
  },
  _handleGridDragStart: function(e) {
    const slotIndex = parseInt(e.currentTarget.dataset.slot);
    const actorId = state.actors[slotIndex];
    
    if (!actorId) {
        e.preventDefault();
        return false;
    }
    
    // 액터 ID와 원본 슬롯 인덱스를 모두 저장
    e.dataTransfer.setData('text/plain', actorId);
    e.dataTransfer.setData('text/slot-index', slotIndex.toString());
    e.dataTransfer.effectAllowed = 'move';
    controller._setActorDragPreview(e, actorId);
    e.currentTarget.style.opacity = '0.5';
  },
  _handleGridDragEnd: function(e) {
    state.dragPreview?.remove();
    state.dragPreview = null;
    const root = state.app?.element ?? document;
    root.querySelectorAll('.lichsoma-grid-slot').forEach(slot => {
        slot.classList.remove('drag-over');
        slot.style.opacity = '';
    });
    root.querySelectorAll('.lichsoma-available-actor').forEach(actor => {
        actor.style.opacity = '';
    });
  },
  _handleActorDragStart: function(e) {
    if (e.currentTarget.classList.contains('lichsoma-available-actor-in-grid')) {
        e.preventDefault();
        return false;
    }
    const actorId = e.currentTarget.dataset.actorId;
    e.dataTransfer.setData('text/plain', actorId);
    e.dataTransfer.effectAllowed = 'copy';
    controller._setActorDragPreview(e, actorId);
    e.currentTarget.style.opacity = '0.5';
  },
  _handleGridSlotRightClick: function(e) {
    e.preventDefault();
    e.stopPropagation();
    
    const slotIndex = parseInt(e.currentTarget.dataset.slot);
    const actorId = state.actors[slotIndex];
    
    if (!actorId) return;
    
    const actor = game.actors.get(actorId);
    if (!actor) return;
    
    // 그리드에서 제거
    const index = state.actors.indexOf(actorId);
    if (index !== -1) {
        state.actors.splice(index, 1);
        controller._saveActorGridData();
        controller._updateActorGridWindow();
        controller._updateSpeakerDropdown();
        ui.notifications.info(game.i18n.format('SPEAKERSELECTOR.Notifications.ActorRemovedFromGrid', { actorName: actor.name }));
    }
  },
  _updateActorGridWindow: function() {
    if (!state.window) return;
    const contentContainer = state.window.querySelector('.lichsoma-actor-grid-container');
    if (!contentContainer) return;
    const oldGrid = contentContainer.querySelector('.lichsoma-actor-grid');
    if (!oldGrid) return;
    const temp = document.createElement('div');
    temp.innerHTML = controller._createActorGridContent().trim();
    const newGrid = temp.firstElementChild;
    if (!newGrid) return;
    oldGrid.replaceWith(newGrid);
    controller._setupActorGridSlotEvents();
    controller._syncAvailableActorsInGridVisuals();
  },
  _handleFolderToggle: function(e) {
    const header = e.currentTarget;
    const folderSection = header.closest('.lichsoma-folder-section');
    const folderActors = folderSection?.querySelector('.lichsoma-folder-actors');
    const folderId = header.getAttribute('data-folder-id');
    
    if (folderActors && folderId) {
        const isCollapsed = folderActors.style.display === 'none';
        const newState = isCollapsed ? true : false; // true = 열림, false = 닫힘
        
        // 표시 상태 변경
        folderActors.style.display = newState ? 'block' : 'none';
        
        // 아이콘 변경
        const icon = header.querySelector('i');
        if (icon) {
            icon.className = newState ? 'fas fa-folder-open' : 'fas fa-folder';
        }
        
        // 상태 저장
        state.folderStates.set(folderId, newState);
    }
  },
  _handleActorSearch: function(searchTerm) {
    if (!state.window || !state.app?.rendered) return;
    
    const contentContainer = state.window.querySelector('.lichsoma-actor-grid-container');
    if (!contentContainer) return;
    
    const availableActorsContainer = contentContainer.querySelector('.lichsoma-available-actors-container');
    if (!availableActorsContainer) return;
    
    // 검색 입력 필드의 선택 범위와 포커스 상태 저장
    const searchInput = state.window.querySelector('.lichsoma-actor-search');
    let selectionStart = 0;
    let selectionEnd = 0;
    let hadFocus = false;
    
    if (searchInput) {
        hadFocus = document.activeElement === searchInput;
        selectionStart = searchInput.selectionStart || 0;
        selectionEnd = searchInput.selectionEnd || 0;
    }

    const savedListScrollTop = availableActorsContainer.scrollTop;

    // 사용 가능한 액터 영역만 재렌더링
    availableActorsContainer.innerHTML = controller._createAvailableActorsContent(searchTerm);
    availableActorsContainer.scrollTop = savedListScrollTop;

    controller._setupActorGridListPanelEvents();
    
    // 검색 입력 필드의 포커스와 선택 범위 복원
    if (searchInput && hadFocus) {
        const newSearchInput = state.window.querySelector('.lichsoma-actor-search');
        if (newSearchInput) {
            newSearchInput.focus();
            // 선택 범위 복원 (비동기로 처리하여 렌더링 완료 후 실행)
            setTimeout(() => {
                if (newSearchInput.setSelectionRange) {
                    newSearchInput.setSelectionRange(selectionStart, selectionEnd);
                }
            }, 0);
        }
    }
  },
  _updateActorOptionInDropdown: function(actorId) {
    const selector = host._getSpeakerSelectorElement();
    if (!selector) {
        return;
    }
    
    const dropdown = selector.querySelector('.speaker-dropdown');
    if (!dropdown) {
        return;
    }
    
    // 액터 정보 가져오기
    const actor = game.actors.get(actorId);
    if (!actor) {
        return;
    }
    
    // 저장된 감정 정보 가져오기
    const savedEmotion = ActorEmotions.getSavedEmotion(actorId);
    const displayName = savedEmotion
        ? `${actor.name}(${savedEmotion.emotionName})`
        : actor.name;
    
    // 등록된 액터 옵션 업데이트 (actor:actorId)
    const registeredActorOption = dropdown.querySelector(`option[value="actor:${actorId}"]`);
    if (registeredActorOption) {
        registeredActorOption.textContent = displayName;
    }
    
    // 할당된 캐릭터 옵션 업데이트 (character)
    if (game.user.character) {
        const character = game.user.character instanceof Actor 
            ? game.user.character 
            : game.actors.get(game.user.character);
        
        if (character && character.id === actorId) {
            const characterOption = dropdown.querySelector('option[value="character"]');
            if (characterOption) {
                characterOption.textContent = displayName;
            }
        }
    }
    
    // 현재 선택된 스피커가 이 액터인 경우 감정 버튼 상태 업데이트
    const currentValue = dropdown.value;
    let shouldUpdateButton = false;
    
    if (currentValue === `actor:${actorId}`) {
        shouldUpdateButton = true;
    } else if (currentValue === 'character' && game.user.character) {
        const character = game.user.character instanceof Actor 
            ? game.user.character 
            : game.actors.get(game.user.character);
        if (character && character.id === actorId) {
            shouldUpdateButton = true;
        }
    }
    
    if (shouldUpdateButton) {
        const emotionBtn = selector.querySelector('.emotion-btn');
        if (emotionBtn) {
            if (savedEmotion) {
                emotionBtn.classList.add('active');
            } else {
                emotionBtn.classList.remove('active');
            }
        }
    }
  },
  _updateSpeakerDropdown: function() {
    const selector = host._getSpeakerSelectorElement();
    if (selector) {
        // 현재 선택된 값 저장
        const currentValue = selector.querySelector('.speaker-dropdown')?.value || host._selectedSpeaker;
        host._renderSpeakerSelector(document);
        // 선택 값 복원 및 감정 버튼 상태 복원
        setTimeout(() => {
            const newSelector = host._getSpeakerSelectorElement();
            if (newSelector && currentValue) {
                const dropdown = newSelector.querySelector('.speaker-dropdown');
                if (dropdown) {
                    dropdown.value = currentValue;
                    
                    // 감정 버튼 상태 복원
                    let actorId = null;
                    if (currentValue && currentValue !== 'ooc' && currentValue !== 'character') {
                        if (currentValue.startsWith('actor:')) {
                            actorId = currentValue.replace('actor:', '');
                        } else if (currentValue.startsWith('character:')) {
                            actorId = currentValue.replace('character:', '');
                        }
                    } else if (currentValue === 'character' && game.user.character) {
                        actorId = game.user.character instanceof Actor ? game.user.character.id : game.user.character;
                    }
                    
                    if (actorId) {
                        const hasEmotion = ActorEmotions.restoreEmotionForActor(actorId);
                        const emotionBtn = newSelector.querySelector('.emotion-btn');
                        if (emotionBtn) {
                            if (hasEmotion) {
                                emotionBtn.classList.add('active');
                            } else {
                                emotionBtn.classList.remove('active');
                            }
                        }
                    } else {
                        const emotionBtn = newSelector.querySelector('.emotion-btn');
                        if (emotionBtn) {
                            emotionBtn.classList.remove('active');
                        }
                    }
                }
            }
        }, 10);
    }
  },
  _saveActorGridData: function() {
    try {
        return game.settings.set('lichsoma-speaker-selector', host.SETTINGS.ACTOR_GRID_ACTORS, [...state.actors]);
    } catch (e) {
        // 액터 격자 데이터 저장 실패 (무시)
        return null;
    }
  },
  _loadActorGridData: function() {
    try {
        const savedData = game.settings.get('lichsoma-speaker-selector', host.SETTINGS.ACTOR_GRID_ACTORS) || [];
        // null 값은 유지하고, 유효하지 않은 액터 ID만 null로 변환
        state.actors = savedData.map(actorId => {
            if (actorId === null || actorId === undefined) {
                return null;
            }
            const actor = game.actors.get(actorId);
            return actor !== undefined ? actorId : null;
        });
        
        // 배열 끝부분의 null 값 제거
        while (state.actors.length > 0 && state.actors[state.actors.length - 1] === null) {
            state.actors.pop();
        }
        
        // 유효하지 않은 액터가 있었으면 저장
        const hasInvalidActors = savedData.some((actorId, index) => {
            if (actorId === null || actorId === undefined) return false;
            const actor = game.actors.get(actorId);
            return actor === undefined;
        });
        
        if (hasInvalidActors) {
            controller._saveActorGridData();
        }
        
        // 스피커 드롭다운 업데이트
        setTimeout(() => {
            controller._updateSpeakerDropdown();
        }, 100);
    } catch (e) {
        // 액터 격자 데이터 불러오기 실패
        state.actors = [];
    }
  }
  };
class LichsomaActorGridSettingApp extends SpeakerSelectorCompat.ApplicationV2 {
    static DEFAULT_OPTIONS = {
        id: 'lichsoma-actor-grid-setting',
        classes: ['lichsoma-actor-grid-setting-app'],
        tag: 'div',
        window: {
            frame: true,
            positioned: true,
            title: 'SPEAKERSELECTOR.SpeakerSetting.Dialog.Title',
            resizable: true,
            minimizable: false,
            contentClasses: ['lichsoma-actor-grid-window-content']
        },
        position: {
            width: 720,
            height: 560
        }
    };

    async _prepareContext(options) {
        return {};
    }

    async _renderHTML(context, options) {
        const wrap = document.createElement('div');
        wrap.className = 'lichsoma-actor-grid-app-inner';
        wrap.innerHTML = `
            <div class="lichsoma-actor-grid-container">
                ${controller._createActorGridContent()}
                <div class="lichsoma-available-actors-container">
                    ${controller._createAvailableActorsContent()}
                </div>
            </div>
        `;
        return wrap;
    }

    _replaceHTML(result, content, options) {
        content.replaceChildren(result);
    }

    async _onFirstRender(context, options) {
        state.window = this.element.querySelector('.window-content');
        state.app = this;
        controller._setupActorGridEvents();
    }

    _onClose(options) {
        controller._saveActorGridData();
        state.app = null;
        state.window = null;
        setTimeout(() => controller._updateSpeakerDropdown(), 100);
    }
}
  return controller;
}
