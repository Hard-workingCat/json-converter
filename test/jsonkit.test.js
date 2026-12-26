"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { convert, inspect } = require("../converters");
const { query, child } = require("../json-path");

const output = (mode, input, options) => convert(mode, input, options).output;

test("bare encoding and multiple layers", () => {
  const json = '{"id":1}';
  for (const value of ["eyJpZCI6MX0=", "eyJpZCI6MX0", "eyJp\nZCI6MX0=", encodeURIComponent(json),
    encodeURIComponent(encodeURIComponent(json)), '{\\"id\\":1}', JSON.stringify(JSON.stringify(json))]) {
    assert.deepEqual(JSON.parse(output("format", value)), { id: 1 });
  }
  assert.deepEqual(convert("format", "eyJpZCI6MX0%3D").steps, ["URL 解码", "Base64 解码"]);
  assert.equal(output("format", "e30="), "{}");
  assert.equal(output("format", "W10"), "[]");
});

test("format opt-out and strict modes never reinterpret strings", () => {
  for (const mode of ["minify", "validate", "format"]) {
    assert.throws(() => output(mode, "eyJpZCI6MX0=", { decodeEmbedded: false }), /语法错误/);
    assert.equal(output(mode, '"[]"', { decodeEmbedded: false }), '"[]"');
  }
  for (const value of ["5L2g5aW9", "{bad}", "%E4%BD", '{"x":1,}', "x%ZZ", "YWJj"]) {
    assert.throws(() => output("format", value), /语法错误/);
  }
  assert.deepEqual(JSON.parse(output("format", '{"[]":"5L2g5aW9","v":"%E4%BD%A0"}')), { "[]": "5L2g5aW9", v: "%E4%BD%A0" });
});

test("embedded JSON keeps keys, large numbers, duplicate fields and original order", () => {
  const body = '{"10":1234567890123456789,"2":1.00,"2":1e+3}';
  const source = JSON.stringify({ "[]": body, data: "eyJpZCI6MX0%3D" });
  const { output: formatted, decodedCount } = convert("format", source);
  assert.equal(decodedCount, 2);
  assert.equal(output("minify", formatted), '{"[]":' + body + ',"data":{"id":1}}');
});

test("Unicode display is optional and JSON control characters remain valid", () => {
  const json = '{"name":"\\u4f60\\u597d","literal":"\\\\u4f60","ctrl":"\\u000a\\u0022","id":9999999999999999999}';
  assert.match(output("format", json), /\\u4f60/);
  const formatted = output("format", json, { readable: true });
  assert.match(formatted, /你好/);
  assert.match(formatted, /9999999999999999999/);
  assert.deepEqual(JSON.parse(formatted), JSON.parse(json));
});

for (const [encode, decode] of [
  ["base64-encode", "base64-decode"], ["base64url-encode", "base64-decode"],
  ["url-encode", "url-decode"], ["unicode-encode", "unicode-decode"], ["escape", "unescape"],
]) {
  test(encode + " round-trip", () => {
    for (const message of ["\ufeff你好 😊", '{"name":"小林"}', "\n\t\r", "a+b %#", "a\\u4f60", "🌟".repeat(5000)]) {
      assert.equal(output(decode, output(encode, message)), message);
    }
  });
}

test("codec errors and unquoted fragments", () => {
  assert.throws(() => output("url-decode", "%FF"));
  assert.throws(() => output("base64-decode", "abc#"));
  assert.throws(() => output("base64-decode", "/w=="), /UTF-8/);
  assert.throws(() => output("unescape", "\\q"));
  assert.equal(output("unescape", '{\\"a\\":1}'), '{"a":1}');
  assert.equal(output("url-decode", "a%20b+c"), "a b+c");
  assert.equal(output("unicode-decode", "\\uD83D\\uDE00"), "😀");
});

test("timestamps, explicit offsets, invalid dates", () => {
  for (const value of ["1735689600", "1735689600000", "2025-01-01T08:00:00+08:00", "2025-01-01 00:00:00Z"]) {
    assert.match(output("timestamp", value), /2025-01-01T00:00:00\.000Z/);
  }
  assert.match(output("timestamp", "0"), /1970-01-01/);
  assert.match(output("timestamp", "2024-02-29T00:00:00.123Z"), /1709164800123/);
  for (const bad of ["2025-02-29", "2025-01-01 24:00:00", "abc", "12345678901"]) {
    assert.throws(() => output("timestamp", bad));
  }
});

test("JSONPath covers nested keys, negative indices, slices, wildcards and recursive lookup", () => {
  const { tree, raw } = inspect('{"users":[{"id":1234567890123456789},{"id":2},{"id":3}],"名称":"示例","a.b":[4]}');
  const get = path => query(tree, path).map(item => raw(item.node));
  assert.deepEqual(get("$.users[*].id"), ["1234567890123456789", "2", "3"]);
  assert.deepEqual(get("$..id"), get("$.users[*].id"));
  assert.deepEqual(get("$['users'][-1].id"), ["3"]);
  assert.deepEqual(get("$.users[::-2].id"), ["3", "1234567890123456789"]);
  assert.deepEqual(get("$.users[1:3].id"), ["2", "3"]);
  assert.deepEqual(get("$.名称"), ['"示例"']);
  assert.deepEqual(get('$["a.b"][0]'), ["4"]);
  assert.deepEqual(get("$.users[5]"), []);
  assert.deepEqual(get("$.missing"), []);
  assert.equal(query(tree, "$")[0].node, tree);
  assert.equal(query(tree, "$..id")[1].path, "$.users[1].id");
});

test("copy-path round-trip for unusual field names and JSON scalars", () => {
  const keys = ["", "a.b", "a[b]", "x'y", 'a"b', "\\", "0", "😃", "a\nb", "__proto__", "constructor"];
  const { tree } = inspect(JSON.stringify(Object.fromEntries(keys.map((k, i) => [k, i]))));
  for (let i = 0; i < keys.length; i++) {
    const entry = child({ node: tree, path: "$" }, i);
    assert.equal(query(tree, entry.path)[0].node, entry.node);
  }
  assert.equal(query(inspect("null").tree, "$")[0].node.token, "null");
});

test("JSONPath rejects unsupported expressions without executing code", () => {
  for (const expr of ["id", "$..", "$.x[", "$[]", "$[::0]", "$.[0]", "$[?(@.id)]", "$.x()"]) {
    assert.throws(() => query(inspect("{}").tree, expr), /JSONPath/);
  }
});

test("format, minify, validate and BOM", () => {
  assert.equal(output("format", "\uFEFF[false]", { indent: 4 }), "[\n    false\n]");
  assert.equal(output("minify", '  [ "a b", null ]'), '["a b",null]');
  assert.equal(output("validate", "  [1]"), "  [1]");
});

test("CSV, YAML and XML keep the original conversion behavior", () => {
  const source = '[{"id":"001","name":"a,b","n":1}]';
  const csv = output("json-to-csv", source);
  assert.equal(csv, 'id,name,n\r\n001,"a,b",1');
  assert.deepEqual(JSON.parse(output("csv-to-json", csv)), [{ id: "001", name: "a,b", n: "1" }]);
  assert.throws(() => output("csv-to-json", "name,name\nabc,def"), /重复/);
  assert.match(output("json-to-xml", '{"key":"a&b"}'), /<key>a&amp;b<\/key>/);
  assert.equal(output("json-to-yaml", '{"key":"001"}'), '"key": "001"');
});
