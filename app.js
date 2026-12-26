"use strict";

const get = (id) => document.getElementById(id);

const jsonSample = `{
  "project": "JSONKit",
  "version": "2.1",
  "users": [
    {"id": 1234567890123456789, "name": "小林", "active": true},
    {"id": 2, "name": "小周", "active": false}
  ],
  "payload": "eyJpZCI6MX0%3D",
  "message": "\\u4f60\\u597d"
}`;
const rowsSample = `[
  {"id": "001", "name": "小林", "role": "开发者"},
  {"id": "002", "name": "小周", "role": "设计师"}
]`;
const csvSample = "id,name,role\n001,小林,开发者\n002,小周,设计师";

function codec(name, reverse, help, sample = "你好，JSONKit！") {
  return { group: "codecs", name, input: "文本", output: "文本", reverse, help, sample,
    label: reverse.endsWith("encode") || reverse === "escape" ? "解码" : "编码" };
}

const modes = {
  format: { group: "json", name: "格式化", input: "JSON", output: "JSON", indent: true, label: "格式化",
    help: "粘贴即格式化，可自动识别 Base64、URL 编码及转义 JSON。" },
  minify: { group: "json", name: "压缩", input: "JSON", output: "JSON", label: "压缩", help: "去掉多余的空格和换行，保留字段和值。" },
  validate: { group: "json", name: "校验", input: "JSON", output: "JSON", label: "校验", help: "检查 JSON 语法，并提示解析出错的位置。" },
  "base64-decode": codec("Base64 解码", "base64-encode", "兼容 Base64URL，输出 UTF-8 文本。", "5L2g5aW9"),
  "base64-encode": codec("Base64 编码", "base64-decode", "按 UTF-8 编码，支持中文和表情。"),
  "base64url-encode": codec("Base64URL 编码", "base64-decode", "使用 URL 安全字符，不添加等号填充。"),
  "url-decode": codec("URL 解码", "url-encode", "解码一层百分号编码，保留加号。", "%E4%BD%A0%E5%A5%BD"),
  "url-encode": codec("URL 编码", "url-decode", "将文本编码为 URL 参数值。", "中文 & JSON+CSV"),
  "unicode-decode": codec("Unicode 解码", "unicode-encode", "将 Unicode 转义序列还原为文字。", "\\u4f60\\u597d"),
  "unicode-encode": codec("Unicode 编码", "unicode-decode", "转义非 ASCII 字符、反斜杠和控制字符。"),
  unescape: codec("JSON 去转义", "escape", "去掉一层 JSON 字符串转义，支持无外层引号的片段。", '{\\"id\\":1}'),
  escape: codec("JSON 转义", "unescape", "将任意文本转为带引号的 JSON 字符串。", '{"name":"小林"}'),
  "json-to-csv": { group: "convert", name: "JSON → CSV", input: "JSON", output: "CSV", sample: rowsSample, help: "输入对象数组。嵌套值写成 JSON 文本。" },
  "csv-to-json": { group: "convert", name: "CSV → JSON", input: "CSV", output: "JSON", indent: true, sample: csvSample, help: "以首行作为字段名，单元格保留为字符串。" },
  "json-to-xml": { group: "convert", name: "JSON → XML", input: "JSON", output: "XML", indent: true, help: "生成 root 根元素，数组元素使用 item 标签。" },
  "json-to-yaml": { group: "convert", name: "JSON → YAML", input: "JSON", output: "YAML", indent: true, help: "将 JSON 转为 YAML，保留原始类型。" },
  timestamp: { group: "time", name: "时间戳互转", input: "文本", output: "文本", label: "转换", sample: "1735689600000",
    help: "输入秒、13 位毫秒或日期时间。未指定时区时使用本地时间。", placeholder: "输入时间戳或日期，例如 2025-01-01 08:00:00" },
};

const downloadFormats = {
  文本: { extension: "txt", mime: "text/plain" },
  JSON: { extension: "json", mime: "application/json" },
  CSV: { extension: "csv", mime: "text/csv" },
  XML: { extension: "xml", mime: "application/xml" },
  YAML: { extension: "yaml", mime: "application/yaml" },
};

const rowHeight = 23;
const highlightLimit = 120_000;
const formatCount = new Intl.NumberFormat("zh-CN");
const jsonToken = /"(?:\\[\s\S]|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

