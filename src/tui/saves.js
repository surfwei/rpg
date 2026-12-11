import dayjs from "dayjs";
import "dayjs/locale/zh-cn.js";
import { DATA } from "../game/rules/gamedata.js";
import { Game, Store } from "../game/rules/system.js";
import { row, screen } from "./presentation.js";
import { readSaveFile, writeSaveFile } from "./storage.js";

/** @typedef {import('../game/rules/types.js').SaveRecord} SaveRecord */
/** @typedef {import('./presentation.js').Command} Command */
/** @typedef {import('./presentation.js').Navigation} Navigation */
/** @typedef {'save' | 'load' | 'import' | 'export' | 'delete'} SaveMode */

/** User-facing names for operations on the same v1 slot list. */
const actions = {
  save: "保存游戏",
  load: "读取存档",
  import: "导入 JSON 存档",
  export: "导出 JSON 存档",
  delete: "删除手动存档",
};

/** @param {string} slot @returns {string} User-facing slot name. */
export function slotName(slot) {
  return slot === "auto" ? "自动存档" : `存档 ${slot}`;
}

/** @param {SaveRecord} record @returns {string} Concise information without loading the campaign. */
export function saveSummary({ summary }) {
  return `${summary.name} · ${summary.level} 级 · 第 ${summary.day} 天 · ${DATA.locations[summary.location]?.name ?? "未知地点"}`;
}

/** @param {SaveRecord} record @returns {string} Campaign and timestamp lines for a save slot. */
function slotDetails({ summary, savedAt }) {
  /** Shared content labels for the saved character and location. */
  const race = DATA.races[summary.race]?.name ?? "";
  /** Class name as shown on the character sheet. */
  const cls = DATA.classes[summary.cls]?.name ?? "";
  /** Location at the point of saving. */
  const location = DATA.locations[summary.location]?.name ?? "未知地点";
  /** Local timestamp in the browser's save-list format. */
  const date = dayjs(savedAt).locale("zh-cn").format("YYYY年MMMD日 HH:mm");
  return `${summary.level} 级${race}${cls} · 第 ${summary.day} 天 · ${location}\n${date} · 已游玩 ${Math.floor(summary.playSeconds / 60)} 分钟`;
}

/** @param {Navigation} nav Create all terminal operations on local v1 save slots. */
export function createSaveMenu(nav) {
  /**
   * Ask before overwriting an occupied slot, even if the existing record is corrupt.
   * @param {string} slot
   * @param {string} text What will replace the existing save.
   * @param {Command} run
   */
  function overwrite(slot, text, run) {
    if (!Store.hasSlot(slot)) return run();
    /** Prior save shown in the confirmation when readable. */
    const prior = Store.readSlot(slot);
    nav.confirm(
      "覆盖存档？",
      `${slotName(slot)}${prior ? `（${saveSummary(prior)}）` : "已有不可读取的数据"}。${text}`,
      "确认覆盖",
      run,
    );
  }

  /** @param {string} slot Restore a campaign without modifying its slot contents. */
  function load(slot) {
    if (!Game.loadSlot(slot)) return nav.tell("无法读取这个存档，文件可能已损坏。");
    Game.cancelAutosave();
    nav.clear();
    nav.tell(`欢迎回来，${Game.state.hero.name}。`);
  }

  /** @param {string} slot Choose a source file and import it into the explicit slot. */
  function importFile(slot) {
    nav.ask(`要导入${slotName(slot)}的 JSON 文件路径`, "", (value) => {
      /** Keep internal spaces intact while permitting unquoted terminal paths. */
      const path = value.trim();
      if (!path) {
        nav.tell("请输入文件路径。");
        return false;
      }
      /** Raw v1 JSON read after the user chose the destination slot. */
      let text;
      try {
        text = readSaveFile(path);
      } catch (error) {
        nav.tell(error.message);
        return false;
      }
      overwrite(slot, "导入文件会替换该存档。", () => {
        try {
          /** Validated and persisted record from shared storage. */
          const record = Store.importSlot(slot, text);
          if (slot === "auto") Game.cancelAutosave();
          nav.tell(`已导入${slotName(slot)}：${saveSummary(record)}。可在「读取存档」中继续。`);
        } catch (error) {
          nav.tell(`导入失败：${error.message}`);
        }
      });
    });
  }

  /** @param {string} slot Export a saved record without changing its contents or timestamp. */
  function exportFile(slot) {
    nav.ask(`导出${slotName(slot)}到新的 JSON 文件路径`, `medieval-quest-${slot}.json`, (value) => {
      /** New output path; the file adapter never replaces an existing file. */
      const path = value.trim();
      if (!path) {
        nav.tell("请输入文件路径。");
        return false;
      }
      try {
        writeSaveFile(path, Store.exportSlot(slot));
        nav.tell(`已将${slotName(slot)}导出到 ${path}。`);
      } catch (error) {
        nav.tell(`导出失败：${error.message}`);
        return false;
      }
    });
  }

  /** @param {SaveMode} mode @param {string} slot Execute the chosen operation. */
  function operate(mode, slot) {
    switch (mode) {
      case "save":
        return overwrite(slot, "当前进度会替换该存档。", () => {
          /** Whether the shared campaign service wrote the requested manual slot. */
          const saved = Game.saveSlot(slot) !== null;
          nav.tell(saved ? `已保存到${slotName(slot)}。` : "保存失败。");
        });
      case "load":
        if (!Game.state) return load(slot);
        return nav.confirm(
          "读取存档？",
          `将读取${slotName(slot)}，当前未保存的进度会丢失。`,
          "读取",
          () => load(slot),
        );
      case "import":
        return importFile(slot);
      case "export":
        return exportFile(slot);
      case "delete":
        return nav.confirm("删除存档？", `${slotName(slot)}将被永久删除。`, "删除", () => {
          Store.deleteSlot(slot);
          nav.tell(`已删除${slotName(slot)}。`);
        });
    }
  }

  /** @param {SaveMode} mode Offer explicit slot selection for the requested operation. */
  function open(mode) {
    nav.open(() => {
      /** Manual autosave is reserved for the campaign; exchange can use every slot. */
      const showAuto = mode !== "save" && mode !== "delete";
      const rows = Store.listSlots()
        .filter(({ slot }) => showAuto || slot !== "auto")
        .map(({ slot, record }) => {
          /** Presence remains meaningful when a stored record cannot be read. */
          const occupied = record !== null || Store.hasSlot(slot);
          const disabled =
            mode === "load" || mode === "export" ? !record : mode === "delete" && !occupied;
          /** Preview the same campaign metadata shown in the browser. */
          const detail = record ? slotDetails(record) : occupied ? "不可读取" : "空存档位";
          return row(
            record ? `${slotName(slot)}：${record.summary.name}` : slotName(slot),
            () => operate(mode, slot),
            detail,
            disabled,
          );
        });
      if (mode === "load") rows.push(row("删除手动存档…", () => open("delete")));
      /** Instructions specific to transfer direction. */
      const lines =
        mode === "import"
          ? [
              "选择终端目标存档位，再输入从网页导出的 v1 JSON 文件。游戏会继续使用自动存档位；建议选手动存档位以保留副本。",
            ]
          : mode === "export"
            ? ["选择要导出的终端存档位，再输入一个新文件路径。生成的 v1 JSON 可在网页中导入。"]
            : undefined;
      return screen(`saves-${mode}`, actions[mode], rows, lines, nav.close);
    });
  }

  return { open, load, overwrite };
}
