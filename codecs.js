(function (root) {
  "use strict";

  function fromBase64(text) {
    const base64 = text.replace(/[ \t\r\n]/g, "").replaceAll("-", "+").replaceAll("_", "/");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error("请输入有效的 Base64 或 Base64URL 文本。");
    let binary;
    try {
      binary = atob(base64);
    } catch {
      throw new Error("Base64 长度或填充符不正确。");
    }
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Error("解码后的内容不是有效的 UTF-8 文本。");
    }
  }

  function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 8192) {
      chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    }
    return btoa(chunks.join(""));
  }

  function decodeUrl(text) {
    try {
      return decodeURIComponent(text);
    } catch {
      throw new Error("URL 编码无效，请检查百分号和 UTF-8 字节。");
    }
  }

  function unescapeString(text) {
    const trimmed = text.trim();
    try {
      const quoted = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2;
      const value = JSON.parse(quoted ? trimmed : '"' + text.replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"');
      if (typeof value === "string") return value;
    } catch {
      // Report a consistent error for all engines.
    }
    throw new Error("无法去转义，请检查双引号和反斜杠。");
  }

  function encodeUnicode(text) {
    // Encode UTF-16 code units so surrogate pairs round-trip as two JSON escapes.
    return text.replace(/[\\\u0000-\u001f\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  }

  function decodeUnicode(text) {
    return text.replace(/\\\\|\\u([0-9a-fA-F]{4})/g, (match, hex) =>
      hex ? String.fromCharCode(parseInt(hex, 16)) : match);
  }

  const actions = {
    "base64-encode": toBase64,
    "base64url-encode": text => toBase64(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""),
    "base64-decode": fromBase64,
    "url-encode": encodeURIComponent,
    "url-decode": decodeUrl,
    "unicode-encode": encodeUnicode,
    "unicode-decode": decodeUnicode,
    "escape": text => JSON.stringify(text),
    "unescape": unescapeString,
  };

  // Only accept an inferred sequence if it ends in a complete JSON container.
  function detect(text) {
    let value = text.trim();
    const steps = [];
    for (let layer = 0; layer <= 4; layer++) {
      const isContainer = (value.startsWith("{") && value.endsWith("}")) ||
        (value.startsWith("[") && value.endsWith("]"));
      if (isContainer) {
        try {
          JSON.parse(value);
          return { value, steps };
        } catch {
          // A copied log fragment can still contain escaped quotes.
        }
      }
      if (layer === 4) break;
      try {
        if (value.startsWith('"') && value.endsWith('"')) {
          value = unescapeString(value);
          steps.push("JSON 去转义");
        } else if (value.includes("\\") && (isContainer || /^\\u/i.test(value) || value.startsWith('\\"'))) {
          value = unescapeString(value);
          steps.push("去转义");
        } else if (/%[0-9a-f]{2}/i.test(value)) {
          value = decodeUrl(value);
          steps.push("URL 解码");
        } else if (/^[A-Za-z0-9+/_\s-]{3,}={0,2}$/.test(value)) {
          value = fromBase64(value);
          steps.push("Base64 解码");
        } else break;
        value = value.trim();
      } catch {
        break;
      }
    }
    return null;
  }

  function timestamp(text) {
    const input = text.trim();
    let date;
    if (/^-?\d{1,10}$/.test(input)) {
      date = new Date(Number(input) * 1000);
    } else if (/^-?\d{13}$/.test(input)) {
      date = new Date(Number(input));
    } else {
      const parts = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d)(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)?)?$/.exec(input);
      if (!parts) throw new Error("请输入秒级或 13 位毫秒时间戳，或日期时间，例如 2025-01-01 08:00:00。");
      const [, year, month, day, hour = "00", minute = "00", second = "00", fraction = "", zone = ""] = parts;
      const calendar = [year, month, day].join("-");
      const time = [hour, minute, second].join(":") + fraction;
      const check = new Date(calendar + "T00:00:00Z");
      if (!Number.isFinite(+check) || check.toISOString().slice(0, 10) !== calendar || Number(hour) > 23) {
        throw new Error("日期或时间不存在。");
      }
      date = new Date(calendar + "T" + time + zone);
    }
    if (!Number.isFinite(+date)) throw new Error("日期或时间无效。");
    const local = new Date(+date - date.getTimezoneOffset() * 60000).toISOString().replace("T", " ").slice(0, -1);
    return [
      "本地时间（" + Intl.DateTimeFormat().resolvedOptions().timeZone + "）",
      local, "", "UTC 时间", date.toISOString(), "",
      "Unix 时间戳（秒）", String(Math.floor(+date / 1000)), "",
      "Unix 时间戳（毫秒）", String(+date),
    ].join("\n");
  }

  const api = { actions, detect, timestamp };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JsonCodecs = api;
})(globalThis);
