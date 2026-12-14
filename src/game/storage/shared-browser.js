import { getStorageAdapter, setStorageAdapter } from "./runtime.js";
import { Store } from "./save-v1.js";
import { studyKey } from "./study-v1.js";

/** @typedef {import('./runtime.js').StorageAdapter} StorageAdapter */
/** @typedef {string | null} SlotValue */
/** @typedef {{previous: SlotValue | undefined, canRestore: boolean, blocked: string}} AutoRun */
/** @typedef {{slot: string, previous: SlotValue | undefined, result?: Promise<boolean>}} WriteIntent */
/** @typedef {{slot: string, automatic: boolean, error: string}} WriteResult */

const endpoint = "/__mq/saves";
const unavailable = "无法连接共享存档。请确认本机的 pnpm dev 正在运行，然后重试。";
const conflict = "共享存档已被其他窗口或终端更改，未覆盖。请查看最新存档后重试。";
/** A campaign refresh does not reload the active learning profile. */
const studyConflict = "词库或学习进度已被其他窗口或终端更改，未覆盖。请刷新页面后重试。";
/** A failed initial read must not authorize replacing an unknown learning profile. */
const studyUnavailable = "未能确认词库和学习进度已保存。请检查本机开发服务器并刷新页面。";
const autoReplaced = "共享自动存档已更换，本次游历不会自动覆盖它。请手动另存或重新读取。";
const autoConflict =
  "自动存档已被其他窗口或终端更改，已暂停本次游历的自动保存。请手动另存或重新读取。";
const autoUnknown = "开始游历时未能确认共享存档，已暂停本次游历的自动保存。请手动另存或重新读取。";

/** @param {string} hostname The bridge accepts only these canonical loopback hosts. */
export function isSharedSaveHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** @type {ReturnType<typeof createSharedSaves> | null} No bridge is used in browser-only mode. */
export let sharedSaves = null;

/** Preload campaigns and study data before starting the controller, with no local fallback. */
export async function connectSharedSaves() {
  sharedSaves = createSharedSaves();
  await sharedSaves.refresh();
  setStorageAdapter(sharedSaves.adapter);
}

/** @param {string} slot Each legacy slot gets only one automatic migration attempt. */
function migrationKey(slot) {
  return `mq.shared-migration.v1.${slot}`;
}

/** @param {unknown} value @returns {value is SlotValue} */
function isSlotValue(value) {
  return value === null || typeof value === "string";
}

/**
 * Keep only confirmed slot contents in the synchronous rules adapter. Every mutation runs
 * in order, but uses the snapshot its author saw rather than rebasing after a conflict.
 * @param {typeof fetch} [fetcher]
 */
