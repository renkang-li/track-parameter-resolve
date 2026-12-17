try {
  const cachedTheme = localStorage.getItem("tpr_theme");
  if (cachedTheme === "dark") document.documentElement.dataset.theme = "dark";
} catch {}

let capturedRequests = [];
let selectedRequestId = null;
let requestOrder = Utils.DEFAULT_REQUEST_ORDER;
let hasChangedOrder = false;
let searchQuery = "";
let currentTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
const currentTabId = chrome.devtools.inspectedWindow.tabId;

document.addEventListener("DOMContentLoaded", function () {
  const refreshBtn = document.getElementById("refreshBtn");
  const clearBtn = document.getElementById("clearBtn");
  const requestsList = document.getElementById("requestsList");
  const detailsPanel = document.getElementById("detailsPanel");
  const statusText = document.getElementById("statusText");
  const sortButtons = document.querySelectorAll(".sort-option");
  const searchInput = document.getElementById("searchInput");
  const searchClearBtn = document.getElementById("searchClearBtn");
  const themeButtons = document.querySelectorAll(".theme-option");

  const EMPTY_ICON_SVG = `
    <svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"></path>
      <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.4"></path>
      <circle cx="12" cy="12" r="2"></circle>
      <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.4"></path>
      <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"></path>
    </svg>
  `;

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

  updateThemeUI(currentTheme);
  refreshBtn.addEventListener("click", refreshRequests);
  clearBtn.addEventListener("click", clearRequests);
  sortButtons.forEach((btn) => {
    btn.addEventListener("click", () => handleChangeOrder(btn.getAttribute("data-order")));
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

  Utils.loadTheme().then(updateThemeUI).catch(console.error);
  Utils.loadRequestOrder()
    .then((savedOrder) => {
      if (!hasChangedOrder) {
        requestOrder = savedOrder;
        updateSortButtons();
        if (capturedRequests.length > 0) displayRequests();
      }
    })
    .catch(console.error);

  try { chrome.runtime.sendMessage({ action: "startCapture" }); } catch (e) {}
  refreshRequests();

  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "newRequest" && request.tabId === currentTabId) {
      addRequest(request.request);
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
    if (changes[Utils.THEME_STORAGE_KEY]) {
      updateThemeUI(Utils.normalizeTheme(changes[Utils.THEME_STORAGE_KEY].newValue));
    }
  });

  async function refreshRequests() {
    try {
      const response = await chrome.runtime.sendMessage({ action: "getCapturedRequests", tabId: currentTabId });
      if (response?.requests) {
        capturedRequests = response.requests;
        if (selectedRequestId !== null && !capturedRequests.some((r) => r.id === selectedRequestId)) {
          selectedRequestId = null;
          detailsPanel.innerHTML = '<div class="no-selection">选择左侧请求查看详情</div>';
        }
        const matched = displayRequests();
        updateStatus(matched);
        updateClearButton();
      }
    } catch (error) {
      console.error("获取请求失败:", error);
      statusText.textContent = "获取请求失败";
    }
  }

  async function clearRequests() {
    if (capturedRequests.length === 0) return;
    try {
      await chrome.runtime.sendMessage({ action: "clearRequests", tabId: currentTabId });
      capturedRequests = [];
      selectedRequestId = null;
      displayRequests();
      detailsPanel.innerHTML = '<div class="no-selection">选择左侧请求查看详情</div>';
      updateStatus(0);
      updateClearButton();
    } catch (error) {
      console.error("清空请求失败:", error);
    }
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

  function getVisibleRequests() {
    const ordered = Utils.getOrderedRequests(capturedRequests, requestOrder);
    if (!searchQuery.trim()) return ordered;
    return ordered.filter((req) => Utils.matchesSearch(req, searchQuery));
  }

  function addRequest(request) {
    capturedRequests.unshift(request);
    if (Utils.matchesSearch(request, searchQuery)) {
      if (requestsList.querySelector(".empty-state")) requestsList.innerHTML = "";
      const item = createRequestListItem(request);
      if (requestOrder === "newest-first") {
        requestsList.prepend(item);
      } else {
        requestsList.appendChild(item);
      }
    }
    updateStatus();
    updateClearButton();
  }

  function updateStatus(matchedCount) {
    const total = capturedRequests.length;
    if (total === 0) {
      statusText.textContent = "Track API 解码器";
      return;
    }
    if (searchQuery.trim()) {
      const matched = typeof matchedCount === "number" ? matchedCount : getVisibleRequests().length;
      statusText.textContent = `匹配 ${matched} / ${total} 个请求`;
      return;
    }
    statusText.textContent = `已捕获 ${total} 个请求`;
  }

  function renderEmptyState(message) {
    requestsList.innerHTML = `
      <div class="empty-state">
        ${EMPTY_ICON_SVG}
        <div class="empty-text">${Utils.escapeHTML(message)}</div>
      </div>
    `;
  }

  function displayRequests() {
    if (capturedRequests.length === 0) {
      renderEmptyState("等待请求...");
      return 0;
    }
    const visible = getVisibleRequests();
    if (visible.length === 0) {
      renderEmptyState("未找到匹配的请求");
      return 0;
    }
    const fragment = document.createDocumentFragment();
    visible.forEach((req) => {
      fragment.appendChild(createRequestListItem(req));
    });
    requestsList.innerHTML = "";
    requestsList.appendChild(fragment);
    return visible.length;
  }

  function createRequestListItem(request) {
    const div = document.createElement("div");
    div.className = "request-item" + (request.id === selectedRequestId ? " selected" : "");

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

    div.innerHTML = `
      <div class="request-top">
        <div class="request-title-wrap">
          <div class="request-title" title="${Utils.escapeHTML(title)}">${Utils.escapeHTML(title)}</div>
          ${summary.badge ? `<span class="request-badge">${Utils.escapeHTML(summary.badge)}</span>` : ""}
        </div>
        <div class="request-time">${time}</div>
      </div>
      ${subtitle ? `<div class="request-subtitle" title="${Utils.escapeHTML(request.url)}">${Utils.escapeHTML(subtitle)}</div>` : ""}
    `;

    div.addEventListener("click", () => {
      selectedRequestId = request.id;
      document.querySelectorAll(".request-item").forEach((item) => item.classList.remove("selected"));
      div.classList.add("selected");
      showRequestDetails(request);
    });

    return div;
  }

  function showRequestDetails(request) {
    const decodedItem = Utils.getPrimaryDecodedItem(request);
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

    html += `
      <div class="section">
        <div class="section-header">
          <div class="section-title">请求信息</div>
        </div>
        <div class="meta-grid">
          <div class="meta-label">方法</div>
          <div class="meta-value">${Utils.escapeHTML(request.method)}</div>
          <div class="meta-label">时间</div>
          <div class="meta-value">${Utils.escapeHTML(new Date(request.timestamp).toLocaleString("zh-CN"))}</div>
          <div class="meta-label">地址</div>
          <div class="meta-value">${Utils.escapeHTML(request.url)}</div>
        </div>
      </div>
    `;

    detailsPanel.innerHTML = html;
    const decodedCopyBtn = detailsPanel.querySelector('.copy-btn[data-copy-kind="decoded"]');
    if (decodedCopyBtn && decodedItem) {
      decodedCopyBtn.addEventListener("click", () => {
        Utils.copyToClipboard(Utils.formatJSON(decodedItem.decoded), decodedCopyBtn);
      });
    }

    const rawDetails = detailsPanel.querySelector(".raw-details");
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
        rawCopyBtn.addEventListener("click", () => {
          Utils.copyToClipboard(Utils.formatJSON(Utils.tryParseJSON(request.requestData)), rawCopyBtn);
        });
      }
    }
  }
});
