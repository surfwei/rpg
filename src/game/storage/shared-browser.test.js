import assert from "node:assert/strict";
import { test } from "node:test";
import { getStorageAdapter, setStorageAdapter } from "./runtime.js";
import { Store } from "./save-v1.js";
import { createSharedSaves } from "./shared-browser.js";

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
