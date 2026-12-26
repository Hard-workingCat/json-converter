(function (root) {
  "use strict";

  // All operations work on token ranges, never on rounded JS numbers.
  function child(parent, index) {
    const { node, path } = parent;
    const item = node.items[index];
    if (node.kind === "array") {
      return { node: item, key: index, path: path + "[" + index + "]" };
    }
    const { key, value } = item;
    const suffix = /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key) ? "." + key : "[" + JSON.stringify(key) + "]";
    return { node: value, key, path: path + suffix };
  }

  function parse(expression) {
    const text = expression.trim();
    if (text[0] !== "$") throw new Error("JSONPath 请以 $ 开头，例如 $.users[*].name");
    let pos = 1;
    const steps = [];
    const fail = () => { throw new Error("第 " + (pos + 1) + " 个字符附近的 JSONPath 无效。支持字段、下标、通配符、切片和递归查找。"); };
    function spaces() {
      while (/\s/.test(text.charAt(pos))) pos++;
    }
    function quoted() {
      const quote = text[pos++];
      let encoded = '"';
      while (pos < text.length) {
        const ch = text[pos++];
        if (ch === quote) {
          try {
            return JSON.parse(encoded + '"');
          } catch {
            fail();
          }
        } else if (ch === "\\") {
          const escaped = text[pos++];
          encoded += quote === "'" && escaped === "'" ? "'" : "\\" + escaped;
        } else encoded += ch === '"' ? '\\"' : ch;
      }
      fail();
    }
    function bracket() {
      pos++;
      spaces();
      let step;
      if (text[pos] === '"' || text[pos] === "'") {
        step = { key: quoted() };
      } else if (text[pos] === "*") {
        step = { wildcard: true };
        pos++;
      } else {
        const end = text.indexOf("]", pos);
        if (end === -1) fail();
        const parts = text.slice(pos, end).split(":").map(s => s.trim());
        if (parts.length > 3 || parts.some(p => p && (!/^-?\d+$/.test(p) || !Number.isSafeInteger(+p)))) fail();
        if (parts.length === 1) {
          if (!parts[0]) fail();
          step = { index: Number(parts[0]) };
        } else {
          const [start, stop, stride = 1] = parts.map(p => p ? Number(p) : undefined);
          if (stride === 0) fail();
          step = { slice: { start, stop, stride } };
        }
        pos = end;
      }
      spaces();
      if (text[pos++] !== "]") fail();
      return step;
    }
    while (pos < text.length) {
      spaces();
      const recursive = text.startsWith("..", pos);
      if (recursive) pos += 2;
      let step;
      if (text[pos] === "[") step = bracket();
      else {
        if (!recursive && text[pos++] !== ".") fail();
        if (text[pos] === "*") {
          step = { wildcard: true };
          pos++;
        } else {
          const name = /^[\p{L}_][\p{L}\p{M}\p{N}_]*/u.exec(text.slice(pos));
          if (!name) fail();
          step = { key: name[0] };
          pos += name[0].length;
        }
      }
      steps.push({ ...step, recursive });
    }
    return steps;
  }

  function* indices(node, step, check) {
    const length = node.items?.length ?? 0;
    if (!length) return;
    if (step.wildcard) {
      for (let i = 0; i < length; i++) yield i;
    } else if (node.kind === "object" && step.key !== undefined) {
      for (let i = 0; i < length; i++) {
        check();
        if (node.items[i].key === step.key) yield i;
      }
    } else if (node.kind === "array" && step.index !== undefined) {
      const i = step.index < 0 ? length + step.index : step.index;
      if (i >= 0 && i < length) yield i;
    } else if (node.kind === "array" && step.slice) {
      const { start, stop, stride } = step.slice;
      const lower = stride > 0 ? 0 : -1;
      const clamp = n => Math.max(lower, Math.min(n < 0 ? n + length : n, length + lower));
      const begin = start === undefined ? (stride > 0 ? 0 : length - 1) : clamp(start);
      const end = stop === undefined ? (stride > 0 ? length : -1) : clamp(stop);
      for (let i = begin; stride > 0 ? i < end : i > end; i += stride) yield i;
    }
  }

  function query(tree, expression) {
    let matches = [{ node: tree, path: "$" }];
    let budget = 500000;
    function check() {
      if (--budget < 0) throw new Error("查询范围太大，请缩小查找范围。");
    }
    for (const step of parse(expression)) {
      const next = [];
      const stack = matches.reverse();
      while (stack.length) {
        check();
        const parent = stack.pop();
        for (const i of indices(parent.node, step, check)) {
          check();
          next.push(child(parent, i));
          if (next.length > 50000) throw new Error("匹配超过 50,000 项，请使用切片缩小范围。");
        }
        if (step.recursive && parent.node.items) {
          for (let i = parent.node.items.length - 1; i >= 0; i--) {
            check();
            const item = child(parent, i);
            if (item.node.items) stack.push(item);
          }
        }
      }
      matches = next;
    }
    return matches;
  }

  const api = { child, query };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JsonPath = api;
})(globalThis);