function paintCode(value, target, syntax, matches = [], current = null) {
  const fragment = document.createDocumentFragment();
  let matchIndex = 0;
  let currentMark;
  let end = 0;

  function appendRange(start, stop, className) {
    if (start === stop) return;
    const parent = className ? document.createElement("span") : fragment;
    if (className) parent.className = className;

    let cursor = start;
    while (cursor < stop) {
      const match = matches[matchIndex];
      if (!match || match.start >= stop) {
        parent.append(value.slice(cursor, stop));
        break;
      }
      if (cursor < match.start) {
        parent.append(value.slice(cursor, match.start));
        cursor = match.start;
      }
      const matchEnd = Math.min(stop, match.end);
      const mark = document.createElement("mark");
      mark.className = match === current ? "search-match search-current" : "search-match";
      mark.textContent = value.slice(cursor, matchEnd);
      parent.append(mark);
      if (match === current && !currentMark) currentMark = mark;
      cursor = matchEnd;
      if (cursor === match.end) matchIndex += 1;
    }
    if (className) fragment.append(parent);
  }

  if (syntax) {
    for (const token of value.matchAll(jsonToken)) {
      const [text] = token;
      appendRange(end, token.index);
      end = token.index + text.length;
      let className;
      if (text.startsWith('"')) {
        let next = end;
        while (/\s/.test(value.charAt(next))) next += 1;
        className = value[next] === ":" ? "token-key" : "token-string";
      } else {
        className = /^[a-z]/.test(text) ? "token-literal" : "token-number";
      }
      appendRange(token.index, end, className);
    }
  }
  appendRange(end, value.length);
  target.replaceChildren(fragment);
  return currentMark;
}

function createEditor(name) {
  const textarea = get(name);
  const container = get(`${name}-editor`);
  const gutter = get(`${name}-lines`);
  const highlight = get(`${name}-highlight`);
  const counter = get(`${name}-count`);
  let lineCount = 1;
  let firstShown;
  let lastShown;
  let currentFormat = "JSON";

  function syncScroll() {
    const top = textarea.scrollTop;
    const left = textarea.scrollLeft;
    const first = Math.floor(top / rowHeight) + 1;
    const last = Math.min(lineCount, first + Math.ceil(textarea.clientHeight / rowHeight));
    if (first !== firstShown || last !== lastShown) {
      const lines = [];
      for (let line = first; line <= last; line += 1) lines.push(line);
      gutter.textContent = lines.join("\n");
      firstShown = first;
      lastShown = last;
    }
    gutter.style.transform = `translateY(${-top % rowHeight}px)`;
    highlight.style.transform = `translate(${-left}px, ${-top}px)`;
  }

  function showMatches(matches = [], current = null, reveal = false) {
    const value = textarea.value;
    const syntax = currentFormat === "JSON" && value.length > 0 && value.length <= highlightLimit;
    const visibleMatches = matches.length > 1500 || value.length > highlightLimit
      ? (current ? [current] : [])
      : matches;
    container.classList.toggle("is-highlighted", syntax || visibleMatches.length > 0);
    container.classList.toggle("is-searching", visibleMatches.length > 0);
    if (syntax || visibleMatches.length > 0) {
      const mark = paintCode(value, highlight, syntax, visibleMatches, current);
      if (reveal && mark) {
        const bounds = textarea.getBoundingClientRect();
        const matchBounds = mark.getClientRects()[0];
        if (matchBounds) {
          if (matchBounds.top < bounds.top || matchBounds.bottom > bounds.top + textarea.clientHeight) {
            textarea.scrollTop += matchBounds.top - bounds.top - textarea.clientHeight / 2;
          }
          if (matchBounds.left < bounds.left || matchBounds.right > bounds.left + textarea.clientWidth) {
            textarea.scrollLeft += matchBounds.left - bounds.left - 12;
          }
          syncScroll();
        }
      }
    } else {
      highlight.replaceChildren();
    }
  }

  function render(format, resetScroll = false) {
    currentFormat = format;
    const value = textarea.value;
    showMatches();
    lineCount = 1;
    let characters = 0;
    for (const character of value) {
      if (character === "\n") lineCount += 1;
      characters += 1;
    }
    if (lineCount >= 1000) {
      container.style.setProperty("--gutter-width", `${22 + String(lineCount).length * 8}px`);
    } else {
      container.style.removeProperty("--gutter-width");
    }
    counter.textContent = value.length
      ? `${formatCount.format(lineCount)} 行 · ${formatCount.format(characters)} 字符`
      : "0 字符";

    if (resetScroll) {
      textarea.scrollTop = 0;
      textarea.scrollLeft = 0;
    }
    syncScroll();
  }

  textarea.addEventListener("scroll", syncScroll);
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(syncScroll);
    observer.observe(textarea);
  } else {
    window.addEventListener("resize", syncScroll);
  }
  return { textarea, render, showMatches };
}

