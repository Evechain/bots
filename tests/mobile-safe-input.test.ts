import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePhoneNumber,
  normalizeHttpUrl,
  normalizeReminderSeconds,
} from "../apps/mobile/src/services/safe-input.js";

test("phone handoff accepts international numbers and rejects unsafe values", () => {
  assert.equal(normalizePhoneNumber("+1 (415) 555-0134"), "+14155550134");
  assert.equal(normalizePhoneNumber("234-803-123-4567"), "2348031234567");
  assert.throws(() => normalizePhoneNumber("javascript:alert(1)"));
  assert.throws(() => normalizePhoneNumber("12"));
});
test("URL handoff only permits HTTP and HTTPS", () => {
  assert.equal(normalizeHttpUrl("https://example.com/path"), "https://example.com/path");
  assert.throws(() => normalizeHttpUrl("javascript:alert(1)"));
  assert.throws(() => normalizeHttpUrl("file:///etc/passwd"));
  assert.throws(() => normalizeHttpUrl("https://user:pass@example.com"));
});
test("reminder delays are finite and bounded", () => {
  assert.equal(normalizeReminderSeconds("60"), 60);
  assert.equal(normalizeReminderSeconds(5.9), 5);
  assert.throws(() => normalizeReminderSeconds(4));
  assert.throws(() => normalizeReminderSeconds(60 * 60 * 24 * 31));
  assert.throws(() => normalizeReminderSeconds("in a while"));
});
