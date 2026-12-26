"use strict";

function setupInspector({ get, renderText, setStatus, copyText, closeSearch, ensureOutput }) {
  const text = get("output-editor");
  const view = get("tree-view");
  const tree = get("tree");
  const form = get("path-bar");
  const expression = get("path");
  const pathButton = get("path-toggle");
  const summary = get("result-summary");
  let original;
  let data;
  let matches;
  let selected;
  let selectedButton;
  let preferTree = false;

  function inspect() {
    data ??= JsonConverters.inspect(original.replace(/^\uFEFF/, ""));
    return data;
  }

  function select(entry, button) {
    selectedButton?.classList.remove("selected");
    selectedButton = button;
    button.classList.add("selected");
    selected = entry;
    get("node-path").textContent = entry.path;
    get("node-path").title = entry.path;
    get("copy-path").disabled = Boolean(entry.collection);
  }

  function span(value, className) {
    const el = document.createElement("span");
    el.className = className;
    el.textContent = value;
    return el;
  }

  function renderTree(expand = "initial") {
    const { tree: root } = inspect();
    const start = matches
      ? { collection: true, node: { kind: "array", items: matches }, path: "查询结果" }
      : { node: root, path: "$" };
    let rendered = 0;
    let limited = false;

    function append(parent, entry, depth) {
      rendered++;
      const { node, key } = entry;
      const row = document.createElement("button");
      row.type = "button";
      row.className = "tree-row";
      const toggle = span("", "disclosure");
      row.append(toggle);
      if (key !== undefined) {
        const label = typeof key === "string" ? JSON.stringify(key) : "[" + key + "]";
        row.append(span(label + ": ", "token-key"));
      }
      if (node.kind === "scalar") {
        const token = node.token;
        const kind = token.startsWith('"') ? "string" : /^[tfn]/.test(token) ? "literal" : "number";
        row.append(span(token, "token-" + kind));
      } else {
        const count = node.items.length;
        const label = node.kind === "array" ? "[" + count + "]" : "{ " + count + " }";
        row.append(span(label, "tree-count"));
      }
      parent.append(row);
      if (!depth) select(entry, row);
      row.addEventListener("click", () => select(entry, row));
      if (!node.items?.length) return;

      const group = document.createElement("div");
      group.className = "tree-group";
      group.hidden = true;
      parent.append(group);
      row.setAttribute("aria-expanded", "false");
      let offset = 0;
      function page(auto) {
        const end = expand === "all" && auto ? node.items.length : Math.min(offset + 100, node.items.length);
        while (offset < end) {
          if (auto && rendered >= 3000) {
            limited = true;
            break;
          }
          const i = offset++;
          const child = entry.collection ? { ...matches[i], key: i } : JsonPath.child(entry, i);
          append(group, child, depth + 1);
        }
        if (offset < node.items.length) {
          const more = document.createElement("button");
          more.type = "button";
          more.className = "tool-button";
          more.textContent = "加载更多（剩余 " + (node.items.length - offset) + " 项）";
          more.onclick = () => { more.remove(); page(false); };
          group.append(more);
        }
      }
      function flip(auto) {
        if (group.hidden && !group.hasChildNodes()) page(auto);
        group.hidden = !group.hidden;
        row.setAttribute("aria-expanded", String(!group.hidden));
      }
      row.addEventListener("click", () => flip(false));
      if (expand === "all" && (depth >= 60 || rendered >= 3000)) limited = true;
      if ((expand === "initial" && depth === 0) || (expand === "all" && depth < 60 && rendered < 3000)) flip(true);
    }

    tree.replaceChildren();
    append(tree, start, 0);
    tree.scrollTop = tree.scrollLeft = 0;
    if (limited) setStatus("树较大，已限制自动展开数量，可继续手动展开节点。", "success");
  }

  function switchView(isTree) {
    if (isTree) {
      closeSearch();
      renderTree();
    }
    text.hidden = isTree;
    view.hidden = !isTree;
    get("view-text").setAttribute("aria-pressed", String(!isTree));
    get("view-tree").setAttribute("aria-pressed", String(isTree));
  }

  function display(value, info) {
    renderText(value);
    summary.textContent = info;
    switchView(preferTree && original !== undefined && !get("views").hidden);
  }

  function setOutput(value, format) {
    original = value;
    data = matches = selected = selectedButton = undefined;
    tree.replaceChildren();
    expression.removeAttribute("aria-invalid");
    const enabled = format === "JSON";
    get("views").hidden = pathButton.hidden = !enabled;
    if (!enabled) togglePath(false);
    display(value, "");
  }

  function togglePath(open) {
    pathButton.setAttribute("aria-expanded", String(open));
    form.hidden = !open;
    if (open) {
      expression.focus();
      expression.select();
    } else {
      expression.value = "";
      if (matches) resetQuery();
    }
  }

  function resetQuery() {
    expression.value = "";
    expression.removeAttribute("aria-invalid");
    matches = undefined;
    display(original, "");
    setStatus();
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (original === undefined && !ensureOutput()) return;
    if (!expression.value.trim()) return resetQuery();
    try {
      const { tree: root, raw } = inspect();
      const found = JsonPath.query(root, expression.value);
      let size = 0;
      const parts = found.map(({ node }) => {
        const part = raw(node);
        size += part.length;
        if (size > 8000000) throw new Error("查询结果过大，请缩小范围。");
        return part;
      });
      const output = JsonConverters.convert("format", "[" + parts.join(",") + "]", {
        decodeEmbedded: false, indent: Number(get("indent").value),
      }).output;
      matches = found;
      display(output, "匹配 " + found.length + " 项");
      expression.removeAttribute("aria-invalid");
      setStatus("查询完成，匹配 " + found.length + " 项。重置可恢复完整输出。", "success");
    } catch (error) {
      expression.setAttribute("aria-invalid", "true");
      setStatus(error.message, "error");
    }
  });
  pathButton.onclick = () => togglePath(form.hidden);
  get("path-clear").onclick = resetQuery;
  get("path-close").onclick = () => togglePath(false);
  expression.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      togglePath(false);
      pathButton.focus();
    }
    event.stopPropagation();
  };
  function showText() {
    preferTree = false;
    switchView(false);
  }
  get("view-text").onclick = showText;
  get("view-tree").onclick = () => {
    if (original === undefined && !ensureOutput()) return;
    preferTree = true;
    switchView(true);
  };
  get("expand-all").onclick = () => renderTree("all");
  get("collapse-all").onclick = () => renderTree("none");
  get("copy-path").onclick = () => copyText(selected.path, "已复制 JSONPath。");
  get("copy-value").onclick = () => {
    const { node, collection } = selected;
    let value;
    if (collection) value = "[" + matches.map(entry => data.raw(entry.node)).join(",") + "]";
    else if (node.token?.startsWith('"')) value = JSON.parse(node.token);
    else value = data.raw(node);
    copyText(value, "已复制节点值。");
  };
  return { setOutput, showText, isTree: () => !view.hidden };
}