function setupEditorSearch(inputEditor, outputEditor) {
  const bar = get("find-template").content.firstElementChild.cloneNode(true);
  const query = bar.querySelector("input");
  const count = bar.querySelector(".find-count");
  const [previous, next, close] = bar.querySelectorAll("button");
  const editors = [
    { editor: inputEditor, panel: get("input-panel"), name: "输入", button: get("find-input") },
    { editor: outputEditor, panel: get("output-panel"), name: "输出", button: get("find-output") },
  ];
  let active;
  let hovered;
  let matches = [];
  let selected = -1;

  function display(reveal = true) {
    count.textContent = query.value ? (matches.length ? `${selected + 1} / ${matches.length}` : "无匹配") : "";
    previous.disabled = next.disabled = matches.length === 0;
    active.editor.showMatches(matches, matches[selected], reveal);
  }

  function refresh(editor, reveal = false) {
    if (!active || (editor && active.editor !== editor)) return;
    const value = active.editor.textarea.value;
    const start = matches[selected]?.start ?? active.editor.textarea.selectionStart;
    const escaped = query.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    matches = [];
    if (escaped) {
      for (const match of value.matchAll(new RegExp(escaped, "giu"))) {
        matches.push({ start: match.index, end: match.index + match[0].length });
      }
    }
    selected = matches.findIndex((match) => match.start >= start);
    if (selected === -1 && matches.length) selected = 0;
    display(reveal);
  }

  function open(scope) {
    if (scope.editor === outputEditor && inspector.isTree()) inspector.showText();
    if (active !== scope) {
      active?.editor.showMatches();
      active = scope;
      matches = [];
      selected = -1;
      const textarea = scope.editor.textarea;
      const selection = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
      if (selection && !/[\r\n]/.test(selection)) query.value = selection;
      bar.setAttribute("aria-label", `查找${scope.name}内容`);
      query.placeholder = `在${scope.name}中查找…`;
      query.setAttribute("aria-label", `在${scope.name}中查找`);
      scope.panel.querySelector(".editor").before(bar);
    }
    refresh(undefined, true);
    query.focus({ preventScroll: true });
    query.select();
  }

  function dismiss() {
    const textarea = active.editor.textarea;
    const match = matches[selected];
    active.editor.showMatches();
    bar.remove();
    active = undefined;
    matches = [];
    selected = -1;
    textarea.focus({ preventScroll: true });
    if (match) textarea.setSelectionRange(match.start, match.end);
  }

  function move(step) {
    if (!matches.length) return;
    selected = (selected + step + matches.length) % matches.length;
    display();
  }

  for (const scope of editors) {
    scope.button.addEventListener("click", () => open(scope));
    scope.panel.addEventListener("pointerenter", () => { hovered = scope; });
    scope.panel.addEventListener("pointerleave", () => { if (hovered === scope) hovered = undefined; });
  }
  query.addEventListener("input", () => refresh(undefined, true));
  query.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      move(event.shiftKey ? -1 : 1);
    }
  });
  previous.addEventListener("click", () => move(-1));
  next.addEventListener("click", () => move(1));
  close.addEventListener("click", dismiss);
  document.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const focused = editors.find((scope) => scope.panel.contains(document.activeElement));
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
      const scope = focused ?? hovered;
      if (!scope) return;
      event.preventDefault();
      open(scope);
    } else if (event.key === "Escape" && active && active === focused) {
      event.preventDefault();
      dismiss();
    }
  });
  return { refresh, closeOutput() { if (active?.editor === outputEditor) dismiss(); } };
}