export function createSharedSaves(fetcher = fetch) {
  const browser = getStorageAdapter();
  const slotByKey = new Map(Store.SLOTS.map((slot) => [Store.keys.save(slot), slot]));
  slotByKey.set(studyKey, "study");
  /** @type {Map<string, SlotValue>} */
  const slots = new Map();
  /** @type {Map<string, SlotValue>} Original legacy bytes, validated before switching adapters. */
  const legacy = new Map();
  for (const slot of Store.SLOTS) {
    if (browser.get(migrationKey(slot)) !== null) continue;
    let raw = null;
    if (browser.get(Store.keys.save(slot)) !== null) {
      try {
        raw = Store.exportSlot(slot);
      } catch {
        // Leave invalid legacy records untouched in browser-only mode.
      }
    }
    legacy.set(slot, raw);
  }

  /** @type {Promise<void>} Orders GET snapshots and POSTs against the same slot cache. */
  let tail = Promise.resolve();
  /** @type {{result: Promise<boolean>, after: Promise<void>} | null} */
  let reading = null;
  /** @type {WriteIntent | null} The exact expectation attached to an explicit rules write. */
  let intent = null;
  /** @type {AutoRun | null} Autosave baseline for the active campaign. */
  let autoRun = null;
  /** @type {{previous: SlotValue | undefined, blocked: string} | null} Only our own successful writes advance this session's baseline. */
  let study = null;
  /** Outstanding writes of either kind, including those waiting on another request. */
  let pending = 0;
  /** Campaign status must not imply a character was saved after a vocabulary review. */
  let campaignPending = 0;
  let problem = unavailable;

  /** @template T @param {() => Promise<T>} task @returns {Promise<T>} */
  function enqueue(task) {
    const result = tail.then(task);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  /** @param {RequestInit} [options] */
  async function request(options) {
    let response;
    try {
      response = await fetcher(endpoint, {
        mode: "same-origin",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        ...options,
      });
    } catch {
      throw new Error(unavailable);
    }
    if (response.status === 403)
      throw new Error("共享存档访问被拒绝。请从本机的开发服务器地址打开游戏。");
    return response;
  }

  /** @param {Response} response */
  async function readJSON(response) {
    try {
      return await response.json();
    } catch {
      throw new Error("无法读取共享存档服务的响应。请确认本机运行的是 pnpm dev。");
    }
  }

  /** @param {string} slot @param {SlotValue} previous @param {SlotValue} value */
  async function put(slot, previous, value) {
    const response = await request({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, previous, value }),
    });
    if (response.status === 204) {
      slots.set(slot, value);
      return true;
    }
    if (response.status === 409) {
      const latest = (await readJSON(response))?.value;
      if (isSlotValue(latest)) {
        slots.set(slot, latest);
        return false;
      }
    }
    throw new Error(`共享存档服务未确认写入（HTTP ${response.status}）。请刷新存档列表后重试。`);
  }

  /** @param {boolean} [replaced] Whether an explicit operation just replaced the slot. */
  function reconcileAutosave(replaced) {
    if (autoRun && !autoRun.blocked && autoRun.previous !== slots.get("auto"))
      autoRun.blocked = replaced ? autoReplaced : autoConflict;
  }

  async function migrateLegacy() {
    for (const [slot, value] of legacy) {
      if (browser.get(migrationKey(slot)) === null) {
        // Claim the one-time attempt before sending. A lost response must not make a deleted
        // shared slot eligible for reimport; the original remains available for manual recovery.
        browser.set(migrationKey(slot), "1");
        if (value !== null && slots.get(slot) === null) {
          try {
            await put(slot, null, value);
          } catch (error) {
            throw new Error(`${error.message} 浏览器原存档未修改，可在浏览器存档模式中找回。`);
          }
        }
      }
      legacy.delete(slot);
    }
  }

  async function syncSlots() {
    const response = await request();
    if (!response.ok) throw new Error(`${unavailable}（HTTP ${response.status}）`);
    const next = (await readJSON(response))?.slots;
    if (
      !next ||
      !Store.SLOTS.every((slot) => isSlotValue(next[slot])) ||
      !isSlotValue(next.study ?? null)
    )
      throw new Error("共享存档服务返回了无法识别的存档列表。请确认本机运行的是 pnpm dev。");
    for (const slot of Store.SLOTS) slots.set(slot, next[slot]);
    slots.set("study", next.study ?? null);
    await migrateLegacy();
  }

  /** @param {string} slot @param {SlotValue} value */
  function queueWrite(slot, value) {
    const selected = intent?.slot === slot ? intent : null;
    const automatic = slot === "auto" && selected?.previous === undefined;
    const run = automatic ? autoRun : null;
    /** The profile persists across campaign changes and has no explicit save intent. */
    const studying = slot === "study";
    ++pending;
    if (!studying) ++campaignPending;
    const result = enqueue(async () => {
      let error = "";
      try {
        const previous = automatic ? run?.previous : selected?.previous;
        if (studying) {
          if (study?.previous === undefined) error = studyUnavailable;
          else if (study.blocked) error = study.blocked;
          else if (await put(slot, study.previous, value)) study.previous = value;
          else error = study.blocked = studyConflict;
        } else if (problem) {
          error = problem;
        } else if (automatic && (run?.blocked || previous === undefined)) {
          error = run?.blocked || autoUnknown;
        } else if (previous === undefined || !(await put(slot, previous, value))) {
          if (run) run.blocked = autoConflict;
          error = automatic ? autoConflict : conflict;
        } else if (run) {
          run.previous = value;
          run.canRestore = true;
        }
      } catch (cause) {
        if (studying) error = studyUnavailable;
        else error = problem = cause.message;
      }
      reconcileAutosave(!automatic && slot === "auto" && !error);
      --pending;
      if (!studying) --campaignPending;
      client.onChange({ slot, automatic, error });
      return !error;
    });
    if (selected) selected.result = result;
    // Defer rendering until the synchronous rules transaction has finished.
    queueMicrotask(() => client.onChange());
  }

  const client = {
    /** @type {(result?: WriteResult) => void} Optional subscription installed by the controller. */
    onChange: () => {},
    get pending() {
      return pending;
    },
    /** @returns {number} Pending campaign writes, excluding independent study updates. */
    get campaignPending() {
      return campaignPending;
    },
    get problem() {
      return problem;
    },
    get autoProblem() {
      return autoRun?.blocked ?? "";
    },
    refresh() {
      // A new reader must wait for writes queued after the previous read.
      if (reading?.after === tail) return reading.result;
      const result = enqueue(async () => {
        try {
          const locks = globalThis.navigator?.locks;
          if (legacy.size && locks) await locks.request("mq.shared-migration.v1", syncSlots);
          else await syncSlots();
          problem = "";
        } catch (error) {
          problem = error.message;
        }
        // Never rebase the in-memory profile on an unrelated save-list refresh.
        study ??= { previous: slots.get("study"), blocked: "" };
        reconcileAutosave();
        if (reading?.result === result) reading = null;
        client.onChange();
        return !problem;
      });
      reading = { result, after: tail };
      return result;
    },
    /** @param {string} [slot] The slot loaded, if any. */
    beginCampaign(slot) {
      autoRun = {
        previous: problem ? undefined : slots.get("auto"),
        canRestore: !problem && slot === "auto",
        blocked: problem ? autoUnknown : "",
      };
    },
    endCampaign() {
      autoRun = null;
    },
    canRestoreCampaign() {
      return !problem && autoRun?.canRestore && !autoRun.blocked;
    },
    /** @param {string} slot @returns {SlotValue} */
    read(slot) {
      return slots.get(slot) ?? null;
    },
    /**
     * Bind the synchronous rules write to the exact snapshot confirmed by the UI.
     * @param {string} slot
     * @param {SlotValue | undefined} previous Undefined uses the active autosave baseline.
     * @param {() => void} action
     */
    write(slot, previous, action) {
      /** @type {WriteIntent} */
      const selected = { slot, previous };
      intent = selected;
      try {
        action();
      } finally {
        intent = null;
      }
      return selected.result ?? Promise.resolve(false);
    },
    /** @type {StorageAdapter} */
    adapter: {
      ...browser,
      get(key) {
        const slot = slotByKey.get(key);
        return slot ? client.read(slot) : browser.get(key);
      },
      set(key, value) {
        const slot = slotByKey.get(key);
        if (slot) queueWrite(slot, value);
        else browser.set(key, value);
      },
      remove(key) {
        const slot = slotByKey.get(key);
        if (slot) queueWrite(slot, null);
        else browser.remove(key);
      },
    },
  };
  return client;
}
