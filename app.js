"use strict";

const get = (id) => document.getElementById(id);

const jsonSample = `{
  "name": "示例项目",
  "version": 1,
  "enabled": true,
  "tags": ["JSON", "CSV", "XML"],
  "owner": {
    "name": "小林",
    "role": "开发者"
  }
}`;
const rowsSample = `[
  {"id": "001", "name": "小林", "role": "开发者"},
  {"id": "002", "name": "小周", "role": "设计师"}
]`;
const csvSample = "id,name,role\n001,小林,开发者\n002,小周,设计师";

const modes = {
  format: { input: "JSON", output: "JSON", indent: true, help: "粘贴 JSON 后自动格式化。" },
  minify: { input: "JSON", output: "JSON", help: "去掉多余的空格和换行，保留字段和值。" },
  validate: { input: "JSON", output: "JSON", label: "开始校验", help: "检查 JSON 语法，并提示解析出错的位置。" },
  "json-to-csv": { input: "JSON", output: "CSV", sample: rowsSample, help: "输入对象数组。CSV 首行汇总所有字段，嵌套值写成 JSON 文本。" },
  "csv-to-json": { input: "CSV", output: "JSON", indent: true, sample: csvSample, help: "以首行作为字段名，单元格保留为字符串。" },
  "json-to-xml": { input: "JSON", output: "XML", indent: true, help: "生成 root 根元素，数组元素使用 item 标签。" },
  "json-to-yaml": { input: "JSON", output: "YAML", indent: true, help: "将 JSON 转为 YAML，并保留字符串、数字和布尔值的区别。" },
};

const downloadFormats = {
  JSON: { extension: "json", mime: "application/json" },
  CSV: { extension: "csv", mime: "text/csv" },
  XML: { extension: "xml", mime: "application/xml" },
  YAML: { extension: "yaml", mime: "application/yaml" },
};

const rowHeight = 23;
const highlightLimit = 120_000;
const formatCount = new Intl.NumberFormat("zh-CN");
const jsonToken = /"(?:\\[\s\S]|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

function highlightJson(value, target) {
  const fragment = document.createDocumentFragment();
  let end = 0;

  for (const token of value.matchAll(jsonToken)) {
    const [text] = token;
    fragment.append(value.slice(end, token.index));
    end = token.index + text.length;

    const span = document.createElement("span");
    if (text.startsWith('"')) {
      let next = end;
      while (/\s/.test(value.charAt(next))) next += 1;
      span.className = value[next] === ":" ? "token-key" : "token-string";
    } else {
      span.className = /^[a-z]/.test(text) ? "token-literal" : "token-number";
    }
    span.textContent = text;
    fragment.append(span);
  }

  fragment.append(value.slice(end));
  target.replaceChildren(fragment);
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

  function render(format, resetScroll = false) {
    const value = textarea.value;
    const highlighted = format === "JSON" && value.length > 0 && value.length <= highlightLimit;
    container.classList.toggle("is-highlighted", highlighted);
    if (highlighted) {
      highlightJson(value, highlight);
    } else {
      highlight.replaceChildren();
    }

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
  return { textarea, render };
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
    if (event.key === "Escape" && !event.isComposing && !document.fullscreenElement && workspace.classList.contains("is-fullscreen")) {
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
const runButton = get("run");
const copyButton = get("copy-output");
const downloadButton = get("download-output");

let activeMode = "format";
let showingSample = false;
let importedText;
let outputValue;
let fileReadId = 0;

function setStatus(message = "", state = "") {
  status.textContent = message;
  status.dataset.state = state;
}

function setOutput(value) {
  outputValue = value;
  output.textarea.value = value ?? "";
  output.render(modes[activeMode].output, true);
  outputEmpty.hidden = Boolean(value);
  outputEmpty.lastElementChild.textContent = value === "" ? "转换结果为空" : "转换结果会显示在这里";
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
  input.render(modes[activeMode].input, true);
  resetResult();
}

function loadSample() {
  showingSample = true;
  setInput(modes[activeMode].sample ?? jsonSample);
}

function selectMode(value) {
  activeMode = value;
  const mode = modes[activeMode];
  modeSelect.value = value;
  get("input-format").textContent = mode.input;
  get("output-format").textContent = mode.output;
  get("indent-field").hidden = !mode.indent;
  get("mode-help").textContent = mode.help;
  get("run-label").textContent = mode.label ?? "开始转换";
  input.textarea.placeholder = `在此粘贴或输入 ${mode.input}…`;

  if (showingSample) {
    loadSample();
  } else {
    input.render(mode.input);
    resetResult();
  }
}

function run() {
  const mode = modes[activeMode];
  const text = importedText ?? input.textarea.value;
  resetResult();
  if (!text.trim()) {
    input.textarea.setAttribute("aria-invalid", "true");
    setStatus(`请输入 ${mode.input}，或打开文件后再试。`, "error");
    return;
  }

  try {
    const result = JsonConverters.convert(activeMode, text, { indent: Number(indent.value) });
    setOutput(result.output);
    setStatus(activeMode === "validate" ? "校验通过。JSON 语法有效。" : "转换完成。", "success");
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

async function copyOutput() {
  const text = outputValue;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (outputValue !== text) return;
    output.textarea.focus({ preventScroll: true });
    output.textarea.select();
    const writeRawText = (event) => {
      if (!event.clipboardData) return;
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    };
    let copied;
    document.addEventListener("copy", writeRawText);
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      document.removeEventListener("copy", writeRawText);
    }
    if (!copied) {
      setStatus("请按 Ctrl+C（Mac 上按 ⌘C）复制已选中的结果。", "error");
      return;
    }
    copyButton.focus({ preventScroll: true });
  }
  if (outputValue === text) setStatus("已复制输出。", "success");
}

function downloadOutput() {
  const { extension, mime } = downloadFormats[modes[activeMode].output];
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

runButton.title = /Mac/.test(navigator.platform) ? "⌘+Enter" : "Ctrl+Enter";

modeSelect.addEventListener("change", () => {
  fileReadId += 1;
  selectMode(modeSelect.value);
});
input.textarea.addEventListener("input", (event) => {
  fileReadId += 1;
  showingSample = false;
  importedText = undefined;
  input.render(modes[activeMode].input);
  if (activeMode === "format" && event.inputType === "insertFromPaste") {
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
runButton.addEventListener("click", run);
copyButton.addEventListener("click", copyOutput);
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
