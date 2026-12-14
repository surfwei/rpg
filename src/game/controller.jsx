/* =============================================================================
   Medieval Quest - game controller
   Connects the game rules to the title screen, character creation, dialogue,
   shops, exploration events and combat.
   ============================================================================= */
import { Button, TextInput } from "@carbon/react";
import { BookOpen } from "@withicons/react";
import React, { Fragment } from "react";
import { flushSync } from "react-dom";
import { audio } from "./audio.js";
import { DATA } from "./rules/gamedata.js";
import {
  Achievements,
  Bus,
  campaign,
  Combat,
  Crafting,
  Economy,
  Game,
  Hero,
  Quests,
  Store,
  Study,
  Util,
  World,
} from "./rules/system.js";
import { shellStore } from "./state/shell.js";
import { isSharedSaveHost, sharedSaves } from "./storage/shared-browser.js";
import { View, Screens } from "./ui/views.jsx";
import { Modal, Toast, renderRegions } from "./ui/presentation.jsx";
import { CurrentBook, StudyManager } from "./ui/study.jsx";
import { Phonetic, pronounce, PronounceButton } from "./ui/pronunciation.jsx";
import { CombatEffects, CombatLog, FighterPortrait, FloatingValues } from "./ui/combat-effects.jsx";

/** Resolve a stable game host by its DOM ID. */
const $ = (id) => document.getElementById(id);
/** Explicit browser mode keeps the legacy origin-local slots available for JSON exchange. */
const browserRecovery =
  import.meta.env.DEV &&
  isSharedSaveHost(location.hostname) &&
  new URLSearchParams(location.search).get("storage") === "browser";

/** @param {boolean} browser Whether the link should select browser-only storage. */
function storageLink(browser) {
  const url = new URL(location.href);
  if (browser) url.searchParams.set("storage", "browser");
  else url.searchParams.delete("storage");
  return url.href;
}
/** Delay a combat animation beat, capped by the reduced-motion preference. */
const wait = (ms) =>
  new Promise((resolve) =>
    setTimeout(resolve, Game.settings.reduceMotion ? Math.min(ms, 120) : ms),
  );

/** @param {{screen?: 'title' | 'game', panel?: string}} next */
function showShell(next) {
  // Commit visibility and panel selection before moving focus into the shell.
  flushSync(() => shellStore.setState(next));
}

/* ---------------------------------------------------------------------------
   Rendering
   --------------------------------------------------------------------------- */

/** Coalesce rules updates and reconcile the visible React regions. */
const Render = {
  /** Whether a scheduled frame is already pending. */
  scheduled: false,

  /** Refresh the game regions together and preserve the focused action. */
  all() {
    if (!Game.state || shellStore.getState().screen !== "game") return;
    /** Only focus inside a persistent game region needs restoration here. */
    const active = document.activeElement;
    /** Stable React-owned container for the currently focused action. */
    const region = active?.closest(
      "#topbar, #panel-hero, #scene, #panel-quests-body, #panel-log-body",
    );
    renderRegions({
      topbar: Screens.topbar(),
      "panel-hero": Screens.heroPanel(),
      "panel-quests-body": Screens.questTracker(),
      "panel-log-body": Screens.chronicle(),
      scene: Screens.scene(),
    });
    if (region && active !== document.activeElement && active.dataset.action) {
      /** Match the same logical action if React had to replace its old element. */
      const key = active.dataset.id || active.dataset.npc || active.dataset.panel || "";
      /** A still-visible action with the same command and target. */
      const replacement = Array.from(region.querySelectorAll("[data-action]:not(:disabled)")).find(
        (node) =>
          node.dataset.action === active.dataset.action &&
          (node.dataset.id || node.dataset.npc || node.dataset.panel || "") === key,
      );
      replacement?.focus({ preventScroll: true });
    }
    Render.refreshOpenModals();
  },

  /** Update dialogs whose contents depend on mutable hero or quest state. */
  refreshOpenModals() {
    if (Modal.isOpen("inventory")) Modal.update("inventory", Screens.inventory(UIState.invFilter));
    if (Modal.isOpen("character")) Modal.update("character", Screens.character());
    if (Modal.isOpen("journal")) Modal.update("journal", Screens.journal(UIState.journalTab));
    if (Modal.isOpen("craft")) Modal.update("craft", Screens.craft());
  },

  /** Batch multiple rules updates into one repaint. */
  schedule() {
    if (Render.scheduled) return;
    Render.scheduled = true;
    requestAnimationFrame(() => {
      Render.scheduled = false;
      Render.all();
    });
  },
};

/** UI-only selections, open-screen context, and pending confirmation state. */
const UIState = {
  invFilter: "all",
  journalTab: "active",
  shop: null,
  dialogue: null,
  event: null,
  creation: null,
  confirmResolve: null,
  pendingEnding: null,
};

/* ---------------------------------------------------------------------------
   Confirmation dialog
   --------------------------------------------------------------------------- */

/** Open a safe-by-default confirmation and resolve the user's choice. */
function confirmDialog({ title, text, confirmLabel = "确认", danger = false }) {
  return new Promise((resolve) => {
    /** Clear the callback before native focus returns to the invoker. */
    const finish = (value) => {
      UIState.confirmResolve = null;
      resolve(value);
    };
    Modal.open({
      id: "confirm",
      title,
      size: "sm",
      body: (
        <>
          <p>{text}</p>
          <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
            <Button
              kind="secondary"
              size="md"
              className="btn"
              data-action="confirm-no"
              data-autofocus=""
            >
              取消
            </Button>
            <Button
              kind={danger ? "danger" : "primary"}
              size="md"
              className={`btn ${danger ? "btn-danger" : "btn-gold"}`}
              data-action="confirm-yes"
            >
              {confirmLabel}
            </Button>
          </div>
        </>
      ),
      /** Resolve a dismissal as a declined confirmation. */
      onClose: () => finish(false),
    });
    UIState.confirmResolve = (value) => {
      finish(value);
      Modal.close("confirm", true);
    };
  });
}

/* ---------------------------------------------------------------------------
   Title screen
   --------------------------------------------------------------------------- */

/** Coordinate the title screen and its save snapshot. */
const Title = {
  /** Hide the game and put focus on the first available start action. */
  show() {
    Modal.closeAll();
    Game.cancelAutosave();
    sharedSaves?.endCampaign();
    showShell({ screen: "title" });
    document.body.dataset.screen = "title";
    Game.state = null;
    Title.render();
    /** Prefer Continue over New Game when the browser has a save. */
    const first =
      $("title-screen").querySelector('[data-action="continue"]:not([disabled])') ||
      $("title-screen").querySelector('[data-action="start-new"]');
    if (first) first.focus({ preventScroll: true });
  },

  /** Render the latest local save and lifetime statistics. */
  render() {
    /** Latest save metadata, displayed without loading the save. */
    const summary = Store.latest()?.record.summary;
    /** Aggregate statistics retained across journeys. */
    const meta = Game.meta;
    /** Express playtime in whole hours and minutes. */
    const h = Math.floor(meta.playSeconds / 3600),
      m = Math.floor((meta.playSeconds % 3600) / 60);
    renderRegions({
      "continue-slot": (
        <>
          <Button data-action="continue" disabled={!summary || !!sharedSaves?.problem}>
            <span aria-hidden="true">⚔️</span>继续游戏
            <small>
              {sharedSaves?.problem
                ? "无法读取共享存档"
                : summary
                  ? `${summary.name} · ${summary.level} 级 · 第 ${summary.day} 天`
                  : "还没有存档"}
            </small>
          </Button>
          {sharedSaves && (
            <>
              <p className="muted mt-8px" role="status">
                {Saves.status() || "本机开发版与终端共用存档。"}
              </p>
              <a className="back-link" href={storageLink(true)}>
                找回此浏览器中的旧存档
              </a>
            </>
          )}
          {browserRecovery && (
            <p className="muted mt-8px">
              仅使用此浏览器中的存档。{" "}
              <a className="back-link" href={storageLink(false)}>
                返回共享存档模式
              </a>
            </p>
          )}
        </>
      ),
      "current-book": <CurrentBook />,
      "stat-playtime": (
        <>
          {h > 0 && `${h} 小时 `}
          {m} 分钟
        </>
      ),
      "stat-quests": meta.quests,
      "stat-achievements": (
        <>
          {Achievements.count()}/{Object.keys(DATA.achievements).length}
        </>
      ),
    });
  },
};

/* ---------------------------------------------------------------------------
   Character creation
   --------------------------------------------------------------------------- */

/** Character names suggested by the Random action. */
const RANDOM_NAMES = [
  "奥尔德温",
  "布伦娜",
  "塞德里克",
  "达拉",
  "艾拉",
  "芬尼安",
  "格温",
  "哈德里安",
  "伊索尔德",
  "约伦",
  "凯斯特尔",
  "莱拉",
  "马雷克",
  "内莎",
  "奥斯里克",
  "佩特拉",
  "罗温",
  "西格丽德",
  "塔姆辛",
  "乌尔里克",
  "维斯珀",
  "伍尔夫",
  "雅拉",
];

