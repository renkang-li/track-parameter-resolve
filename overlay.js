// 页面右下角实时事件浮层（Shadow DOM 隔离，支持轻吐司与迷你滚屏，按域名开启）
(function () {
  "use strict";

  if (window.top !== window || typeof Utils === "undefined") return;

  const currentHost = Utils.getHostFromUrl(location.href);
  if (!currentHost) return;

  const MAX_TOASTS = 4;
  const TOAST_DURATION = 3200;
  const TOAST_RESUME_DURATION = 1800;
  const MAX_TICKER_ITEMS = 30;
  const HOST_ID = "tpr-event-overlay-root";
  const TICKER_RECT_KEY = "tickerRect";
  const TICKER_DEFAULT_W = 300;
  const TICKER_DEFAULT_H = 220;
  const TICKER_MIN_W = 240;
  const TICKER_MIN_H = 140;
  const VIEWPORT_MARGIN = 8;
  const RESIZE_DIRS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

  let mode = "off";
  let theme = "light";
  let hostEl = null;
  let shadowRoot = null;
  let toastStack = null;
  let toastEntries = [];
  let tickerItems = [];
  let tickerMinimized = false;
  let tickerRect = null;
  let tickerCardEl = null;
  let tickerListEl = null;
  let tickerCountEl = null;
  let tickerPillCountEl = null;
  let resizeBound = false;

  const OVERLAY_CSS = `
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    :host {
      --bg-surface: #ffffff;
      --bg-header: #f6f8fa;
      --bg-code: #f6f8fa;
      --bg-hover: #f4f6f8;
      --bg-expanded: #f9fafc;
      --bg-icon-hover: #e2e8f0;
      --bg-count: #e5eaf0;
      --border: #d0d7de;
      --border-strong: #9fb0c4;
      --text-primary: #0f172a;
      --text-secondary: #475569;
      --text-muted: #57606a;
      --accent: #0550ae;
      --accent-bg: #e8f1fc;
      --accent-border: #80b3f8;
      --accent-badge-border: #c6dcf9;
      --dot-live: #10b981;
      --grip: #cbd5e1;
      --grip-hover: #64748b;
      --ok-text: #047857;
      --ok-bg: #ecfdf5;
      --ok-border: #a7f3d0;
      --err-text: #b91c1c;
      --err-bg: #fef2f2;
      --err-border: #fecaca;
      --syn-key: #0550ae;
      --syn-string: #116329;
      --syn-number: #953800;
      --syn-boolean: #6639ba;
      --syn-null: #57606a;
      --syn-punct: #57606a;
      --scroll-thumb: rgba(100, 116, 139, 0.4);
      --scroll-thumb-hover: rgba(71, 85, 105, 0.65);
      --shadow-toast: 0 4px 12px rgba(15, 23, 42, 0.12);
      --shadow-card: 0 6px 18px rgba(15, 23, 42, 0.14);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      color: var(--text-primary);
      font-size: 12px;
      line-height: 1.4;
    }
    :host([data-theme="dark"]) {
      --bg-surface: #161b22;
      --bg-header: #0d1117;
      --bg-code: #0d1117;
      --bg-hover: #1f2630;
      --bg-expanded: #1b222c;
      --bg-icon-hover: #2b313a;
      --bg-count: #21262d;
      --border: #30363d;
      --border-strong: #484f58;
      --text-primary: #e6edf3;
      --text-secondary: #c9d1d9;
      --text-muted: #8b949e;
      --accent: #58a6ff;
      --accent-bg: #12263f;
      --accent-border: #388bfd;
      --accent-badge-border: #1f4b82;
      --dot-live: #3fb950;
      --grip: #484f58;
      --grip-hover: #8b949e;
      --ok-text: #3fb950;
      --ok-bg: #122b1d;
      --ok-border: #238636;
      --err-text: #f85149;
      --err-bg: #321618;
      --err-border: #da3633;
      --syn-key: #79c0ff;
      --syn-string: #7ee787;
      --syn-number: #ffa657;
      --syn-boolean: #d2a8ff;
      --syn-null: #8b949e;
      --syn-punct: #8b949e;
      --scroll-thumb: rgba(139, 148, 158, 0.38);
      --scroll-thumb-hover: rgba(139, 148, 158, 0.65);
      --shadow-toast: 0 6px 16px rgba(1, 4, 9, 0.5);
      --shadow-card: 0 8px 24px rgba(1, 4, 9, 0.58);
    }
    ::-webkit-scrollbar {
      width: 5px;
      height: 5px;
    }
    ::-webkit-scrollbar-track {
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      background: var(--scroll-thumb);
      border-radius: 999px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: var(--scroll-thumb-hover);
    }
    ::-webkit-scrollbar-button {
      display: none;
      width: 0;
      height: 0;
    }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--dot-live);
      flex-shrink: 0;
    }
    .badge {
      flex-shrink: 0;
      font-size: 10px;
      font-weight: 600;
      color: var(--accent);
      background: var(--accent-bg);
      border: 1px solid var(--accent-badge-border);
      padding: 0 5px;
      border-radius: 999px;
      line-height: 1.5;
    }
    .time {
      font-size: 10px;
      color: var(--text-muted);
      white-space: nowrap;
      flex-shrink: 0;
      font-family: "Cascadia Code", "Consolas", "Monaco", monospace;
      font-variant-numeric: tabular-nums;
    }
    .icon-btn {
      width: 22px;
      height: 22px;
      padding: 0;
      border: 1px solid transparent;
      border-radius: 5px;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      font-family: inherit;
      font-size: 13px;
      line-height: 1;
      transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
    }
    .icon-btn:hover:not(.is-copied):not(.is-failed) {
      background: var(--bg-icon-hover);
      color: var(--text-primary);
    }
    .icon-btn .icon-check,
    .icon-btn .icon-error {
      display: none;
    }
    .icon-btn.is-copied {
      background: var(--ok-bg);
      color: var(--ok-text);
      border-color: var(--ok-border);
    }
    .icon-btn.is-copied .icon-copy { display: none; }
    .icon-btn.is-copied .icon-check { display: block; }
    .icon-btn.is-failed {
      background: var(--err-bg);
      color: var(--err-text);
      border-color: var(--err-border);
    }
    .icon-btn.is-failed .icon-copy { display: none; }
    .icon-btn.is-failed .icon-error { display: block; }

    .json-preview {
      display: none;
      margin-top: 6px;
      background: var(--bg-code);
      color: var(--syn-punct);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 10px;
      font-family: "Cascadia Code", "Consolas", "Monaco", monospace;
      font-size: 11px;
      line-height: 1.55;
      max-height: 170px;
      overflow-y: auto;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      text-align: left;
    }
    .is-expanded > .json-preview {
      display: block;
    }
    .json-preview .key { color: var(--syn-key); }
    .json-preview .string { color: var(--syn-string); }
    .json-preview .number { color: var(--syn-number); }
    .json-preview .boolean { color: var(--syn-boolean); }
    .json-preview .null { color: var(--syn-null); font-style: italic; }

    /* 轻吐司 */
    .toast-stack {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 6px;
      pointer-events: none;
    }
    .toast {
      pointer-events: auto;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 8px 7px 10px;
      min-width: 200px;
      max-width: 340px;
      box-shadow: var(--shadow-toast);
      animation: tpr-in 0.15s ease-out;
    }
    .toast.is-expanded {
      width: 340px;
      border-color: var(--accent-border);
    }
    .toast-row {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      min-width: 0;
    }
    .toast-title {
      flex: 1;
      min-width: 0;
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .toast.is-expanded .toast-title {
      color: var(--accent);
    }
    @keyframes tpr-in {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    /* 迷你滚屏卡片 */
    .ticker-card {
      pointer-events: auto;
      position: fixed;
      width: ${TICKER_DEFAULT_W}px;
      height: ${TICKER_DEFAULT_H}px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      box-shadow: var(--shadow-card);
      display: flex;
      flex-direction: column;
    }
    .ticker-card.is-interacting {
      user-select: none;
      border-color: var(--accent-border);
    }
    .ticker-card.is-interacting .ticker-list {
      pointer-events: none;
    }
    .ticker-card.hidden,
    .ticker-pill.hidden {
      display: none;
    }
    .ticker-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px 6px 10px;
      background: var(--bg-header);
      border-bottom: 1px solid var(--border);
      border-radius: 9px 9px 0 0;
      cursor: grab;
      user-select: none;
      touch-action: none;
      flex-shrink: 0;
    }
    .ticker-card.is-dragging .ticker-header {
      cursor: grabbing;
    }
    .ticker-heading {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-primary);
      min-width: 0;
    }
    .ticker-count {
      color: var(--text-secondary);
      background: var(--bg-count);
      border-radius: 999px;
      padding: 0 6px;
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      line-height: 1.6;
    }
    .ticker-actions {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .ticker-list {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 4px;
      background: var(--bg-surface);
      border-radius: 0 0 9px 9px;
    }
    .ticker-item .json-preview {
      max-height: none;
    }
    .resize-handle {
      position: absolute;
      z-index: 2;
      touch-action: none;
    }
    .resize-n { top: -3px; left: 7px; right: 7px; height: 6px; cursor: ns-resize; }
    .resize-s { bottom: -3px; left: 7px; right: 7px; height: 6px; cursor: ns-resize; }
    .resize-e { right: -3px; top: 7px; bottom: 7px; width: 6px; cursor: ew-resize; }
    .resize-w { left: -3px; top: 7px; bottom: 7px; width: 6px; cursor: ew-resize; }
    .resize-ne { top: -3px; right: -3px; width: 10px; height: 10px; cursor: nesw-resize; z-index: 3; }
    .resize-nw { top: -3px; left: -3px; width: 10px; height: 10px; cursor: nwse-resize; z-index: 3; }
    .resize-se { bottom: -3px; right: -3px; width: 10px; height: 10px; cursor: nwse-resize; z-index: 3; }
    .resize-sw { bottom: -3px; left: -3px; width: 10px; height: 10px; cursor: nesw-resize; z-index: 3; }
    .resize-se::after {
      content: "";
      position: absolute;
      right: 5px;
      bottom: 5px;
      width: 5px;
      height: 5px;
      border-right: 1.5px solid var(--grip);
      border-bottom: 1.5px solid var(--grip);
      border-bottom-right-radius: 1px;
      pointer-events: none;
    }
    .resize-se:hover::after {
      border-color: var(--grip-hover);
    }
    .ticker-empty {
      padding: 20px 8px;
      text-align: center;
      font-size: 11px;
      color: var(--text-muted);
    }
    .ticker-item {
      padding: 5px 6px 5px 8px;
      border-radius: 6px;
      border: 1px solid transparent;
    }
    .ticker-item:hover {
      background: var(--bg-hover);
    }
    .ticker-item.is-expanded {
      background: var(--bg-expanded);
      border-color: var(--accent-badge-border);
      margin: 2px 0;
    }
    .ticker-item.is-fresh {
      animation: tpr-flash 0.65s ease-out;
    }
    @keyframes tpr-flash {
      from { background: var(--accent-bg); }
      to { background: transparent; }
    }
    .ticker-row {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      min-width: 0;
    }
    .ticker-title {
      flex: 1;
      min-width: 0;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ticker-item.is-expanded .ticker-title {
      color: var(--accent);
      font-weight: 600;
    }
    .ticker-copy {
      opacity: 0;
      width: 20px;
      height: 20px;
    }
    .ticker-item:hover .ticker-copy,
    .ticker-item.is-expanded .ticker-copy,
    .ticker-copy.is-copied,
    .ticker-copy.is-failed {
      opacity: 1;
    }
    .ticker-pill {
      pointer-events: auto;
      height: 30px;
      padding: 0 11px;
      border-radius: 999px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      box-shadow: var(--shadow-toast);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-primary);
      font-family: inherit;
      font-variant-numeric: tabular-nums;
    }
    .ticker-pill:hover {
      background: var(--bg-hover);
      border-color: var(--border-strong);
    }
  `;

  function formatTime(timestamp) {
    try {
      return new Date(timestamp).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
    } catch {
      return "";
    }
  }

  function getEventMeta(request) {
    const summary = Utils.getRequestSummary(request);
    const title = summary.title || Utils.getDisplayUrl(request.url) || "track";
    const decodedItem = Utils.getPrimaryDecodedItem(request);
    const payload = decodedItem ? decodedItem.decoded : Utils.tryParseJSON(request.requestData || "");
    return { title, badge: summary.badge, decodedItem, payload };
  }

  function ensureHost() {
    if (hostEl && shadowRoot) return true;
    const mountTarget = document.documentElement || document.body;
    if (!mountTarget) return false;
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    if (theme === "dark") hostEl.setAttribute("data-theme", "dark");
    hostEl.setAttribute(
      "style",
      "all:initial;position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important;pointer-events:none!important;"
    );
    shadowRoot = hostEl.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = OVERLAY_CSS;
    shadowRoot.appendChild(style);
    mountTarget.appendChild(hostEl);
    return true;
  }

  function clearToasts() {
    toastEntries.forEach((entry) => clearTimeout(entry.timer));
    toastEntries = [];
    toastStack = null;
  }

  function unbindWindowResize() {
    if (!resizeBound) return;
    window.removeEventListener("resize", handleWindowResize);
    resizeBound = false;
  }

  function handleWindowResize() {
    if (!tickerCardEl) return;
    applyTickerRect(tickerRect || getDefaultTickerRect());
  }

  function clearTickerRefs() {
    unbindWindowResize();
    tickerCardEl = null;
    tickerListEl = null;
    tickerCountEl = null;
    tickerPillCountEl = null;
  }

  function unmount() {
    clearToasts();
    tickerItems = [];
    clearTickerRefs();
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
      shadowRoot = null;
    }
  }

  function resetBody() {
    if (!ensureHost()) return false;
    clearToasts();
    clearTickerRefs();
    while (shadowRoot.children.length > 1) {
      shadowRoot.lastChild.remove();
    }
    return true;
  }

  function buildPreviewHTML(payload, hasDecoded) {
    if (!hasDecoded && !payload) {
      return '<span class="null">无可解码内容</span>';
    }
    return Utils.syntaxHighlight(payload);
  }

  // ---- 轻吐司 ----
  function mountToastMode() {
    if (!resetBody()) return;
    toastStack = document.createElement("div");
    toastStack.className = "toast-stack";
    shadowRoot.appendChild(toastStack);
  }

  function scheduleToastDismiss(entry, delay) {
    clearTimeout(entry.timer);
    if (entry.hovered || entry.expanded) return;
    entry.timer = setTimeout(() => removeToast(entry), delay);
  }

  function removeToast(entry) {
    clearTimeout(entry.timer);
    const idx = toastEntries.indexOf(entry);
    if (idx >= 0) toastEntries.splice(idx, 1);
    entry.el.remove();
  }

  function pushToast(request) {
    if (document.hidden) return;
    if (!toastStack) mountToastMode();
    if (!toastStack) return;

    const meta = getEventMeta(request);
    const time = formatTime(request.timestamp);
    const copyText = Utils.formatJSON(meta.payload);

    // 连续相同事件合并计数
    const latest = toastEntries[toastEntries.length - 1];
    if (latest && latest.title === meta.title && !latest.expanded) {
      latest.count += 1;
      latest.request = request;
      latest.copyText = copyText;
      latest.badgeEl.textContent = `×${latest.count}`;
      latest.badgeEl.style.display = "";
      latest.timeEl.textContent = time;
      latest.previewRendered = false;
      scheduleToastDismiss(latest, TOAST_DURATION);
      return;
    }

    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `
      <div class="toast-row" title="点击展开详情">
        <span class="dot"></span>
        <span class="toast-title">${Utils.escapeHTML(meta.title)}</span>
        <span class="badge" style="${meta.badge ? "" : "display:none"}">${Utils.escapeHTML(meta.badge)}</span>
        <span class="time">${time}</span>
        <button type="button" class="icon-btn" data-role="copy" data-icon-only="true" title="复制" aria-label="复制">${Utils.COPY_ICON_HTML}</button>
        <button type="button" class="icon-btn" data-role="close" title="关闭" aria-label="关闭">×</button>
      </div>
      <div class="json-preview"></div>
    `;

    const entry = {
      el,
      title: meta.title,
      count: 1,
      request,
      copyText,
      hovered: false,
      expanded: false,
      previewRendered: false,
      timer: null,
      badgeEl: el.querySelector(".badge"),
      timeEl: el.querySelector(".time"),
      previewEl: el.querySelector(".json-preview"),
    };

    const row = el.querySelector(".toast-row");
    row.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      entry.expanded = el.classList.toggle("is-expanded");
      if (entry.expanded && !entry.previewRendered) {
        const curMeta = getEventMeta(entry.request);
        entry.previewEl.innerHTML = buildPreviewHTML(curMeta.payload, Boolean(curMeta.decodedItem));
        entry.previewRendered = true;
      }
      if (entry.expanded) clearTimeout(entry.timer);
      else scheduleToastDismiss(entry, TOAST_RESUME_DURATION);
    });

    const copyBtn = el.querySelector('[data-role="copy"]');
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      Utils.copyToClipboard(entry.copyText, copyBtn);
      scheduleToastDismiss(entry, TOAST_RESUME_DURATION);
    });

    el.querySelector('[data-role="close"]').addEventListener("click", (e) => {
      e.stopPropagation();
      removeToast(entry);
    });

    el.addEventListener("mouseenter", () => {
      entry.hovered = true;
      clearTimeout(entry.timer);
    });
    el.addEventListener("mouseleave", () => {
      entry.hovered = false;
      scheduleToastDismiss(entry, TOAST_RESUME_DURATION);
    });

    toastStack.appendChild(el);
    toastEntries.push(entry);

    while (toastEntries.length > MAX_TOASTS) {
      const oldest = toastEntries.find((item) => !item.expanded) || toastEntries[0];
      removeToast(oldest);
    }

    scheduleToastDismiss(entry, TOAST_DURATION);
  }

  // ---- 迷你滚屏卡片（支持拖动与八向缩放，自动防出屏并记忆位置尺寸） ----
  function getDefaultTickerRect() {
    const width = TICKER_DEFAULT_W;
    const height = TICKER_DEFAULT_H;
    return {
      left: Math.max(VIEWPORT_MARGIN, window.innerWidth - width - 16),
      top: Math.max(VIEWPORT_MARGIN, window.innerHeight - height - 16),
      width,
      height,
    };
  }

  function clampTickerRect(raw) {
    const vw = window.innerWidth || TICKER_DEFAULT_W + 32;
    const vh = window.innerHeight || TICKER_DEFAULT_H + 32;
    const maxW = Math.max(TICKER_MIN_W, vw - VIEWPORT_MARGIN * 2);
    const maxH = Math.max(TICKER_MIN_H, vh - VIEWPORT_MARGIN * 2);
    const width = Math.round(Math.min(Math.max(Number(raw.width) || TICKER_DEFAULT_W, TICKER_MIN_W), maxW));
    const height = Math.round(Math.min(Math.max(Number(raw.height) || TICKER_DEFAULT_H, TICKER_MIN_H), maxH));
    const left = Math.round(Math.min(Math.max(Number(raw.left) || 0, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)));
    const top = Math.round(Math.min(Math.max(Number(raw.top) || 0, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN)));
    return { left, top, width, height };
  }

  function applyTickerRect(rect) {
    if (!tickerCardEl) return;
    const clamped = clampTickerRect(rect);
    tickerCardEl.style.left = `${clamped.left}px`;
    tickerCardEl.style.top = `${clamped.top}px`;
    tickerCardEl.style.width = `${clamped.width}px`;
    tickerCardEl.style.height = `${clamped.height}px`;
    return clamped;
  }

  function saveTickerRect(rect) {
    tickerRect = rect;
    try {
      chrome.storage.local.set({ [TICKER_RECT_KEY]: rect }, () => {});
    } catch {}
  }

  function loadTickerRect() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(TICKER_RECT_KEY, (result) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          const saved = result?.[TICKER_RECT_KEY];
          if (saved && typeof saved.left === "number" && typeof saved.top === "number" && typeof saved.width === "number" && typeof saved.height === "number") {
            resolve(saved);
          } else {
            resolve(null);
          }
        });
      } catch {
        resolve(null);
      }
    });
  }

  function bindPointerSession(handleEl, startEvent, onMove, onEnd) {
    if (startEvent.button !== 0) return;
    startEvent.preventDefault();
    const pointerId = startEvent.pointerId;
    let captured = false;
    if (typeof handleEl.setPointerCapture === "function" && pointerId != null) {
      try {
        handleEl.setPointerCapture(pointerId);
        captured = true;
      } catch {}
    }
    const target = captured ? handleEl : window;
    let changed = false;

    const handleMove = (e) => {
      if (captured && e.pointerId !== pointerId) return;
      changed = true;
      onMove(e);
    };
    const handleUp = (e) => {
      if (captured && e.pointerId !== pointerId) return;
      target.removeEventListener("pointermove", handleMove);
      target.removeEventListener("pointerup", handleUp);
      target.removeEventListener("pointercancel", handleUp);
      if (captured) {
        try { handleEl.releasePointerCapture(pointerId); } catch {}
      }
      onEnd(changed);
    };

    target.addEventListener("pointermove", handleMove);
    target.addEventListener("pointerup", handleUp);
    target.addEventListener("pointercancel", handleUp);
  }

  function bindTickerDragAndResize(card) {
    const header = card.querySelector(".ticker-header");
    header.addEventListener("pointerdown", (startEvent) => {
      if (startEvent.target.closest("button")) return;
      const startRect = clampTickerRect(tickerRect || getDefaultTickerRect());
      const startX = startEvent.clientX;
      const startY = startEvent.clientY;
      let latest = startRect;
      card.classList.add("is-interacting", "is-dragging");

      bindPointerSession(
        header,
        startEvent,
        (e) => {
          latest = applyTickerRect({
            left: startRect.left + (e.clientX - startX),
            top: startRect.top + (e.clientY - startY),
            width: startRect.width,
            height: startRect.height,
          });
        },
        (changed) => {
          card.classList.remove("is-interacting", "is-dragging");
          if (changed && latest) saveTickerRect(latest);
        }
      );
    });

    header.addEventListener("dblclick", (e) => {
      if (e.target.closest("button")) return;
      tickerRect = null;
      applyTickerRect(getDefaultTickerRect());
      try { chrome.storage.local.remove(TICKER_RECT_KEY, () => {}); } catch {}
    });

    RESIZE_DIRS.forEach((dir) => {
      const handle = document.createElement("div");
      handle.className = `resize-handle resize-${dir}`;
      handle.addEventListener("pointerdown", (startEvent) => {
        const startRect = clampTickerRect(tickerRect || getDefaultTickerRect());
        const startRight = startRect.left + startRect.width;
        const startBottom = startRect.top + startRect.height;
        const startX = startEvent.clientX;
        const startY = startEvent.clientY;
        const vw = window.innerWidth || startRight + VIEWPORT_MARGIN;
        const vh = window.innerHeight || startBottom + VIEWPORT_MARGIN;
        let latest = startRect;
        card.classList.add("is-interacting");

        bindPointerSession(
          handle,
          startEvent,
          (e) => {
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            let { left, top, width, height } = startRect;

            if (dir.includes("e")) {
              width = Math.min(Math.max(startRect.width + dx, TICKER_MIN_W), vw - startRect.left - VIEWPORT_MARGIN);
            }
            if (dir.includes("s")) {
              height = Math.min(Math.max(startRect.height + dy, TICKER_MIN_H), vh - startRect.top - VIEWPORT_MARGIN);
            }
            if (dir.includes("w")) {
              width = Math.min(Math.max(startRect.width - dx, TICKER_MIN_W), startRight - VIEWPORT_MARGIN);
              left = startRight - width;
            }
            if (dir.includes("n")) {
              height = Math.min(Math.max(startRect.height - dy, TICKER_MIN_H), startBottom - VIEWPORT_MARGIN);
              top = startBottom - height;
            }

            latest = applyTickerRect({ left, top, width, height });
          },
          (changed) => {
            card.classList.remove("is-interacting");
            if (changed && latest) saveTickerRect(latest);
          }
        );
      });
      card.appendChild(handle);
    });
  }

  function mountTickerMode() {
    if (!resetBody()) return;
    tickerItems = [];

    const card = document.createElement("div");
    card.className = "ticker-card" + (tickerMinimized ? " hidden" : "");
    card.innerHTML = `
      <div class="ticker-header" title="拖动移动位置，双击恢复默认">
        <div class="ticker-heading">
          <span class="dot"></span>
          <span>Track 事件</span>
          <span class="ticker-count">0</span>
        </div>
        <div class="ticker-actions">
          <button type="button" class="icon-btn" data-role="clear" title="清屏" aria-label="清屏">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="5.5"></circle>
              <path d="M4.2 11.8l7.6-7.6"></path>
            </svg>
          </button>
          <button type="button" class="icon-btn" data-role="minimize" title="收起" aria-label="收起">−</button>
        </div>
      </div>
      <div class="ticker-list">
        <div class="ticker-empty">等待事件...</div>
      </div>
    `;

    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "ticker-pill" + (tickerMinimized ? "" : " hidden");
    pill.title = "展开事件滚屏";
    pill.innerHTML = `<span class="dot"></span><span class="ticker-pill-count">0</span>`;

    card.querySelector('[data-role="clear"]').addEventListener("click", () => {
      tickerItems = [];
      renderTickerList();
    });
    card.querySelector('[data-role="minimize"]').addEventListener("click", () => {
      tickerMinimized = true;
      card.classList.add("hidden");
      pill.classList.remove("hidden");
    });
    pill.addEventListener("click", () => {
      tickerMinimized = false;
      pill.classList.add("hidden");
      card.classList.remove("hidden");
      applyTickerRect(tickerRect || getDefaultTickerRect());
      scrollTickerToBottom();
    });

    bindTickerDragAndResize(card);

    shadowRoot.appendChild(card);
    shadowRoot.appendChild(pill);

    tickerCardEl = card;
    tickerListEl = card.querySelector(".ticker-list");
    tickerCountEl = card.querySelector(".ticker-count");
    tickerPillCountEl = pill.querySelector(".ticker-pill-count");

    applyTickerRect(tickerRect || getDefaultTickerRect());
    window.addEventListener("resize", handleWindowResize);
    resizeBound = true;

    loadTickerRect().then((saved) => {
      if (mode !== "ticker" || !tickerCardEl || !saved || tickerRect) return;
      tickerRect = saved;
      applyTickerRect(saved);
    });

    renderTickerList();

    // 首次切入滚屏时拉取当前标签页已有记录
    chrome.runtime.sendMessage({ action: "getCapturedRequests" }, (response) => {
      if (chrome.runtime.lastError || mode !== "ticker") return;
      if (Array.isArray(response?.requests) && response.requests.length > 0 && tickerItems.length === 0) {
        tickerItems = response.requests.slice(0, MAX_TICKER_ITEMS).reverse();
        renderTickerList();
      }
    });
  }

  function updateTickerCount() {
    const text = String(tickerItems.length);
    if (tickerCountEl) tickerCountEl.textContent = text;
    if (tickerPillCountEl) tickerPillCountEl.textContent = text;
  }

  function scrollTickerToBottom() {
    if (!tickerListEl) return;
    tickerListEl.scrollTop = tickerListEl.scrollHeight;
  }

  function createTickerItemEl(request, isFresh) {
    const meta = getEventMeta(request);
    const time = formatTime(request.timestamp);
    const copyText = Utils.formatJSON(meta.payload);

    const item = document.createElement("div");
    item.className = "ticker-item" + (isFresh ? " is-fresh" : "");
    item.innerHTML = `
      <div class="ticker-row" title="点击展开详情">
        <span class="ticker-title">${Utils.escapeHTML(meta.title)}</span>
        ${meta.badge ? `<span class="badge">${Utils.escapeHTML(meta.badge)}</span>` : ""}
        <span class="time">${time}</span>
        <button type="button" class="icon-btn ticker-copy" data-icon-only="true" title="复制" aria-label="复制">${Utils.COPY_ICON_HTML}</button>
      </div>
      <div class="json-preview"></div>
    `;

    let previewRendered = false;
    const previewEl = item.querySelector(".json-preview");
    item.querySelector(".ticker-row").addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      const expanded = item.classList.toggle("is-expanded");
      if (expanded && !previewRendered) {
        previewEl.innerHTML = buildPreviewHTML(meta.payload, Boolean(meta.decodedItem));
        previewRendered = true;
      }
    });

    const copyBtn = item.querySelector(".ticker-copy");
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      Utils.copyToClipboard(copyText, copyBtn);
    });

    return item;
  }

  function renderTickerList() {
    if (!tickerListEl) return;
    updateTickerCount();
    if (tickerItems.length === 0) {
      tickerListEl.innerHTML = '<div class="ticker-empty">等待事件...</div>';
      return;
    }
    tickerListEl.innerHTML = "";
    tickerItems.forEach((req) => {
      tickerListEl.appendChild(createTickerItemEl(req, false));
    });
    scrollTickerToBottom();
  }

  function pushTicker(request) {
    tickerItems.push(request);
    if (tickerItems.length > MAX_TICKER_ITEMS) {
      tickerItems = tickerItems.slice(-MAX_TICKER_ITEMS);
    }
    if (!tickerListEl) {
      mountTickerMode();
      return;
    }
    const nearBottom = tickerListEl.scrollHeight - tickerListEl.scrollTop - tickerListEl.clientHeight < 28;
    const empty = tickerListEl.querySelector(".ticker-empty");
    if (empty) empty.remove();
    tickerListEl.appendChild(createTickerItemEl(request, true));
    while (tickerListEl.children.length > MAX_TICKER_ITEMS) {
      tickerListEl.firstChild.remove();
    }
    updateTickerCount();
    if (nearBottom) scrollTickerToBottom();
  }

  // ---- 模式切换与监听 ----
  function applyMode(nextMode) {
    const normalized = Utils.normalizeOverlayMode(nextMode);
    if (normalized === mode && (mode === "off" || hostEl)) return;
    mode = normalized;
    if (mode === "off") {
      unmount();
      return;
    }
    const mountNow = () => {
      if (mode === "toast") mountToastMode();
      else if (mode === "ticker") mountTickerMode();
    };
    if (document.documentElement) {
      mountNow();
    } else {
      document.addEventListener("DOMContentLoaded", mountNow, { once: true });
    }
  }

  function applyTheme(nextTheme) {
    theme = Utils.normalizeTheme(nextTheme);
    if (!hostEl) return;
    if (theme === "dark") hostEl.setAttribute("data-theme", "dark");
    else hostEl.removeAttribute("data-theme");
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.action !== "newRequest" || !message.request) return;
    if (mode === "toast") pushToast(message.request);
    else if (mode === "ticker") pushTicker(message.request);
  });

  chrome.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes[Utils.OVERLAY_MODE_STORAGE_KEY]) {
      const nextMap = changes[Utils.OVERLAY_MODE_STORAGE_KEY].newValue || {};
      applyMode(nextMap[currentHost]);
    }
    if (changes[Utils.THEME_STORAGE_KEY]) {
      applyTheme(changes[Utils.THEME_STORAGE_KEY].newValue);
    }
  });

  Utils.loadOverlayConfig(currentHost).then(({ theme: savedTheme, mode: savedMode }) => {
    applyTheme(savedTheme);
    applyMode(savedMode);
  });
})();
