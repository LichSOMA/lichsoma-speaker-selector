// Same standalone entry in independently installable modules. Share observers in a world.
const key = Symbol.for("lichsoma.imageQuality.v1");
const targets = [
  ".llp", ".lichsoma-taskbar-hotbar", ".llp-boards", ".bc-crop", ".lp-screen", ".lp-pin-card",
  ".journal-entry[data-laj-managed]", "[data-laj-skin]", ".lichsoma-ordem-hud",
  ".lichsoma-chat-portrait-container", ".lichsoma-speaker-selector", ".lichsoma-emotion-option",
  ".lichsoma-emotion-manager-item", ".lichsoma-speaker-backstage-container", "#lichsoma-stage-overlay",
  ".lichsoma-standing-manager-app", ".lichsoma-smartphone-container", ".smartphone-screen",
  ".id-card-portrait", ".lichsoma-id-card-chat-share", ".community-app-container",
  ".lichsoma-retro-pc-com-terminal-window", ".retro-pc-com-attachment-preview", "#taskbar-screen-panel"
].join(",");
const individual = ".lichsoma-chat-portrait-token-preview,.screen-actor-image,.screen-macro-image,.screen-journal-image,.lichsoma-shop-actor-select-img,.lichsoma-chat-portrait,.retro-pc-com-chat-image";

