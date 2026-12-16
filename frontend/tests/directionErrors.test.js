import test from "node:test";
import assert from "node:assert/strict";
import { directionFailure } from "../src/utils/directionErrors.js";

test("configuration errors on either backend revision point to an administrator without retry", () => {
  for (const result of [
    { status: 503, detail: { code: "directions_configuration" } },
    { status: 503, error: "Directions are not configured." },
  ]) {
    const failure = directionFailure(result);
    assert.match(failure.message, /administrator/);
    assert.equal(failure.retryable, false);
  }
});

test("network and quota failures have specific recovery guidance", () => {
  assert.match(directionFailure({ status: 0 }).message, /internet connection/);
  assert.match(directionFailure({ status: 429 }).message, /try again later/);
  for (const status of [0, 408, 429, 502, 503, 504]) {
    assert.equal(directionFailure({ status }).retryable, true);
  }
});

test("preserve actionable pin and assignment errors without suggesting a blind retry", () => {
  for (const status of [403, 404, 422]) {
    const error = "No map pin saved.";
    assert.deepEqual(directionFailure({ status, error }), { message: error, retryable: false });
  }
});
