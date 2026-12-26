(function (root) {
  "use strict";

  const codecs = typeof module === "object" && module.exports ? require("./codecs.js") : root.JsonCodecs;
  const objectStart = "{";
  const arrayStart = "[";
  const actionFormats = {
    format: ["JSON", "JSON"],
    minify: ["JSON", "JSON"],
    validate: ["JSON", "JSON"],
    "json-to-csv": ["JSON", "CSV"],
    "csv-to-json": ["CSV", "JSON"],
    "json-to-xml": ["JSON", "XML"],
    "json-to-yaml": ["JSON", "YAML"],
    timestamp: ["文本", "文本"],
    ...Object.fromEntries(Object.keys(codecs.actions).map(key => [key, ["文本", "文本"]])),
  };

  function sourceLocation(source, position) {
    const lines = source.slice(0, position).split(/\r\n|\r|\n/);
    return `第 ${lines.length} 行，第 ${lines.at(-1).length + 1} 列`;
  }

  function validateJson(source) {
    try {
      JSON.parse(source);
    } catch (error) {
      const message = error.message;
      const position = message.match(/\bat position (\d+)/i);
      const coordinates = message.match(/\bline (\d+)\s+column (\d+)/i);
      const endedEarly = /unexpected (?:end|eof)|end of (?:the )?data/i.test(message);
      let location = "";
      if (coordinates) {
        location = `第 ${coordinates[1]} 行，第 ${coordinates[2]} 列`;
      } else if (position || endedEarly) {
        location = sourceLocation(source, position ? Number(position[1]) : source.length);
      }

      let reason = "请检查括号、逗号、引号和值的写法。";
      if (/unterminated string/i.test(message)) {
        reason = "字符串缺少结束引号。";
      } else if (endedEarly) {
        reason = "输入提前结束。";
      } else if (/double-quoted property|property name|property must be a string/i.test(message)) {
        reason = "字段名必须使用双引号，最后一个字段后不能有逗号。";
      } else if (/bad (?:unicode escape|escaped character|control character)|invalid escape/i.test(message)) {
        reason = "字符串中有无效的转义或控制字符。";
      } else if (/non-whitespace after|unexpected character after/i.test(message)) {
        reason = "完整的 JSON 值后还有其他内容。";
      }
      throw new Error(`JSON 语法错误${location ? `（${location}）` : ""}。${reason}`);
    }
  }

  function jsonTokens(source) {
    return source.match(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^ \t\r\n{}\[\],:"]+/g);
  }


  function expandEmbeddedJson(tokens) {
    const expanded = [];
    let decodedCount = 0;
    function append(source, depth) {
      for (let index = 0; index < source.length; index += 1) {
        const token = source[index];
        // Object keys remain strings, even when their text looks like JSON.
        const decoded = depth < 16 && token.startsWith('"') && source[index + 1] !== ":"
          ? codecs.detect(JSON.parse(token))
          : null;
        if (decoded === null) {
          expanded.push(token);
        } else {
          decodedCount += 1;
          append(jsonTokens(decoded.value), depth + 1);
        }
      }
    }
    append(tokens, 0);
    return { tokens: expanded, decodedCount };
  }

  function formatJson(tokens, indent) {
    let depth = 0;
    const parts = [];
    const newline = () => `\n${indent.repeat(depth)}`;
    for (const [index, token] of tokens.entries()) {
      switch (token) {
        case objectStart:
        case arrayStart:
          depth += 1;
          parts.push(token);
          if (tokens[index + 1] !== "}" && tokens[index + 1] !== "]") parts.push(newline());
          break;
        case "}":
        case "]":
          depth -= 1;
          if (tokens[index - 1] !== objectStart && tokens[index - 1] !== arrayStart) parts.push(newline());
          parts.push(token);
          break;
        case ",":
          parts.push(token, newline());
          break;
        case ":":
          parts.push(": ");
          break;
        default:
          parts.push(token);
      }
    }
    return parts.join("");
  }

  // Keep number literals and source order, including values beyond JavaScript's numeric precision.
  function jsonTree(tokens) {
    const stack = [];
    let result;
    for (const [index, token] of tokens.entries()) {
      const parent = stack.at(-1);
      if (token === "}" || token === "]") {
        stack.pop().end = index + 1;
        continue;
      }
      if (token === "," || token === ":") continue;

      if (parent?.kind === "object" && tokens[index + 1] === ":") {
        parent.key = JSON.parse(token);
        continue;
      }
      const kind = token === objectStart ? "object" : token === arrayStart ? "array" : "scalar";
      const value = { kind, start: index, end: index + 1 };
      if (kind === "scalar") {
        value.token = token;
      } else {
        value.items = [];
        stack.push(value);
      }
      if (!parent) {
        result = value;
      } else if (parent.kind === "object") {
        parent.items.push({ key: parent.key, value });
      } else {
        parent.items.push(value);
      }
    }
    return result;
  }

  function quoteCsv(value) {
    return value === "" || value.startsWith("\uFEFF") || /[",\r\n]/.test(value)
      ? `"${value.replaceAll('"', '""')}"`
      : value;
  }

  function jsonToCsv(tree, tokens) {
    if (tree.kind !== "array" || tree.items.some((value) => value.kind !== "object")) {
      throw new Error("JSON 转 CSV 需要对象数组，例如 [{\"名称\":\"示例\",\"数量\":2}]。");
    }

    const headers = new Set();
    const rows = tree.items.map((row, index) => {
      const cells = new Map();
      for (const { key, value } of row.items) {
        if (cells.has(key)) throw new Error(`第 ${index + 1} 个对象包含重复字段 ${JSON.stringify(key)}。`);
        headers.add(key);
        let cell = "";
        if (value.kind !== "scalar") {
          cell = tokens.slice(value.start, value.end).join("");
        } else if (value.token.startsWith('"')) {
          cell = JSON.parse(value.token);
        } else if (value.token !== "null") {
          cell = value.token;
        }
        cells.set(key, cell);
      }
      return cells;
    });

    if (headers.size === 0) throw new Error("对象数组至少需要一个字段，才能生成 CSV 表头。");
    const columns = [...headers];
    const lines = [columns.map(quoteCsv).join(",")];
    for (const row of rows) {
      lines.push(columns.map((key) => quoteCsv(row.get(key) ?? "")).join(","));
    }
    return lines.join("\r\n");
  }

  function readCsv(source) {
    const rows = [];
    let row = [];
    let field = "";
    let state = "start";
    let rowStart = 0;

    const finishField = () => {
      row.push(field);
      field = "";
      state = "start";
    };
    const finishRow = () => {
      finishField();
      rows.push({ cells: row, position: rowStart });
      row = [];
    };
    const fail = (index, message) => {
      throw new Error(`CSV 格式错误（${sourceLocation(source, index)}）。${message}`);
    };

    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      if (state === "quoted") {
        if (character !== '"') {
          field += character;
        } else if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          state = "closed";
        }
        continue;
      }
      if (character === ",") {
        finishField();
      } else if (character === "\r" || character === "\n") {
        finishRow();
        if (character === "\r" && source[index + 1] === "\n") index += 1;
        rowStart = index + 1;
      } else if (state === "closed") {
        fail(index, "结束引号后只能接逗号或换行。");
      } else if (character === '"') {
        if (state !== "start") fail(index, "字段中的引号需要写在成对的双引号内。");
        state = "quoted";
      } else {
        field += character;
        state = "unquoted";
      }
    }

    if (state === "quoted") fail(source.length, "字段缺少结束引号。");
    if (rowStart < source.length) finishRow();
    return rows;
  }

  function csvToJson(source, indent) {
    const [header, ...rows] = readCsv(source);
    const keys = header.cells;
    const seen = new Set();
    for (const key of keys) {
      if (seen.has(key)) throw new Error(`CSV 表头包含重复字段 ${JSON.stringify(key)}。`);
      seen.add(key);
    }

    const values = rows.map(({ cells, position }) => {
      if (cells.length !== keys.length) {
        throw new Error(`CSV 列数不一致（${sourceLocation(source, position)}）。表头有 ${keys.length} 列，这一行有 ${cells.length} 列。`);
      }
      // Serialize directly so integer-like headers retain their original column order.
      const fields = keys.map((key, index) => `${JSON.stringify(key)}: ${JSON.stringify(cells[index])}`);
      return `${indent}{\n${indent.repeat(2)}${fields.join(`,\n${indent.repeat(2)}`)}\n${indent}}`;
    });

    return values.length > 0 ? `[\n${values.join(",\n")}\n]` : "[]";
  }

  const xmlNameStart = "A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
  const xmlName = new RegExp(`^[${xmlNameStart}][${xmlNameStart}.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040-]*$`, "u");

  function xmlValue(value, attribute = false) {
    if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) {
      throw new Error("JSON 中含有 XML 1.0 不支持的字符。");
    }
    const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;");
    return attribute ? escaped.replaceAll('"', "&quot;").replaceAll("\n", "&#10;").replaceAll("\t", "&#9;") : escaped;
  }

  function jsonToXml(tree, indent) {
    const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
    function append(value, name, depth, attributes = "") {
      const padding = indent.repeat(depth);
      if (value.kind === "scalar" && value.token !== "null") {
        const content = value.token.startsWith('"') ? xmlValue(JSON.parse(value.token)) : value.token;
        lines.push(`${padding}<${name}${attributes}>${content}</${name}>`);
      } else if (!value.items?.length) {
        lines.push(`${padding}<${name}${attributes}/>`);
      } else {
        lines.push(`${padding}<${name}${attributes}>`);
        if (value.kind === "array") {
          for (const item of value.items) append(item, "item", depth + 1);
        } else {
          for (const entry of value.items) {
            if (xmlName.test(entry.key) && !/^xml/i.test(entry.key) && entry.key !== "entry") {
              append(entry.value, entry.key, depth + 1);
            } else {
              append(entry.value, "entry", depth + 1, ` key="${xmlValue(entry.key, true)}"`);
            }
          }
        }
        lines.push(`${padding}</${name}>`);
      }
    }

    append(tree, "root", 0);
    return lines.join("\n");
  }

  function yamlString(value) {
    if (/[\uD800-\uDFFF]/u.test(value)) throw new Error("JSON 中含有 YAML 不支持的单独代理字符。");
    return JSON.stringify(value).replace(/[\u007F-\u009F\u2028\u2029\uFEFF\uFFFE\uFFFF]/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
  }

  function jsonToYaml(tree, indent) {
    const lines = [];
    function append(value, depth, prefix = "") {
      const padding = indent.repeat(depth);
      if (value.kind === "scalar") {
        const content = value.token.startsWith('"') ? yamlString(JSON.parse(value.token)) : value.token;
        lines.push(`${padding}${prefix}${content}`);
      } else if (value.items.length === 0) {
        lines.push(`${padding}${prefix}${value.kind === "array" ? "[]" : "{}"}`);
      } else {
        if (prefix) lines.push(`${padding}${prefix.trimEnd()}`);
        const childDepth = prefix ? depth + 1 : depth;
        if (value.kind === "array") {
          for (const item of value.items) append(item, childDepth, "- ");
        } else {
          const keys = new Set();
          for (const entry of value.items) {
            if (keys.has(entry.key)) throw new Error(`YAML 映射包含重复字段 ${JSON.stringify(entry.key)}。`);
            keys.add(entry.key);
            const key = yamlString(entry.key);
            if (key.length > 1024) {
              lines.push(`${indent.repeat(childDepth)}? ${key}`);
              append(entry.value, childDepth, ": ");
            } else {
              append(entry.value, childDepth, `${key}: `);
            }
          }
        }
      }
    }

    append(tree, 0);
    return lines.join("\n");
  }

  function inspect(source) {
    validateJson(source);
    const tokens = jsonTokens(source);
    const tree = jsonTree(tokens);
    const raw = node => tokens.slice(node.start, node.end).join("");
    return { tree, raw };
  }

  function convert(action, input, { indent: width = 2, decodeEmbedded = true, readable = false } = {}) {
    if (!Object.hasOwn(actionFormats, action)) throw new Error("请选择有效的转换方式。");
    const [inputFormat, outputFormat] = actionFormats[action];
    let source = input.replace(/^\uFEFF/, "");
    if (Object.hasOwn(codecs.actions, action) || action === "timestamp") {
      if (!input.length) throw new Error("请输入需要处理的文本。");
      const output = action === "timestamp" ? codecs.timestamp(input) : codecs.actions[action](input);
      return { output, inputFormat, outputFormat, decodedCount: 0, steps: [] };
    }
    if (/^[ \t\r\n]*$/.test(source)) throw new Error('请输入 ' + inputFormat + ' 内容。');
    const indent = " ".repeat(width === 4 ? 4 : 2);

    let output;
    let decodedCount = 0;
    let steps = [];
    if (action === "csv-to-json") {
      output = csvToJson(source, indent);
    } else {
      try {
        validateJson(source);
      } catch (error) {
        const detected = action === "format" && decodeEmbedded && codecs.detect(source);
        if (!detected) throw error;
        source = detected.value;
        steps = detected.steps;
      }
      if (action === "validate") {
        output = input;
      } else {
        const tokens = jsonTokens(source);
        if (action === "minify") {
          output = tokens.join("");
        } else if (action === "format") {
          const expanded = decodeEmbedded ? expandEmbeddedJson(tokens) : { tokens, decodedCount: 0 };
          decodedCount = expanded.decodedCount;
          // Only rewrite string tokens, preserving integer digits, key order and duplicate fields.
          const visible = readable ? expanded.tokens.map(token =>
            token.startsWith('"') && token.includes("\\u") ? JSON.stringify(JSON.parse(token)) : token
          ) : expanded.tokens;
          output = formatJson(visible, indent);
        } else {
          const tree = jsonTree(tokens);
          try {
            if (action === "json-to-csv") output = jsonToCsv(tree, tokens);
            if (action === "json-to-xml") output = jsonToXml(tree, indent);
            if (action === "json-to-yaml") output = jsonToYaml(tree, indent);
          } catch (error) {
            if (error instanceof RangeError) throw new Error("输入的嵌套层级或转换结果超出处理范围。");
            throw error;
          }
        }
      }
    }
    return { output, inputFormat, outputFormat, decodedCount, steps };
  }

  const api = { convert, inspect };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JsonConverters = api;
})(globalThis);