function setupTheme() {
  const root = document.documentElement;
  const button = get("theme-toggle");
  const metaColor = document.querySelector('meta[name="theme-color"]');
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const storageKey = "json-converter-theme";
  let preference;

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark") preference = saved;
  } catch {
    // Storage can be unavailable when the page is opened locally.
  }

  function applyTheme() {
    const theme = preference ?? (systemTheme.matches ? "dark" : "light");
    const dark = theme === "dark";
    root.dataset.theme = theme;
    button.setAttribute("aria-pressed", String(dark));
    button.title = dark ? "切换到浅色模式" : "切换到深色模式";
    get("theme-label").textContent = dark ? "浅色模式" : "深色模式";
    metaColor?.setAttribute("content", getComputedStyle(root).getPropertyValue("--background").trim());
  }

  button.addEventListener("click", () => {
    preference = root.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(storageKey, preference);
    } catch {
      // The current tab still keeps the selected theme.
    }
    applyTheme();
  });
  systemTheme.addEventListener?.("change", applyTheme);
  applyTheme();
}

function setupWorkspaceFullscreen() {
  const root = document.documentElement;
  const workspace = get("converter-workspace");
  const button = get("fullscreen-toggle");
  const label = get("fullscreen-label");
  let changing = false;

  function setFullscreen(active) {
    const wasActive = workspace.classList.contains("is-fullscreen");
    workspace.classList.toggle("is-fullscreen", active);
    root.classList.toggle("workspace-fullscreen", active);
    button.setAttribute("aria-pressed", String(active));
    button.title = active ? "退出全屏（Esc）" : "全屏显示编辑区";
    label.textContent = active ? "退出全屏" : "全屏";
    if (wasActive && !active) button.focus({ preventScroll: true });
  }

  workspace.addEventListener("fullscreenchange", () => {
    setFullscreen(document.fullscreenElement === workspace);
  });

  button.addEventListener("click", async () => {
    if (changing) return;

    if (document.fullscreenElement === workspace) {
      changing = true;
      try {
        await document.exitFullscreen();
      } catch {
        // The browser can still exit its fullscreen view with Escape.
      } finally {
        changing = false;
      }
      return;
    }

    if (workspace.classList.contains("is-fullscreen")) {
      setFullscreen(false);
      return;
    }

    if (document.fullscreenEnabled && workspace.requestFullscreen) {
      changing = true;
      try {
        await workspace.requestFullscreen();
        return;
      } catch {
        // Use the viewport-sized layout when the browser denies native fullscreen.
      } finally {
        changing = false;
      }
    }

    setFullscreen(true);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && !document.fullscreenElement && workspace.classList.contains("is-fullscreen")) {
      event.preventDefault();
      setFullscreen(false);
    }
  });

  setFullscreen(false);
}

const input = createEditor("input");
const output = createEditor("output");
const inputPanel = get("input-panel");
const outputEmpty = get("output-empty");
const status = get("status");
const filePicker = get("file-picker");
const modeSelect = get("mode-select");
const indent = get("indent");
const decodeEmbedded = get("decode-embedded");
const runButton = get("run");
const copyButton = get("copy-output");
const downloadButton = get("download-output");
const editorSearch = setupEditorSearch(input, output);
const groups = document.querySelectorAll("[data-group]");
const groupModes = { json: "format", codecs: "base64-decode", convert: "json-to-csv", time: "timestamp" };
const inspector = setupInspector({
  get, renderText, setStatus, copyText,
  closeSearch: editorSearch.closeOutput,
  ensureOutput: () => { run(); return outputValue !== undefined; },
});

let activeMode = "format";
let showingSample = false;
let importedText;
let outputValue;
let fileReadId = 0;
let resultFormat = "JSON";
let previousSize = 0;

function setStatus(message = "", state = "") {
  status.textContent = message;
  status.dataset.state = state;
}

function setOutput(value, format = modes[activeMode].output) {
  resultFormat = format;
  get("output-format").textContent = format;
  inspector.setOutput(value, format);
}

function renderText(value) {
  outputValue = value;
  output.textarea.value = value ?? "";
  output.render(resultFormat, true);
  editorSearch.refresh(output);
  outputEmpty.hidden = Boolean(value);
  outputEmpty.lastElementChild.textContent = value === "" ? "转换结果为空" : "转换结果会显示在这里";
  get("reuse-output").disabled = !value;
  copyButton.disabled = !value;
  downloadButton.disabled = value === undefined;
}

