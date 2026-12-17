// 后台脚本 - 拦截网络请求
importScripts("utils.js");

let capturedRequestsByTab = {};
let overlayModeByHost = {};
let isCapturing = false;

const TAB_STORAGE_PREFIX = "tab_";
const LEGACY_STORAGE_KEY = "capturedRequestsByTab";
const MAX_REQUESTS_PER_TAB = 100;
const storageArea = chrome.storage.session || chrome.storage.local;
const textDecoder = new TextDecoder();
const dirtyTabIds = new Set();
const stateReady = Promise.all([restoreCapturedRequests(), restoreOverlayHosts()]);

// 按标签页增量防抖持久化，避免每次全量重写所有标签页
const debouncedPersist = Utils.debounce(flushPersist, 300);

function markTabDirty(tabId) {
  dirtyTabIds.add(tabId);
  debouncedPersist();
}

function flushPersist() {
  if (dirtyTabIds.size === 0) return;
  const toSet = {};
  const toRemove = [];
  for (const tabId of dirtyTabIds) {
    const key = TAB_STORAGE_PREFIX + tabId;
    const list = capturedRequestsByTab[tabId];
    if (Array.isArray(list) && list.length > 0) {
      toSet[key] = list;
    } else {
      toRemove.push(key);
    }
  }
  dirtyTabIds.clear();
  if (Object.keys(toSet).length > 0) {
    storageSet(toSet).catch((error) => {
      console.error("无法缓存捕获数据", error);
    });
  }
  if (toRemove.length > 0) {
    storageRemove(toRemove).catch((error) => {
      console.error("无法清理缓存数据", error);
    });
  }
}

function storageGet(keys) {
  return new Promise((resolve, reject) => {
    storageArea.get(keys, (result) => {
      chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve(result);
    });
  });
}

function storageSet(items) {
  return new Promise((resolve, reject) => {
    storageArea.set(items, () => {
      chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve();
    });
  });
}

function storageRemove(keys) {
  return new Promise((resolve, reject) => {
    storageArea.remove(keys, () => {
      chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve();
    });
  });
}

function restoreOverlayHosts() {
  return new Promise((resolve) => {
    chrome.storage.local.get(Utils.OVERLAY_MODE_STORAGE_KEY, (result) => {
      if (!chrome.runtime.lastError && result?.[Utils.OVERLAY_MODE_STORAGE_KEY]) {
        overlayModeByHost = result[Utils.OVERLAY_MODE_STORAGE_KEY];
      }
      resolve();
    });
  });
}

async function restoreCapturedRequests() {
  try {
    const stored = await storageGet(null);
    if (!stored) return;
    let hasLegacy = false;
    for (const [key, value] of Object.entries(stored)) {
      if (key.startsWith(TAB_STORAGE_PREFIX) && Array.isArray(value)) {
        const numericId = Number(key.slice(TAB_STORAGE_PREFIX.length));
        if (!Number.isNaN(numericId) && value.length > 0) {
          capturedRequestsByTab[numericId] = value;
          updateBadge(numericId);
        }
      } else if (key === LEGACY_STORAGE_KEY && value && typeof value === "object") {
        hasLegacy = true;
      }
    }
    if (hasLegacy) {
      for (const [tabId, list] of Object.entries(stored[LEGACY_STORAGE_KEY])) {
        const numericId = Number(tabId);
        if (!Number.isNaN(numericId) && Array.isArray(list) && list.length > 0 && !capturedRequestsByTab[numericId]) {
          capturedRequestsByTab[numericId] = list;
          dirtyTabIds.add(numericId);
          updateBadge(numericId);
        }
      }
      storageRemove(LEGACY_STORAGE_KEY).catch(() => {});
      if (dirtyTabIds.size > 0) debouncedPersist();
    }
  } catch (error) {
    console.error("无法恢复缓存数据", error);
  }
}

function updateBadge(tabId) {
  const count = (capturedRequestsByTab[tabId] || []).length;
  chrome.action.setBadgeText({ text: count > 0 ? count.toString() : "", tabId })?.catch?.(() => {});
  if (count > 0) {
    chrome.action.setBadgeBackgroundColor({ color: "#1a73e8", tabId })?.catch?.(() => {});
  }
}

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes[Utils.OVERLAY_MODE_STORAGE_KEY]) return;
  overlayModeByHost = changes[Utils.OVERLAY_MODE_STORAGE_KEY].newValue || {};
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await stateReady;
  if (!(tabId in capturedRequestsByTab)) return;
  delete capturedRequestsByTab[tabId];
  markTabDirty(tabId);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  stateReady
    .then(() => handleRuntimeMessage(request, sender, sendResponse))
    .catch((error) => {
      console.error("处理消息失败:", error);
      sendResponse({ success: false, error: error?.message || "internal_error" });
    });
  return true;
});

