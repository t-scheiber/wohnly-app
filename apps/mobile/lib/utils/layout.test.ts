/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { CONTENT_MAX_WIDTH, getContentSideInset } from "./layout";

test("phones, iPad mini and 11-inch iPads in portrait stay full width", () => {
  for (const width of [375, 393, 440, 744, 820, 834, CONTENT_MAX_WIDTH + 80]) {
    assert.equal(getContentSideInset(width), 0, `width ${width}`);
  }
});

test("wide windows center a column of CONTENT_MAX_WIDTH", () => {
  for (const width of [1032, 1180, 1194, 1366]) {
    const inset = getContentSideInset(width);
    assert.ok(inset > 0, `width ${width}`);
    assert.ok(width - 2 * inset >= CONTENT_MAX_WIDTH, `column at ${width} is at least the max width`);
    assert.ok(width - 2 * inset <= CONTENT_MAX_WIDTH + 1, `column at ${width} is not wider than the max width`);
  }
});