// Inspect only cached headers. Never download a second copy or flatten animated art.
async function still(src) {
  if (/\.jpe?g(?:[?#]|$)/i.test(src)) return true;
  let stream;
  try {
    const response = await fetch(src, {mode:"same-origin",cache:"only-if-cached"});
    if (!response.ok) return false;
    stream = response.body.getReader();
    const bytes = new Uint8Array(65536), view = new DataView(bytes.buffer);
    let length = 0, offset = 8;
    while (length < bytes.length) {
      const {done,value} = await stream.read();
      if (done) break;
      const part = value.subarray(0,bytes.length-length);
      bytes.set(part,length);
      length += part.length;
      if (length < 21) continue;
      if (view.getUint32(8) === 0x57454250) { // WEBP
        return view.getUint32(12) !== 0x56503858 || !(bytes[20] & 2);
      }
      if (view.getUint32(0) !== 0x89504e47) return false;
      while (offset+8 <= length) {
        const chunk = view.getUint32(offset+4);
        if (chunk === 0x6163544c) return false; // acTL precedes IDAT
        if (chunk === 0x49444154) return true;
        offset += 12 + view.getUint32(offset);
      }
    }
  } catch { /* Cache disabled, cross-origin or unavailable: keep the native image. */ }
  finally { stream?.cancel().catch(()=>{}); }
  return false;
}

async function shrink(img,width,height) {
  // Exact 2:1 passes average neighbouring samples. Limit intermediate memory.
  let factor=1;
  while (factor<4 && width*factor*2<=img.naturalWidth && width*height*factor*factor<=600000) factor*=2;
  let source = img;
  for (let n=factor;n>=1;n/=2) {
    const surface = new OffscreenCanvas(width*n,height*n);
    const ctx = surface.getContext("2d");
    ctx.imageSmoothingQuality=n===factor?"high":"low";
    ctx.drawImage(source,0,0,width*n,height*n);
    if (source!==img) source.width=0;
    source = surface;
  }
  return source.convertToBlob({type:"image/png"});
}

function install(root) {
  const sheet = new CSSStyleSheet();
  root.adoptedStyleSheets = [...root.adoptedStyleSheets,sheet];
  const items = new WeakMap(), active = new Set(), pending = new Set();
  let sequence=0, running=0;
  function release(img,state) {
    if (!state.url) return;
    const i=Array.prototype.indexOf.call(sheet.cssRules,state.rule);
    if (i>=0) sheet.deleteRule(i);
    img.removeAttribute("data-ls-raster");
    URL.revokeObjectURL(state.url);
    state.url=state.rule=null;
    state.width=0;
  }
  function stop(img) {
    const state=items.get(img);
    if (!state) return;
    state.generation++;
    state.zoom?.disconnect();
    clearTimeout(state.timer);
    pending.delete(img);
    active.delete(img);
    release(img,state);
    sizes.unobserve(img);
    visibility.unobserve(img);
    items.delete(img);
  }
  async function render(img) {
    const state=items.get(img);
    if (!state || !img.isConnected || !img.complete || !active.has(img)) return;
    const generation=state.generation, src=img.currentSrc;
    const {naturalWidth:w,naturalHeight:h}=img, rect=img.getBoundingClientRect();
    const style=getComputedStyle(img);
    if (!w || !h || !rect.width || !rect.height || style.imageRendering!=="auto" || style.objectFit==="none") return release(img,state);
    const fit=["contain","scale-down"].includes(style.objectFit)?Math.min:Math.max;
    const scale=fit(rect.width/w,rect.height/h)*devicePixelRatio;
    const width=Math.max(1,Math.round(w*scale)), height=Math.max(1,Math.round(h*scale));
    if (scale>=.8 || width*height>2400000 || Math.max(width,height)>4096) return release(img,state);
    if (state.width && Math.abs(width-state.width)<=1) return;
    if (width>state.width*1.3) release(img,state);
    const stale=()=>items.get(img)!==state || state.generation!==generation || img.currentSrc!==src || !img.isConnected;
    state.static ??= still(src);
    if (!await state.static || stale()) return;
    const blob=await shrink(img,width,height);
    if (stale()) return;
    release(img,state);
    const id=String(++sequence);
    state.url=URL.createObjectURL(blob);
    state.width=width;
    // Preserve src, intrinsic size, crop, click targets and the original used by zoom.
    const css='img[data-ls-raster="'+id+'"] {content:image-set(url("'+state.url+'") '+(width/w)+'x)}';
    state.rule=sheet.cssRules[sheet.insertRule(css,sheet.cssRules.length)];
    img.dataset.lsRaster=id;
  }
  function drain() {
    if (running>=2 || !pending.size) return;
    const img=pending.values().next().value;
    pending.delete(img);
    running++;
    render(img).catch(()=>{}).finally(()=>{running--;drain()});
  }
  function schedule(img,delay=60) {
    const state=items.get(img);
    if (!state || !active.has(img)) return;
    state.generation++;
    clearTimeout(state.timer);
    state.timer=setTimeout(()=>{pending.add(img);drain()},delay);
  }
  const sizes=new ResizeObserver(entries=>{for (const {target} of entries) schedule(target)});
  const visibility=new IntersectionObserver(entries=>{
    for (const {target:img,isIntersecting} of entries) {
      const state=items.get(img);
      if (!state) continue;
      if (!img.isConnected) {stop(img);continue}
      if (isIntersecting) {
        active.add(img);
        schedule(img);
      } else {
        active.delete(img);
        state.generation++;
        clearTimeout(state.timer);
        state.timer=setTimeout(()=>release(img,state),500);
      }
    }
  },{rootMargin:"80px"});
  function watch(img) {
    if (!(img instanceof HTMLImageElement)) return;
    stop(img);
    if (root===document && !img.matches(individual) && !img.closest(targets)) return;
    img.removeAttribute("data-ls-raster");
    if (!img.isConnected || !img.naturalWidth || img.style.content || img.isContentEditable || img.closest("prose-mirror,.ProseMirror,.llp-pin-photo-view,.lp-bleed") ||
        !/\.(jpe?g|png|webp)(?:[?#]|$)/i.test(img.currentSrc) || new URL(img.currentSrc).origin!==location.origin) return;
    const state={generation:0};
    items.set(img,state);
    state.zoom=new MutationObserver(records=>{
      if (records.some(r=>r.attributeName==="src" || r.attributeName==="srcset")) { stop(img);return; }
      schedule(img,130);
    });
    state.zoom.observe(img,{attributes:true,attributeFilter:["src","srcset","style"]});
    const frame=img.closest("#lichsoma-landing-surface,.bc-plane");
    if (frame) state.zoom.observe(frame,{attributes:true,attributeFilter:["style"]});
    sizes.observe(img);
    visibility.observe(img);
  }
  root.addEventListener("load",e=>watch(e.target),true);
  root.addEventListener("error",e=>stop(e.target),true);
  for (const img of root.querySelectorAll("img")) if (img.complete) watch(img);
  if (root===document) window.addEventListener("resize",()=>{for (const img of active) schedule(img,120)});
}

if (!globalThis[key] && typeof document!=="undefined" && globalThis.OffscreenCanvas && globalThis.IntersectionObserver && globalThis.ResizeObserver && document.adoptedStyleSheets) {
  globalThis[key]=install;
  install(document);
}