function handleRuntimeMessage(request, sender, sendResponse) {
  const { action, tabId } = request;

  switch (action) {
    case "startCapture":
      startCapturing();
      sendResponse({ success: true });
      break;
    case "stopCapture":
      stopCapturing();
      sendResponse({ success: true });
      break;
    case "getCapturedRequests": {
      if (!isCapturing) startCapturing();
      const targetTabId = tabId ?? sender.tab?.id;
      sendResponse({ requests: targetTabId != null ? (capturedRequestsByTab[targetTabId] || []) : [] });
      break;
    }
    case "clearRequests":
      if (tabId in capturedRequestsByTab) {
        delete capturedRequestsByTab[tabId];
        markTabDirty(tabId);
      }
      updateBadge(tabId);
      sendResponse({ success: true });
      break;
    default:
      sendResponse({ success: false, error: "unsupported_action" });
  }
}

function recordRequest(tabId, requestInfo, pageHost) {
  if (!capturedRequestsByTab[tabId]) capturedRequestsByTab[tabId] = [];
  capturedRequestsByTab[tabId].unshift(requestInfo);
  if (capturedRequestsByTab[tabId].length > MAX_REQUESTS_PER_TAB) {
    capturedRequestsByTab[tabId].length = MAX_REQUESTS_PER_TAB;
  }
  updateBadge(tabId);
  markTabDirty(tabId);
  notifyDevtools(requestInfo, tabId, pageHost);
}

function shouldNotifyOverlay(pageHost) {
  if (!overlayModeByHost || Object.keys(overlayModeByHost).length === 0) return false;
  if (!pageHost) return true;
  return Utils.normalizeOverlayMode(overlayModeByHost[pageHost]) !== "off";
}

function notifyDevtools(requestInfo, tabId, pageHost) {
  chrome.runtime.sendMessage({
    action: "newRequest",
    request: requestInfo,
    tabId: tabId,
  }).catch(() => {});

  if (typeof tabId === "number" && tabId >= 0 && shouldNotifyOverlay(pageHost)) {
    chrome.tabs.sendMessage(
      tabId,
      { action: "newRequest", request: requestInfo, tabId },
      { frameId: 0 }
    ).catch(() => {});
  }
}

function startCapturing() {
  if (isCapturing) return;
  isCapturing = true;
  chrome.webRequest.onBeforeRequest.addListener(
    handleRequest,
    {
      urls: ["*://*/*api/statistics/v2/track*"],
      types: ["xmlhttprequest", "ping", "other"],
    },
    ["requestBody"]
  );
}

function stopCapturing() {
  if (!isCapturing) return;
  isCapturing = false;
  if (chrome.webRequest.onBeforeRequest.hasListener(handleRequest)) {
    chrome.webRequest.onBeforeRequest.removeListener(handleRequest);
  }
}

async function handleRequest(details) {
  if (details.method !== "POST" || details.tabId < 0 || !details.url.includes("/api/statistics/v2/track")) {
    return;
  }
  await stateReady;
  try {
    const url = new URL(details.url);
    if (!Utils.isTargetEndpoint(url.pathname)) return;

    const tabId = details.tabId;
    const pageHost = Utils.getHostFromUrl(details.initiator || details.documentUrl || "");
    let requestData = null;
    let decodedData = [];

    if (details.requestBody) {
      if (details.requestBody.raw) {
        const rawData = details.requestBody.raw[0];
        if (rawData?.bytes) {
          const bodyText = textDecoder.decode(rawData.bytes);
          requestData = bodyText;
          try {
            decodedData = Utils.findAndDecodeBase64(JSON.parse(bodyText));
          } catch (e) {
            if (Utils.isBase64(bodyText)) {
              try {
                const decoded = Utils.decodeBase64UTF8(bodyText);
                decodedData.push({
                  field: "request_body",
                  decoded: Utils.tryParseJSON(decoded),
                });
              } catch (decodeError) {
                console.warn("Base64 解码失败:", decodeError);
              }
            }
          }
        }
      } else if (details.requestBody.formData) {
        requestData = JSON.stringify(details.requestBody.formData);
        for (const [key, values] of Object.entries(details.requestBody.formData)) {
          values.forEach((value) => {
            if (Utils.isBase64(value)) {
              try {
                decodedData.push({
                  field: key,
                  decoded: Utils.tryParseJSON(Utils.decodeBase64UTF8(value)),
                });
              } catch (decodeError) {
                console.warn("Base64 解码失败:", decodeError);
              }
            }
          });
        }
      }
    }

    const requestInfo = {
      id: Date.now() + Math.random(),
      timestamp: new Date().toISOString(),
      url: details.url,
      method: details.method,
      requestData,
      decodedData,
      isTargetAPI: true,
    };
    recordRequest(tabId, requestInfo, pageHost);
  } catch (error) {
    console.error("处理请求时出错:", error);
  }
}

chrome.runtime.onStartup.addListener(() => startCapturing());
chrome.runtime.onInstalled.addListener(() => startCapturing());
try { startCapturing(); } catch (e) {}
