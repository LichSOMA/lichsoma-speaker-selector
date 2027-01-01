import { SpeakerSelectorCompat } from './lichsoma-speaker-selector-compat.js';

// LichSOMA Speaker Selector - Chat Log Archive
// 채팅 로그 HTML 파일을 열어서 확인하는 기능
(function() {
  'use strict';
  
  const MODULE_ID = 'lichsoma-speaker-selector';
  let fileController = null;
  let windowController = null;
  let treeRevision = 0;
  
  // 로그 폴더 경로 가져오기
  function getLogFolderPath() {
    const worldId = game.world.id;
    return `log-archive/${worldId}`;
  }
  
  // 로그 폴더 ID 가져오기
  function getLogFolderId() {
    return game.world.id;
  }
  
  // 디렉토리 존재 확인 및 생성 함수
  async function ensureDirectoryExists(FilePicker, targetPath, label = targetPath) {
    try {
      await FilePicker.browse('data', targetPath);
      return true;
    } catch (error) {
      // browse 실패 시 아래에서 디렉터리 생성 시도
    }

    if (typeof FilePicker.createDirectory === 'function') {
      try {
        await FilePicker.createDirectory('data', targetPath);
        return true;
      } catch (createError) {
        if (createError.message && createError.message.includes('EEXIST')) {
          return true;
        }
        console.warn(`[${MODULE_ID}] ${label} 생성 실패:`, createError);
      }
    } else {
      console.warn(`[${MODULE_ID}] ${label}를 자동으로 생성할 수 없습니다.`);
    }

    return false;
  }
  
  // 로그 폴더 존재 확인 함수
  async function ensureLogFolderExists() {
    // GM만 폴더 생성 가능
    if (!game.user?.isGM) {
      return;
    }
    
    try {
      const FilePicker = SpeakerSelectorCompat.FilePicker;
      if (!FilePicker) throw new Error('No compatible Foundry FilePicker was found.');
      await ensureDirectoryExists(FilePicker, 'log-archive', 'log-archive 폴더');
      await ensureDirectoryExists(FilePicker, getLogFolderPath(), `월드 폴더(${getLogFolderId()})`);
    } catch (error) {
      console.warn(`[${MODULE_ID}] log-archive/월드 폴더 확인 중 오류:`, error);
    }
  }
  
  // 정렬 함수: 숫자 > 영어 > 한국어
  function sortItems(a, b) {
    const nameA = a.name || '';
    const nameB = b.name || '';
    
    // 첫 글자 확인
    const firstCharA = nameA.charAt(0);
    const firstCharB = nameB.charAt(0);
    
    // 숫자 체크
    const isNumberA = /[0-9]/.test(firstCharA);
    const isNumberB = /[0-9]/.test(firstCharB);
    
    // 영어 체크
    const isEnglishA = /[a-zA-Z]/.test(firstCharA);
    const isEnglishB = /[a-zA-Z]/.test(firstCharB);
    
    // 한국어 체크
    const isKoreanA = /[가-힣]/.test(firstCharA);
    const isKoreanB = /[가-힣]/.test(firstCharB);
    
    // 숫자 우선
    if (isNumberA && !isNumberB) return -1;
    if (!isNumberA && isNumberB) return 1;
    
    // 영어 다음
    if (!isNumberA && !isNumberB) {
      if (isEnglishA && !isEnglishB && !isKoreanB) return -1;
      if (!isEnglishA && !isKoreanA && isEnglishB) return 1;
    }
    
    // 한국어 다음
    if (!isNumberA && !isNumberB) {
      if (isKoreanA && !isKoreanB && !isEnglishB) return -1;
      if (!isKoreanA && isKoreanB) return 1;
    }
    
    // 같은 카테고리 내에서는 일반 정렬
    return nameA.localeCompare(nameB, 'ko', { numeric: true, sensitivity: 'base' });
  }
  
  // URL 디코딩 헬퍼 함수
  function decodeFileName(name) {
    try {
      // URL 인코딩된 문자열인지 확인 (%로 시작하는 패턴)
      if (name.includes('%')) {
        return decodeURIComponent(name);
      }
      return name;
    } catch (e) {
      // 디코딩 실패 시 원본 반환
      return name;
    }
  }
  
  // 폴더 내용 읽기
  async function browseFolder(folderPath) {
    try {
      const FilePicker = SpeakerSelectorCompat.FilePicker;
      if (!FilePicker) throw new Error('No compatible Foundry FilePicker was found.');
      const result = await FilePicker.browse('data', folderPath);
      
      const folders = [];
      const files = [];
      
      // 폴더들 추가
      if (result.dirs) {
        for (const dir of result.dirs) {
          const decodedName = decodeFileName(dir);
          // 경로 구성: dir이 이미 folderPath를 포함하는지 확인
          let itemPath;
          if (dir.startsWith(folderPath)) {
            // dir이 이미 전체 경로를 포함하는 경우
            itemPath = dir;
          } else {
            // dir이 상대 경로인 경우
            itemPath = folderPath ? `${folderPath}/${dir}` : dir;
          }
          folders.push({
            name: decodedName,
            type: 'folder',
            path: itemPath  // path는 원본 유지 (파일 읽기용)
          });
        }
      }
      
      // 파일들 추가 (HTML만)
      if (result.files) {
        for (const file of result.files) {
          if (file.toLowerCase().endsWith('.html')) {
            const decodedName = decodeFileName(file);
            // 경로 구성: file이 이미 folderPath를 포함하는지 확인
            let itemPath;
            if (file.startsWith(folderPath)) {
              // file이 이미 전체 경로를 포함하는 경우
              itemPath = file;
            } else {
              // file이 상대 경로인 경우
              itemPath = folderPath ? `${folderPath}/${file}` : file;
            }
            files.push({
              name: decodedName,
              type: 'file',
              path: itemPath  // path는 원본 유지 (파일 읽기용)
            });
          }
        }
      }
      
      // 폴더와 파일을 각각 정렬
      folders.sort(sortItems);
      files.sort(sortItems);
      
      // 폴더를 먼저, 파일을 나중에 배치
      return [...folders, ...files];
    } catch (error) {
      console.warn(`[${MODULE_ID}] 폴더 읽기 실패:`, error);
      console.warn(`[${MODULE_ID}] 시도한 폴더 경로:`, folderPath);
      return [];
    }
  }
  
  // HTML 파일 읽기
  async function readHtmlFile(filePath, signal) {
    let url = filePath;
    try {
      // /data/ 없이 직접 경로 사용
      
      // /로 시작하지 않으면 추가
      if (!url.startsWith('/')) {
        url = `/${url}`;
      }
      
      // 경로 세그먼트 연속 중복 제거
      const pathParts = url.split('/').filter(p => p);
      const cleanedParts = [];
      let lastPart = '';
      for (const part of pathParts) {
        if (part !== lastPart || cleanedParts.length === 0) {
          cleanedParts.push(part);
          lastPart = part;
        }
      }
      url = '/' + cleanedParts.join('/');
      
      const response = await fetch(url, { signal });
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      // 인코딩 문제 해결: ArrayBuffer로 읽어서 UTF-8로 디코딩
      const arrayBuffer = await response.arrayBuffer();
      if (signal.aborted) return null;
      const decoder = new TextDecoder('utf-8');
      let html = decoder.decode(arrayBuffer);
      
      // HTML에 charset 메타 태그가 없으면 추가
      if (!html.match(/<meta[^>]*charset/i)) {
        html = html.replace(
          /<head([^>]*)>/i,
          '<head$1><meta charset="UTF-8">'
        );
      }
      
      return html;
    } catch (error) {
      if (signal.aborted) return null;
      console.warn(`[${MODULE_ID}] HTML 파일 읽기 실패:`, error);
      console.warn(`[${MODULE_ID}] 시도한 경로:`, filePath);
      console.warn(`[${MODULE_ID}] 전체 URL:`, url);
      return null;
    }
  }
  
  // 경로에서 파일/폴더 이름만 추출
  function getDisplayName(item) {
    // item.name이 이미 파일/폴더 이름만 포함하고 있으면 그대로 사용
    // 혹시 경로를 포함하고 있다면 마지막 부분만 추출
    if (item.name.includes('/')) {
      return item.name.split('/').pop();
    }
    return item.name;
  }
  
  // 트리 아이템 렌더링
  function renderTreeItem(item, level = 0, expandedFolders = new Set()) {
    const isExpanded = expandedFolders.has(item.path);
    const indent = level * 20;
    const displayName = getDisplayName(item);
    
    if (item.type === 'folder') {
      return `
        <div class="lichsoma-archive-tree-item lichsoma-archive-folder" data-path="${item.path}" data-level="${level}" style="padding-left: ${indent}px;">
          <div class="lichsoma-archive-item-header">
            <i class="fas ${isExpanded ? 'fa-folder-open' : 'fa-folder'}" style="margin-right: 6px;"></i>
            <span class="lichsoma-archive-item-name">${displayName}</span>
          </div>
          <div class="lichsoma-archive-folder-content" style="display: ${isExpanded ? 'block' : 'none'};">
            <!-- 하위 항목이 여기에 동적으로 추가됩니다 -->
          </div>
        </div>
      `;
    } else {
      return `
        <div class="lichsoma-archive-tree-item lichsoma-archive-file" data-path="${item.path}" data-level="${level}" style="padding-left: ${indent}px;">
          <div class="lichsoma-archive-item-header">
            <i class="fas fa-file-code" style="margin-right: 6px;"></i>
            <span class="lichsoma-archive-item-name">${displayName}</span>
          </div>
        </div>
      `;
    }
  }
  
  // 트리 렌더링
  async function renderArchiveTree(container, folderPath = getLogFolderPath(), level = 0, expandedFolders = new Set()) {
    const revision = ++treeRevision;
    const items = await browseFolder(folderPath);
    if (revision !== treeRevision || !container.isConnected) return;
    
    if (items.length === 0) {
      if (level === 0) {
        container.innerHTML = `<div class="lichsoma-archive-empty">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.NoFiles')}</div>`;
      }
      return;
    }
    
    let html = '';
    for (const item of items) {
      html += renderTreeItem(item, level, expandedFolders);
    }
    
    if (level === 0) {
      container.innerHTML = html;
      setupTreeEvents(container, expandedFolders);
    } else {
      return html;
    }
  }
  
  // 트리 이벤트 설정
  function setupTreeEvents(container, expandedFolders) {
    // 폴더 클릭 이벤트
    container.querySelectorAll('.lichsoma-archive-folder').forEach(folderEl => {
      const header = folderEl.querySelector('.lichsoma-archive-item-header');
      const content = folderEl.querySelector('.lichsoma-archive-folder-content');
      const path = folderEl.getAttribute('data-path');
      const level = parseInt(folderEl.getAttribute('data-level'));
      
      if (header && !header.dataset.listenerAdded) {
        header.dataset.listenerAdded = 'true';
        header.style.cursor = 'pointer';
        
        header.addEventListener('click', async (e) => {
          e.stopPropagation();
          
          const isExpanded = expandedFolders.has(path);
          const icon = header.querySelector('i');
          
          if (isExpanded) {
            // 접기
            expandedFolders.delete(path);
            content.style.display = 'none';
            icon.classList.remove('fa-folder-open');
            icon.classList.add('fa-folder');
          } else {
            // 펼치기
            expandedFolders.add(path);
            content.style.display = 'block';
            icon.classList.remove('fa-folder');
            icon.classList.add('fa-folder-open');
            
            // 하위 내용 로드
            if (content.children.length === 0) {
              content.innerHTML = `<div style="padding: 4px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Loading')}</div>`;
              
              const subItems = await browseFolder(path);
              if (subItems.length > 0) {
                let subHtml = '';
                for (const item of subItems) {
                  subHtml += renderTreeItem(item, level + 1, expandedFolders);
                }
                content.innerHTML = subHtml;
                
                // 재귀적으로 이벤트 설정
                setupTreeEvents(content, expandedFolders);
              } else {
                content.innerHTML = `<div style="padding: 4px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.NoFiles')}</div>`;
              }
            }
          }
        });
      }
    });
    
    // 파일 클릭 이벤트
    container.querySelectorAll('.lichsoma-archive-file').forEach(fileEl => {
      const header = fileEl.querySelector('.lichsoma-archive-item-header');
      const path = fileEl.getAttribute('data-path');
      
      if (header && !header.dataset.listenerAdded) {
        header.dataset.listenerAdded = 'true';
        header.style.cursor = 'pointer';
        
        header.addEventListener('click', async (e) => {
          e.stopPropagation();
          
          await loadArchiveFile(path, header);
        });
      }
    });
  }
  
  function setProgress(stage, name) {
    const status = archiveWindow.querySelector('.lichsoma-archive-progress');
    status.hidden = !stage;
    const label = stage ? game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.' + stage) : '';
    status.querySelector('span').textContent = stage ? label + ' · ' + name : '';
    status.querySelector('progress').setAttribute('aria-label', label);
  }

  async function loadArchiveFile(path, header) {
    if (!archiveWindow?.contains(header)) return;
    fileController?.abort();
    fileController = new AbortController();
    const { signal } = fileController;
    const name = header.querySelector('.lichsoma-archive-item-name').textContent;
    setProgress('Reading', name);
    try {
      const html = await readHtmlFile(path, signal);
      if (signal.aborted) return;
      if (!html) throw new Error('Empty or unavailable archive');
      setProgress('Rendering', name);
      // Let the stage label paint before building a potentially large srcdoc.
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (!signal.aborted) displayHtmlContent(html, signal);
    } catch (error) {
      if (signal.aborted) return;
      goBackToTree();
      ui.notifications.error(game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Error.FileFailed'));
    }
  }

  // HTML 내용 표시
  function displayHtmlContent(htmlContent, signal) {
    // 기존 표시 영역이 있으면 제거
    const existingViewer = archiveWindow?.querySelector('.lichsoma-archive-html-viewer');
    if (existingViewer) {
      existingViewer.remove();
    }
    
    // 기존 트리 숨기기
    const tree = archiveWindow?.querySelector('.lichsoma-archive-tree');
    if (tree) {
      tree.style.display = 'none';
    }
    
    // 검색 바 숨기기
    const treeSearchBar = archiveWindow?.querySelector('.lichsoma-archive-search');
    if (treeSearchBar) {
      treeSearchBar.style.display = 'none';
    }
    
    // 아카이브 창 헤더에 뒤로 가기 버튼 추가
    const windowHeader = archiveWindow?.querySelector('.lichsoma-grid-window-header');
    const controls = windowHeader?.querySelector('.lichsoma-grid-controls');
    if (controls && !controls.querySelector('.lichsoma-archive-back-btn')) {
      const backBtn = document.createElement('button');
      backBtn.className = 'lichsoma-archive-back-btn';
      backBtn.title = game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Back');
      backBtn.innerHTML = '<i class="fas fa-arrow-left"></i>';
      backBtn.addEventListener('click', () => {
        goBackToTree();
      });
      controls.insertBefore(backBtn, controls.firstChild);
    }
    
    // HTML에 스크롤바 스타일 및 검색 기능 추가
    const scrollbarStyle = `
      <style>
        * {
          scrollbar-width: thin;
          scrollbar-color: var(--color-dark-6, #4a4a4a) #1e1e1e;
        }
        *::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        *::-webkit-scrollbar-track {
          background: #1e1e1e;
        }
        *::-webkit-scrollbar-thumb {
          background-color: var(--color-dark-6, #4a4a4a);
          border-radius: 3px;
        }
        .lichsoma-search-highlight {
          background-color: rgba(255, 255, 0, 0.4);
          padding: 2px 0;
        }
        .lichsoma-search-highlight.active {
          background-color: rgba(255, 200, 0, 0.6);
        }
      </style>
    `;
    
    // 검색 기능 스크립트
    const searchScript = String.raw`
      <script>
        (function() {
          let currentMatchIndex = -1;
          let matches = [];

          function removeHighlights() {
            const parents = new Set();
            for (const group of matches) for (const mark of group) {
              if (!mark.parentNode) continue;
              parents.add(mark.parentNode);
              mark.replaceWith(...mark.childNodes);
            }
            parents.forEach(parent => parent.normalize());
            matches = [];
            currentMatchIndex = -1;
          }

          // A phrase can span script-specific fonts, emphasis and ruby base text.
          // Keep offsets in the original DOM and never join adjacent messages.
          function findMatches(query) {
            removeHighlights();
            if (!query) return;
            const escaped = Array.from(query, c => '.*+?^$()[]{}|\\'.includes(c) ? '\\' + c : c).join('');
            const pattern = new RegExp(escaped, 'giu');
            let block, text = '', pieces = [];
            function flush() {
              let cursor = 0;
              for (const hit of text.matchAll(pattern)) {
                const end = hit.index + hit[0].length;
                while (cursor < pieces.length && pieces[cursor].end <= hit.index) cursor++;
                const group = [];
                for (let i = cursor; i < pieces.length && pieces[i].start < end; i++) {
                  const {node, start, end: limit} = pieces[i];
                  group.push({node, offset: Math.max(0, hit.index - start),
                    length: Math.min(end, limit) - Math.max(start, hit.index)});
                }
                if (group.length) matches.push(group);
              }
              pieces = [];
              text = '';
            }
            // Search ruby readings separately so they do not interrupt a base phrase.
            const readings = new Map();
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const node = walker.currentNode;
              const parent = node.parentElement;
              if (!node.length || parent.closest('script,style,noscript,template,[hidden],rp')) continue;
              const rt = parent.closest('rt');
              if (rt) {
                if (!readings.has(rt)) readings.set(rt, []);
                readings.get(rt).push(node);
                continue;
              }
              const container = parent.closest('li,p,div,section,article,header,footer,button,summary,h1,h2,h3,h4,h5,h6,td,th,pre');
              if (block !== container) { flush(); block = container; }
              pieces.push({node, start: text.length, end: text.length + node.length});
              text += node.data;
            }
            flush();
            for (const nodes of readings.values()) {
              for (const node of nodes) {
                pieces.push({node, start: text.length, end: text.length + node.length});
                text += node.data;
              }
              flush();
            }
            if (readings.size) matches.sort((a,b) => {
              if (a[0].node === b[0].node) return a[0].offset - b[0].offset;
              return a[0].node.compareDocumentPosition(b[0].node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
            });
            for (let i = matches.length - 1; i >= 0; i--) {
              const group = matches[i];
              for (let j = group.length - 1; j >= 0; j--) {
                const {node, offset, length} = group[j];
                const part = offset ? node.splitText(offset) : node;
                if (length < part.length) part.splitText(length);
                const mark = document.createElement('mark');
                mark.className = 'lichsoma-search-highlight';
                part.replaceWith(mark);
                mark.appendChild(part);
                group[j] = mark;
              }
            }
          }

          function scrollToMatch(index) {
            if (!matches[index]) return;
            for (const mark of matches[currentMatchIndex] || []) mark.classList.remove('active');
            currentMatchIndex = index;
            for (const mark of matches[index]) {
              mark.classList.add('active');
              for (let p = mark.parentElement; p; p = p.parentElement) {
                if (p.tagName === 'DETAILS') p.open = true;
              }
            }
            matches[index][0].scrollIntoView({behavior:'smooth', block:'center'});
          }

          function search(query) {
            findMatches(query);
            scrollToMatch(0);
          }

          function nextMatch() {
            if (matches.length) scrollToMatch((currentMatchIndex + 1) % matches.length);
          }

          function previousMatch() {
            if (matches.length) scrollToMatch((currentMatchIndex - 1 + matches.length) % matches.length);
          }
          function postSearchState() {
            parent.postMessage({
              source: 'lichsoma-speaker-selector-archive',
              type: 'search-state',
              count: matches.length,
              current: currentMatchIndex
            }, '*');
          }

          window.addEventListener('message', event => {
            if (event.source !== parent) return;
            const data = event.data;
            if (!data || data.source !== 'lichsoma-speaker-selector-archive-parent') return;

            if (data.command === 'search') search(String(data.query || ''));
            else if (data.command === 'next') nextMatch();
            else if (data.command === 'previous') previousMatch();
            else if (data.command !== 'state') return;

            postSearchState();
          });

          postSearchState();
        })();
      </script>
    `;
    
    // HTML에 스타일 및 스크립트 추가
    let styledHtml = htmlContent;
    if (styledHtml.includes('<head>')) {
      styledHtml = styledHtml.replace('<head>', `<head>${scrollbarStyle}${searchScript}`);
    } else if (styledHtml.includes('<head ')) {
      styledHtml = styledHtml.replace(/<head([^>]*)>/, `<head$1>${scrollbarStyle}${searchScript}`);
    } else {
      styledHtml = scrollbarStyle + searchScript + styledHtml;
    }
    
    // 새 표시 영역 생성 (헤더 없이)
    const viewer = document.createElement('div');
    viewer.className = 'lichsoma-archive-html-viewer';
    
    // 검색 바 생성
    const searchBar = document.createElement('div');
    searchBar.className = 'lichsoma-archive-log-search';
    searchBar.innerHTML = `
      <input type="text" class="lichsoma-archive-log-search-input" placeholder="${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Search.PlaceholderInLog')}">
      <div class="lichsoma-archive-log-search-controls">
        <button class="lichsoma-archive-log-search-prev" title="${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Search.Previous')}">
          <i class="fas fa-chevron-up"></i>
        </button>
        <span class="lichsoma-archive-log-search-count">0/0</span>
        <button class="lichsoma-archive-log-search-next" title="${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Search.Next')}">
          <i class="fas fa-chevron-down"></i>
        </button>
      </div>
    `;
    
    // 콘텐츠 영역 생성
    const contentDiv = document.createElement('div');
    contentDiv.className = 'lichsoma-archive-viewer-content';
    
    // iframe 생성 및 HTML 내용 설정
    const iframe = document.createElement('iframe');
    // Keep the search/image scripts, but give the archive an opaque origin.
    // Do not add allow-same-origin: archived HTML must not access parent.game.
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = 'none';
    
    // srcdoc에 직접 설정
    iframe.srcdoc = styledHtml;
    
    // iframe 로드 후 검색 기능 연결
    iframe.addEventListener('load', () => {
      if (signal.aborted || !iframe.isConnected) return;
      setProgress(null);

      const searchInput = searchBar.querySelector('.lichsoma-archive-log-search-input');
      const searchPrev = searchBar.querySelector('.lichsoma-archive-log-search-prev');
      const searchNext = searchBar.querySelector('.lichsoma-archive-log-search-next');
      const searchCount = searchBar.querySelector('.lichsoma-archive-log-search-count');

      const postSearchCommand = (command, payload = {}) => {
        iframe.contentWindow?.postMessage({
          source: 'lichsoma-speaker-selector-archive-parent',
          command,
          ...payload
        }, '*');
      };

      window.addEventListener('message', event => {
        if (event.source !== iframe.contentWindow) return;
        const data = event.data;
        if (!data || data.source !== 'lichsoma-speaker-selector-archive' || data.type !== 'search-state') return;
        const count = Number(data.count) || 0;
        const current = Number(data.current);
        searchCount.textContent = count > 0 ? `${Math.max(0, current) + 1}/${count}` : '0/0';
      }, { signal });

      const updateSearch = () => {
        postSearchCommand('search', { query: searchInput?.value?.trim?.() ?? '' });
      };

      if (searchInput) {
        let searchTimeout = null;
        let isComposing = false;

        searchInput.addEventListener('compositionstart', () => {
          isComposing = true;
          clearTimeout(searchTimeout);
        }, { signal });

        searchInput.addEventListener('compositionend', () => {
          isComposing = false;
          clearTimeout(searchTimeout);
          searchTimeout = setTimeout(updateSearch, 100);
        }, { signal });

        searchInput.addEventListener('input', () => {
          if (isComposing) return;
          clearTimeout(searchTimeout);
          searchTimeout = setTimeout(updateSearch, 300);
        }, { signal });

        searchInput.addEventListener('keydown', event => {
          if (event.key !== 'Enter' || event.shiftKey) return;
          event.preventDefault();
          postSearchCommand(event.ctrlKey || event.metaKey ? 'previous' : 'next');
        }, { signal });
      }

      searchPrev?.addEventListener('click', () => postSearchCommand('previous'), { signal });
      searchNext?.addEventListener('click', () => postSearchCommand('next'), { signal });
      postSearchCommand('state');
    }, { signal, once: true });

    contentDiv.appendChild(iframe);
    viewer.appendChild(searchBar);
    viewer.appendChild(contentDiv);
    
    // 아카이브 창에 추가
    const content = archiveWindow?.querySelector('.lichsoma-archive-content');
    if (content) {
      content.appendChild(viewer);
    }
  }
  
  // 트리로 돌아가기
  function goBackToTree() {
    fileController?.abort();
    fileController = null;
    setProgress(null);
    // HTML 뷰어 제거
    const viewer = archiveWindow?.querySelector('.lichsoma-archive-html-viewer');
    if (viewer) {
      viewer.remove();
    }
    
    // 트리 다시 표시
    const tree = archiveWindow?.querySelector('.lichsoma-archive-tree');
    if (tree) {
      tree.style.display = 'block';
    }
    
    // 검색 바 다시 표시
    const treeSearchBar = archiveWindow?.querySelector('.lichsoma-archive-search');
    if (treeSearchBar) {
      treeSearchBar.style.display = 'flex';
    }
    
    // 뒤로 가기 버튼 제거
    const backBtn = archiveWindow?.querySelector('.lichsoma-archive-back-btn');
    if (backBtn) {
      backBtn.remove();
    }
  }
  
  // 아카이브 창 인스턴스 저장
  let archiveWindow = null;
  let expandedFolders = new Set();
  
  // 아카이브 창 생성
  async function createArchiveWindow() {
    // 이미 창이 있으면 닫기
    if (archiveWindow) {
      closeArchiveWindow();
      return;
    }
    
    // 메인 컨테이너 생성
    archiveWindow = document.createElement('div');
    archiveWindow.className = 'lichsoma-chat-log-archive-window';
    archiveWindow.innerHTML = `
      <div class="lichsoma-grid-window-header" style="cursor: move;">
        <h3>${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Title')}</h3>
        <div class="lichsoma-grid-controls">
          <button class="lichsoma-archive-close-btn" title="${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Close')}"><i class="fas fa-x"></i></button>
        </div>
      </div>
      <div class="lichsoma-archive-progress" role="status" hidden>
        <span></span><progress></progress>
      </div>
      <div class="lichsoma-grid-window-content">
        <div class="lichsoma-archive-content">
          <div class="lichsoma-archive-search">
            <input type="text" class="lichsoma-archive-search-input" placeholder="${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Search.Placeholder')}">
          </div>
          <div class="lichsoma-archive-tree">
            <div style="padding: 8px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Loading')}</div>
          </div>
        </div>
      </div>
    `;
    
    // body에 추가
    document.body.appendChild(archiveWindow);
    
    // 이벤트 리스너 추가
    windowController = new AbortController();
    setupArchiveWindowEvents(windowController.signal);
    setupSearchEvents();
    
    const currentWindow = archiveWindow;
    setTimeout(() => {
      if (!windowController || archiveWindow !== currentWindow) return;
      archiveWindow.classList.add('lichsoma-grid-window-open');
    }, 10);
    
    // 트리 렌더링
    const treeContainer = archiveWindow.querySelector('.lichsoma-archive-tree');
    if (treeContainer) {
      await renderArchiveTree(treeContainer, getLogFolderPath(), 0, expandedFolders);
    }
  }
  
  // 검색 이벤트 설정
  function setupSearchEvents() {
    if (!archiveWindow) return;
    
    const searchInput = archiveWindow.querySelector('.lichsoma-archive-search-input');
    
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const query = e.target.value.trim().toLowerCase();
        filterTreeItems(query);
      });
    }
  }
  
  // 접혀있는 폴더 펼치기 (재귀적)
  async function expandAllFolders(container, expandedFolders) {
    let hasNewFolders = true;
    let iterations = 0;
    const maxIterations = 100; // 무한 루프 방지
    
    // 모든 폴더가 펼쳐질 때까지 반복
    while (hasNewFolders && iterations < maxIterations) {
      iterations++;
      hasNewFolders = false;
      const folders = container.querySelectorAll('.lichsoma-archive-folder');
      
      for (const folderEl of folders) {
        const header = folderEl.querySelector('.lichsoma-archive-item-header');
        const content = folderEl.querySelector('.lichsoma-archive-folder-content');
        const path = folderEl.getAttribute('data-path');
        const level = parseInt(folderEl.getAttribute('data-level'));
        
        if (!header || !content || !path) continue;
        
        // 이미 펼쳐져 있으면 하위 항목이 로드되었는지 확인
        if (expandedFolders.has(path)) {
          // 하위 항목이 로드되지 않았으면 로드
          const noFilesLabel = game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.NoFiles');
          const hasLoadedContent = content.querySelector('.lichsoma-archive-tree-item') !== null ||
                                   content.textContent.includes(noFilesLabel);
          
          if (!hasLoadedContent) {
            content.innerHTML = `<div style="padding: 4px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Loading')}</div>`;
            
            const subItems = await browseFolder(path);
            if (subItems.length > 0) {
              let subHtml = '';
              for (const item of subItems) {
                subHtml += renderTreeItem(item, level + 1, expandedFolders);
              }
              content.innerHTML = subHtml;
              setupTreeEvents(content, expandedFolders);
            } else {
              content.innerHTML = `<div style="padding: 4px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.NoFiles')}</div>`;
            }
          }
          
          // 하위 폴더도 재귀적으로 펼치기
          await expandAllFolders(content, expandedFolders);
          continue;
        }
        
        // 폴더 펼치기
        hasNewFolders = true;
        expandedFolders.add(path);
        content.style.display = 'block';
        const icon = header.querySelector('i');
        if (icon) {
          icon.classList.remove('fa-folder');
          icon.classList.add('fa-folder-open');
        }
        
        // 하위 내용 로드 (항상 로드 확인)
        const noFilesLabel = game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.NoFiles');
        const loadingLabel = game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Loading');
        const hasContent = content.querySelector('.lichsoma-archive-tree-item') !== null ||
                          content.textContent.includes(noFilesLabel) ||
                          content.textContent.includes(loadingLabel);
        
        if (!hasContent || content.querySelector('.lichsoma-archive-tree-item') === null) {
          content.innerHTML = `<div style="padding: 4px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Loading')}</div>`;
          
          const subItems = await browseFolder(path);
          if (subItems.length > 0) {
            let subHtml = '';
            for (const item of subItems) {
              subHtml += renderTreeItem(item, level + 1, expandedFolders);
            }
            content.innerHTML = subHtml;
            
            // 재귀적으로 이벤트 설정
            setupTreeEvents(content, expandedFolders);
          } else {
            content.innerHTML = `<div style="padding: 4px; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.NoFiles')}</div>`;
          }
        }
        
        // 하위 폴더도 재귀적으로 펼치기
        await expandAllFolders(content, expandedFolders);
      }
      
      // DOM 업데이트 대기
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  
  // 모든 파일/폴더를 재귀적으로 수집 (speaker-selecter 방식 참고)
  async function collectAllItems(folderPath = getLogFolderPath(), parentPath = '') {
    const items = await browseFolder(folderPath);
    const result = [];
    
    for (const item of items) {
      const fullPath = parentPath ? `${parentPath}/${item.name}` : item.name;
      const itemWithParent = { ...item, fullPath, parentPath };
      
      if (item.type === 'folder') {
        // 폴더의 하위 항목도 재귀적으로 수집
        const subItems = await collectAllItems(item.path, fullPath);
        itemWithParent.children = subItems;
        result.push(itemWithParent);
      } else {
        result.push(itemWithParent);
      }
    }
    
    return result;
  }
  
  // 검색어로 필터링 (일치하는 항목이 있는 폴더만 포함)
  function filterItems(items, query) {
    if (!query) return items;
    
    const queryLower = query.toLowerCase();
    const filtered = [];
    
    for (const item of items) {
      if (item.type === 'file') {
        // 파일 이름으로 검색
        const name = getDisplayName(item).toLowerCase();
        if (name.includes(queryLower)) {
          filtered.push(item);
        }
      } else if (item.type === 'folder') {
        // 폴더의 하위 항목도 재귀적으로 필터링
        const filteredChildren = filterItems(item.children || [], query);
        
        // 폴더 이름으로 검색하거나, 하위 항목 중 일치하는 것이 있으면 포함
        const folderName = getDisplayName(item).toLowerCase();
        const hasMatchingChild = filteredChildren.length > 0;
        const folderMatches = folderName.includes(queryLower);
        
        if (folderMatches || hasMatchingChild) {
          const filteredItem = { ...item };
          filteredItem.children = filteredChildren;
          filtered.push(filteredItem);
        }
      }
    }
    
    return filtered;
  }
  
  // 필터링된 트리 렌더링 (폴더는 항상 펼쳐진 상태)
  function renderFilteredTree(items, level = 0) {
    let html = '';
    
    for (const item of items) {
      const indent = level * 20;
      const displayName = getDisplayName(item);
      
      if (item.type === 'folder') {
        html += `
          <div class="lichsoma-archive-tree-item lichsoma-archive-folder" data-path="${item.path}" data-level="${level}" style="padding-left: ${indent}px;">
            <div class="lichsoma-archive-item-header">
              <i class="fas fa-folder-open" style="margin-right: 6px;"></i>
              <span class="lichsoma-archive-item-name">${displayName}</span>
            </div>
            <div class="lichsoma-archive-folder-content" style="display: block;">
              ${renderFilteredTree(item.children || [], level + 1)}
            </div>
          </div>
        `;
      } else {
        html += `
          <div class="lichsoma-archive-tree-item lichsoma-archive-file" data-path="${item.path}" data-level="${level}" style="padding-left: ${indent}px;">
            <div class="lichsoma-archive-item-header">
              <i class="fas fa-file-code" style="margin-right: 6px;"></i>
              <span class="lichsoma-archive-item-name">${displayName}</span>
            </div>
          </div>
        `;
      }
    }
    
    return html;
  }
  
  // 트리 아이템 필터링 (speaker-selecter 방식 참고)
  async function filterTreeItems(query) {
    const tree = archiveWindow?.querySelector('.lichsoma-archive-tree');
    if (!tree) return;
    
    if (!query) {
      // 검색어가 없으면 원래 트리로 복원
      await renderArchiveTree(tree);
      const emptyMsg = tree.querySelector('.lichsoma-archive-search-empty');
      if (emptyMsg) {
        emptyMsg.remove();
      }
      return;
    }
    
    const revision = ++treeRevision;
    tree.innerHTML = `<div style="padding: 16px; text-align: center; color: var(--color-text-secondary);">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Loading')}</div>`;
    
    try {
      // 모든 항목 수집
      const allItems = await collectAllItems();
      if (revision !== treeRevision || !tree.isConnected) return;
      
      // 검색어로 필터링
      const filteredItems = filterItems(allItems, query);
      
      // 필터링된 트리 렌더링
      if (filteredItems.length === 0) {
        tree.innerHTML = `<div class="lichsoma-archive-search-empty">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Search.NoResults')}</div>`;
      } else {
        const html = renderFilteredTree(filteredItems);
        tree.innerHTML = html;
        
        // 이벤트 설정 (검색 결과에서도 클릭 가능하도록)
        setupTreeEvents(tree, expandedFolders);
      }
    } catch (error) {
      if (revision !== treeRevision || !tree.isConnected) return;
      console.error(`[${MODULE_ID}] 검색 중 오류:`, error);
      tree.innerHTML = `<div class="lichsoma-archive-search-empty">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Error.LoadFailed')}</div>`;
    }
  }
  
  // 아카이브 창 닫기
  function closeArchiveWindow() {
    if (!archiveWindow) return;
    fileController?.abort();
    fileController = null;
    windowController?.abort();
    windowController = null;
    const closing = archiveWindow;
    archiveWindow = null;
    expandedFolders.clear();
    closing.inert = true;
    closing.classList.remove('lichsoma-grid-window-open');
    setTimeout(() => closing.remove(), 200);
  }
  
  // 아카이브 창 이벤트 설정
  function setupArchiveWindowEvents(signal) {
    if (!archiveWindow) return;
    
    // 창 드래그 기능
    const header = archiveWindow.querySelector('.lichsoma-grid-window-header');
    let isDragging = false;
    let dragOffset = { x: 0, y: 0 };
    let animationFrameId = null;

    const handleMouseDown = (e) => {
      if (e.target.tagName === 'BUTTON' || e.target.closest('button')) {
        return;
      }
      
      isDragging = true;
      const rect = archiveWindow.getBoundingClientRect();
      archiveWindow.style.left = rect.left + 'px';
      archiveWindow.style.top = rect.top + 'px';
      archiveWindow.style.transform = 'none';
      dragOffset.x = e.clientX - rect.left;
      dragOffset.y = e.clientY - rect.top;
      
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      e.preventDefault();
    };

    const handleMouseMove = (e) => {
      if (!isDragging) return;
      
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
      
      animationFrameId = requestAnimationFrame(() => {
        const x = e.clientX - dragOffset.x;
        const y = e.clientY - dragOffset.y;
        const maxX = window.innerWidth - archiveWindow.offsetWidth;
        const maxY = window.innerHeight;
        const clampedX = Math.max(0, Math.min(x, maxX));
        const clampedY = Math.max(0, Math.min(y, maxY));
        archiveWindow.style.left = clampedX + 'px';
        archiveWindow.style.top = clampedY + 'px';
      });
    };

    const handleMouseUp = () => {
      isDragging = false;
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    if (header) {
      header.addEventListener('mousedown', handleMouseDown);
    }
    
    // 닫기 버튼
    const closeBtn = archiveWindow.querySelector('.lichsoma-archive-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => closeArchiveWindow());
    }
    
    // ESC 키로 닫기
    const handleKeydown = (e) => {
      if (e.key === 'Escape' && archiveWindow) {
        closeArchiveWindow();
        document.removeEventListener('keydown', handleKeydown);
      }
    };
    document.addEventListener('keydown', handleKeydown, { signal });
    signal.addEventListener('abort', handleMouseUp, { once: true });
  }
  
  // 아카이브 패널 열기 함수
  function openChatLogArchive() {
    createArchiveWindow();
  }

  // 설정 사이드바에 버튼 추가 함수
  function addArchiveButtonToSettings() {
    // 설정 사이드바 찾기
    const settingsSidebar = document.querySelector('section#settings.sidebar-tab');
    if (!settingsSidebar) {
      return false;
    }

    // 이미 버튼이 추가되어 있으면 중복 추가 방지
    if (settingsSidebar.querySelector('.lichsoma-chat-log-archive-btn')) {
      return true;
    }

    // 게임 설정 섹션 찾기
    const settingsSection = settingsSidebar.querySelector('section.settings');
    if (!settingsSection) {
      return false;
    }

    // 아카이브 섹션 생성
    const archiveSection = document.createElement('section');
    archiveSection.className = 'archive flexcol';
    archiveSection.innerHTML = `
      <h4 class="divider">${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Title')}</h4>
      <button type="button" class="lichsoma-chat-log-archive-btn">
        <i class="fa-solid fa-box-archive" inert=""></i> ${game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Button.OpenArchive')}
      </button>
    `;

    // 게임 설정 섹션 다음에 삽입 (도움말 및 문서 섹션 앞)
    const documentationSection = settingsSidebar.querySelector('section.documentation');
    if (documentationSection) {
      documentationSection.before(archiveSection);
    } else {
      // 도움말 섹션이 없으면 settings 섹션 다음에 추가
      settingsSection.after(archiveSection);
    }

    // 버튼 클릭 이벤트
    const button = archiveSection.querySelector('.lichsoma-chat-log-archive-btn');
    if (button) {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        openChatLogArchive();
      });
    }

    return true;
  }

  // 설정 사이드바 렌더링 시 버튼 추가
  Hooks.on('renderSidebarTab', (app, html, data) => {
    if (app.tabName === 'settings') {
      // DOM이 완전히 준비될 때까지 약간의 딜레이
      setTimeout(() => {
        addArchiveButtonToSettings();
      }, 100);
    }
  });

  function addTaskbarArchive() {
    if (!game.modules.get('lichsoma-taskbar')?.active) return;
    if (!game.user.isGM && !game.user.can('FILES_BROWSE')) return;
    const insert = () => {
      const panel = document.getElementById('taskbar-system-menu-panel');
      const macros = panel?.querySelector('.system-menu-buttons #menu-macros');
      if (!macros) return false;
      if (panel.querySelector('#menu-chat-archive')) return true;
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'menu-chat-archive';
      button.className = 'system-menu-btn';
      button.title = game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Title');
      button.innerHTML = '<i class="fa-solid fa-box-archive" aria-hidden="true"></i><span></span>';
      button.querySelector('span').textContent = game.i18n.localize('SPEAKERSELECTOR.ChatLogArchive.Menu');
      button.addEventListener('click', () => {
        if (!panel.classList.contains('hidden')) window.toggleSystemMenu?.(document.querySelector('.taskbar-logo'));
        if (!archiveWindow) openChatLogArchive();
        else (archiveWindow.querySelector('.lichsoma-archive-log-search-input') ?? archiveWindow.querySelector('.lichsoma-archive-search-input'))?.focus();
      });
      macros.after(button);
      return true;
    };
    // Taskbar creates its panel asynchronously after ready.
    if (insert()) return;
    const observer = new MutationObserver(() => {
      if (insert()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true });
    setTimeout(() => observer.disconnect(), 30000);
  }

  // 모듈 초기화 완료 시
  Hooks.once('ready', () => {
    // 로그 폴더 생성 확인
    ensureLogFolderExists();
    addTaskbarArchive();
    
    // 설정 사이드바가 이미 열려있는 경우를 대비해 버튼 추가 시도
    setTimeout(() => {
      addArchiveButtonToSettings();
    }, 500);
  });
})();