function resetResult() {
  setOutput(undefined);
  setStatus();
  input.textarea.removeAttribute("aria-invalid");
}

function setInput(value) {
  importedText = undefined;
  input.textarea.value = value;
  previousSize = input.textarea.value.length;
  input.render(modes[activeMode].input, true);
  editorSearch.refresh(input);
  resetResult();
}

function loadSample() {
  showingSample = true;
  setInput(modes[activeMode].sample ?? jsonSample);
  run();
}

function selectMode(value) {
  activeMode = value;
  const mode = modes[activeMode];
  groupModes[mode.group] = value;
  for (const button of groups) button.setAttribute("aria-pressed", String(button.dataset.group === mode.group));
  modeSelect.replaceChildren();
  for (const [key, option] of Object.entries(modes)) {
    if (option.group === mode.group) modeSelect.add(new Option(option.name, key));
  }
  modeSelect.value = value;
  modeSelect.disabled = mode.group === "time";
  get("reverse").hidden = !mode.reverse;
  get("now").hidden = mode.group !== "time";
  get("readable-field").hidden = value !== "format";
  get("input-format").textContent = mode.input;
  get("output-format").textContent = mode.output;
  get("indent-field").hidden = !mode.indent;
  get("decode-field").hidden = value !== "format";
  get("mode-help").textContent = mode.help;
  get("run-label").textContent = mode.label ?? "开始转换";
  input.textarea.placeholder = mode.placeholder ?? (value === "format" && decodeEmbedded.checked
    ? "粘贴 JSON、Base64 或 URL 编码的 JSON…"
    : "在此粘贴或输入 " + mode.input + "…");

  if (showingSample) {
    loadSample();
  } else {
    input.render(mode.input);
    editorSearch.refresh(input);
    resetResult();
  }
}

