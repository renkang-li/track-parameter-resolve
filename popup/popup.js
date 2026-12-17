try {
  const cachedTheme = localStorage.getItem("tpr_theme");
  if (cachedTheme === "dark") document.documentElement.dataset.theme = "dark";
} catch {}

document.addEventListener("DOMContentLoaded", function () {
  const clearBtn = document.getElementById("clearBtn");
  const status = document.getElementById("status");
  const statusText = document.getElementById("statusText");
  const requestsList = document.getElementById("requestsList");
  const sortButtons = document.querySelectorAll(".sort-option");
  const searchInput = document.getElementById("searchInput");
  const searchClearBtn = document.getElementById("searchClearBtn");
  const overlayControl = document.getElementById("overlayControl");
  const overlayButtons = document.querySelectorAll(".overlay-option");
  const overlayBadge = document.getElementById("overlayBadge");
  const themeButtons = document.querySelectorAll(".theme-option");
  const settingsWrap = document.getElementById("settingsWrap");
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsPopover = document.getElementById("settingsPopover");
  const settingsHost = document.getElementById("settingsHost");

  let currentTabId = null;
  let currentHost = "";
  let currentOverlayMode = "off";
  let currentTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  let capturedRequests = [];
  let requestOrder = Utils.DEFAULT_REQUEST_ORDER;
  let hasChangedOrder = false;
  let searchQuery = "";
  const expandedIds = new Set();

  const EMPTY_ICON_SVG = `
    <svg class="no-requests-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"></path>
      <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.4"></path>
      <circle cx="12" cy="12" r="2"></circle>
      <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.4"></path>
      <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"></path>
    </svg>
  `;

  const CHEVRON_SVG = `
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M6 4l4 4-4 4"></path>
    </svg>
  `;

  function setSettingsOpen(open) {
    settingsPopover.classList.toggle("is-open", open);
    settingsBtn.classList.toggle("is-open", open);
    settingsBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsPopover.classList.contains("is-open"));
  });
  overlayBadge.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(true);
  });
  document.addEventListener("click", (e) => {
    if (!settingsPopover.classList.contains("is-open")) return;
    if (!settingsWrap.contains(e.target) && e.target !== overlayBadge) {
      setSettingsOpen(false);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && settingsPopover.classList.contains("is-open")) {
      setSettingsOpen(false);
      settingsBtn.focus();
    }
  });

  updateThemeUI(currentTheme);
  init();
  clearBtn.addEventListener("click", clearRequests);
  overlayButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!currentHost || btn.disabled) return;
      const nextMode = Utils.normalizeOverlayMode(btn.getAttribute("data-mode"));
      if (nextMode === currentOverlayMode) return;
      updateOverlayUI(nextMode);
      try {
        await Utils.saveOverlayMode(currentHost, nextMode);
      } catch (error) {
        console.error("保存浮层提示设置失败:", error);
      }
    });
  });
  themeButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nextTheme = Utils.normalizeTheme(btn.getAttribute("data-theme-value"));
      if (nextTheme === currentTheme) return;
      updateThemeUI(nextTheme);
      try {
        await Utils.saveTheme(nextTheme);
      } catch (error) {
        console.error("保存主题偏好失败:", error);
      }
    });
  });
  sortButtons.forEach((btn) => {
    btn.addEventListener("click", () => handleChangeOrder(btn.getAttribute("data-order")));
  });
  const debouncedFilter = Utils.debounce(() => {
    const matched = displayRequests();
    updateStatus(matched);
  }, 120);

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    searchClearBtn.classList.toggle("visible", searchQuery.length > 0);
    debouncedFilter();
  });
  searchClearBtn.addEventListener("click", () => {
    debouncedFilter.cancel();
    searchInput.value = "";
    searchQuery = "";
    searchClearBtn.classList.remove("visible");
    const matched = displayRequests();
    updateStatus(matched);
    searchInput.focus();
  });

  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "newRequest" && request.tabId === currentTabId) {
      addRequestToUI(request.request);
    }
  });

  chrome.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes[Utils.REQUEST_ORDER_STORAGE_KEY]) {
      const nextValue = changes[Utils.REQUEST_ORDER_STORAGE_KEY].newValue;
      const nextOrder = nextValue === "newest-first" ? "newest-first" : Utils.DEFAULT_REQUEST_ORDER;
      if (nextOrder !== requestOrder) {
        hasChangedOrder = true;
        requestOrder = nextOrder;
        updateSortButtons();
        displayRequests();
      }
    }
    if (currentHost && changes[Utils.OVERLAY_MODE_STORAGE_KEY]) {
      const nextMap = changes[Utils.OVERLAY_MODE_STORAGE_KEY].newValue || {};
      updateOverlayUI(Utils.normalizeOverlayMode(nextMap[currentHost]));
    }
    if (changes[Utils.THEME_STORAGE_KEY]) {
      updateThemeUI(Utils.normalizeTheme(changes[Utils.THEME_STORAGE_KEY].newValue));
    }
  });

  function updateOverlayUI(mode) {
    currentOverlayMode = mode;
    overlayButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-mode") === mode);
    });
    if (mode === "toast" || mode === "ticker") {
      overlayBadge.textContent = mode === "toast" ? "吐司" : "滚屏";
      overlayBadge.title = `当前域名已开启${overlayBadge.textContent}浮层，点击设置`;
      overlayBadge.classList.remove("hidden");
    } else {
      overlayBadge.classList.add("hidden");
    }
  }

  function updateThemeUI(theme) {
    currentTheme = theme;
    if (theme === "dark") {
      document.documentElement.dataset.theme = "dark";
    } else {
      delete document.documentElement.dataset.theme;
    }
    try { localStorage.setItem("tpr_theme", theme); } catch {}
    themeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-theme-value") === theme);
    });
  }

  async function init() {
    try {
      const [[tab], savedOrder, savedTheme] = await Promise.all([
        chrome.tabs.query({ active: true, currentWindow: true }),
        Utils.loadRequestOrder(),
        Utils.loadTheme(),
      ]);
      updateThemeUI(savedTheme);
      if (!hasChangedOrder) {
        requestOrder = savedOrder;
        updateSortButtons();
      }
      if (!tab?.id) return;
      currentTabId = tab.id;
      currentHost = Utils.getHostFromUrl(tab.url);
      if (currentHost) {
        const savedOverlayMode = await Utils.loadOverlayMode(currentHost);
        updateOverlayUI(savedOverlayMode);
        settingsHost.textContent = currentHost;
        settingsHost.title = currentHost;
        overlayControl.title = `仅对 ${currentHost} 生效`;
        overlayButtons.forEach((btn) => { btn.disabled = false; });
      } else {
        settingsHost.textContent = "不支持";
        settingsHost.title = "当前页面不支持浮层提示";
        overlayControl.title = "当前页面不支持浮层提示";
        overlayButtons.forEach((btn) => { btn.disabled = true; });
      }
    } catch (error) {
      console.error("初始化失败:", error);
      return;
    }

    try {
      const response = await chrome.runtime.sendMessage({
        action: "getCapturedRequests",
        tabId: currentTabId,
      });
      if (response?.requests?.length > 0) {
        capturedRequests = response.requests;
        const matched = displayRequests();
        updateStatus(matched);
      } else {
        updateStatus(0);
      }
    } catch (error) {
      console.error("获取请求失败:", error);
    }

    try {
      await chrome.runtime.sendMessage({ action: "startCapture" });
    } catch (error) {
      console.error("开始捕获失败:", error);
    }

    updateClearButton();
  }

  function updateSortButtons() {
    sortButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-order") === requestOrder);
    });
  }

  function updateClearButton() {
    clearBtn.disabled = capturedRequests.length === 0;
  }

  async function handleChangeOrder(nextOrder) {
    if (!nextOrder || requestOrder === nextOrder) return;
    hasChangedOrder = true;
    requestOrder = nextOrder;
    updateSortButtons();
    displayRequests();
    try {
      await Utils.saveRequestOrder(nextOrder);
    } catch (error) {
      console.error("保存排序偏好失败:", error);
    }
  }

  async function clearRequests() {
    if (currentTabId === null || capturedRequests.length === 0) return;
    try {
      await chrome.runtime.sendMessage({ action: "clearRequests", tabId: currentTabId });
      capturedRequests = [];
      expandedIds.clear();
      displayRequests();
      updateStatus(0);
      updateClearButton();
    } catch (error) {
      console.error("清空请求失败:", error);
    }
  }

  function getVisibleRequests() {
    const ordered = Utils.getOrderedRequests(capturedRequests, requestOrder);
    if (!searchQuery.trim()) return ordered;
    return ordered.filter((req) => Utils.matchesSearch(req, searchQuery));
  }

  function updateStatus(matchedCount) {
    const total = capturedRequests.length;
    if (total === 0) {
      statusText.textContent = "监控中";
      status.title = "监控中...";
      return;
    }
    if (searchQuery.trim()) {
      const matched = typeof matchedCount === "number" ? matchedCount : getVisibleRequests().length;
      statusText.textContent = `${matched}/${total}`;
      status.title = `匹配 ${matched} / ${total} 个请求`;
      return;
    }
    statusText.textContent = `${total} 条`;
    status.title = `已捕获 ${total} 个请求`;
  }

  function renderEmptyState(message) {
    requestsList.innerHTML = `
      <div class="no-requests">
        ${EMPTY_ICON_SVG}
        <div class="empty-state">${Utils.escapeHTML(message)}</div>
      </div>
    `;
  }

  function displayRequests() {
    if (capturedRequests.length === 0) {
      renderEmptyState("等待 /api/statistics/v2/track 请求...");
      return 0;
    }
    const visible = getVisibleRequests();
    if (visible.length === 0) {
      renderEmptyState("未找到匹配的请求");
      return 0;
    }
    const fragment = document.createDocumentFragment();
    visible.forEach((req) => {
      fragment.appendChild(createRequestElement(req));
    });
    requestsList.innerHTML = "";
    requestsList.appendChild(fragment);
    return visible.length;
  }

  function addRequestToUI(request) {
    capturedRequests.unshift(request);
    if (Utils.matchesSearch(request, searchQuery)) {
      if (requestsList.querySelector(".no-requests")) requestsList.innerHTML = "";
      const item = createRequestElement(request);
      if (requestOrder === "newest-first") {
        requestsList.prepend(item);
      } else {
        requestsList.appendChild(item);
      }
    }
    updateStatus();
    updateClearButton();
  }

  function createRequestElement(request) {
    const div = document.createElement("div");
    const isExpanded = expandedIds.has(request.id);
    div.className = "request-item" + (isExpanded ? " expanded" : "");

    const date = new Date(request.timestamp);
    const time = date.toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const displayUrl = Utils.getDisplayUrl(request.url);
    const summary = Utils.getRequestSummary(request);
    const title = summary.title || displayUrl;
    const subtitle = summary.title && summary.title !== displayUrl ? displayUrl : "";
    const decodedItem = Utils.getPrimaryDecodedItem(request);

    div.innerHTML = `
      <div class="request-header">
        <div class="request-info">
          <div class="request-title-row">
            <span class="request-title" title="${Utils.escapeHTML(title)}">${Utils.escapeHTML(title)}</span>
            ${summary.badge ? `<span class="request-badge">${Utils.escapeHTML(summary.badge)}</span>` : ""}
          </div>
          ${subtitle ? `<div class="request-subtitle" title="${Utils.escapeHTML(request.url)}">${Utils.escapeHTML(subtitle)}</div>` : ""}
        </div>
        <div class="request-meta">
          <div class="request-time">${time}</div>
          <div class="expand-icon">${CHEVRON_SVG}</div>
        </div>
      </div>
      <div class="request-details${isExpanded ? " show" : ""}"></div>
    `;

    const details = div.querySelector(".request-details");
    let detailsRendered = false;

    const renderDetailsIfNeeded = () => {
      if (detailsRendered) return;
      detailsRendered = true;
      details.innerHTML = createRequestDetailsHTML(request, decodedItem);

      const decodedCopyBtn = details.querySelector('.copy-btn[data-copy-kind="decoded"]');
      if (decodedCopyBtn && decodedItem) {
        decodedCopyBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          Utils.copyToClipboard(Utils.formatJSON(decodedItem.decoded), decodedCopyBtn);
        });
      }

      const rawDetails = details.querySelector(".raw-details");
      if (rawDetails && request.requestData) {
        let rawRendered = false;
        const rawViewer = rawDetails.querySelector(".raw-viewer");
        rawDetails.addEventListener("toggle", () => {
          if (!rawDetails.open || rawRendered) return;
          rawRendered = true;
          rawViewer.innerHTML = Utils.syntaxHighlight(Utils.tryParseJSON(request.requestData));
        });
        const rawCopyBtn = rawDetails.querySelector('.copy-btn[data-copy-kind="raw"]');
        if (rawCopyBtn) {
          rawCopyBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            Utils.copyToClipboard(Utils.formatJSON(Utils.tryParseJSON(request.requestData)), rawCopyBtn);
          });
        }
      }
    };

    if (isExpanded) renderDetailsIfNeeded();

    const header = div.querySelector(".request-header");
    header.addEventListener("click", () => {
      const expanded = details.classList.toggle("show");
      div.classList.toggle("expanded", expanded);
      if (expanded) {
        expandedIds.add(request.id);
        renderDetailsIfNeeded();
      } else {
        expandedIds.delete(request.id);
      }
    });

    return div;
  }

  function createRequestDetailsHTML(request, decodedItem) {
    let html = "";
    if (decodedItem) {
      const showTitle = !Utils.isDefaultDataField(decodedItem);
      const sectionTitle = showTitle ? Utils.getDecodedSectionTitle(decodedItem) : "";
      html += `
        <div class="section">
          ${showTitle ? `<div class="section-header"><div class="section-title">${Utils.escapeHTML(sectionTitle)}</div></div>` : ""}
          <div class="code-block">
            <button type="button" class="copy-btn" data-copy-kind="decoded" data-icon-only="true" title="复制" aria-label="复制">${Utils.COPY_ICON_HTML}</button>
            <div class="json-viewer">${Utils.syntaxHighlight(decodedItem.decoded)}</div>
          </div>
        </div>
      `;
    } else {
      html += `<div class="section"><div class="empty-field">未找到可解码的字段</div></div>`;
    }
    if (request.requestData) {
      html += `
        <div class="section">
          <details class="raw-details">
            <summary>查看原始请求载荷</summary>
            <div class="code-block">
              <button type="button" class="copy-btn" data-copy-kind="raw" data-icon-only="true" title="复制原始载荷" aria-label="复制原始载荷">${Utils.COPY_ICON_HTML}</button>
              <div class="json-viewer raw-viewer"></div>
            </div>
          </details>
        </div>
      `;
    }
    return html;
  }
});
