import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeSeed, parseSeed, SEED_ALPHABET } from "../isaac-seed.mjs";

test("runs use 32 canonical symbols, including V at index 27", () => {
  assert.equal(new Set(SEED_ALPHABET).size, 32);
  assert.equal(SEED_ALPHABET[27], "V");
  assert.doesNotMatch(SEED_ALPHABET, /[IOU5]/);
});

test("codec matches published seed examples and uint32 boundary vectors", () => {
  const vectors = [
    ["3JY1 6FLR", 3318088168], // web port's drive_floors.mjs native example
    ["T1MM AY48", 2184826798], // Isaac debug console documentation example
    ["B911 99AC", 1],
    ["QAJJ AAYC", 0x7fffffff],
    ["T911 99JF", 0x80000000],
    ["8AJJ AAYH", 0xffffffff],
    ["D1PW XBN9", 0x12345678],
  ];
  for (const [seed, value] of vectors) {
    assert.deepEqual(parseSeed(seed.toLowerCase() + "  "), {
      ok: true, seed, compact: seed.replace(" ", ""), value,
    });
    assert.equal(encodeSeed(value), seed);
  }
});

test("leading mistakes, invalid checksums, and reserved zero fail closed", () => {
  assert.equal(parseSeed(0).code, "type");
  assert.equal(parseSeed("123").code, "length");
  assert.equal(parseSeed("TIMM AY48").code, "alphabet");
  assert.equal(parseSeed("T1MM-A48").code, "alphabet");
  assert.equal(parseSeed("T1MM AY49").code, "checksum");
  assert.equal(parseSeed("B911 99JA").code, "zero");
  for (const n of [0, -1, 0x100000000, NaN, 1.5, "1"]) {
    assert.throws(() => encodeSeed(n), RangeError);
  }
});

test("generated examples round-trip through the full uint32 space", () => {
  let n = 12345678;
  for (let i = 0; i < 2048; i++) {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0;
    const decoded = parseSeed(encodeSeed(n));
    assert.equal(decoded.value, n);
  }
});