function run() {
  const mode = modes[activeMode];
  const text = importedText ?? input.textarea.value;
  resetResult();
  if (mode.group === "codecs" ? !text.length : !text.trim()) {
    input.textarea.setAttribute("aria-invalid", "true");
    setStatus(`请输入 ${mode.input}，或打开文件后再试。`, "error");
    return;
  }

  try {
    const result = JsonConverters.convert(activeMode, text, {
      indent: Number(indent.value), decodeEmbedded: decodeEmbedded.checked, readable: get("readable").checked,
    });
    let format = result.outputFormat;
    if (mode.group === "codecs" && /^\s*[\[{]/.test(result.output)) {
      try {
        JSON.parse(result.output);
        format = "JSON";
      } catch {
        // Decoded plain text can also start with a bracket.
      }
    }
    setOutput(result.output, format);
    const notes = [];
    if (result.steps.length) notes.push([...result.steps, "JSON 格式化"].join(" → "));
    if (result.decodedCount) notes.push("已展开 " + result.decodedCount + " 处 JSON 字符串");
    if (activeMode === "validate") notes.push("校验通过，JSON 语法有效");
    setStatus(notes.length ? notes.join(" · ") + "。" : "转换完成。", "success");
  } catch (error) {
    input.textarea.setAttribute("aria-invalid", "true");
    setStatus(error.message || "处理失败，请检查输入。", "error");
  }
}

async function openFile(file) {
  const readId = ++fileReadId;
  try {
    const bytes = await file.arrayBuffer();
    if (readId !== fileReadId) return;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    showingSample = false;
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension === "csv" && activeMode !== "csv-to-json") selectMode("csv-to-json");
    if (extension === "json" && activeMode === "csv-to-json") selectMode("format");
    setInput(text);
    // A textarea normalizes newlines, including CRLF inside quoted CSV fields.
    importedText = text;
    setStatus(`已打开 ${file.name}。`, "success");
  } catch (error) {
    if (readId !== fileReadId) return;
    const hint = error instanceof TypeError ? "请确认文件使用 UTF-8 编码。" : "请重新选择文件。";
    setStatus(`无法读取 ${file.name}。${hint}`, "error");
  }
}

async function copyText(text, message = "已复制输出。") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const previous = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.className = "clipboard-helper";
    get("converter-workspace").append(field);
    field.select();
    function writeRawText(event) {
      if (!event.clipboardData) return;
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    }
    let copied;
    document.addEventListener("copy", writeRawText);
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      document.removeEventListener("copy", writeRawText);
      field.remove();
      previous?.focus({ preventScroll: true });
    }
    if (!copied) {
      setStatus("浏览器阻止了复制，请手动选择文本复制。", "error");
      return;
    }
  }
  setStatus(message, "success");
}
function downloadOutput() {
  const { extension, mime } = downloadFormats[resultFormat];
  const file = new Blob([outputValue], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `converted.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`已发起下载 ${link.download}。`, "success");
}
if (/Mac/.test(navigator.platform)) runButton.querySelector("kbd").textContent = "⌘ ↵";

for (const button of groups) {
  button.addEventListener("click", () => {
    fileReadId++;
    const target = groupModes[button.dataset.group];
    if (target !== activeMode) selectMode(target);
  });
}

function reuse(target) {
  if (outputValue === undefined) return;
  const value = outputValue;
  fileReadId++;
  showingSample = false;
  selectMode(target);
  setInput(value);
  input.textarea.focus();
}

get("reuse-output").onclick = () => {
  const target = resultFormat === "JSON" ? "format" : resultFormat === "CSV" ? "csv-to-json" : activeMode;
  reuse(target);
};
get("reverse").onclick = () => {
  const target = modes[activeMode].reverse;
  fileReadId++;
  if (outputValue === undefined) selectMode(target);
  else { reuse(target); run(); }
};
get("now").onclick = () => {
  fileReadId++;
  showingSample = false;
  setInput(String(Date.now()));
  run();
};

runButton.title = /Mac/.test(navigator.platform) ? "⌘+Enter" : "Ctrl+Enter";

modeSelect.addEventListener("change", () => {
  fileReadId += 1;
  selectMode(modeSelect.value);
});
input.textarea.addEventListener("beforeinput", () => {
  const field = input.textarea;
  previousSize = field.value.length - (field.selectionEnd - field.selectionStart);
});
input.textarea.addEventListener("input", (event) => {
  fileReadId += 1;
  showingSample = false;
  importedText = undefined;
  input.render(modes[activeMode].input);
  editorSearch.refresh(input);
  // Clipboard integrations may send an ordinary input event without a paste type.
  const size = input.textarea.value.length;
  const bulkInsert = event.inputType === "insertFromPaste" || (!event.isComposing &&
    (!event.inputType || event.inputType.startsWith("insert")) &&
    (event.data?.length > 1 || size - previousSize > 1 || (!event.inputType && size > 1)));
  previousSize = size;
  if (activeMode === "format" && bulkInsert) {
    run();
  } else {
    resetResult();
  }
});
get("load-sample").addEventListener("click", () => {
  fileReadId += 1;
  loadSample();
});
get("clear-input").addEventListener("click", () => {
  fileReadId += 1;
  showingSample = false;
  setInput("");
  input.textarea.focus();
});
get("open-file").addEventListener("click", () => filePicker.click());
filePicker.addEventListener("change", () => {
  if (filePicker.files[0]) openFile(filePicker.files[0]);
  filePicker.value = "";
});
inputPanel.addEventListener("dragover", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  inputPanel.classList.add("is-dragging");
});
inputPanel.addEventListener("dragleave", (event) => {
  if (!inputPanel.contains(event.relatedTarget)) inputPanel.classList.remove("is-dragging");
});
inputPanel.addEventListener("drop", (event) => {
  inputPanel.classList.remove("is-dragging");
  const [file] = event.dataTransfer.files;
  if (!file) return;
  event.preventDefault();
  openFile(file);
});
indent.addEventListener("change", () => {
  if (outputValue !== undefined) run();
});
decodeEmbedded.addEventListener("change", () => {
  input.textarea.placeholder = decodeEmbedded.checked ? "粘贴 JSON、Base64 或 URL 编码的 JSON…" : "在此粘贴或输入 JSON…";
  if (input.textarea.value.trim()) run();
});
get("readable").addEventListener("change", () => {
  if (input.textarea.value.trim()) run();
});
runButton.addEventListener("click", run);
copyButton.addEventListener("click", () => copyText(outputValue));
downloadButton.addEventListener("click", downloadOutput);
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing && !event.repeat) {
    event.preventDefault();
    run();
  }
});

setupTheme();
setupWorkspaceFullscreen();
selectMode(activeMode);
