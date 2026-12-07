import test from "node:test";
import assert from "node:assert/strict";
import { cachedRequest, invalidateMutation, peek, scopeCache } from "./requestCache.js";

test("cache isolates requests, retries failures and detaches invalidated in-flight reads", async () => {
  scopeCache("citizen-1");
  const key = "/reports?page=1";
  const first = { success: true, data: [1] };
  let finish;
  const pending = cachedRequest(key, () => new Promise(resolve => { finish = resolve; }));
  assert.equal(cachedRequest(key, assert.fail), pending);
  invalidateMutation("/projects/7");
  const current = await cachedRequest(key, async () => first);
  finish({ success: true, data: [] });
  await pending;
  assert.equal(peek(key), current);
  assert.equal(await cachedRequest(key, assert.fail), first);
  assert.equal(peek("/reports?page=2"), undefined);
  invalidateMutation("/notifications/1/read");
  assert.equal(await cachedRequest(key, assert.fail), first);
  invalidateMutation("/reports/1");
  assert.equal(peek(key), first);
  await cachedRequest(key, async () => ({ success: false }));
  assert.equal(await cachedRequest(key, async () => first), first);
  scopeCache("citizen-2");
  assert.equal(peek(key), undefined);
});
