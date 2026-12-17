// 公共工具函数
const _utf8Decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
const _summaryCache = typeof WeakMap !== "undefined" ? new WeakMap() : null;
const _searchTextCache = typeof WeakMap !== "undefined" ? new WeakMap() : null;

const Utils = {
  // Base64 解码并正确处理 UTF-8
  decodeBase64UTF8(base64Str) {
    const binaryStr = atob(base64Str);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return (_utf8Decoder || new TextDecoder("utf-8")).decode(bytes);
  },

  // 检查字符串是否是 base64
  isBase64(str) {
    if (!str || typeof str !== "string" || str.length < 4) return false;
    const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
    return base64Regex.test(str) && str.length % 4 === 0;
  },

  // 尝试解析 JSON
  tryParseJSON(str) {
    try {
      return JSON.parse(str);
    } catch (e) {
      return str;
    }
  },

  // 查找并解码 JSON 对象中的 data 字段（统一只处理 data 字段）
  findAndDecodeBase64(obj, path = "") {
    const results = [];
    if (typeof obj === "object" && obj !== null) {
      for (const [key, value] of Object.entries(obj)) {
        const currentPath = path ? `${path}.${key}` : key;
        if (key === "data" && typeof value === "string" && this.isBase64(value)) {
          try {
            const decoded = this.decodeBase64UTF8(value);
            results.push({
              field: currentPath,
              decoded: this.tryParseJSON(decoded),
            });
          } catch (e) {
            console.warn(`无法解码 ${currentPath}:`, e);
          }
        } else if (typeof value === "object") {
          results.push(...this.findAndDecodeBase64(value, currentPath));
        }
      }
    }
    return results;
  },

  // 检查是否是目标 API 端点
  isTargetEndpoint(url) {
    return url.includes("/api/statistics/v2/track");
  },

  // 格式化 JSON
  formatJSON(data) {
    return typeof data === "object" ? JSON.stringify(data, null, 2) : data;
  },

  // 纯图标复制按钮内部 SVG（复制 / 成功 / 失败）
  COPY_ICON_HTML:
    '<svg class="icon-copy" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="7.5" height="8" rx="1.5"></rect><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5.5A1.5 1.5 0 0 0 4 11h1.5"></path></svg>' +
    '<svg class="icon-check" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"></path></svg>' +
    '<svg class="icon-error" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"></path></svg>',

  // 复制到剪贴板（通过按钮状态类名反馈，不弹窗打断；兼容纯图标按钮）
  copyToClipboard(text, btn) {
    const content = text == null ? "" : String(text);
    const isIconOnly = btn.dataset.iconOnly === "true";
    if (isIconOnly) {
      if (!btn.dataset.defaultTitle) btn.dataset.defaultTitle = btn.title || "复制";
    } else if (!btn.dataset.defaultText) {
      btn.dataset.defaultText = btn.textContent;
    }

    const showFeedback = (label, stateClass, duration) => {
      clearTimeout(btn._copyTimer);
      btn.classList.remove("is-copied", "is-failed");
      btn.classList.add(stateClass);
      if (isIconOnly) {
        btn.title = label;
        btn.setAttribute?.("aria-label", label);
      } else {
        btn.textContent = label;
      }
      btn._copyTimer = setTimeout(() => {
        btn.classList.remove("is-copied", "is-failed");
        if (isIconOnly) {
          btn.title = btn.dataset.defaultTitle;
          btn.setAttribute?.("aria-label", btn.dataset.defaultTitle);
        } else {
          btn.textContent = btn.dataset.defaultText;
        }
      }, duration);
    };

    const showSuccess = () => showFeedback("已复制", "is-copied", 1500);
    const showFailure = () => showFeedback("复制失败", "is-failed", 1800);

    const fallbackCopy = () => {
      const textarea = document.createElement("textarea");
      textarea.value = content;
      textarea.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        if (document.execCommand("copy")) {
          showSuccess();
        } else {
          showFailure();
        }
      } catch (e) {
        showFailure();
      }
      document.body.removeChild(textarea);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(content).then(showSuccess).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  },

  // 防抖函数（支持 cancel）
  debounce(fn, delay) {
    let timer = null;
    const debounced = function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
    debounced.cancel = () => clearTimeout(timer);
    return debounced;
  },

  // 列表排序配置与持久化
  DEFAULT_REQUEST_ORDER: "oldest-first",
  REQUEST_ORDER_STORAGE_KEY: "requestOrder",

  getOrderedRequests(requests, order) {
    return order === "newest-first" ? requests : [...requests].reverse();
  },

  loadRequestOrder() {
    return new Promise((resolve) => {
      chrome.storage.local.get(this.REQUEST_ORDER_STORAGE_KEY, (result) => {
        if (chrome.runtime.lastError) {
          console.error("读取排序偏好失败:", chrome.runtime.lastError);
          resolve(this.DEFAULT_REQUEST_ORDER);
          return;
        }
        const storedOrder = result?.[this.REQUEST_ORDER_STORAGE_KEY];
        resolve(storedOrder === "newest-first" ? storedOrder : this.DEFAULT_REQUEST_ORDER);
      });
    });
  },

  saveRequestOrder(order) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [this.REQUEST_ORDER_STORAGE_KEY]: order }, () => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
          return;
        }
        resolve();
      });
    });
  },

  // HTML 转义
  escapeHTML(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  // 提取可展示的相对路径
  getDisplayUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      return url.pathname + url.search;
    } catch {
      return rawUrl || "";
    }
  },

  // 获取主要解码项（优先 data 字段，兜底取首条）
  getPrimaryDecodedItem(request) {
    const list = request?.decodedData;
    if (!Array.isArray(list) || list.length === 0) return null;
    return list.find((item) => item.field === "data" || item.field.endsWith(".data")) || list[0];
  },

  // 判断是否为默认的 data 字段（非默认兜底字段才显示区块小标题）
  isDefaultDataField(item) {
    return !item?.field || item.field === "data" || item.field.endsWith(".data");
  },

  // 获取解码区块标题
  getDecodedSectionTitle(item) {
    if (this.isDefaultDataField(item)) {
      return "解码后的 Data 字段";
    }
    if (item.field === "request_body") {
      return "解码后的请求体";
    }
    return `解码后的 ${item.field} 字段`;
  },

  // 从解码内容中提取可读事件摘要（按请求对象弱引用缓存）
  getRequestSummary(request) {
    const canCache = _summaryCache && request && typeof request === "object";
    if (canCache && _summaryCache.has(request)) {
      return _summaryCache.get(request);
    }
    const save = (result) => {
      if (canCache) _summaryCache.set(request, result);
      return result;
    };
    const item = this.getPrimaryDecodedItem(request);
    if (!item) return save({ title: "", badge: "" });
    const decoded = item.decoded;
    const keys = ["event", "event_name", "eventName", "event_type", "eventType", "action", "type", "name", "page", "title"];

    const readScalar = (val) => {
      if (typeof val === "string") {
        const trimmed = val.trim();
        return trimmed ? trimmed.slice(0, 80) : "";
      }
      if (typeof val === "number" && Number.isFinite(val)) return String(val);
      return "";
    };

    const pickFromObject = (obj) => {
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) return "";
      for (const key of keys) {
        const found = readScalar(obj[key]);
        if (found) return found;
      }
      for (const nestedKey of ["properties", "data"]) {
        const nested = obj[nestedKey];
        if (nested && typeof nested === "object" && !Array.isArray(nested)) {
          for (const key of keys) {
            const found = readScalar(nested[key]);
            if (found) return found;
          }
        }
      }
      return "";
    };

    if (Array.isArray(decoded)) {
      if (decoded.length === 0) return save({ title: "空事件列表", badge: "0 条" });
      const firstLabel = pickFromObject(decoded[0]) || readScalar(decoded[0]);
      return save({
        title: firstLabel || "事件列表",
        badge: decoded.length > 1 ? `${decoded.length} 条` : ""
      });
    }

    if (decoded && typeof decoded === "object") {
      const direct = pickFromObject(decoded);
      for (const listKey of ["events", "list", "items"]) {
        if (Array.isArray(decoded[listKey]) && decoded[listKey].length > 0) {
          const arr = decoded[listKey];
          const firstLabel = direct || pickFromObject(arr[0]) || readScalar(arr[0]);
          if (firstLabel || arr.length > 0) {
            return save({
              title: firstLabel || "事件列表",
              badge: arr.length > 1 ? `${arr.length} 条` : ""
            });
          }
        }
      }
      if (direct) return save({ title: direct, badge: "" });
      return save({ title: "", badge: "" });
    }

    const scalar = readScalar(decoded);
    return save({ title: scalar, badge: "" });
  },

  // 按关键词匹配请求（弱引用缓存小写检索文本，避免重复序列化）
  matchesSearch(request, keyword) {
    const query = String(keyword || "").trim().toLowerCase();
    if (!query) return true;
    const canCache = _searchTextCache && request && typeof request === "object";
    let haystack = canCache ? _searchTextCache.get(request) : undefined;
    if (haystack === undefined) {
      const parts = [];
      const summary = this.getRequestSummary(request);
      if (summary.title) parts.push(summary.title);
      if (request?.url) parts.push(request.url);
      const primary = this.getPrimaryDecodedItem(request);
      if (primary) {
        try {
          const text = typeof primary.decoded === "string" ? primary.decoded : JSON.stringify(primary.decoded);
          if (text) parts.push(text);
        } catch {}
      }
      if (typeof request?.requestData === "string") parts.push(request.requestData);
      haystack = parts.join("\n").toLowerCase();
      if (canCache) _searchTextCache.set(request, haystack);
    }
    return haystack.includes(query);
  },

  // 页面浮层提示模式（按域名存储，默认关闭）
  OVERLAY_MODE_STORAGE_KEY: "overlayModeByHost",

  getHostFromUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      return url.host || "";
    } catch {
      return "";
    }
  },

  normalizeOverlayMode(mode) {
    return mode === "toast" || mode === "ticker" ? mode : "off";
  },

  loadOverlayMode(host) {
    if (!host) return Promise.resolve("off");
    return new Promise((resolve) => {
      chrome.storage.local.get(this.OVERLAY_MODE_STORAGE_KEY, (result) => {
        if (chrome.runtime.lastError) {
          console.error("读取浮层提示设置失败:", chrome.runtime.lastError);
          resolve("off");
          return;
        }
        const map = result?.[this.OVERLAY_MODE_STORAGE_KEY];
        resolve(this.normalizeOverlayMode(map?.[host]));
      });
    });
  },

  saveOverlayMode(host, mode) {
    if (!host) return Promise.resolve();
    const normalized = this.normalizeOverlayMode(mode);
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(this.OVERLAY_MODE_STORAGE_KEY, (result) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
          return;
        }
        const nextMap = { ...(result?.[this.OVERLAY_MODE_STORAGE_KEY] || {}) };
        if (normalized === "off") {
          delete nextMap[host];
        } else {
          nextMap[host] = normalized;
        }
        chrome.storage.local.set({ [this.OVERLAY_MODE_STORAGE_KEY]: nextMap }, () => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError);
            return;
          }
          resolve();
        });
      });
    });
  },

  // 单次读取浮层所需配置（主题 + 当前域名模式），减少内容脚本跨进程读取次数
  loadOverlayConfig(host) {
    return new Promise((resolve) => {
      chrome.storage.local.get([this.THEME_STORAGE_KEY, this.OVERLAY_MODE_STORAGE_KEY], (result) => {
        if (chrome.runtime.lastError) {
          resolve({ theme: "light", mode: "off" });
          return;
        }
        const theme = this.normalizeTheme(result?.[this.THEME_STORAGE_KEY]);
        const mode = host ? this.normalizeOverlayMode(result?.[this.OVERLAY_MODE_STORAGE_KEY]?.[host]) : "off";
        resolve({ theme, mode });
      });
    });
  },

  // 主题偏好（全局存储：light / dark，默认 light）
  THEME_STORAGE_KEY: "theme",

  normalizeTheme(theme) {
    return theme === "dark" ? "dark" : "light";
  },

  loadTheme() {
    return new Promise((resolve) => {
      chrome.storage.local.get(this.THEME_STORAGE_KEY, (result) => {
        if (chrome.runtime.lastError) {
          console.error("读取主题偏好失败:", chrome.runtime.lastError);
          resolve("light");
          return;
        }
        resolve(this.normalizeTheme(result?.[this.THEME_STORAGE_KEY]));
      });
    });
  },

  saveTheme(theme) {
    const normalized = this.normalizeTheme(theme);
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [this.THEME_STORAGE_KEY]: normalized }, () => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
          return;
        }
        resolve();
      });
    });
  },

  // JSON 语法高亮（浅色主题配合样式类）
  syntaxHighlight(json) {
    let str = typeof json !== "string" ? JSON.stringify(json, undefined, 2) : json;
    if (!str) return "";
    str = str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return str.replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
      (match) => {
        let cls = "number";
        if (/^"/.test(match)) {
          cls = /:$/.test(match) ? "key" : "string";
        } else if (/true|false/.test(match)) {
          cls = "boolean";
        } else if (/null/.test(match)) {
          cls = "null";
        }
        return `<span class="${cls}">${match}</span>`;
      }
    );
  }
};

// 兼容不同环境
if (typeof module !== "undefined" && module.exports) {
  module.exports = Utils;
}
