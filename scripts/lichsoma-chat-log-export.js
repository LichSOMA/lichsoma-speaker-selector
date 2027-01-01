import {collectArchiveText, embedArchiveFonts} from './lichsoma-chat-export-fonts.js';
import {collectChatStyles} from './lichsoma-chat-export-system.js';
import {buildFonts,readProfiles,formatFonts} from './lichsoma-font-profiles.js';
import { isHiddenQuestCopy } from './lichsoma-chat-merge-meta.js';
import {
  escapeCssString
} from './lichsoma-shared-utils.js';
import { ChatSystemBridge } from './lichsoma-chat-system-registry.js';
import { renderSystemChatMessage } from './lichsoma-chat-message-render.js';
import { withChatRenderContext } from './lichsoma-chat-render-pipeline.js';
import { ChatMerge } from './lichsoma-chat-merge.js';
import { SpeakerSelector } from './lichsoma-speaker-selector.js';
import { getChatTheme, getChatThemeClass } from './lichsoma-chat-theme.js';
import { embedChatStyleImages, createExportImagePipeline, normalizeExportImageUrl, buildExportImageRestoreScript } from './lichsoma-chat-export-images.js';
// LichSOMA Speaker Selector - Chat Log Export
// 채팅 로그를 HTML로 저장하는 기능
(function() {
  'use strict';

  let chatExportObserver = null;
  let observedChatExportContainer = null;
  let chatLogExportInProgress = false;
  
  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function getSettingSafe(key, fallback = '') {
    try {
      return game.settings.get('lichsoma-speaker-selector', key) ?? fallback;
    } catch (e) {
      return fallback;
    }
  }

  function getHookCallback(hookEntry) {
    if (typeof hookEntry === 'function') return hookEntry;
    if (typeof hookEntry?.fn === 'function') return hookEntry.fn;
    if (typeof hookEntry?.callback === 'function') return hookEntry.callback;
    return null;
  }

  async function runHookEntry(hookEntry, ...args) {
    const fn = getHookCallback(hookEntry);
    if (!fn) return undefined;
    const result = fn(...args);
    if (result && typeof result.then === 'function') return await result;
    return result;
  }

  function buildChatLogExportWebfontCSS() {
    return buildFonts(readProfiles(),null,{chatOnly:true}).replace(/<\/style/gi, '<\\/style');
  }

  function getExportBodyClasses(theme = getChatTheme()) {
    const classes = ['lichsoma-chat-log-export', getChatThemeClass(theme)];

    const systemId = game.system?.id || '';
    if (systemId) classes.push(`system-${systemId}`);

    const generation = Number(game.release?.generation ?? game.version?.split?.('.')?.[0] ?? 0);
    if (generation && generation <= 13) {
      classes.push('lichsoma-fvtt13-chat');
    } else if (generation >= 14) {
      classes.push('lichsoma-fvtt14-chat');
    }

    try {
      for (const cls of document.body?.classList || []) {
        if (/^theme-/.test(cls)) classes.push(cls);
      }
    } catch (e) {
      // body class 수집 실패 시 기본 class만 사용한다.
    }

    classes.push(...ChatSystemBridge.export.bodyClasses());
    return Array.from(new Set(classes.filter(Boolean))).join(' ');
  }

  // game.messages의 ChatMessage 문서를 기준으로 내보내기용 HTML을 새로 렌더링한다.
  // 기존 방식처럼 현재 사이드바의 .chat-log DOM, 스크롤 위치, 가상 렌더링 상태에 의존하지 않는다.
  function escapeHTML(value) {
    const text = String(value ?? '');
    try {
      if (foundry?.utils?.escapeHTML) return foundry.utils.escapeHTML(text);
    } catch (e) {
      // fallback below
    }
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function isExportableMessage(message) {
    if (isHiddenQuestCopy(message, game.user.isGM)) return false;
    if (!message) return false;
    // Abort the export if visibility cannot be determined.
    return message.visible !== false;
  }

  function getSortedChatMessages() {
    const collection = game.messages?.contents ?? [];
    return collection
      .filter(isExportableMessage)
      .map((message, index) => ({ message, index }))
      .sort((a, b) => {
        const ta = Number(a.message.timestamp ?? 0);
        const tb = Number(b.message.timestamp ?? 0);
        if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
        return a.index - b.index;
      })
      .map(entry => entry.message);
  }

  function normalizeRenderedChatMessageElement(rendered, message) {
    let root = rendered;

    // 일부 API/모듈 호환: jQuery 형태가 들어와도 HTMLElement로 정규화
    if (root?.jquery) root = root[0];

    if (root instanceof DocumentFragment) {
      root = root.querySelector?.('.chat-message') || root.firstElementChild;
    }

    if (!(root instanceof HTMLElement)) return null;

    const messageEl = root.matches?.('.chat-message')
      ? root
      : root.querySelector?.('.chat-message');

    if (!(messageEl instanceof HTMLElement)) return null;

    if (message?.id) {
      messageEl.setAttribute('data-message-id', message.id);
    }

    return messageEl;
  }

  function formatExportMessageTimestamp(timestamp) {
    if (timestamp === null || timestamp === undefined || timestamp === '') return '';
    const date = new Date(Number(timestamp));
    if (!Number.isFinite(date.getTime())) return '';

    const pad2 = value => String(value).padStart(2, '0');
    const year = pad2(date.getFullYear() % 100);
    const month = pad2(date.getMonth() + 1);
    const day = pad2(date.getDate());
    const hour = pad2(date.getHours());
    const minute = pad2(date.getMinutes());
    return `${year}.${month}.${day}.${hour}.${minute}`;
  }

  function applyExportMessageTimestamp(message, messageElement) {
    if (!(messageElement instanceof HTMLElement)) return;

    const timestamp = message?.timestamp;
    const formatted = formatExportMessageTimestamp(timestamp);
    if (!formatted) return;

    const timestampElements = messageElement.querySelectorAll('.message-timestamp');
    for (const timestampElement of timestampElements) {
      timestampElement.textContent = formatted;
      try {
        timestampElement.setAttribute('datetime', new Date(Number(timestamp)).toISOString());
      } catch (_error) {
        // Invalid values are already filtered by formatExportMessageTimestamp().
      }
    }
  }

  function renderFallbackChatMessageElement(message) {
    const li = document.createElement('li');
    li.className = 'chat-message message flexcol lichsoma-export-fallback';
    if (message?.id) li.setAttribute('data-message-id', message.id);

    // A failed renderer has not applied the viewer's redactions. Never serialize
    // the raw document, even when the message itself is visible (private rolls).
    const notice = document.createElement('div');
    notice.className = 'message-content';
    notice.textContent = localizeOrFallback(
      'SPEAKERSELECTOR.ChatLogExport.Error.RenderOmitted',
      'This message could not be displayed. Its contents were omitted.'
    );
    li.append(notice);
    return li;
  }

  async function renderChatMessageForExport(message) {
    try {
      if (typeof message?.renderHTML !== 'function' && typeof message?.getHTML !== 'function') {
        return renderFallbackChatMessageElement(message);
      }

      // Isolate this render from all live-ChatLog-only processors. The context is
      // associated with this specific ChatMessage object, so live messages which render
      // concurrently are not affected.
      const rendered = await withChatRenderContext(message, { mode: 'export' }, () => renderSystemChatMessage(message, {
        canDelete: false,
        canClose: false
      }));

      const element = normalizeRenderedChatMessageElement(rendered, message);
      if (!element) return renderFallbackChatMessageElement(message);

      // Apply the presentation required by the standalone export explicitly and await it.
      // This removes the old race where portrait work continued in timers/promises after
      // message.renderHTML() had already returned.
      try {
        await SpeakerSelector.prepareMessageElementForExport(message, element);
      } catch (error) {
        console.warn('[lichsoma-speaker-selector] Export presentation preparation failed:', message?.id, error);
      }

      // Foundry renders relative labels such as "2 hours ago" in message headers.
      // Standalone logs use a stable local absolute timestamp instead.
      applyExportMessageTimestamp(message, element);
      return element;
    } catch (error) {
      console.warn('[lichsoma-speaker-selector] ChatMessage.renderHTML() 실패, fallback HTML 사용:', message?.id, error);
      return renderFallbackChatMessageElement(message);
    }
  }

  const CHAT_EXPORT_BATCH_SIZE = 200;

  async function buildChatLogBatch(messages, globalStartIndex = 0) {
    const container = document.createElement('div');
    let count = 0;
    let failures = 0;

    for (let index = 0; index < messages.length; index++) {
      const message = messages[index];
      const element = await renderChatMessageForExport(message);
      if (element) {
        if (element.classList.contains('lichsoma-export-fallback')) failures++;
        container.appendChild(element);
        count += 1;
      }

      // 대용량 로그에서도 UI가 완전히 멈춰 보이지 않도록 주기적으로 이벤트 루프에 양보한다.
      if ((globalStartIndex + index + 1) % 50 === 0) await sleep(0);
    }

    return { container, count, failures };
  }

  function applyExportMergeState(logContainer, previous, enabled) {
    for (const row of logContainer.querySelectorAll(':scope > .chat-message')) {
      const message = game.messages.get(row.dataset.messageId);
      if (!message || row.classList.contains('lichsoma-export-fallback')) {
        row.classList.remove('lichsoma-merged');
        previous = null;
        continue;
      }
      previous = ChatMerge.applyMerge(message, row, previous, enabled, true);
    }
    return previous;
  }

  function normalizeImageCssLength(value) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    return /^-?\d+(?:\.\d+)?$/.test(text) ? `${text}px` : text;
  }

  function preserveImageDimensions(img) {
    const originalWidth = img.getAttribute('width') || img.style.width || (img.offsetWidth > 0 ? `${img.offsetWidth}px` : null);
    const originalHeight = img.getAttribute('height') || img.style.height || (img.offsetHeight > 0 ? `${img.offsetHeight}px` : null);
    const widthStyle = normalizeImageCssLength(originalWidth);
    const heightStyle = normalizeImageCssLength(originalHeight);

    if (originalWidth) {
      img.setAttribute('data-width', originalWidth);
      if (!img.style.width && widthStyle) img.style.width = widthStyle;
    }
    if (originalHeight) {
      img.setAttribute('data-height', originalHeight);
      if (!img.style.height && heightStyle) img.style.height = heightStyle;
    }
  }

  async function applyHtmlTransformHooks(html, hookFunctions, context = {}, label = 'HTML 변환') {
    let transformed = html;
    for (const hookFn of hookFunctions) {
      try {
        const result = await runHookEntry(hookFn, transformed, context);
        if (result && typeof result === 'string') transformed = result;
      } catch (error) {
        console.warn(`확장 모듈 ${label} 훅 실행 오류:`, error);
      }
    }
    return transformed;
  }

  function splitChatMessagesByLi(source, startIndex, expected, iconFaces, usage) {
    const transformed = typeof source === 'string';
    const tempDiv = transformed ? document.createElement('div') : source;
    if (transformed) tempDiv.innerHTML = source;
    if (!iconFaces.has('regular') && tempDiv.querySelector('.far,.fa-regular')) iconFaces.add('regular');
    if (!iconFaces.has('brands') && tempDiv.querySelector('.fab,.fa-brands')) iconFaces.add('brands');
    const liElements = Array.from(tempDiv.querySelectorAll('li.chat-message'))
      .filter(li => !li.parentElement.closest('li.chat-message'));

    if (liElements.length === 0) return { html: transformed ? source : tempDiv.innerHTML, count: 0, intact: false };
    const intact = liElements.every((li, index) =>
      li.dataset.messageId && li.dataset.messageId === expected[startIndex + index]?.id);

    const parts = [];
    liElements.forEach((li, index) => {
      const messageId = li.getAttribute('data-message-id') || '';
      const messageIndex = startIndex + index + 1;
      parts.push(`            <!-- ========== 메시지 ${messageIndex} (ID: ${messageId}) ========== -->`);
      formatFonts(li);
      collectArchiveText(li, usage);
      parts.push(`            ${li.outerHTML}`);
      parts.push(`            <!-- ========== 메시지 ${messageIndex} 끝 ========== -->`);
    });

    return { html: parts.join('\n'), count: liElements.length, intact };
  }

  function showExportProgress(total) {
    const panel = document.createElement('div');
    panel.className = 'lichsoma-chat-export-status';
    const label = document.createElement('span');
    const bar = document.createElement('progress');
    const title = localizeOrFallback('SPEAKERSELECTOR.ChatLogExport.Progress', 'Exporting chat log');
    const preparing = localizeOrFallback('SPEAKERSELECTOR.ChatLogExport.Preparing', 'Preparing HTML file');
    bar.max = total;
    bar.setAttribute('aria-label', title);
    panel.append(label, bar);
    let numbers;
    try { numbers = new Intl.NumberFormat(game.i18n.lang || undefined); }
    catch { numbers = new Intl.NumberFormat(); }
    const formattedTotal = numbers.format(total);
    const update = done => {
      bar.value = done;
      label.textContent = (done === total ? preparing : title) + '… ' +
        numbers.format(done) + ' / ' + formattedTotal + ' (' + Math.floor(done * 100 / total) + '%)';
      bar.setAttribute('aria-valuetext', label.textContent);
    };
    update(0);
    // Avoid a flash for quick saves. No modal, focus change or new notification per batch.
    const timer = setTimeout(() => document.body.append(panel), 300);
    return { update, close() { clearTimeout(timer); panel.remove(); } };
  }

  // Solid includes the common selectors, attribution and font license. Only
  // include optional faces if the rendered log actually references them.
  async function embeddedIconCSS(iconFaces) {
    const faces = Array.from(iconFaces);
    const styles = await Promise.all(faces.map(async face => {
      const path = 'modules/lichsoma-speaker-selector/styles/vendor/fontawesome-free-6.5.1-' + face + '.css';
      try {
        const url = globalThis.foundry?.utils?.getRoute?.(path) || path;
        const response = await fetch(url, {mode:'same-origin', signal:AbortSignal.timeout(8000)});
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const css = await response.text();
        if (!css.includes('data:font/woff2;base64,d09GMg') || /<\/style/i.test(css)) throw new Error('Invalid font CSS');
        return css;
      } catch (error) {
        console.warn('[Speaker Selector] Missing local icon font', face, error);
        return '';
      }
    }));
    return styles[0] ? styles.join('\n') : '';
  }

  // 채팅 로그 HTML로 저장하는 함수
  async function exportChatLogAsHTML({ backup = false } = {}) {
    const exportTheme = getChatTheme();
    // 수천~수만 건의 내보내기는 오래 걸릴 수 있으므로 동시에 두 번째 작업이 시작되지 않게 막는다.
    if (chatLogExportInProgress) return false;
    chatLogExportInProgress = true;
    let progress;

    try {
      const totalMessageCount = game.messages.size;
      if (totalMessageCount === 0) {
        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.ChatLogExport.Warning.Empty'));
        return false;
      }

      // 현재 사이드바 DOM이나 스크롤 상태를 보지 않고 game.messages 문서를 직접 사용한다.
      const messagesToExport = getSortedChatMessages();
      const mergeEnabled = ChatMerge._isMergeEnabled();
      if (messagesToExport.length === 0) {
        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.ChatLogExport.Warning.Empty'));
        return false;
      }

      progress = showExportProgress(messagesToExport.length);

      // 설정 확인
      const useBase64 = game.settings.get('lichsoma-speaker-selector', 'chatLogExportUseBase64') || false;
      let basePath = game.settings.get('lichsoma-speaker-selector', 'chatLogExportBasePath') || '';
      const localHost = window.location.origin;

      // basePath가 공란일 경우 현재 Foundry VTT origin을 사용한다.
      if (!basePath || basePath.trim() === '') {
        basePath = localHost;
      }

      const imagePipeline = createExportImagePipeline({ baseUrl: localHost, preserveDimensions: preserveImageDimensions });
      async function processImagesInBatch(container) {
        if (useBase64) return imagePipeline.process(container);
        for (const img of container.querySelectorAll('img[src]')) {
          const url = normalizeExportImageUrl(img.getAttribute('src'), basePath);
          if (url) img.setAttribute('src', url);
        }
      }

      // FoundryVTT의 CSS 변수에서 색상 가져오기
      const computedStyle = getComputedStyle(document.documentElement);
      const backgroundColor = computedStyle.getPropertyValue('--color-cool-5').trim() || '#1e1e1e';
      const textColor = computedStyle.getPropertyValue('--color-text-primary').trim() || '#ffffff';
      const borderColor = computedStyle.getPropertyValue('--color-primary').trim() || '#4a90e2';
      const secondaryTextColor = computedStyle.getPropertyValue('--color-text-secondary').trim() || '#c9c9c9';
      const hideMessageTimestamps = getSettingSafe('chatLogExportHideTimestamps', true) !== false;

      // CSS 파일 내용 읽기 (인라인으로 포함)
      let cssContent = '';
      try {
        const module = game.modules.get('lichsoma-speaker-selector');
        if (module) {
          // 모듈 URL 경로 구성 - CSS는 모듈 내 정적 파일이므로 basePath 무시하고 항상 Foundry VTT 서버 경로 사용
          const cssPath = `modules/lichsoma-speaker-selector/styles/lichsoma-chat-log-export.css`;
          const fullCssPath = `${localHost}${cssPath.startsWith('/') ? cssPath : '/' + cssPath}`;

          const response = await fetch(fullCssPath);
          if (response.ok) {
            cssContent = await response.text();

            // 명시적으로 숨기기를 선택한 경우에만 전체 tooltip을 감춘다.
            // 기본 CSS는 tooltip 가시성을 소유하지 않아 시스템 export 스타일을 보존한다.
            const showDiceTooltip = game.settings.get('lichsoma-speaker-selector', 'chatLogExportShowDiceTooltip') || false;
            if (!showDiceTooltip) {
              cssContent += '\n\n.dice-tooltip { display: none !important; }';
            }
          }
        }
      } catch (e) {
        // CSS 파일 로드 실패 (무시)
      }

      // 커스텀 CSS 가져오기
      let customCSS = '';
      try {
        customCSS = getSettingSafe('chatLogExportCustomCSS', '') || '';
        if (customCSS.trim()) {
          customCSS = `\n\n/* 커스텀 CSS */\n${customCSS}`;
        }
      } catch (e) {
        // 커스텀 CSS 로드 실패 (무시)
      }

      const exportWebfontCSS = buildChatLogExportWebfontCSS();
      let themeCSS = '';
      const rawTitle = localizeOrFallback('SPEAKERSELECTOR.ChatLogExport.DocumentTitle', 'Foundry VTT Chat Log');
      const documentTitle = escapeHTML(rawTitle);
      const usage = {title:new Set(rawTitle), body:new Set()};
      {
        const response = await fetch('modules/lichsoma-speaker-selector/styles/lichsoma-chat-theme.css');
        if (!response.ok) throw new Error('Chat theme stylesheet could not be loaded.');
        themeCSS = await response.text();
        // The dark archive has its own base styles. Include only the button palette.
        const palette = themeCSS.indexOf('/* Button palette v3');
        if (exportTheme === 'simple-dark') themeCSS = palette < 0 ? '' : themeCSS.slice(palette);
        const material = {'gothic-horror':'leather', 'fantasy':'indigo'}[exportTheme];
        if (material) {
          // Keep the archive portable, with the solid theme color as a fallback.
          try {
            const path = 'modules/lichsoma-speaker-selector/styles/chronicle/' + material + '.svg';
            const asset = await fetch(foundry.utils.getRoute(path));
            if (asset.ok) {
              const svg = await asset.text();
              if (svg.trimStart().startsWith('<svg')) {
                const data = encodeURIComponent(svg);
                themeCSS += '\nbody.lichsoma-chat-log-export.lichsoma-speaker-theme-' + exportTheme +
                  ' {background-image:' + (exportTheme === 'gothic-horror' ? 'linear-gradient(#19051585,#19051585),' : '') + 'url("data:image/svg+xml,' + data + '")!important}';
              }
            }
          } catch (error) { console.warn('Chat archive texture unavailable', error); }
        }
      }

      // 확장 모듈 CSS 수집
      let extensionStyles = '';
      try {
        extensionStyles = await collectChatStyles(game.system?.id, Hooks, getHookCallback);
        if (useBase64) extensionStyles = await embedChatStyleImages(extensionStyles, localHost, imagePipeline.failures);
      } catch (e) {
        console.warn('확장 모듈 CSS 로드 실패:', e);
      }

      // Speaker Selector가 소유하는 최종 export 헤더 정책.
      // 시스템별 추가 CSS 뒤에 배치해 메타데이터의 크기/정렬과 타임스탬프 가시성을 일관되게 유지한다.
      // If this optional stylesheet is unavailable, retain the full header.
      let mergeStyles = await fetch('modules/lichsoma-speaker-selector/styles/lichsoma-chat-merge.css')
        .then(response => response.ok ? response.text() : '').catch(() => '');
      if (exportTheme === 'detective') {
        const paper = foundry.utils.getRoute('modules/lichsoma-speaker-selector/styles/paper');
        if (extensionStyles.includes('--lss-archive-notebook')) {
          mergeStyles += '\nbody.lichsoma-speaker-theme-detective {--lss-archive-notebook:url("./paper/notebook.svg")}';
        }
        mergeStyles = await embedChatStyleImages(
          mergeStyles.replaceAll('./paper/', new URL(paper + '/', location.href).href), localHost, imagePipeline.failures
        );
      }
      const exportHeaderPolicyCSS = `
${mergeStyles}

/* Match Foundry header and dice metrics without changing the live chat. */
.lichsoma-chat-log-export .lichsoma-chat-header .message-sender {
  height: auto;
  line-height: 1;
  align-self: center;
}
.lichsoma-chat-log-export .lichsoma-generic-dice-message .dice-roll.lichsoma-core-dice {
  font-family: LSSDice, var(--lss-reading);
}
.lichsoma-chat-log-export .lichsoma-generic-dice-message .dice-roll.lichsoma-core-dice .dice-total {
  font-size: 20px;
  line-height: 1.55;
}
.lichsoma-chat-log-export .lichsoma-generic-dice-message .dice-roll.lichsoma-core-dice .dice-formula {
  font-weight: 400;
  line-height: 24px;
}
body.system-dnd5e .chat-message.lichsoma-dnd5e-native-header .message-sender .name-stacked .title { line-height: normal; }
body.system-dnd5e .lichsoma-generic-dice-message .dice-roll.lichsoma-core-dice .dice-formula {
  font-size: 13px;
  line-height: normal;
}
body.system-dnd5e .lichsoma-generic-dice-message .dice-roll.lichsoma-core-dice .dice-total {
  font-size: 28px;
  line-height: normal;
}
/* Speaker Selector export header metadata policy */
.chat-log > .chat-message > .message-header > .message-metadata {
  margin-left: auto;
  align-self: flex-end;
  align-items: flex-end;
  justify-content: flex-end;
  font-size: 12px;
  line-height: 1.2;
  text-align: right;
}
${hideMessageTimestamps ? `.chat-log .chat-message .message-timestamp { display: none !important; }` : ''}
`;

      // 기존 HTML 변환 훅 API는 그대로 유지한다. 등록된 변환이 모두 배치 안전하다고 명시된 경우에만
      // 200개 단위로 실행하고, 알 수 없는 외부 변환이 하나라도 있으면 기존처럼 전체 HTML에 순차 적용한다.
      const htmlTransformHooks = Hooks.events['lichsoma-speaker-selector.chatLogExportHTMLTransform'] || [];
      const allHtmlTransformsBatchSafe = htmlTransformHooks.length > 0 && htmlTransformHooks.every((hookEntry) => {
        const callback = getHookCallback(hookEntry);
        return callback?.lichsomaChatLogExportBatchSafe === true;
      });
      const chunkHtmlHookFunctions = allHtmlTransformsBatchSafe ? htmlTransformHooks : [];
      const legacyHtmlHookFunctions = allHtmlTransformsBatchSafe ? [] : htmlTransformHooks;

      let prevMergeState = null;
      let renderedCount = 0;
      let renderFailures = 0;
      let finalMessageCount = 0;
      let intact = true;
      const chatBodyParts = [];
      const iconFaces = new Set(['solid']);
      const legacyRawParts = legacyHtmlHookFunctions.length > 0 ? [] : null;
      const totalBatches = Math.ceil(messagesToExport.length / CHAT_EXPORT_BATCH_SIZE);

      for (let batchStart = 0, batchIndex = 0; batchStart < messagesToExport.length; batchStart += CHAT_EXPORT_BATCH_SIZE, batchIndex++) {
        const batchMessages = messagesToExport.slice(batchStart, batchStart + CHAT_EXPORT_BATCH_SIZE);
        const renderedBatch = await buildChatLogBatch(batchMessages, batchStart);
        const logContainer = renderedBatch.container;
        renderedCount += renderedBatch.count;
        renderFailures += renderedBatch.failures;

        // Carry only the previous merge key across batches.
        prevMergeState = applyExportMergeState(logContainer, prevMergeState, mergeEnabled && !!mergeStyles);
        await processImagesInBatch(logContainer);

        // Without a transform hook, serialize directly from the rendered rows.
        // Hooks still receive strings and their output is checked against the same IDs.
        let batchHTML;
        if (htmlTransformHooks.length) {
          batchHTML = logContainer.innerHTML;
          logContainer.replaceChildren();
        }

        if (chunkHtmlHookFunctions.length > 0) {
          batchHTML = await applyHtmlTransformHooks(
            batchHTML,
            chunkHtmlHookFunctions,
            {
              batchIndex,
              batchNumber: batchIndex + 1,
              totalBatches,
              batchStart,
              batchEnd: batchStart + batchMessages.length,
              totalMessages: messagesToExport.length
            },
            '배치 HTML 변환'
          );
        }

        if (legacyRawParts) {
          // 배치 안전성이 확인되지 않은 기존 HTML 변환 훅이 있는 경우에만 raw HTML을 보관한다.
          legacyRawParts.push(batchHTML);
        } else {
          // 주석은 배치 직렬화 시점에 붙인다. 전체 로그를 다시 DOM으로 만들 필요가 없다.
          const separatedBatch = splitChatMessagesByLi(batchHTML ?? logContainer, finalMessageCount, messagesToExport, iconFaces, usage);
          intact &&= separatedBatch.intact;
          chatBodyParts.push(`${separatedBatch.html}\n`);
          finalMessageCount += separatedBatch.count;
        }

        progress.update(batchStart + batchMessages.length);
        await sleep(0);
      }

      if (renderedCount === 0) {
        ui.notifications.warn(game.i18n.localize('SPEAKERSELECTOR.ChatLogExport.Warning.Empty'));
        return false;
      }

      if (legacyRawParts) {
        // 기존 전체-HTML 변환 훅과의 호환 경로.
        // 배치 안전 표시가 있는 변환 훅만 존재하면 이 큰 문자열 경로를 사용하지 않는다.
        let legacyHTML = legacyRawParts.join('\n');
        legacyHTML = await applyHtmlTransformHooks(
          legacyHTML,
          legacyHtmlHookFunctions,
          { totalMessages: messagesToExport.length, legacyFullDocumentPass: true },
          'HTML 변환'
        );
        const separatedLog = splitChatMessagesByLi(legacyHTML, 0, messagesToExport, iconFaces, usage);
        intact = separatedLog.intact;
        chatBodyParts.push(`${separatedLog.html}\n`);
        finalMessageCount = separatedLog.count;
      }

      const imagePayloadParts = imagePipeline.payloadParts();
      const imageFailures = imagePipeline.failures;
      imagePipeline.release();
      // Check the final rows after all transforms, before starting a backup download.
      // A manual export may still be useful as a partial copy.
      const invalidRows = !intact || finalMessageCount !== messagesToExport.length;
      const missingImages = useBase64 && imageFailures.size > 0;
      if (renderFailures) {
        ui.notifications.warn(game.i18n.format('SPEAKERSELECTOR.ChatLogExport.Warning.Omitted', { count: renderFailures }));
      } else if (invalidRows) {
        ui.notifications.warn(game.i18n.format('SPEAKERSELECTOR.ChatLogExport.Warning.Integrity', {
          rendered: finalMessageCount, total: messagesToExport.length
        }));
      } else if (missingImages) {
        const oversized = [...imageFailures.values()].filter(reason => reason === 'too-large').length;
        ui.notifications.warn(game.i18n.format('SPEAKERSELECTOR.ChatLogExport.Warning.ImagesNotEmbedded', {
          count: imageFailures.size, oversized
        }));
        console.warn('[lichsoma-speaker-selector] Images could not be embedded:', Object.fromEntries(imageFailures));
      }
      if (backup && (renderFailures || invalidRows || missingImages)) return false;

      const exportBodyClasses = getExportBodyClasses(exportTheme);
      const exportTimestamp = new Date().toLocaleString();
      for (const ch of exportTimestamp) usage.body.add(ch);
      themeCSS = await embedArchiveFonts(themeCSS, exportTheme, usage, game.system?.id);
      // The log generation time is document metadata and is always shown.
      // The setting controls only per-message timestamps.
      const exportTimestampHTML = `<p class="timestamp">${escapeHTML(exportTimestamp)}</p>`;

      // 본문은 배치별 문자열 조각으로 유지한다.
      // Blob 조각을 전달해 대용량 이미지와 본문을 하나의 큰 JS 문자열로 복제하지 않는다.
      const iconCSS = await embeddedIconCSS(iconFaces);
      const htmlHeader = `
<!DOCTYPE html>
<html lang="${escapeHTML(game.i18n.lang || 'en')}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${documentTitle}</title>
    <style>
        ${iconCSS}
        /* When a local asset is unavailable, keep essential icons readable. */
        :where(.fas,.fa-solid,.fa):where(.fa-check)::before {content:"✓"}
        :where(.fas,.fa-solid,.fa):where(.fa-info-circle,.fa-circle-info)::before {content:"ⓘ"}
        :where(.fas,.fa-solid,.fa):where(.fa-ellipsis-vertical,.fa-ellipsis-v)::before {content:"⋮"}
        :where(.fas,.fa-solid,.fa):where(.fa-chevron-down)::before {content:"⌄"}
        :where(.fas,.fa-solid,.fa):where(.fa-dice-d20)::before {content:"d20"}
        :where(.fas,.fa-solid,.fa):where(.fa-arrow-right)::before {content:"→"}
        :root {
            --export-bg-color: ${backgroundColor};
            --export-text-color: ${textColor};
            --export-border-color: ${borderColor};
            --export-secondary-text-color: ${secondaryTextColor};
        }
        /* 나레이터 카드 스타일 */
        .chat-log .chat-message.lichsoma-narrator-card .lichsoma-chat-header {
          display: none !important;
        }
        .lichsoma-narrator-card .narrator-card {
          font-style: italic;
          font-weight: 500;
          text-align: center;
        }
        ${customCSS}${cssContent}
    </style>
    ${extensionStyles}
    <style>
        ${exportHeaderPolicyCSS}${themeCSS}
    </style>
    <style>
        ${exportWebfontCSS}
    </style>
</head>
<body class="${exportBodyClasses}">
    <div class="chat-outer">
        <h1 class="log-title">${documentTitle}</h1>
        ${exportTimestampHTML}
        <ol id="chat-log" class="chat-log chat-scroll plain themed theme-light${finalMessageCount >= 1000 ? ' lss-large-log' : ''}">
`;

      const htmlFooter = `

</body>
</html>`;

      // 전체 로그 DOM이나 거대한 문자열을 다시 만들지 않고 HTML 파일을 구성한다.
      const restoreScript = buildExportImageRestoreScript(game.i18n.localize('SPEAKERSELECTOR.ChatLogExport.Error.ImageRestoreFailed'));
      const htmlContent = new Blob([htmlHeader, ...chatBodyParts, '</ol></div>',
        ...imagePayloadParts, '<script>', restoreScript, '</script>', htmlFooter],
        { type: 'text/html;charset=utf-8' });

      const timestamp = new Date().toISOString().slice(0, 10);
      const fileName = `chat-log-${timestamp}.html`;

      // 기존 Foundry VTT 다운로드 방식을 그대로 사용한다. Promise를 반환하는 환경에서는 완료까지 대기한다.
      let saveResult;
      if (typeof foundry !== 'undefined' && foundry.utils && foundry.utils.saveDataToFile) {
        saveResult = foundry.utils.saveDataToFile(htmlContent, 'text/html', fileName);
      } else if (typeof saveDataToFile !== 'undefined') {
        saveResult = saveDataToFile(htmlContent, 'text/html', fileName);
      } else {
        // 기존 fallback 유지
        const url = URL.createObjectURL(htmlContent);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      // Core can report a request error, but browser downloads do not confirm disk writes.
      if (await saveResult === false) throw new Error('Download request rejected');
      if (renderFailures || invalidRows) return false;
      if (!missingImages) {
        ui.notifications.info(game.i18n.format('SPEAKERSELECTOR.ChatLogExport.Success', { count: finalMessageCount }));
      }
      return true;

    } catch (error) {
      console.error('[lichsoma-speaker-selector] Chat log HTML export failed:', error);
      if (!backup) ui.notifications.error(game.i18n.localize('SPEAKERSELECTOR.ChatLogExport.Error.ExportFailed'));
      return false;
    } finally {
      chatLogExportInProgress = false;
      progress?.close();
    }
  }
  
  // ========== HTML 로그 출력 버튼 추가 및 기본 로그 출력 버튼 표시 제어 ========== //

  const MODULE_ID = 'lichsoma-speaker-selector';
  const HIDE_CORE_EXPORT_BUTTON_SETTING = 'chatLogExportHideCoreButton';

  function localizeOrFallback(key, fallback) {
    try {
      const value = game.i18n.localize(key);
      return value && value !== key ? value : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function getChatForms(root = document) {
    const base = root?.jquery ? root[0] : root;
    const forms = new Set();

    if (base?.matches?.('#chat-form, .chat-form, form[data-application-part="chat-form"]')) {
      forms.add(base);
    }

    base?.querySelectorAll?.('#chat-form, .chat-form, form[data-application-part="chat-form"]')
      ?.forEach((form) => forms.add(form));

    const sidebarForm = document.querySelector('#chat-form, .chat-form, form[data-application-part="chat-form"]');
    if (sidebarForm) forms.add(sidebarForm);

    return Array.from(forms).filter(Boolean);
  }

  function getChatControls(chatForm) {
    if (!chatForm) return null;

    return chatForm.querySelector('.control-buttons')
      || chatForm.querySelector('#chat-controls .control-buttons')
      || chatForm.querySelector('#chat-controls')
      || chatForm.querySelector('.chat-controls')
      || document.querySelector('#chat-controls .control-buttons')
      || document.querySelector('#chat-controls')
      || null;
  }

  function isChatExportControl(button) {
    if (!button) return false;

    const isExportButton = button.matches?.('button[data-action="export"], a[data-action="export"]')
      || button.querySelector?.('.fa-floppy-disk')
      || button.classList?.contains('fa-floppy-disk');

    if (!isExportButton) return false;

    return !!button.closest?.('section#chat, #chat-form, .chat-form, #chat-controls, .chat-sidebar, [data-tab="chat"]');
  }

  function getChatExportContainers(root = document) {
    const base = root?.jquery ? root[0] : root;
    const containers = new Set();
    const selector = 'section#chat, #chat, .chat-sidebar, [data-tab="chat"]';

    if (base?.matches?.(selector)) containers.add(base);
    const closest = base?.closest?.(selector);
    if (closest) containers.add(closest);
    base?.querySelectorAll?.(selector)?.forEach((container) => containers.add(container));

    if (base === document || base === document.body || !containers.size) {
      document.querySelectorAll?.(selector)?.forEach((container) => containers.add(container));
    }

    return Array.from(containers).filter(Boolean);
  }

  function getCoreChatLogExportButtons(root = document) {
    const buttons = new Set();

    for (const container of getChatExportContainers(root)) {
      container.querySelectorAll?.('button[data-action="export"], a[data-action="export"]')
        ?.forEach((button) => {
          if (isChatExportControl(button) && !button.classList.contains('lichsoma-html-export-btn')) {
            buttons.add(button);
          }
        });

      container.querySelectorAll?.('.fa-floppy-disk')?.forEach((icon) => {
        const button = icon.closest?.('button, a');
        if (button && isChatExportControl(button) && !button.classList.contains('lichsoma-html-export-btn')) {
          buttons.add(button);
        }
      });
    }

    return Array.from(buttons);
  }

  function observeChatExportContainers(root = document) {
    const containers = getChatExportContainers(root);
    const container = containers.find((candidate) => candidate.matches?.('section#chat, #chat, .chat-sidebar'))
      || containers[0]
      || null;
    if (!container) return;
    if (observedChatExportContainer === container && chatExportObserver) return;

    chatExportObserver?.disconnect?.();
    observedChatExportContainer = container;
    const observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((mutation) => Array.from(mutation.addedNodes || []).some((node) => {
        if (!(node instanceof Element)) return false;
        return node.matches?.('#chat-form, .chat-form, #chat-controls, .chat-controls, button, a')
          || node.querySelector?.('#chat-form, .chat-form, #chat-controls, .chat-controls, button, a');
      }));
      if (!relevant || observer._lichsomaPending) return;

      observer._lichsomaPending = true;
      setTimeout(() => {
        if (chatExportObserver !== observer) return;
        observer._lichsomaPending = false;
        updateChatExportButtons(container);
      }, 100);
    });

    chatExportObserver = observer;
    observer.observe(container, { childList: true, subtree: true });
  }

  function shouldHideCoreChatLogExportButton() {
    try {
      return game.settings.get(MODULE_ID, HIDE_CORE_EXPORT_BUTTON_SETTING) === true;
    } catch (e) {
      return false;
    }
  }

  function syncCoreChatLogExportButtonVisibility(root = document) {
    const shouldHide = shouldHideCoreChatLogExportButton();
    getCoreChatLogExportButtons(root).forEach((button) => {
      if (shouldHide) {
        if (!button.dataset.lichsomaOriginalDisplay) {
          button.dataset.lichsomaOriginalDisplay = button.style.display || '';
        }
        button.style.display = 'none';
        button.setAttribute('aria-hidden', 'true');
      } else {
        if (button.dataset.lichsomaOriginalDisplay !== undefined) {
          button.style.display = button.dataset.lichsomaOriginalDisplay;
          delete button.dataset.lichsomaOriginalDisplay;
        } else {
          button.style.removeProperty('display');
        }
        button.removeAttribute('aria-hidden');
      }
    });
  }

  function renderHtmlExportButton(root = document) {
    if (!game.user?.isGM) return;

    const title = localizeOrFallback('SPEAKERSELECTOR.ChatLogExport.Button.Title', 'Export Chat Log as HTML');
    const ariaLabel = localizeOrFallback('SPEAKERSELECTOR.ChatLogExport.Button.AriaLabel', title);

    for (const chatForm of getChatForms(root)) {
      const controls = getChatControls(chatForm);
      if (!controls) continue;

      if (controls.querySelector?.('.lichsoma-html-export-btn')) continue;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ui-control icon lichsoma-html-export-btn';
      button.dataset.tooltip = 'SPEAKERSELECTOR.ChatLogExport.Button.Title';
      button.title = title;
      button.setAttribute('aria-label', ariaLabel);
      button.innerHTML = '<i class="fa-solid fa-file-code"></i>';

      button.addEventListener('click', async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await exportChatLogAsHTML();
      });

      const coreExportButton = Array.from(controls.querySelectorAll?.('button, a') || [])
        .find((candidate) => isChatExportControl(candidate));

      if (coreExportButton) coreExportButton.insertAdjacentElement('beforebegin', button);
      else controls.appendChild(button);
    }
  }

  function updateChatExportButtons(root = document) {
    renderHtmlExportButton(root);
    syncCoreChatLogExportButtonVisibility(root);
    observeChatExportContainers(root);
  }

  // Foundry의 전체 채팅 로그 삭제 버튼을 누르면, 기본 확인 다이얼로그보다 먼저 HTML 백업을 만든다.
  const flushBackupBypass = new WeakSet();
  let flushBackupInProgress = false;

  function getCoreChatFlushButton(target) {
    const button = target?.closest?.('button[data-action], a[data-action]');
    if (!button || button.classList.contains('lichsoma-delete-btn')) return null;

    const action = String(button.dataset.action || '').trim();
    if (!['flush', 'flushChat', 'clearChat'].includes(action)) return null;

    const chatRoot = button.closest?.('section#chat, #chat, .chat-sidebar, [data-tab="chat"]');
    return chatRoot ? button : null;
  }

  // Scope the notice to the native flush prompt opened by this backup.
  // Do not consume the next unrelated dialog or replace Foundry's buttons.
  function watchFlushDialog() {
    const onRender = (app, html) => {
      const root = html?.jquery ? html[0] : html;
      const content = root?.querySelector?.('.dialog-content');
      if (!content) return;
      const title = app.options?.window?.title ?? app.data?.title ?? app.title;
      const key = 'CHAT.FlushTitle';
      if (title !== key && title !== game.i18n.localize(key)) return;
      stop();
      if (content.querySelector('.lichsoma-flush-backup-note')) return;
      const note = document.createElement('p');
      note.className = 'lichsoma-flush-backup-note';
      note.textContent = localizeOrFallback(
        'SPEAKERSELECTOR.ChatLogExport.FlushBackupNotice',
        'HTML backup download requested. Check that the file was saved before deleting the chat log.'
      );
      content.append(note);
    };
    const events = ['renderDialogV2', 'renderDialog'];
    const stop = () => {
      clearTimeout(timer);
      for (const event of events) Hooks.off(event, onRender);
    };
    const timer = setTimeout(stop, 5000);
    for (const event of events) Hooks.on(event, onRender);
  }

  async function onCoreChatFlushCapture(event) {
    if (!game.user?.isGM) return;

    const button = getCoreChatFlushButton(event.target);
    if (!button) return;

    const saveHtmlOnDelete = getSettingSafe('chatLogSaveHtmlOnDelete', true) !== false;
    if (!saveHtmlOnDelete) return;

    if (flushBackupBypass.has(button)) {
      flushBackupBypass.delete(button);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (flushBackupInProgress) return;
    flushBackupInProgress = true;

    const wasDisabled = 'disabled' in button ? button.disabled : false;
    const previousAriaBusy = button.getAttribute('aria-busy');
    if ('disabled' in button) button.disabled = true;
    button.setAttribute('aria-busy', 'true');

    try {
      const exported = await exportChatLogAsHTML({ backup: true });
      if (!exported) {
        ui.notifications.error(localizeOrFallback(
          'SPEAKERSELECTOR.ChatLogExport.Error.FlushBackupFailed',
          'Chat log deletion was stopped because the HTML backup could not be saved.'
        ));
        return;
      }

      if ('disabled' in button) button.disabled = wasDisabled;
      watchFlushDialog();
      flushBackupBypass.add(button);
      button.click();
    } finally {
      flushBackupBypass.delete(button);
      if ('disabled' in button) button.disabled = wasDisabled;
      if (previousAriaBusy === null) button.removeAttribute('aria-busy');
      else button.setAttribute('aria-busy', previousAriaBusy);
      flushBackupInProgress = false;
    }
  }

  // 캡처 단계에서 막아야 Foundry의 기본 flush 핸들러가 먼저 확인 창을 열지 않는다.
  document.addEventListener('click', onCoreChatFlushCapture, true);

  document.addEventListener('lichsoma-speaker-selector:updateChatExportButtons', () => {
    setTimeout(() => updateChatExportButtons(document), 0);
  });

  Hooks.on('renderSidebarTab', (app, html) => {
    if (app?.tabName === 'chat' || app?.id === 'chat') {
      setTimeout(() => updateChatExportButtons(html), 50);
    }
  });

  Hooks.on('renderChatLog', (app, html) => {
    setTimeout(() => updateChatExportButtons(html), 50);
  });

  Hooks.once('ready', () => {
    setTimeout(() => updateChatExportButtons(document), 250);
  });
})();