/** Manage the character draft until it is committed. */
const Creation = {
  /** Create the default draft and open the first step. */
  open() {
    UIState.creation = {
      step: 1,
      error: "",
      choice: { name: "", race: "human", cls: "knight", background: "soldier" },
    };
    Modal.open({
      id: "creation",
      title: "创建你的英雄",
      body: Creation.body(),
      size: "lg",
      className: "creation-overlay",
    });
  },
  /** Compose the current wizard step, live preview and navigation. */
  body() {
    /** Step number, draft choices and name validation message. */
    const { step, choice, error } = UIState.creation;
    return (
      <>
        {Screens.creationSteps(step)}
        <div className="creation-grid grid gap-20px">
          <div className="creation-main">
            {Screens.creationStep(step, choice, error, Creation.setName)}
          </div>
          <aside className="creation-preview p-14px" aria-label="英雄预览">
            {Screens.creationPreview(choice)}
          </aside>
        </div>
        <div className="modal-actions creation-nav flex justify-end gap-10px mt-18px flex-wrap">
          {step > 1 ? (
            <Button kind="secondary" size="md" className="btn" data-action="creation-back">
              ← 上一步
            </Button>
          ) : (
            <span />
          )}
          {step < 4 ? (
            <Button
              key="next"
              kind="primary"
              size="md"
              className="btn btn-gold"
              data-action="creation-next"
              data-focus-key="creation-next"
            >
              下一步 →
            </Button>
          ) : (
            <Button
              key="begin"
              kind="primary"
              size="md"
              className="btn btn-gold"
              data-action="creation-begin"
              data-focus-key="creation-begin"
            >
              踏上旅程 ⚔️
            </Button>
          )}
        </div>
      </>
    );
  },
  /** Refresh the current creation step. */
  render() {
    Modal.update("creation", Creation.body());
  },
  /** @param {string} value The name typed into the React field. */
  setName(value) {
    UIState.creation.choice.name = value;
    Creation.render();
  },
  /** Normalize and validate a proposed character name. */
  validName(name) {
    /** The name with surrounding and repeated whitespace removed. */
    const trimmed = name.replace(/\s+/g, " ").trim();
    if (!trimmed) return { ok: false, error: "请为你的英雄取个名字。" };
    if (trimmed.length < 2) return { ok: false, error: "名字至少需要两个字符。" };
    if (/[<>&"]/.test(trimmed)) return { ok: false, error: '名字不能包含 < > & " 这些字符。' };
    return { ok: true, name: trimmed };
  },
  /** Validate the current step and continue through the wizard. */
  next() {
    /** Current character creation draft. */
    const state = UIState.creation;
    if (state.step === 1) {
      /** Validation outcome and normalized name when valid. */
      const v = Creation.validName(state.choice.name);
      if (!v.ok) {
        state.error = v.error;
        Creation.render();
        /** First invalid field to refocus after displaying feedback. */
        const input = $("hero-name");
        if (input) input.focus();
        return;
      }
      state.choice.name = v.name;
      state.error = "";
    }
    state.step = Math.min(4, state.step + 1);
    Creation.render();
    Creation.scrollTop();
  },
  /** Return to the previous step without clearing choices. */
  back() {
    UIState.creation.step = Math.max(1, UIState.creation.step - 1);
    Creation.render();
    Creation.scrollTop();
  },
  /** Clear the old step's scroll position. */
  scrollTop() {
    /** The scrollable wizard body. */ const body = document.querySelector(
      '[data-modal="creation"] .modal-body',
    );
    if (body) body.scrollTop = 0;
  },
  /** Start a journey with the reviewed character. */
  async begin() {
    if (sharedSaves) {
      const wizard = Modal.get("creation");
      await sharedSaves.refresh();
      if (Modal.top() !== wizard) return;
      sharedSaves.beginCampaign();
    }
    /** The completed character choices used to initialize the rules. */
    const choice = UIState.creation.choice;
    Modal.close("creation", true);
    Game.newGame(choice);
    Prologue.start();
  },
};

/* ---------------------------------------------------------------------------
   Prologue and entering the game
   --------------------------------------------------------------------------- */

/** Track the prologue page while the game loads behind it. */
const Prologue = {
  /** Zero-based index of the displayed prologue page. */
  page: 0,
  /** Begin the opening story over the newly initialized game. */
  start() {
    Prologue.page = 0;
    Modal.open({
      id: "prologue",
      title: "序章",
      body: Prologue.body(),
      size: "md",
      closable: false,
      className: "story-overlay",
      noHeader: true,
    });
    enterGame();
  },
  /** Render the opening story page and its navigation. */
  body() {
    /** Whether this page advances to gameplay rather than another page. */
    const last = Prologue.page >= DATA.prologue.length - 1;
    return (
      <div className="story text-center py-14px px-10px">
        <p className="story-kicker font-title uppercase">
          序章 · {Prologue.page + 1}/{DATA.prologue.length}
        </p>
        <h2 className="font-title mt-6px mx-0 mb-18px">召见</h2>
        <p className="story-text italic text-left">{DATA.prologue[Prologue.page]}</p>
        <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
          <Button kind="ghost" size="md" className="btn btn-ghost" data-action="prologue-skip">
            跳过
          </Button>
          <Button
            kind="primary"
            size="md"
            className="btn btn-gold"
            data-action="prologue-next"
            data-autofocus=""
          >
            {last ? "进入埃瑟尔加德" : "继续"}
          </Button>
        </div>
      </div>
    );
  },
  /** Advance the prologue, ending it after the last page. */
  next() {
    Prologue.page += 1;
    if (Prologue.page >= DATA.prologue.length) return Prologue.end();
    Modal.update("prologue", Prologue.body());
  },
  /** Reveal the starting location after the story is read or skipped. */
  end() {
    Modal.close("prologue", true);
    Toast.show(
      `第一个任务：前往${DATA.locations.throne_room.name}寻找奥德里克宰相。打开地图即可前往。`,
      "quest",
    );
    /** The game heading to receive focus after the dialog closes. */
    const focus = document.querySelector("[data-focus-fallback]");
    if (focus) focus.focus({ preventScroll: true });
  },
};

/** Keep sound volume and animation behavior aligned with stored settings. */
function applySettings() {
  /** The current settings snapshot. */
  const s = Game.settings;
  document.body.classList.toggle("reduce-motion", !!s.reduceMotion);
  audio.setVolumes(s.musicVolume, s.sfxVolume);
  if (s.musicVolume > 0 && Game.state && audio.ctx) audio.startMusic();
}

/**
 * Reveal the active journey and refresh all game regions.
 * @param {string} [panel='scene'] Panel to show on narrow screens.
 */
function enterGame(panel = "scene") {
  showShell({ screen: "game", panel });
  document.body.dataset.screen = "game";
  applySettings();
  Render.all();
  if (!Modal.anyOpen()) {
    /** Keep focus on a visible panel control when resuming outside the scene. */
    const tab = panel === "scene" ? null : document.querySelector('.tabbar [aria-pressed="true"]');
    if (tab?.offsetWidth) tab.focus({ preventScroll: true });
    else focusStage();
  }
}

/* ---------------------------------------------------------------------------
   Save / load
   --------------------------------------------------------------------------- */

/** Handle campaign save, restore, deletion, and JSON exchange. */
const Saves = {
  status() {
    if (!sharedSaves) return "";
    if (sharedSaves.campaignPending) return "正在写入共享存档…";
    return sharedSaves.problem || sharedSaves.autoProblem;
  },

  /** @param {"save" | "load"} mode */
  body(mode) {
    if (!sharedSaves) return Screens.saveSlots(mode, Saves.importFile);
    return (
      <>
        <p className="muted mb-12px" role="status">
          {Saves.status() || "本机开发版与终端共用这些存档。"}
        </p>
        {sharedSaves.problem ? (
          <Button kind="secondary" size="sm" data-action="refresh-saves">
            重试读取
          </Button>
        ) : (
          Screens.saveSlots(mode, Saves.importFile)
        )}
      </>
    );
  },

  /** Offer manual saves outside combat. */
  openSave() {
    if (Combat.active) return Toast.show("战斗中无法保存游戏。", "error");
    Saves.open("save");
  },
  /** Show all readable saves, including autosave. */
  openLoad() {
    Saves.open("load");
  },
  /** @param {"save" | "load"} mode */
  open(mode) {
    Modal.open({
      id: mode,
      title: mode === "save" ? "保存游戏" : "读取存档",
      body: Saves.body(mode),
      size: "md",
    });
    if (sharedSaves) void sharedSaves.refresh();
  },
  /** @param {"save" | "load"} mode Open save or load list to refresh. */
  refresh(mode) {
    if (Modal.isOpen(mode)) Modal.update(mode, Saves.body(mode));
  },

  /** Refresh the exact slot shown to the player before a targeted action. */
  async target(slot) {
    const manager = Modal.top();
    const previous = sharedSaves.read(slot);
    if (!(await sharedSaves.refresh()) || Modal.top() !== manager) return null;
    if (sharedSaves.read(slot) !== previous) {
      Toast.show("此共享存档已更改。请查看最新存档后重试。", "error");
      return null;
    }
    return { manager, previous };
  },

  /** @param {string} slot @param {string | null} [previous] */
  write(slot, previous) {
    return sharedSaves
      ? sharedSaves.write(slot, previous, () => Game.saveSlot(slot))
      : Game.saveSlot(slot) !== null;
  },

  /** Write the journey to a slot after confirming any overwrite. */
  async saveTo(slot) {
    const target = sharedSaves ? await Saves.target(slot) : null;
    if (sharedSaves && !target) return;
    /** Previous contents of the requested manual slot. */
    const existing = Store.readSlot(slot);
    if (existing || Store.hasSlot(slot)) {
      /** Whether to replace the existing journey. */
      const ok = await confirmDialog({
        title: "覆盖存档？",
        text: existing
          ? `存档 ${slot} 中已有 ${existing.summary.name}（${existing.summary.level} 级）的进度。确定覆盖吗？`
          : `存档 ${slot} 中有已损坏的记录。确定覆盖吗？`,
        confirmLabel: "覆盖",
        danger: true,
      });
      if (!ok || (target && Modal.top() !== target.manager)) return;
    }
    if (await Saves.write(slot, target?.previous ?? null)) {
      Toast.show(`已保存到存档 ${slot}。`, "success");
      audio.play("success");
      Saves.refresh("save");
    }
  },

  /** Restore the requested slot and enter the game. */
  async load(slot) {
    if (sharedSaves) {
      Game.cancelAutosave();
      if (!(await Saves.target(slot))) return;
    }
    Saves.restore(slot);
  },

  /** Restore a slot from the freshly read snapshot. */
  restore(slot) {
    if (!Game.loadSlot(slot)) {
      Toast.show("无法读取这个存档，文件可能已损坏。", "error");
      audio.play("error");
      return;
    }
    Game.cancelAutosave();
    sharedSaves?.beginCampaign(slot);
    Modal.closeAll();
    enterGame();
    if (sharedSaves) sharedSavesChanged();
    Toast.show(`欢迎回来，${Game.state.hero.name}。`, "success");
  },

  /**
   * Invoke the native file picker from the chosen slot's button.
   * @param {HTMLElement} button
   */
  pickImport(button) {
    /** @type {HTMLInputElement} File input within the current save manager. */
    const input = button.closest("dialog").querySelector('input[type="file"]');
    input.dataset.slot = button.dataset.slot;
    input.click();
  },

  /**
   * Read one selected JSON file and commit it to the explicit slot after any confirmation.
   * @param {"save" | "load"} mode
   * @param {string} slot
   * @param {File} file
   */
  async importFile(mode, slot, file) {
    /** @type {ReturnType<typeof Modal.get>} Open dialog instance that owns this request. */
    const manager = Modal.get(mode);
    /** @type {string} Contents of the selected file. */
    let text;
    try {
      text = await file.text();
    } catch {
      if (Modal.top() === manager) Toast.show("无法读取所选文件。", "error");
      return;
    }
    if (Modal.top() !== manager) return;
    const target = sharedSaves ? await Saves.target(slot) : null;
    if (sharedSaves && !target) return;
    /** @type {string} The target named in the confirmation and result. */
    const label = slot === "auto" ? "自动存档" : `存档 ${slot}`;
    if (Store.hasSlot(slot)) {
      /** @type {boolean} Whether the user approved replacing existing data. */
      const ok = await confirmDialog({
        title: "覆盖存档？",
        text: `导入「${file.name}」将覆盖${label}中的现有进度。确定覆盖吗？`,
        confirmLabel: "覆盖",
        danger: true,
      });
      if (!ok || Modal.get(mode) !== manager) return;
    }
    try {
      if (sharedSaves) {
        const saved = await sharedSaves.write(slot, target.previous, () => {
          Store.importSlot(slot, text);
          if (slot === "auto") Game.cancelAutosave();
        });
        if (!saved) return;
      } else Store.importSlot(slot, text);
    } catch (error) {
      Toast.show(`无法导入存档：${error.message}`, "error");
      return;
    }
    if (slot === "auto") Game.cancelAutosave();
    Saves.refresh(mode);
    if (document.body.dataset.screen === "title") Title.render();
    Toast.show(`已导入到${label}。请使用“读取”继续这段游历。`, "success");
  },

  /**
   * Request a browser download of a single v1 record.
   * @param {string} slot
   */
  async exportFile(slot) {
    if (sharedSaves && !(await Saves.target(slot))) return;
    /** @type {string} Validated v1 payload. */
    let text;
    try {
      text = Store.exportSlot(slot);
    } catch (error) {
      Toast.show(`无法导出存档：${error.message}`, "error");
      return;
    }
    /** @type {string} Temporary URL for the browser's download UI. */
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    /** @type {HTMLAnchorElement} Native download activation. */
    const link = document.createElement("a");
    link.href = url;
    link.download = `medieval-quest-v1-${slot}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /** Delete a manual slot only after confirmation. */
  async remove(slot) {
    const target = sharedSaves ? await Saves.target(slot) : null;
    if (sharedSaves && !target) return;
    /** Whether to permanently remove this slot. */
    const ok = await confirmDialog({
      title: "删除存档？",
      text: `存档 ${slot} 将被永久删除。`,
      confirmLabel: "删除",
      danger: true,
    });
    if (!ok || (target && Modal.top() !== target.manager)) return;
    if (sharedSaves) {
      if (!(await sharedSaves.write(slot, target.previous, () => Store.deleteSlot(slot)))) return;
    } else Store.deleteSlot(slot);
    /** Whichever save manager is still open after confirmation closes. */
    const mode = Modal.isOpen("load") ? "load" : "save";
    Saves.refresh(mode);
    if (document.body.dataset.screen === "title") Title.render();
    Toast.show("存档已删除。", "info");
  },
};

/* ---------------------------------------------------------------------------
   Modals: map, inventory, character, journal, crafting, menu, settings, help
   --------------------------------------------------------------------------- */

/** Keep shared study failures visible until this tab confirms a later study write. */
let studySaveError = "";

/** Group game navigation and utility windows. */
const Windows = {
  /** Open the map and destination list. */
  map() {
    Modal.open({ id: "map", title: "世界地图", body: Screens.map(), size: "xl" });
  },
  /** Open equipment and the currently selected backpack filter. */
  inventory() {
    Modal.open({
      id: "inventory",
      title: "背包",
      body: Screens.inventory(UIState.invFilter),
      size: "lg",
    });
  },
  /** Show attributes, traits, achievements and reputation. */
  character() {
    Modal.open({ id: "character", title: "角色", body: Screens.character(), size: "lg" });
  },
  /** Open the currently selected quest journal tab. */
  journal() {
    Modal.open({
      id: "journal",
      title: "任务日志",
      body: Screens.journal(UIState.journalTab),
      size: "lg",
    });
  },
  /** Show all recipes and the crafting stations available here. */
  craft() {
    /** Location used in the crafting dialog heading. */
    const here = DATA.locations[Game.state.world.location];
    Modal.open({ id: "craft", title: <>制作 · {here.name}</>, body: Screens.craft(), size: "lg" });
  },
  /** Manage the shared learning profile without changing an active battle's questions. */
  study() {
    if (Combat.active) return;
    Modal.open({
      id: "study",
      title: "词库管理",
      body: <StudyManager saveError={studySaveError} />,
      /** Reflect the chosen book when the title becomes interactive again. */
      onClose() {
        if (!Game.state) renderRegions({ "current-book": <CurrentBook /> });
      },
    });
  },
  /** Open preferences and persist each change through the controller. */
  settings() {
    Modal.open({ id: "settings", title: "设置", body: Screens.settings(setSetting), size: "sm" });
  },
  /** Open keyboard and gameplay instructions. */
  help() {
    Modal.open({ id: "help", title: "玩法说明", body: Screens.help(), size: "md" });
  },
  /** Present the in-game menu and its navigation actions. */
  menu() {
    Modal.open({
      id: "menu",
      title: "菜单",
      size: "sm",
      body: (
        <div className="menu-list grid gap-8px">
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-map">
            🗺️ 世界地图
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-inventory">
            🎒 背包
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-craft">
            ⚒️ 制作
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-journal">
            📖 任务日志
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-character">
            🧙 角色
          </Button>
          <hr className="my-4px mx-0" />
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-save">
            💾 保存游戏
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-load">
            📂 读取存档
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-study">
            <BookOpen size={16} aria-hidden="true" /> 词库管理
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-settings">
            ⚙️ 设置
          </Button>
          <Button kind="secondary" size="md" className="btn btn-block" data-action="open-help">
            ❓ 玩法说明
          </Button>
          <hr className="my-4px mx-0" />
          <Button
            kind="danger"
            size="md"
            className="btn btn-block btn-danger"
            data-action="return-title"
          >
            🏠 返回标题画面
          </Button>
        </div>
      ),
    });
  },
};

/** Return to title only after confirmation and the configured autosave step. */
async function returnToTitle() {
  if (Combat.active) return Toast.show("请先结束战斗！", "error");
  /** Whether to leave the active journey. */
  const ok = await confirmDialog({
    title: "返回标题画面？",
    text: "开启自动存档时，当前进度会自动保存。你可以从标题画面继续游戏。",
    confirmLabel: "返回标题画面",
  });
  if (!ok) return;
  await leaveForTitle();
}

/** Keep the active campaign available if a shared exit save fails. */
async function leaveForTitle() {
  if (Game.settings.autoSave) {
    Game.cancelAutosave();
    if (sharedSaves) {
      Modal.open({
        id: "shared-exit",
        title: "返回标题画面",
        body: <p role="status">正在检查并写入共享存档…</p>,
        closable: false,
        size: "sm",
      });
      const saved = (await sharedSaves.refresh()) && (await Saves.write("auto"));
      Modal.close("shared-exit", true);
      if (!saved) {
        const leave = await confirmDialog({
          title: "不保存并返回？",
          text: "自动保存未完成。你可以留在当前游历并手动另存，或不保存本次进度并返回。",
          confirmLabel: "不保存并返回",
          danger: true,
        });
        if (!leave) return;
      }
    } else Game.saveSlot("auto");
  }
  audio.stopMusic();
  Title.show();
}

/* ---------------------------------------------------------------------------
   Events (exploration results, foraging, camping, ambushes)
   --------------------------------------------------------------------------- */

/** @param {{lines: string[], label?: string}} props Reward or cost messages. */
function RewardChips({ lines, label }) {
  return (
    <ul className="reward-chips flex flex-wrap gap-8px my-12px mx-0" aria-label={label}>
      {lines.map((line, index) => (
        <li key={index} className="py-4px px-12px rounded-999px">
          {line}
        </li>
      ))}
    </ul>
  );
}

/** Present world event choices and their possible follow-up encounters. */
const Events = {
  /** Show an event. `event` is a data event (with or without choices) or a custom summary. */
  show({ title, text, event = null, resolved = null, onDone = null, icon = "📜" }) {
    UIState.event = { title, text, event, resolved, onDone, icon };
    Modal.open({
      id: "event",
      title,
      body: Events.body(),
      size: "md",
      closable: false,
      className: "event-overlay",
    });
    Render.schedule();
  },
  /** Build the current event's actions and visible outcome. */
  body() {
    /** World event currently shown to the player. */
    const e = UIState.event;
    /** Resolved text supersedes the initial description. */
    const text = e.resolved ? e.resolved.text : e.text;
    const choices = !e.resolved && e.event?.choices;
    return (
      <div className="event text-center">
        <div className="event-icon mb-8px" aria-hidden="true">
          {e.icon}
        </div>
        <p className="event-text text-left">{text}</p>
        {e.resolved?.lines.length > 0 && <RewardChips lines={e.resolved.lines} label="结果" />}
        {choices ? (
          <div className="choice-list grid gap-8px mt-14px">
            {choices.map((choice, index) => {
              const availability = World.choiceAvailable(choice);
              return (
                <Button
                  key={index}
                  kind="secondary"
                  size="md"
                  className="btn btn-block choice-btn flex-col"
                  data-action="event-choice"
                  data-index={index}
                  data-focus-key={`choice-${index}`}
                  disabled={!availability.ok}
                >
                  {choice.label}
                  {!availability.ok && <small className="font-normal">{availability.reason}</small>}
                </Button>
              );
            })}
          </div>
        ) : (
          <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
            <Button
              kind="primary"
              size="md"
              className="btn btn-gold"
              data-action="event-continue"
              data-autofocus=""
            >
              {e.resolved?.fight ? "拔出武器 ⚔️" : "继续"}
            </Button>
          </div>
        )}
      </div>
    );
  },
  /** Apply a selected world event outcome and focus the next action. */
  choose(index) {
    /** Event whose choice was selected. */
    const e = UIState.event;
    /** Rules outcome for the selected choice, if available. */
    const resolved = World.resolveEvent(e.event, index);
    if (!resolved) return;
    e.resolved = resolved;
    Game.log(resolved.text, "event");
    Game.requestAutosave();
    Modal.update("event", Events.body());
    /** Continue control that replaces the choice list. */
    const btn = document.querySelector('#modal-root [data-action="event-continue"]');
    if (btn) btn.focus();
  },
  /** Resume exploration or open the encounter triggered by an event. */
  done() {
    /** Final event state, needed after the dialog is dismissed. */
    const e = UIState.event;
    Modal.close("event", true);
    UIState.event = null;
    Render.all();
    /** Encounter deferred until the player acknowledges the result. */
    const fight = e.resolved && e.resolved.fight;
    if (fight) beginCombat(fight, { source: "event" });
    else if (e.onDone) e.onDone();
    else focusStage();
  },
};

/** Put keyboard focus on the current location heading. */
function focusStage() {
  /** The scene heading used as a focus fallback after navigation. */
  const h = document.querySelector("[data-focus-fallback]");
  if (h) h.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------------------
   Location actions
   --------------------------------------------------------------------------- */

/** Submit a nonblank spelling once, without resting or advancing the world clock. */
function submitSpelling(event) {
  event.preventDefault();
  /** The native form owns the draft and handles Enter after IME composition. */
  const input = event.currentTarget.elements.namedItem("spelling");
  /** A committed attempt may change the order of the remaining words. */
  const feedback = Game.reviewSpelling(input.value);
  showCampReview(feedback);
}

/** @param {{correct: boolean, text: string}} [feedback] Keep the previous answer off the next prompt. */
function showCampReview(feedback) {
  /** Only the rules know which missed word comes next. */
  const prompt = Study.prompt();
  /** Exit is always available, including before the first attempt. */
  const exit = (
    <Button
      type="button"
      kind="secondary"
      size="md"
      className="btn"
      data-action="close-modal"
      data-autofocus={!prompt ? "" : undefined}
      aria-describedby={!prompt ? "review-result" : undefined}
    >
      退出复习
    </Button>
  );
  /** Pause on the answer so an immediate retry never displays its own spelling. */
  const body =
    feedback || !prompt ? (
      <>
        <div id="review-result">
          {feedback && <p className="font-semibold">{feedback.text}</p>}
          <p className="text-ink-soft">
            {prompt
              ? `还有 ${prompt.count} 个错词待复习。`
              : feedback
                ? "复习完成，所有错词都拼对了。"
                : "暂无错词。战斗中答错的单词会收在这里。"}
          </p>
        </div>
        <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
          {exit}
          {prompt && (
            <Button
              kind="primary"
              size="md"
              className="btn"
              data-action="camp-review"
              data-autofocus=""
              aria-describedby="review-result"
            >
              {!feedback.correct && prompt.count === 1 ? "再试一次" : "下一题"}
            </Button>
          )}
        </div>
      </>
    ) : (
      <form onSubmit={submitSpelling}>
        <p className="text-ink-soft mb-12px">待复习：{prompt.count} 个错词</p>
        <TextInput
          id="review-spelling"
          name="spelling"
          labelText={`请拼写「${prompt.meaning}」对应的英文单词`}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          pattern={".*\\S.*"}
          onInvalid={(event) => event.currentTarget.setCustomValidity("请输入英文单词。")}
          onInput={(event) => event.currentTarget.setCustomValidity("")}
          data-autofocus=""
        />
        <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
          {exit}
          <Button type="submit" kind="primary" size="md" className="btn">
            提交拼写
          </Button>
        </div>
      </form>
    );
  if (Modal.isOpen("camp-review")) {
    Modal.update("camp-review", body);
    Modal.focusFirst(Modal.get("camp-review"));
  } else {
    Modal.open({
      id: "camp-review",
      title: "营地复习",
      size: "sm",
      className: "[overflow-wrap:anywhere]",
      body,
    });
  }
}

/** Dispatch a location action to the relevant rules or game dialog. */
function runLocationAction(action) {
  if (Combat.active) return;
  /** Location whose actions and encounter pool are available. */
  const loc = World.location();
  switch (action.type) {
    case "shop":
      Shop.open(action.shop);
      break;
    case "craft":
      Windows.craft();
      break;
    case "rest": {
      /** Result of trying to pay for a room and rest. */
      const r = World.rest();
      if (!r.ok) {
        Toast.show(r.reason, "error");
        audio.play("error");
        break;
      }
      Events.show({
        title: "一夜好眠",
        icon: "🛏️",
        text: "你向玛尔塔付过房钱，踩着吱呀作响的楼梯上楼，在稻草床上躺下。楼下炉火噼啪作响，你一觉睡到晨钟敲响。",
        resolved: {
          text: "一觉醒来，你神清气爽，准备继续上路。",
          lines: [`-${r.cost} 金币`, `+${r.healed} 生命值`],
        },
      });
      audio.play("heal");
      break;
    }
    case "explore": {
      /** Chosen exploration event and its immediate resolution, if any. */
      const r = World.explore(action);
      Events.show({
        title: r.event.title,
        text: r.event.text,
        event: r.event,
        resolved: r.resolved,
        icon: loc.icon,
      });
      audio.play(r.resolved && r.resolved.fight ? "attack" : "click");
      break;
    }
    case "fight": {
      World.advance((action.hours || 1) * 60);
      /** The foe chosen from this location's weighted pool. */
      const enemy = Util.weightedPick(loc.enemyPool, (e) => e[1])[0];
      beginCombat(enemy, { source: "hunt" });
      break;
    }
    case "forage": {
      /** Items found and any ambush while foraging. */
      const r = World.forage();
      /** Narrative based on whether the search produced materials. */
      const text = r.found.length
        ? "你花了两个小时，在树根、苔藓和溪床间仔细搜寻。"
        : "你搜寻了两个小时，却没找到值得带走的东西。";
      Events.show({
        title: "采集",
        icon: "🌿",
        text,
        resolved: {
          text,
          lines: r.found.length ? r.found.map((f) => `找到${f}`) : ["一无所获"],
          fight: r.ambush,
        },
        onDone: null,
      });
      break;
    }
    case "camp": {
      /** Rest benefit and any ambush while camping. */
      const r = World.camp(action);
      /** Camp narrative reflecting whether the night was interrupted. */
      const text = r.ambush
        ? "你刚在篝火旁安顿下来，黑暗中就传来了动静……"
        : "你生起一堆小火，守到天亮。这一夜平安无事。";
      Events.show({
        title: "扎营",
        icon: "⛺",
        text,
        resolved: { text, lines: [`+${r.healed} 生命值`], fight: r.ambush },
      });
      break;
    }
    case "boss": {
      /** Whether the hero may start this boss encounter. */
      const req = World.questRequirementMet(action);
      if (!req.ok) {
        Toast.show(req.reason, "error");
        break;
      }
      World.advance((action.hours || 1) * 60);
      beginCombat(action.enemy, { source: "boss" });
      break;
    }
    default:
      break;
  }
  Render.schedule();
}

/** Travel to a destination and present any resulting ambush. */
async function travelTo(id) {
  if (Combat.active) return;
  /** Rules outcome of attempting the trip. */
  const r = World.travel(id);
  if (!r.ok) return Toast.show(r.reason, "info");
  Modal.close("map", true);
  Render.all();
  audio.play("click");
  /** Destination used in the arrival message. */
  const loc = DATA.locations[id];
  if (r.ambush) {
    /** Shared arrival narration shown when the ambush interrupts travel. */
    const text = `走了 ${r.hours} 小时，你终于抵达${loc.name}。可这里不只你一人，有东西早就在等着你。`;
    Events.show({
      title: "遭遇伏击！",
      icon: "⚠️",
      text,
      resolved: { text, lines: [], fight: r.ambush },
    });
  } else {
    Toast.show(`你走了 ${r.hours} 小时，抵达${loc.name}。`, "info");
    focusStage();
  }
}

/* ---------------------------------------------------------------------------
   Dialogue
   --------------------------------------------------------------------------- */

/** Coordinate the active NPC conversation and any resulting quest ending. */
const Dialogue = {
  /** Start a conversation and acknowledge talk objectives. */
  open(npcId) {
    /** The NPC being approached. */
    const npc = DATA.npcs[npcId];
    UIState.dialogue = {
      npc: npcId,
      view: "root",
      quest: null,
      line: Util.pick(npc.greeting),
      notice: "",
    };
    Quests.onTalk(npcId);
    Modal.open({
      id: "dialogue",
      title: (
        <>
          {npc.name} <small className="title-sub block text-muted font-normal">{npc.title}</small>
        </>
      ),
      body: Dialogue.body(),
      size: "md",
      className: "dialogue-overlay",
      onClose: Dialogue.afterClose,
    });
  },

  /** Render the speaker's portrait or named emblem. */
  portrait(npc) {
    const label = `${npc.name}的肖像`;
    return npc.portrait ? (
      <img
        className="dialogue-portrait size-120px object-cover flex-none"
        src={npc.portrait}
        alt={label}
        width={160}
        height={160}
      />
    ) : (
      <div
        className="dialogue-portrait emoji size-120px object-cover flex-none grid place-items-center"
        role="img"
        aria-label={label}
      >
        {npc.icon}
      </div>
    );
  },

  /** Build a conversation view from the current branch. */
  body() {
    /** Active conversation and selected quest. */
    const d = UIState.dialogue;
    /** NPC speaking in the current conversation. */
    const npc = DATA.npcs[d.npc];
    /** Speech and available actions for the current branch. */
    let text, actions;
    if (d.view === "root") {
      text = d.line;
      /** Ready hand-ins, available offers and ongoing quests for this NPC. */
      const ready = Quests.readyAt(d.npc),
        offers = Quests.offeredBy(d.npc),
        active = Quests.activeAt(d.npc);
      actions = (
        <>
          {ready.map((q) => (
            <Button
              key={q.id}
              kind="secondary"
              size="md"
              className="btn btn-block dlg-btn ready"
              data-action="dlg-turnin"
              data-id={q.id}
              data-focus-key={`dlg-ready-${q.id}`}
            >
              <span className="npc-marker ready inline" aria-hidden="true">
                ?
              </span>{" "}
              汇报：{q.title}
            </Button>
          ))}
          {offers.map((q) => (
            <Button
              key={q.id}
              kind="secondary"
              size="md"
              className="btn btn-block dlg-btn offer"
              data-action="dlg-offer"
              data-id={q.id}
              data-focus-key={`dlg-offer-${q.id}`}
            >
              <span className="npc-marker offer inline" aria-hidden="true">
                !
              </span>{" "}
              {q.title}
            </Button>
          ))}
          {active.map((q) => (
            <Button
              key={q.id}
              kind="secondary"
              size="md"
              className="btn btn-block dlg-btn"
              data-action="dlg-progress"
              data-id={q.id}
              data-focus-key={`dlg-active-${q.id}`}
            >
              📜 询问：{q.title}
            </Button>
          ))}
          {npc.shop && (
            <Button
              kind="secondary"
              size="md"
              className="btn btn-block dlg-btn"
              data-action="dlg-shop"
              data-focus-key="dlg-shop"
            >
              🛒 看看商品
            </Button>
          )}
          <Button
            kind="secondary"
            size="md"
            className="btn btn-block dlg-btn"
            data-action="dlg-rumor"
            data-focus-key="dlg-rumor"
          >
            💬 打听消息
          </Button>
          <Button
            kind="secondary"
            size="md"
            className="btn btn-block dlg-btn"
            data-action="close-modal"
            data-focus-key="dlg-leave"
          >
            告辞
          </Button>
        </>
      );
    } else if (d.view === "rumor") {
      text = d.line;
      actions = (
        <>
          <Button
            kind="secondary"
            size="md"
            className="btn btn-block dlg-btn"
            data-action="dlg-rumor"
            data-focus-key="dlg-rumor"
          >
            💬 再打听一条消息
          </Button>
          <Button
            key="rumor-back"
            kind="secondary"
            size="md"
            className="btn btn-block dlg-btn"
            data-action="dlg-back"
            data-focus-key="dlg-back"
          >
            ← 返回
          </Button>
        </>
      );
    } else if (d.view === "offer") {
      const q = DATA.quests[d.quest];
      const level = Game.state.hero.level;
      text = q.offer;
      actions = (
        <>
          {q.minLevel > level && (
            <p className="level-warn" role="note">
              ⚠ 建议达到 {q.minLevel} 级，你目前是 {level} 级。
            </p>
          )}
          <div className="quest-offer py-12px px-14px">
            <h4 className="font-title mb-6px">{q.title}</h4>
            <ul className="objectives">
              {q.objectives.map((o, index) => (
                <li key={index}>
                  <span className="check" aria-hidden="true">
                    ○
                  </span>
                  {o.text}
                  {o.count > 1 ? `（${o.count}）` : null}
                </li>
              ))}
            </ul>
            <p className="muted small">
              奖励：{q.choices ? "奖励取决于你的选择" : View.rewardLine(q.reward)}
            </p>
          </div>
          <Button
            key="accept"
            kind="primary"
            size="md"
            className="btn btn-block btn-gold"
            data-action="dlg-accept"
            data-id={q.id}
            data-autofocus=""
          >
            接受任务
          </Button>
          <Button
            key="offer-back"
            kind="secondary"
            size="md"
            className="btn btn-block"
            data-action="dlg-back"
          >
            暂不接受
          </Button>
        </>
      );
    } else if (d.view === "progress") {
      const q = DATA.quests[d.quest];
      text = `“${q.summary}”`;
      actions = (
        <>
          <ul className="objectives">
            {q.objectives.map((_, index) => (
              <Fragment key={index}>{View.objectiveLine(q.id, index)}</Fragment>
            ))}
          </ul>
          <Button
            key="progress-back"
            kind="secondary"
            size="md"
            className="btn btn-block"
            data-action="dlg-back"
            data-autofocus=""
          >
            ← 返回
          </Button>
        </>
      );
    } else if (d.view === "turnin") {
      const q = DATA.quests[d.quest];
      text = q.complete;
      actions = q.choices ? (
        <>
          <p className="muted small">选择任务的结局：</p>
          {q.choices.map((choice) => {
            const availability = Quests.choiceAvailable(choice);
            return (
              <Button
                key={choice.id}
                kind="secondary"
                size="md"
                className="btn btn-block choice-btn flex-col"
                data-action="dlg-complete"
                data-id={q.id}
                data-choice={choice.id}
                data-focus-key={`choice-${choice.id}`}
                disabled={!availability.ok}
              >
                {choice.label}
                <small className="font-normal">
                  {availability.ok ? View.rewardLine(choice.reward) : availability.reason}
                </small>
              </Button>
            );
          })}
        </>
      ) : (
        <>
          <p className="muted small">奖励：{View.rewardLine(q.reward)}</p>
          <Button
            key="complete"
            kind="primary"
            size="md"
            className="btn btn-block btn-gold"
            data-action="dlg-complete"
            data-id={q.id}
            data-autofocus=""
          >
            完成任务
          </Button>
          <Button
            key="turnin-back"
            kind="secondary"
            size="md"
            className="btn btn-block"
            data-action="dlg-back"
          >
            暂不提交
          </Button>
        </>
      );
    } else if (d.view === "result") {
      text = d.result.choice ? d.result.choice.text : "干得好。";
      actions = (
        <>
          <p className="result-title font-title">任务完成：{d.result.quest.title}</p>
          <RewardChips lines={d.result.lines} />
          <Button
            key="result-back"
            kind="primary"
            size="md"
            className="btn btn-block btn-gold"
            data-action="dlg-back"
            data-autofocus=""
          >
            继续
          </Button>
        </>
      );
    }
    return (
      <div className="dialogue">
        <div className="dialogue-head flex gap-16px items-start mb-16px">
          {Dialogue.portrait(npc)}
          <blockquote className="speech flex-1 m-0 py-14px px-16px relative italic">
            {text}
          </blockquote>
        </div>
        {d.notice && (
          <p className="dlg-notice mb-8px" role="status">
            {d.notice}
          </p>
        )}
        <div className="dialogue-actions grid gap-8px">{actions}</div>
      </div>
    );
  },

  /** Show another conversation branch and focus its primary action. */
  go(view, extra = {}) {
    Object.assign(UIState.dialogue, { view }, extra);
    Modal.update("dialogue", Dialogue.body());
    /** Explicitly designated next action in this conversation view. */
    const target = Modal.get("dialogue").overlay.querySelector("[data-autofocus]");
    if (target) target.focus();
  },

  /** Cycle through the NPC's rumors and retain focus on the rumor button. */
  rumor() {
    /** Active conversation state used to store the next line. */
    const d = UIState.dialogue;
    d.line = World.nextRumor(d.npc);
    Dialogue.go("rumor");
    /** Rumor action in the refreshed conversation. */
    const btn = Modal.get("dialogue").overlay.querySelector('[data-focus-key="dlg-rumor"]');
    if (btn) btn.focus();
  },

  /** Accept the named quest and return to the conversation root. */
  accept(id) {
    Quests.start(id);
    /** Quest title shown in the acceptance acknowledgment. */
    const q = DATA.quests[id];
    Dialogue.go("root", {
      line: `“很好，办妥了再回来。”《${q.title}》已记入你的任务日志。`,
      notice: "",
    });
    Render.schedule();
  },

  /** Complete the selected hand-in and defer any epilogue until the conversation ends. */
  complete(id, choice) {
    /** Quest result and rewards produced by the selected hand-in. */
    const result = Quests.turnIn(id, choice);
    if (!result) return Toast.show("暂时无法完成这个任务。", "error");
    UIState.dialogue.result = result;
    Dialogue.go("result");
    Render.all();
    if (result.choice && result.choice.ending) UIState.pendingEnding = result.choice.ending;
  },

  /** Leave the conversation through the normal focus and cleanup path. */
  close() {
    Modal.close("dialogue");
  },

  /** Release conversation state, showing a deferred ending when one was earned. */
  afterClose() {
    UIState.dialogue = null;
    Render.all();
    if (UIState.pendingEnding) {
      /** Ending waiting to be shown after this conversation. */ const e = UIState.pendingEnding;
      UIState.pendingEnding = null;
      Ending.show(e);
    } else focusStage();
  },
};

/** Present completed story outcomes and post-ending choices. */
const Ending = {
  /** Open the epilogue for the selected story outcome. */
  show(id) {
    /** Title and narrative of the ending that was earned. */
    const e = DATA.ENDINGS[id];
    Modal.open({
      id: "ending",
      title: "尾声",
      size: "md",
      closable: false,
      className: "story-overlay",
      noHeader: true,
      body: (
        <div className="story text-center py-14px px-10px">
          <p className="story-kicker font-title uppercase">尾声</p>
          <h2 className="font-title mt-6px mx-0 mb-18px">{e.title}</h2>
          <p className="story-text italic text-left">{e.text}</p>
          <p className="muted mt-14px">
            {Game.state.hero.name}
            ，感谢你游玩。你仍可自由探索这个王国。还有支线任务、秘密和几位强敌等着你。
          </p>
          <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
            <Button kind="secondary" size="md" className="btn" data-action="ending-title">
              返回标题画面
            </Button>
            <Button
              kind="primary"
              size="md"
              className="btn btn-gold"
              data-action="ending-continue"
              data-autofocus=""
            >
              继续探索
            </Button>
          </div>
        </div>
      ),
    });
    audio.play("levelup");
  },
};

/* ---------------------------------------------------------------------------
   Shops
   --------------------------------------------------------------------------- */

/** Manage the current merchant and transaction tab. */
const Shop = {
  /** Open the merchant's Buy tab. */
  open(shopId) {
    UIState.shop = { id: shopId, tab: "buy" };
    Modal.open({
      id: "shop",
      title: DATA.shops[shopId].title,
      body: Screens.shop(shopId, "buy"),
      size: "lg",
      className: "shop-overlay",
    });
  },
  /** Reconcile the stock, price and gold display. */
  render() {
    /** The current merchant and selected tab. */ const s = UIState.shop;
    Modal.update("shop", Screens.shop(s.id, s.tab));
  },
  /** Buy an item and show the updated stock and gold. */
  buy(id) {
    /** Rules outcome of attempting the purchase. */
    const r = Economy.buy(UIState.shop.id, id);
    if (!r.ok) {
      Toast.show(r.reason, "error");
      audio.play("error");
      return;
    }
    Toast.show(`已购买${DATA.items[id].name}（-${r.price} 金币）`, "success");
    Shop.render();
    Render.schedule();
  },
  /** Sell a backpack item and reconcile the merchant view. */
  sell(id) {
    /** Rules outcome of trying to sell this item. */
    const r = Economy.sell(UIState.shop.id, id);
    if (!r.ok) {
      Toast.show(r.reason, "error");
      audio.play("error");
      return;
    }
    Toast.show(`已出售${DATA.items[id].name}（+${r.price} 金币）`, "success");
    Shop.render();
    Render.schedule();
  },
};

/* ---------------------------------------------------------------------------
   Combat screen
   --------------------------------------------------------------------------- */

/** Drive the timed battle view independently of the rules' already-resolved turn. */
const CombatUI = {
  /** Whether actions are locked while animations play. */
  busy: false,
  /** Whether the combat item picker is visible. */
  pickerOpen: false,
  /** @type {import('./rules/vocabulary.js').WordCard | null} Original card selected from this board. */
  card: null,
  /** Keep the answer visible after the log scrolls, including on the result screen. */
  feedback: "",
  /** @type {{playerHp: number, enemyHp: number, energy: number, playerStatuses: string[], enemyStatuses: string[]} | null} Currently displayed combat resources. */
  beat: null,

  /** Open combat with the initial resources and the current arena. */
  open() {
    /** Active encounter, already initialized by the rules. */
    const c = Combat.active;
    CombatUI.busy = false;
    CombatUI.pickerOpen = false;
    CombatUI.card = null;
    CombatUI.feedback = "";
    CombatUI.beat = {
      playerHp: Game.state.hero.hp,
      enemyHp: c.enemy.hp,
      energy: c.energy,
      playerStatuses: [],
      enemyStatuses: [],
    };
    CombatEffects.reset();
    Modal.open({
      id: "combat",
      title: (
        <>
          {c.def.boss ? "首领战：" : "战斗："}
          {c.def.name}
        </>
      ),
      size: "xl",
      closable: false,
      className: "combat-overlay [overflow-wrap:anywhere]",
      body: CombatUI.body(),
    });
    CombatUI.log(c.def.intro, "info");
    if (c.ambush) CombatUI.log("你遭到了伏击！", "bad");
    CombatUI.log(
      "第 1 回合：先选单词（1–3），再选中文词义（1–4）。选定词义就会结束本回合。",
      "muted",
    );
    CombatUI.focusActions();
  },

  /** Build the current battle view, leaving the incremental log and floating numbers alone. */
  body() {
    /** Displayed resources may trail the end-of-turn rules state. */
    const { beat, pickerOpen } = CombatUI;
    /** Encounter details such as maximum resources and foe appearance. */
    const c = Combat.active;
    /** Hero identity and class portrait. */
    const hero = Game.state.hero;
    /** Scene art used behind the encounter. */
    const loc = World.location();
    /** Supply location art through the arena's existing styling hook. */
    const style = loc.image ? { "--arena-bg": `url('${loc.image}')` } : undefined;
    /** Render active round-status tokens for one fighter. */
    const statuses = (list) =>
      list.map((id) => {
        const status = DATA.STATUSES[id];
        return (
          <span key={id} className={`status status-${id}`} title={status.name}>
            {status.icon} {status.name}
          </span>
        );
      });
    return (
      <div className="combat relative pt-18px px-20px pb-20px" style={style}>
        <div className="arena grid gap-14px items-center pt-10px px-0 pb-18px">
          <div className="fighter player relative flex flex-col items-center gap-10px text-center">
            <FloatingValues side="player" />
            <FighterPortrait side="player">{DATA.classes[hero.cls].icon}</FighterPortrait>
            <div className="fighter-info">
              <h3 className="font-title">{hero.name}</h3>
              <div id="cbar-player">
                {View.bar("生命值", Math.max(0, beat.playerHp), Hero.maxHp(), "bar-hp")}
              </div>
              <div
                className="status-row min-h-24px flex flex-wrap gap-4px justify-center mt-4px"
                id="status-player"
                aria-live="off"
              >
                {statuses(beat.playerStatuses)}
              </div>
            </div>
          </div>
          <div className="vs font-title opacity-80" aria-hidden="true">
            对决
          </div>
          <div
            className={`fighter enemy${c.def.boss ? " boss" : ""} relative flex flex-col items-center gap-10px text-center`}
          >
            <FloatingValues side="enemy" />
            <FighterPortrait side="enemy">{c.def.icon}</FighterPortrait>
            <div className="fighter-info">
              <h3 className="font-title">
                {c.def.name}
                {c.def.boss && (
                  <>
                    {" "}
                    <span className="tag tag-boss">首领</span>
                  </>
                )}
              </h3>
              <div id="cbar-enemy">
                {View.bar("生命值", Math.max(0, beat.enemyHp), c.enemy.maxHp, "bar-enemy")}
              </div>
              <div
                className="status-row min-h-24px flex flex-wrap gap-4px justify-center mt-4px"
                id="status-enemy"
                aria-live="off"
              >
                {statuses(beat.enemyStatuses)}
              </div>
            </div>
          </div>
        </div>
        <div
          className="energy-row flex items-center justify-center gap-12px mb-10px"
          id="energy-row"
        >
          <span className="energy-label">
            能量{" "}
            <b>
              {beat.energy}/{c.maxEnergy}
            </b>
          </span>
          <span
            className="pips flex gap-4px flex-wrap justify-center"
            role="img"
            aria-label={`能量：${beat.energy} / ${c.maxEnergy}`}
          >
            {Array.from({ length: c.maxEnergy }, (_, index) => (
              <span
                key={index}
                className={`pip${index < beat.energy ? " on" : ""} size-14px rounded-3px`}
              />
            ))}
          </span>
        </div>
        <CombatLog />
        <div
          id="combat-actions"
          className="min-h-212px md:min-h-142px"
          role="group"
          aria-labelledby="combat-prompt"
        >
          {CombatUI.actionButtons()}
        </div>
        <div className="item-picker mt-12px p-12px" id="item-picker" hidden={!pickerOpen}>
          {pickerOpen && CombatUI.picker()}
        </div>
      </div>
    );
  },

  /** Render only the current step; the rules clear the board during turn playback. */
  actionButtons() {
    /** Local view state is independent of the already-resolved combat timeline. */
    const { busy, beat, card, feedback, pickerOpen } = CombatUI;
    /** Class-specific effect and energy requirement. */
    const ability = DATA.classes[Game.state.hero.cls].ability;
    /** Effect labels stay the same from the board through the meaning prompt. */
    const labels = { attack: "攻击", ability: ability.name, defend: "防御" };
    /** Boss encounters cannot be fled. */
    const boss = Combat.active.def.boss;
    return (
      <>
        <div className="bg-panel py-8px px-12px mb-8px flex flex-wrap items-center justify-between gap-4px">
          <h3 id="combat-prompt" className="text-16px font-semibold">
            {busy ? (
              "回合结算中…"
            ) : card ? (
              <>
                <span lang="en">{card.word}</span> <Phonetic word={card.word} />{" "}
                的中文意思是？答对后：
                {labels[card.kind]}
              </>
            ) : (
              "选择英文单词，答对词义即可行动"
            )}
          </h3>
          {!busy && card && <PronounceButton key={card.word} word={card.word} />}
          {!card && feedback && <p className="text-gold-bright">{feedback}</p>}
        </div>
        {busy ? null : card ? (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8px">
            {card.choices.map((choice, index) => (
              <Button
                key={choice}
                kind="secondary"
                size="md"
                className="btn combat-btn"
                data-action="combat-answer"
                data-choice={choice}
                data-autofocus={index === 0 ? "" : undefined}
                aria-keyshortcuts={String(index + 1)}
              >
                <kbd>{index + 1}</kbd> <span className="min-w-0">{choice}</span>
              </Button>
            ))}
            <Button
              kind="secondary"
              size="md"
              className="btn combat-btn col-span-2 md:col-span-1"
              data-action="combat-back"
              aria-keyshortcuts="Escape"
            >
              <kbd>Esc</kbd> 重选单词
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-6 md:grid-cols-5 gap-8px">
            {Combat.active.board.map(({ kind, word }, index) => {
              /** Only the class skill requires a minimum energy balance. */
              const skill = kind === "ability";
              /** Display the reason in the button, not only in a hover tooltip. */
              const exhausted = skill && beat.energy < ability.cost;
              return (
                <Button
                  key={kind}
                  kind="secondary"
                  size="md"
                  className="btn combat-btn flex-col col-span-2 md:col-span-1 min-w-0"
                  data-action="combat-word"
                  data-kind={kind}
                  data-index={index}
                  data-autofocus={index === 0 ? "" : undefined}
                  aria-keyshortcuts={String(index + 1)}
                  title={
                    skill
                      ? ability.text
                      : kind === "defend"
                        ? "受到的伤害减半，并恢复 3 点能量"
                        : undefined
                  }
                  disabled={exhausted}
                >
                  <strong lang="en" className="text-16px break-words max-w-full">
                    {word}
                  </strong>
                  <Phonetic word={word} />
                  <span className="flex flex-wrap gap-4px items-center justify-center">
                    <kbd>{index + 1}</kbd> {labels[kind]}
                  </span>
                  {skill && (
                    <small>
                      {exhausted ? "能量不足，需" : "消耗"} {ability.cost} 点能量
                    </small>
                  )}
                </Button>
              );
            })}
            <Button
              kind="secondary"
              size="md"
              className="btn combat-btn flex-col col-span-3 md:col-span-1"
              data-action="combat"
              data-kind="item"
              aria-keyshortcuts="4"
              aria-expanded={pickerOpen}
              aria-controls="item-picker"
            >
              <kbd>4</kbd> 道具
            </Button>
            <Button
              kind="secondary"
              size="md"
              className="btn combat-btn flex-col col-span-3 md:col-span-1"
              data-action="combat"
              data-kind="flee"
              aria-keyshortcuts="5"
              disabled={boss}
            >
              <kbd>5</kbd> {boss ? "首领战无法逃跑" : "逃跑"}
            </Button>
          </div>
        )}
      </>
    );
  },

  /** @param {number} [index] Select a board entry, or return to it without spending a turn. */
  selectCard(index) {
    if (CombatUI.busy || !Combat.active || Combat.active.over) return;
    /** Focus returns to the original word when the player cancels. */
    const previous = CombatUI.card;
    CombatUI.card = index === undefined ? null : Combat.active.board[index];
    CombatUI.pickerOpen = false;
    CombatUI.render();
    CombatUI.focusActions(previous?.kind);
  },

  /** @param {string} [kind] Restore a cancelled word or focus the first option in the new step. */
  focusActions(kind) {
    /** On short screens the dialog may initially display only the fighters and log. */
    const actions = $("combat-actions");
    actions.querySelector(kind ? `[data-kind="${kind}"]` : "[data-autofocus]").focus();
    actions.scrollIntoView({ block: "nearest" });
  },

  /** Reconcile battle controls and resources without replacing the log or float layers. */
  render() {
    Modal.update("combat", CombatUI.body());
  },

  /** Apply one beat's resource snapshot to the visible battle. */
  sync(beat) {
    CombatUI.beat = beat;
    CombatUI.render();
  },

  /** Append a live-log line without updating the other battle regions. */
  log(text, type = "info") {
    CombatEffects.log(text, type);
  },

  /** Play a floating-value cue in the fighter's view. */
  float(target, text, cls) {
    CombatEffects.float(target, text, cls);
  },

  /** Restart the portrait shake unless reduced motion is enabled. */
  shake(target) {
    if (!Game.settings.reduceMotion) CombatEffects.shake(target);
  },

  /** Animate and announce one domain combat beat. */
  applyBeat(beat) {
    /** Transcript category associated with this beat and its target. */
    const logType =
      {
        hit: beat.target === "player" ? "bad" : "good",
        crit: "crit",
        miss: "muted",
        heal: "good",
        dot: "bad",
        status: "warn",
        guard: "info",
        end: "info",
        energy: "info",
        info: "info",
      }[beat.kind] || "info";
    CombatUI.log(beat.text, logType);
    if (beat.kind === "hit" || beat.kind === "crit" || beat.kind === "dot") {
      CombatUI.float(
        beat.target,
        `-${beat.amount}`,
        beat.kind === "crit" ? "crit" : beat.target === "player" ? "dmg-player" : "dmg-enemy",
      );
      CombatUI.shake(beat.target);
      audio.play(beat.kind === "crit" ? "crit" : beat.target === "player" ? "hit" : "attack");
    } else if (beat.kind === "miss") {
      CombatUI.float(beat.target, "未命中", "miss");
      audio.play("miss");
    } else if (beat.kind === "heal") {
      CombatUI.float("player", `+${beat.amount}`, "heal");
      audio.play("heal");
    } else if (beat.kind === "status") {
      CombatUI.float(
        beat.target,
        beat.statusId ? DATA.STATUSES[beat.statusId].name : "已抵抗",
        "status",
      );
    } else if (beat.kind === "guard") {
      audio.play("click");
    }
    CombatUI.sync(beat);
  },

  /** Present each combat beat at the configured animation pace. */
  async play(beats) {
    for (/** Current beat being presented to the player. */ const beat of beats) {
      CombatUI.applyBeat(beat);
      await wait(beat.kind === "end" ? 500 : 650);
    }
  },

  /** Lock or unlock actions after the turn timeline and restore combat focus. */
  setBusy(busy) {
    CombatUI.busy = busy;
    CombatUI.render();
    if (!busy) CombatUI.focusActions();
  },

  /** Build the combat item picker from the current backpack. */
  picker() {
    /** The rules filter the backpack to usable combat items. */
    const items = Combat.usableItems();
    return (
      <>
        <h4 className="font-title mb-8px">使用道具</h4>
        {items.length > 0 ? (
          <ul className="grid gap-6px mb-10px max-h-190px overflow-y-auto">
            {items.map(({ item, qty }) => (
              <li key={item.id}>
                <Button
                  kind="secondary"
                  size="md"
                  className="btn btn-block picker-btn"
                  data-action="combat-item"
                  data-id={item.id}
                  data-focus-key={`pick-${item.id}`}
                >
                  {View.itemIcon(item, "sm")}
                  <span>
                    <b>{item.name}</b> ×{qty}
                    <small className="font-normal">{item.desc}</small>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">没有可用的道具。</p>
        )}
        <Button
          kind="secondary"
          size="sm"
          className="btn btn-small"
          data-action="combat-item-close"
        >
          取消
        </Button>
      </>
    );
  },

  /** Reveal or dismiss the item picker and move focus to or from its controls. */
  togglePicker(open) {
    CombatUI.pickerOpen = open;
    CombatUI.render();
    /** The item command is the invoker for both hotkey and pointer paths. */
    const selector = open ? "#item-picker button" : '#combat-actions [data-kind="item"]';
    document.querySelector(selector)?.focus();
  },

  /** Run a player move and respond with enemy turns until combat ends or the player acts again. */
  async act(kind, arg) {
    if (CombatUI.busy || !Combat.active || Combat.active.over) return;
    if (kind === "item" && arg === undefined) {
      CombatUI.togglePicker(!CombatUI.pickerOpen);
      return;
    }
    /** Result of submitting the player's action to the rules. */
    const res = Combat.playerAction(kind, arg);
    if (!res.ok) {
      if (res.reason) {
        CombatUI.log(res.reason, "warn");
        Toast.show(res.reason, "error");
        audio.play("error");
      }
      return;
    }
    CombatUI.pickerOpen = false;
    CombatUI.card = null;
    // Answer feedback always precedes the move's own hit, miss or guard beats.
    CombatUI.feedback = kind === "answer" ? res.beats[0].text : "";
    CombatUI.setBusy(true);
    await CombatUI.play(res.beats);
    while (!Combat.active.over) {
      await wait(250);
      await CombatUI.play(Combat.enemyTurn());
      if (Combat.active.over) break;
      /** Start-of-turn updates and whether the player can act. */
      const start = Combat.startPlayerTurn();
      await CombatUI.play(start.beats);
      if (Combat.active.over || start.canAct) break;
    }
    if (Combat.active.over) {
      await wait(400);
      CombatUI.finish();
      return;
    }
    CombatUI.log(`第 ${Combat.active.round} 回合：轮到你了。`, "muted");
    CombatUI.setBusy(false);
  },

  /** Resolve victory, defeat or escape and show the corresponding result. */
  finish() {
    /** Final rules result, including rewards or respawn details. */
    const summary = Combat.finish();
    /** Foe shown in the end-of-combat message. */
    const e = summary.enemy;
    /** The victory or defeat result displayed in the combat dialog. */
    let body;
    if (summary.result === "victory") {
      /** Items gained in the fight, with their quantities. */
      const loot = summary.loot;
      body = (
        <div className="result victory text-center pt-34px px-24px pb-28px">
          <div className="result-icon" aria-hidden="true">
            🏆
          </div>
          <h2 className="font-title my-6px mx-0">胜利！</h2>
          {CombatUI.feedback && <p className="font-semibold">{CombatUI.feedback}</p>}
          <p>你击败了{e.name}。</p>
          <RewardChips lines={[`+${summary.xp} 经验值`, `+${summary.gold} 金币`]} />
          {loot.length > 0 && (
            <>
              <h3 className="section-label">战利品</h3>
              <ul className="loot-list flex flex-wrap gap-8px justify-center">
                {loot.map(({ id, qty }, index) => {
                  const item = DATA.items[id];
                  return (
                    <li
                      key={index}
                      className="flex items-center gap-8px py-4px pr-12px pl-4px rounded-999px"
                    >
                      {View.itemIcon(item, "sm")} {item.name}
                      {qty > 1 ? ` ×${qty}` : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
            <Button
              kind="primary"
              size="md"
              className="btn btn-gold"
              data-action="combat-done"
              data-autofocus=""
            >
              继续
            </Button>
          </div>
        </div>
      );
      audio.play("success");
    } else if (summary.result === "defeat") {
      const tavern = DATA.locations.tavern.name;
      body = (
        <div className="result defeat text-center pt-34px px-24px pb-28px">
          <div className="result-icon" aria-hidden="true">
            💀
          </div>
          <h2 className="font-title my-6px mx-0">你倒下了</h2>
          {CombatUI.feedback && <p className="font-semibold">{CombatUI.feedback}</p>}
          <p>
            你眼前一黑，失去了知觉。几小时后，你头痛欲裂地在{tavern}
            醒来。玛尔塔说，是几个好心的陌生人把你抬来的。
          </p>
          <RewardChips lines={[`-${summary.respawn.lost} 金币`, `已在${tavern}重生`]} />
          <div className="modal-actions flex justify-end gap-10px mt-18px flex-wrap">
            <Button
              kind="primary"
              size="md"
              className="btn btn-gold"
              data-action="combat-done"
              data-autofocus=""
            >
              重新站起来
            </Button>
          </div>
        </div>
      );
      audio.play("defeat");
    } else {
      Modal.close("combat", true);
      Toast.show(`你成功逃离了${e.name}。`, "info");
      Render.all();
      focusStage();
      return;
    }
    /** The still-open combat dialog that holds the result. */
    const modal = Modal.get("combat");
    Modal.update("combat", body);
    Modal.focusFirst(modal);
    Render.all();
  },

  /** Dismiss the combat result and return to the current location. */
  done() {
    Modal.close("combat", true);
    Render.all();
    focusStage();
  },
};

/** Initialize an encounter and open its battle view. */
function beginCombat(enemyId, opts) {
  Combat.start(enemyId, opts);
  CombatUI.open();
  Render.schedule();
}

/* ---------------------------------------------------------------------------
   Click handling
   --------------------------------------------------------------------------- */

/** Delegated handlers keyed by the actions rendered into the React views. */
const Actions = {
  /** Dismiss the current dialog if it allows dismissal. */
  "close-modal": () => {
    /** The topmost open dialog. */ const t = Modal.top();
    if (t && t.closable) Modal.close(t.id);
  },
  /** Accept the pending confirmation. */
  "confirm-yes": () => UIState.confirmResolve && UIState.confirmResolve(true),
  /** Decline the pending confirmation. */
  "confirm-no": () => UIState.confirmResolve && UIState.confirmResolve(false),

  /** Unlock audio and begin a new character draft. */
  "start-new": () => {
    audio.unlock();
    Creation.open();
  },
  /** Continue from the newest readable save. */
  continue: async () => {
    audio.unlock();
    if (sharedSaves && (!(await sharedSaves.refresh()) || Game.state || Modal.anyOpen())) return;
    /** Newest readable save, if available. */ const l = Store.latest();
    if (l) Saves.restore(l.slot);
  },
  /** Open the local save picker after unlocking audio. */
  "open-load": () => {
    audio.unlock();
    Saves.openLoad();
  },
  /** Reconnect without changing the selected storage mode. */
  "refresh-saves": () => sharedSaves.refresh(),
  /** Available from both the title and the exploration menu. */
  "open-study": () => Windows.study(),
  /** Open the settings window. */
  "open-settings": () => Windows.settings(),
  /** Open gameplay instructions. */
  "open-help": () => Windows.help(),
  /** Open the in-game navigation menu. */
  "open-menu": () => Windows.menu(),
  /** Switch from the menu to the world map when combat is inactive. */
  "open-map": () => {
    if (Combat.active) return;
    Modal.close("menu", true);
    Windows.map();
  },
  /** Switch from the menu to the backpack. */
  "open-inventory": () => {
    Modal.close("menu", true);
    Windows.inventory();
  },
  /** Switch from the menu to the crafting window. */
  "open-craft": () => {
    Modal.close("menu", true);
    Windows.craft();
  },
  /** Switch from the menu to the journal. */
  "open-journal": () => {
    Modal.close("menu", true);
    Windows.journal();
  },
  /** Switch from the menu to the character window. */
  "open-character": () => {
    Modal.close("menu", true);
    Windows.character();
  },
  /** Switch from the menu to Save Game. */
  "open-save": () => {
    Modal.close("menu", true);
    Saves.openSave();
  },
  /** Confirm leaving the journey after closing the menu. */
  "return-title": () => {
    Modal.close("menu", true);
    returnToTitle();
  },
  /** Toggle mute and update the HUD's sound state. */
  "toggle-mute": () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    Render.all();
  },
  /** Switch to the selected mobile game region. */
  panel: (el) => showShell({ panel: el.dataset.panel }),

  /** Open conversation with the selected NPC. */
  talk: (el) => Dialogue.open(el.dataset.npc),
  /** Find and perform the chosen location action. */
  "location-action": (el) => {
    /** Location action referenced by the clicked control. */
    const a = World.location().actions.find((x) => x.id === el.dataset.id);
    if (a) runLocationAction(a);
  },
  /** Open or continue the camp's optional spelling review. */
  "camp-review": () => showCampReview(),
  /** Attempt travel to the selected destination. */
  travel: (el) => travelTo(el.dataset.id),

  /** Equip the chosen item and refresh equipment-dependent views. */
  equip: (el) => {
    /** Rules outcome of attempting to equip the selected item. */
    const r = Hero.equip(el.dataset.id);
    if (!r.ok) {
      Toast.show(r.reason, "error");
      audio.play("error");
      return;
    }
    audio.play("click");
    Render.all();
  },
  /** Unequip the slot and refresh the affected views. */
  unequip: (el) => {
    Hero.unequip(el.dataset.slot);
    audio.play("click");
    Render.all();
  },
  /** Use a healing item from the backpack outside combat. */
  "use-item": (el) => {
    /** Result and amount healed by the selected consumable. */
    const r = Hero.useItem(el.dataset.id);
    if (!r.ok) {
      Toast.show(r.reason, "error");
      audio.play("error");
      return;
    }
    audio.play("heal");
    Toast.show(`恢复了 ${r.healed} 点生命值。`, "success");
    Game.requestAutosave();
    Render.all();
  },
  /** Select a backpack filter and reconcile its results. */
  "inv-filter": (el) => {
    UIState.invFilter = el.dataset.filter;
    Modal.update("inventory", Screens.inventory(UIState.invFilter));
  },
  /** Spend an available point on the selected attribute. */
  "spend-point": (el) => {
    if (Hero.spendPoint(el.dataset.attr)) {
      audio.play("click");
      Game.requestAutosave();
      Render.all();
    }
  },
  /** Activate the selected journal tab. */
  "journal-tab": (el) => {
    UIState.journalTab = el.dataset.tab;
    Modal.update("journal", Screens.journal(UIState.journalTab));
  },

  /** Buy the selected merchant item. */
  buy: (el) => Shop.buy(el.dataset.id),
  /** Sell the selected backpack item. */
  sell: (el) => Shop.sell(el.dataset.id),
  /** Change between the merchant's Buy and Sell tabs. */
  "shop-tab": (el) => {
    UIState.shop.tab = el.dataset.tab;
    Shop.render();
  },
  /** Craft the selected recipe and announce the result. */
  craft: (el) => {
    /** Rules outcome of attempting the selected recipe. */
    const r = Crafting.craft(el.dataset.id);
    if (!r.ok) {
      Toast.show(r.reason, "error");
      audio.play("error");
      return;
    }
    Toast.show(`已制作${r.item.name}。`, "success");
    Render.all();
  },

  /** Save to the selected manual slot. */
  "save-slot": (el) => Saves.saveTo(el.dataset.slot),
  /** Restore the save in the selected slot. */
  "load-slot": (el) => Saves.load(el.dataset.slot),
  /** Choose a local JSON file for the selected slot. */
  "import-slot": (el) => Saves.pickImport(el),
  /** Download the selected slot as JSON. */
  "export-slot": (el) => Saves.exportFile(el.dataset.slot),
  /** Confirm deletion of the selected slot. */
  "delete-slot": (el) => Saves.remove(el.dataset.slot),
  /** Clear campaign data and game preferences, retaining the separate study profile. */
  "erase-data": async () => {
    /** The settings dialog must still own the request after refreshing. */
    const manager = Modal.top();
    if (sharedSaves && (!(await sharedSaves.refresh()) || Modal.top() !== manager)) {
      if (sharedSaves.problem) Toast.show(sharedSaves.problem, "error");
      return;
    }
    /** Confirm and clear only campaign slots, never the study profile. */
    const targets = sharedSaves && Store.SLOTS.map((slot) => [slot, sharedSaves.read(slot)]);
    /** Whether the player explicitly confirmed erasing campaign data. */
    const ok = await confirmDialog({
      title: "清除战役存档和游戏设置？",
      text: sharedSaves
        ? "将删除本机网页版与终端版共用的战役存档，清除此浏览器的累计统计和游戏设置。旧浏览器存档、词库、学习进度和学习设置都会保留。"
        : "将删除此浏览器中的战役存档、累计统计和游戏设置。词库、学习进度和学习设置都会保留。",
      confirmLabel: "确认清除",
      danger: true,
    });
    if (!ok || (sharedSaves && Modal.top() !== manager)) return;
    Game.cancelAutosave();
    if (sharedSaves) {
      Modal.open({
        id: "shared-erase",
        title: "清除共享存档",
        body: <p role="status">正在清除本机网页版与终端版共用的存档…</p>,
        closable: false,
        size: "sm",
      });
      /** All campaign deletions must succeed before resetting local game preferences. */
      const deleted = await Promise.all(
        targets.map(([slot, previous]) =>
          sharedSaves.write(slot, previous, () => Store.deleteSlot(slot)),
        ),
      );
      Modal.close("shared-erase", true);
      if (!deleted.every(Boolean)) {
        Toast.show("未能清除所有共享存档；部分存档可能已删除。设置和累计统计未清除。", "error");
        return;
      }
      Store.remove(Store.keys.meta);
      Store.remove(Store.keys.settings);
    } else Store.clearAll();
    window.mqAppearance.set("system");
    Game.settings = Store.loadSettings();
    Game.meta = Store.loadMeta();
    applySettings();
    Modal.close("settings", true);
    if (Game.state) {
      Game.state = null;
      audio.stopMusic();
      Title.show();
    } else Title.render();
    Toast.show("已清除战役存档、累计统计和游戏设置。学习数据已保留。", "info");
  },

  /** Select the race while retaining the typed name. */
  "pick-race": (el) => {
    UIState.creation.choice.race = el.dataset.id;
    Creation.render();
  },
  /** Select the character class. */
  "pick-cls": (el) => {
    UIState.creation.choice.cls = el.dataset.id;
    Creation.render();
  },
  /** Change the character background. */
  "pick-background": (el) => {
    UIState.creation.choice.background = el.dataset.id;
    Creation.render();
  },
  /** Suggest a new name and clear the previous validation error. */
  "random-name": () => {
    UIState.creation.choice.name = Util.pick(RANDOM_NAMES);
    UIState.creation.error = "";
    Creation.render();
  },
  /** Advance the character wizard. */
  "creation-next": () => Creation.next(),
  /** Return to the previous creation step. */
  "creation-back": () => Creation.back(),
  /** Start the journey with the reviewed character. */
  "creation-begin": () => Creation.begin(),
  /** Advance to the next prologue page. */
  "prologue-next": () => Prologue.next(),
  /** Bypass the rest of the prologue. */
  "prologue-skip": () => Prologue.end(),

  /** Resolve the selected world event choice. */
  "event-choice": (el) => Events.choose(Number(el.dataset.index)),
  /** Continue after reading the event result. */
  "event-continue": () => Events.done(),

  /** Show the NPC's offer for the selected quest. */
  "dlg-offer": (el) => Dialogue.go("offer", { quest: el.dataset.id }),
  /** Ask about an ongoing quest. */
  "dlg-progress": (el) => Dialogue.go("progress", { quest: el.dataset.id }),
  /** Report back to the NPC with a ready quest. */
  "dlg-turnin": (el) => Dialogue.go("turnin", { quest: el.dataset.id }),
  /** Accept the NPC's quest. */
  "dlg-accept": (el) => Dialogue.accept(el.dataset.id),
  /** Complete a quest using the chosen hand-in option. */
  "dlg-complete": (el) => Dialogue.complete(el.dataset.id, el.dataset.choice),
  /** Return to the NPC's greeting and main actions. */
  "dlg-back": () =>
    Dialogue.go("root", { line: Util.pick(DATA.npcs[UIState.dialogue.npc].greeting) }),
  /** Ask the NPC for another rumor. */
  "dlg-rumor": () => Dialogue.rumor(),
  /** Close the conversation and open the NPC's shop. */
  "dlg-shop": () => {
    /** Merchant NPC in the current conversation. */ const npc = DATA.npcs[UIState.dialogue.npc];
    Dialogue.close();
    Shop.open(npc.shop);
  },

  /** Dismiss the epilogue and keep exploring. */
  "ending-continue": () => {
    Modal.close("ending", true);
    focusStage();
  },
  /** Leave the epilogue for the title screen. */
  "ending-title": () => {
    if (sharedSaves) return leaveForTitle();
    Modal.close("ending", true);
    audio.stopMusic();
    Title.show();
  },

  /** Open one word without resolving the turn. */
  "combat-word": (el) => CombatUI.selectCard(Number(el.dataset.index)),
  /** Return to the unchanged board. */
  "combat-back": () => CombatUI.selectCard(),
  /** Resolve the chosen meaning against the same card the player saw. */
  "combat-answer": (el) =>
    CombatUI.act("answer", { card: CombatUI.card, choice: el.dataset.choice }),
  /** Use an item or attempt to flee without a vocabulary prompt. */
  combat: (el) => CombatUI.act(el.dataset.kind),
  /** Use the selected combat consumable. */
  "combat-item": (el) => CombatUI.act("item", el.dataset.id),
  /** Close the item picker without spending a turn. */
  "combat-item-close": () => CombatUI.togglePicker(false),
  /** Dismiss the battle result. */
  "combat-done": () => CombatUI.done(),
};

/** Route delegated clicks from React views to their controller actions. */
document.addEventListener("click", (e) => {
  /** Nearest actionable control, including clicks on nested icons. */
  const el = e.target.closest("[data-action]");
  if (!el || el.disabled) return;
  audio.unlock();
  if (Game.state) audio.startMusic();
  /** Controller handler for the dispatched action. */
  const handler = Actions[el.dataset.action];
  if (!handler) return;
  if (!["combat", "combat-item", "buy", "sell"].includes(el.dataset.action)) audio.play("click");
  handler(el);
});

/** Persist and apply one user-facing setting from the React form. */
function setSetting(key, value) {
  Game.settings = { ...Game.settings, [key]: value };
  if ((key === "musicVolume" && value > 0) || key === "sfxVolume") audio.unlock();
  Store.saveSettings(Game.settings);
  applySettings();
  if (key === "musicVolume" && value > 0) audio.startMusic();
  if (key === "sfxVolume") audio.play("coin");
}

/** Navigate a radio group or tablist with arrow keys and activate the adjacent item. */
function navigateGroup(event) {
  /** DOM roles identify the few widgets with non-native keyboard navigation. */
  const role = event.target.getAttribute("role");
  if (role !== "tab" && role !== "radio") return false;
  /** Radio groups are often displayed vertically, so accept either arrow axis. */
  const previous = event.key === "ArrowLeft" || (role === "radio" && event.key === "ArrowUp");
  /** Horizontal tablists intentionally leave Up and Down to scrolling. */
  const forward = event.key === "ArrowRight" || (role === "radio" && event.key === "ArrowDown");
  if (!previous && !forward && event.key !== "Home" && event.key !== "End") return false;
  /** Members stay keyed and retain their identity when a selection updates the view. */
  const members = Array.from(
    event.target
      .closest(role === "tab" ? '[role="tablist"]' : '[role="radiogroup"]')
      .querySelectorAll(`[role="${role}"]`),
  );
  /** Current index is relative to the widget, not the dialog's total focus order. */
  const index = members.indexOf(event.target);
  /** Wrap arrow navigation at either end. */
  const next =
    event.key === "Home"
      ? members[0]
      : event.key === "End"
        ? members.at(-1)
        : members[(index + (previous ? -1 : 1) + members.length) % members.length];
  event.preventDefault();
  next.click();
  next.focus({ preventScroll: true });
  return true;
}

/** Map exploration shortcuts to their in-game windows. */
const gameKeys = {
  m: Windows.map,
  i: Windows.inventory,
  c: Windows.character,
  j: Windows.journal,
  k: Windows.craft,
  s: Saves.openSave,
  "?": Windows.help,
  Escape: Windows.menu,
};

/** Handle game-specific shortcuts while leaving native dialog Escape and Tab to the browser. */
document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey)
    return;
  if (event.key === "Enter" && event.target.id === "hero-name") {
    // Safari may report the IME confirmation after composition has ended.
    if (event.keyCode === 229) return;
    event.preventDefault();
    Creation.next();
    return;
  }
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || navigateGroup(event)) return;
  if (event.key.toLowerCase() === "p" && !event.repeat && !event.target.isContentEditable) {
    /** A focused word's button or a selected combat prompt, never a hidden spelling answer. */
    const play = event.target.closest('button[aria-keyshortcuts="P"]');
    if (play) {
      event.preventDefault();
      play.click();
      return;
    }
    if (Modal.top()?.id === "combat" && Combat.active && !CombatUI.busy && !CombatUI.pickerOpen) {
      /** Before selection, only a focused English card has a pronunciation target. */
      const target = event.target.closest('[data-action="combat-word"]');
      if (CombatUI.card) {
        event.preventDefault();
        $("combat-actions").querySelector('button[aria-keyshortcuts="P"]').click();
      } else if (target) {
        event.preventDefault();
        pronounce(Combat.active.board[Number(target.dataset.index)].word);
      }
      return;
    }
  }
  if (Modal.top()?.id === "combat" && Combat.active) {
    if (event.repeat && event.key === "Enter") event.preventDefault();
    if (CombatUI.busy || event.repeat) return;
    if (event.key === "Escape" && CombatUI.pickerOpen) {
      event.preventDefault();
      CombatUI.togglePicker(false);
    } else if (/^[1-5]$/.test(event.key) || event.key === "Escape") {
      event.preventDefault();
      // Current controls own the shortcuts; disabled skills and boss escape stay unavailable.
      $("combat-actions").querySelector(`[aria-keyshortcuts="${event.key}"]`)?.click();
    }
    return;
  }
  if (document.body.dataset.screen !== "game" || Modal.anyOpen()) return;
  /** Use case-insensitive alphabetic shortcuts while preserving named keys. */
  const action = gameKeys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (action) {
    event.preventDefault();
    audio.unlock();
    audio.startMusic();
    action();
  }
});

/* ---------------------------------------------------------------------------
   Bus wiring and boot
   --------------------------------------------------------------------------- */

Bus.on("toast", ({ msg, type }) => Toast.show(msg, type));
campaign.subscribe(
  /** Schedule one UI refresh for a published gameplay change. */ (state, previous) => {
    if (state.revision !== previous.revision) Render.schedule();
  },
);
Bus.on("sfx", (name) => audio.play(name));
Bus.on("levelup", (level) => {
  Toast.show(`升级了！你现在是 ${level} 级。`, "levelup");
  audio.play("levelup");
});

/** Hide the save indicator after its latest announcement. */
let indicatorTimer;
function announceSaved(slot) {
  shellStore.setState({ saveIndicator: slot === "auto" ? "已自动保存" : "已保存" });
  clearTimeout(indicatorTimer);
  indicatorTimer = setTimeout(() => shellStore.setState({ saveIndicator: "" }), 1400);
}
Bus.on("saved", (slot) => {
  if (!sharedSaves) announceSaved(slot);
});

/** Warn before leaving only while writes are awaiting acknowledgment. */
function warnPendingSave(event) {
  event.preventDefault();
  event.returnValue = true;
}

/** The last automatic failure announces once, while persistent status remains visible. */
let lastAutoFailure = "";
/** @param {{slot: string, automatic: boolean, error: string}} [result] Completed shared write. */
function sharedSavesChanged(result) {
  if (sharedSaves.pending) window.addEventListener("beforeunload", warnPendingSave);
  else window.removeEventListener("beforeunload", warnPendingSave);
  if (result?.slot === "study") {
    if (result.error !== studySaveError) {
      studySaveError = result.error;
      if (studySaveError) Toast.show(studySaveError, "error");
      if (Modal.isOpen("study")) Modal.update("study", <StudyManager saveError={studySaveError} />);
    }
    return;
  }
  /** Only campaign writes contribute to the game save indicator. */
  const status = Saves.status();
  if (status) {
    clearTimeout(indicatorTimer);
    shellStore.setState({ saveIndicator: status });
  } else if (result?.automatic && !result.error) announceSaved(result.slot);
  else shellStore.setState({ saveIndicator: "" });

  /** Do not repeat a persistent autosave warning on every slot refresh. */
  const autoFailure = result?.automatic ? result.error : sharedSaves.autoProblem;
  if (result?.error && !result.automatic) Toast.show(result.error, "error");
  if (autoFailure && autoFailure !== lastAutoFailure) Toast.show(autoFailure, "error");
  lastAutoFailure = autoFailure;
  if (shellStore.getState().screen === "title") Title.render();
  Saves.refresh("save");
  Saves.refresh("load");
}

/** @typedef {{savedAt: number, panel: string}} ReloadCheckpoint Tab-local pointer to a v1 autosave. */

/** Tab-local pointer to the exact autosave written when this page was left. */
const reloadKey = sharedSaves ? "mq.reload.shared.v1" : "mq.reload.v1";

/** Save locally on exit; shared mode can only recover a previously acknowledged autosave. */
function saveReloadCheckpoint() {
  let savedAt = null;
  if (Game.settings.autoSave) {
    if (!sharedSaves) savedAt = Game.saveSlot("auto");
    else if (sharedSaves.canRestoreCampaign()) savedAt = Store.readSlot("auto")?.savedAt ?? null;
  }
  try {
    if (savedAt === null) sessionStorage.removeItem(reloadKey);
    else
      sessionStorage.setItem(
        reloadKey,
        JSON.stringify({ savedAt, panel: shellStore.getState().panel }),
      );
  } catch {
    /* The normal autosave remains available on the title screen. */
  }
}

/** @returns {ReloadCheckpoint | null} This tab's one-shot checkpoint, available only on reload. */
function takeReloadCheckpoint() {
  try {
    /** Stored metadata, not a second copy of the save. */
    const raw = sessionStorage.getItem(reloadKey);
    if (!raw) return null;
    sessionStorage.removeItem(reloadKey);
    if (!Game.settings.autoSave || performance.getEntriesByType("navigation")[0]?.type !== "reload")
      return null;
    /** @type {ReloadCheckpoint | null} */
    const checkpoint = JSON.parse(raw);
    return Number.isFinite(checkpoint?.savedAt) ? checkpoint : null;
  } catch {
    return null;
  }
}

/** Start the clock and restore a valid reload checkpoint or open the title. */
function boot() {
  setInterval(() => {
    if (document.visibilityState === "visible") Game.tick();
  }, 1000);
  window.addEventListener("pagehide", saveReloadCheckpoint);
  if (sharedSaves) {
    sharedSaves.onChange = sharedSavesChanged;
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void sharedSaves.refresh();
    };
    document.addEventListener("visibilitychange", refreshVisible);
    window.addEventListener("focus", refreshVisible);
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) refreshVisible();
    });
  }
  /** Only an already acknowledged autosave can be restored automatically. */
  const checkpoint = takeReloadCheckpoint();
  if (checkpoint && !sharedSaves?.problem && Game.loadSlot("auto", checkpoint.savedAt)) {
    sharedSaves?.beginCampaign("auto");
    /** Resolve the saved panel against the currently supported controls. */
    const panel = document.querySelector(`.tabbar [data-panel="${CSS.escape(checkpoint.panel)}"]`)
      ?.dataset.panel;
    enterGame(panel);
  } else {
    applySettings();
    Title.show();
    if (checkpoint) Toast.show("无法恢复刷新前的进度，可从标题画面读取存档。", "error");
  }
  document.body.classList.add("ready");
  /** The initial loading overlay to fade out after boot. */
  shellStore.setState({ boot: "leaving" });
  setTimeout(() => shellStore.setState({ boot: "ready" }), 400);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
