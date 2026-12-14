import assert from "node:assert/strict";
import { test } from "node:test";
import { getStorageAdapter, setStorageAdapter } from "./runtime.js";
import { Store } from "./save-v1.js";
import { createSharedSaves } from "./shared-browser.js";
import { studyKey } from "./study-v1.js";

/** @param {import('node:test').TestContext} t */
function browserStorage(t) {
  const original = getStorageAdapter();
  const values = new Map();
  const browser = {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => values.set(key, value),
    remove: (key) => values.delete(key),
  };
  setStorageAdapter(browser);
  t.after(() => setStorageAdapter(original));
  return browser;
}

function bridge() {
  /** @type {Record<string, string | null>} An empty legacy response may omit the study entry. */
  const slots = { auto: null, 1: null, 2: null, 3: null };
  const server = {
    slots,
    available: true,
    /** @type {typeof fetch} */
    async fetch(_input, init) {
      if (!server.available) throw new TypeError("offline");
      if (init?.method !== "POST") return Response.json({ slots });
      const { slot, previous, value } = JSON.parse(String(init.body));
      if (slots[slot] !== previous) return Response.json({ value: slots[slot] }, { status: 409 });
      slots[slot] = value;
      return new Response(null, { status: 204 });
    },
  };
  return server;
}

test("same-origin migration preserves exact bytes, occupied slots, and browser originals", async (t) => {
  const local = browserStorage(t);
  const { Game } = await import("../rules/system.js");
  Game.newGame({ name: "本地旅人", race: "human", cls: "knight", background: "soldier" });
  const formerAuto = local.get(Store.keys.save("auto")) + "\n";
  const key = Store.keys.save("1");
  local.set(key, formerAuto);
  const server = bridge();
  server.slots.auto = '{"existing":"terminal"}';
  const client = createSharedSaves(server.fetch);

  assert.equal(await client.refresh(), true);
  assert.equal(server.slots[1], formerAuto);
  assert.equal(server.slots.auto, '{"existing":"terminal"}');
  assert.equal(local.get(key), formerAuto);
  assert.equal(local.get(Store.keys.save("auto")) + "\n", formerAuto);

  server.slots[1] = server.slots.auto = null;
  const reopened = createSharedSaves(server.fetch);
  assert.equal(await reopened.refresh(), true);
  assert.equal(reopened.read("1"), null);
  assert.equal(reopened.read("auto"), null);
});

test("queued autosaves stop after an external deletion rather than recreating it", async (t) => {
  browserStorage(t);
  const server = bridge();
  server.slots.auto = "loaded";
  const client = createSharedSaves(server.fetch);
  assert.equal(await client.refresh(), true);
  client.beginCampaign("auto");
  const key = Store.keys.save("auto");

  const first = client.write("auto", undefined, () => client.adapter.set(key, "first"));
  const next = client.write("auto", undefined, () => client.adapter.set(key, "next"));
  assert.equal(client.read("auto"), "loaded");
  assert.deepEqual(await Promise.all([first, next]), [true, true]);
  assert.equal(client.read("auto"), "next");

  server.slots.auto = null;
  const stale = client.write("auto", undefined, () => client.adapter.set(key, "stale"));
  const queued = client.write("auto", undefined, () => client.adapter.set(key, "queued"));
  assert.deepEqual(await Promise.all([stale, queued]), [false, false]);
  assert.equal(server.slots.auto, null);
  assert.equal(client.read("auto"), null);
});

/** A campaign refresh may reveal newer data but must not rebase the active learning session. */
test("study bursts chain confirmed writes and stop on stale data across campaign refreshes", async (t) => {
  /** Browser-only data must not migrate or become a fallback for the shared profile. */
  const local = browserStorage(t);
  local.set(studyKey, "浏览器词库");
  /** Model a profile already created by the other runtime. */
  const server = bridge();
  server.slots.study = "起始词库";
  /** The profile writer uses the synchronous adapter, without campaign save intents. */
  const client = createSharedSaves(server.fetch);
  /** @type {Array<{slot: string, automatic: boolean, error: string}>} Completed operations only. */
  const writes = [];
  client.onChange = (result) => {
    if (result) writes.push(result);
  };
  await client.refresh();
  assert.equal(client.adapter.get(studyKey), "起始词库");
  client.adapter.set(studyKey, "切换词库");
  client.adapter.set(studyKey, "更新进度");
  assert.equal(client.pending, 2);
  assert.equal(client.campaignPending, 0);
  await client.refresh();
  assert.equal(server.slots.study, "更新进度");
  assert.deepEqual(writes, [
    { slot: "study", automatic: false, error: "" },
    { slot: "study", automatic: false, error: "" },
  ]);

  server.slots.study = "终端新进度";
  await client.refresh();
  client.adapter.set(studyKey, "过期答案");
  client.adapter.set(studyKey, "排队中的答案");
  await client.refresh();
  assert.equal(writes.length, 4);
  for (const result of writes.slice(2)) {
    assert.equal(result.slot, "study");
    assert.equal(result.automatic, false);
    assert.match(result.error, /刷新页面/);
  }
  assert.equal(server.slots.study, "终端新进度");
  assert.equal(local.get(studyKey), "浏览器词库");
  assert.equal(client.problem, "");
  assert.equal(client.pending, 0);
});

test("unavailable shared writes do not fall back to legacy slots and do not retry later", async (t) => {
  const local = browserStorage(t);
  const key = Store.keys.save("2");
  local.set(key, "legacy");
  const server = bridge();
  server.available = false;
  const client = createSharedSaves(server.fetch);

  assert.equal(await client.refresh(), false);
  assert.equal(client.adapter.get(key), null);
  assert.equal(await client.write("2", null, () => client.adapter.set(key, "new")), false);
  assert.equal(local.get(key), "legacy");
  client.adapter.set(Store.keys.settings, '{"autoSave":false}');
  assert.equal(local.get(Store.keys.settings), '{"autoSave":false}');

  server.available = true;
  assert.equal(await client.refresh(), true);
  assert.equal(server.slots[2], null);
  assert.equal(client.adapter.get(key), null);
});

test("a save confirmed against old bytes cannot replace the newer slot even after refresh", async (t) => {
  browserStorage(t);
  const server = bridge();
  server.slots[1] = "shown in confirmation";
  const client = createSharedSaves(server.fetch);
  assert.equal(await client.refresh(), true);
  const previous = client.read("1");
  server.slots[1] = "changed in terminal";
  assert.equal(await client.refresh(), true);
  assert.equal(
    await client.write("1", previous, () => client.adapter.remove(Store.keys.save("1"))),
    false,
  );
  assert.equal(client.read("1"), "changed in terminal");
});
