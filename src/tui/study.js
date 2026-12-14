import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { basename } from "node:path";
import { Study } from "../game/rules/system.js";
import { row, screen, wordLabel } from "./presentation.js";
import { exchangePath } from "./storage.js";

/** @typedef {import('./presentation.js').Navigation} Navigation */
/** @typedef {import('./presentation.js').Row} Row */

/** Reject oversized files before allocating or reading their contents. */
const maxBytes = 512 * 1024;
/** Bound OpenTUI's row count even when a book contains thousands of entries. */
const pageSize = 24;

/** @param {string} path Read one regular UTF-8 file without blocking on a named pipe. */
function readBook(path) {
  /** Check the same open file that will supply the bytes. */
  let file;
  try {
    file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    /** Do not trust the extension or follow a directory as a word list. */
    const info = fstatSync(file);
    if (!info.isFile()) throw new Error("请选择普通文件。");
    if (info.size > maxBytes) throw new Error("词库文件不能超过 512 KiB。");
    /** An extra byte detects a file that grew between the size check and the read. */
    const bytes = Buffer.alloc(info.size + 1);
    /** Account for short reads without consuming more than the checked size plus one. */
    let offset = 0;
    while (offset < bytes.length) {
      /** A zero-byte read marks the end of this regular file. */
      const count = readSync(file, bytes, offset, bytes.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset !== info.size) throw new Error("读取时文件大小发生变化，请重试。");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset));
  } catch (error) {
    if (error instanceof TypeError) throw new Error("请将文件保存为 UTF-8 编码。");
    if (error.code) throw new Error("无法读取文件，请检查路径和读取权限。");
    throw error;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

/** Show the book in use, not the one most recently inspected. */
function currentBook() {
  /** Active book shared across campaigns. */
  const { name, count } = Study.current;
  return `当前词库：${name}（${count} 词）`;
}

/** @param {Navigation} nav Build the same study controls for the title and campaign menus. */
export function createStudyMenu(nav) {
  /** Switch books without changing any character's save. */
  function switchBook() {
    nav.open(() => {
      /** Identify the active book separately from the keyboard selection. */
      const active = Study.current.name;
      return screen(
        "study-books",
        "切换词库",
        Study.books.map(({ name, count }) =>
          row(`${name === active ? "✓ " : ""}${name}（${count} 词）`, () => {
            if (name !== active) Study.select(name);
            nav.close();
            nav.tell(currentBook());
          }),
        ),
        ["各词库分别记录学习进度。切换后，所有角色都使用选中的词库。"],
        nav.close,
      );
    });
  }

  /** Keep the path editable on failure; the rules validate the text and select the new book. */
  function importBook() {
    nav.ask(
      "导入自定义词库 · UTF-8，最多 512 KiB，至少 4 个不同的英文单词，释义不能重复。\n" +
        'JSON：{"apple":"苹果"} 或 [{"word":"apple","meaning":"苹果"}]\n' +
        "CSV / TXT：每行一组，如 apple,苹果。TXT 也可用制表符或空格。CSV 可带 word,meaning 表头。\n" +
        "导入后自动切换，文件名即词库名（不含扩展名，最多 48 字，不可重名）。\n文件路径：",
      "",
      (value) => {
        /** Preserve spaces inside filenames, as with save imports. */
        const input = value.trim();
        if (!input) {
          nav.tell("请输入词库文件路径。");
          return false;
        }
        try {
          /** Resolve relative paths and the home-directory shortcut before reading. */
          const path = exchangePath(input);
          Study.importFile(basename(path), readBook(path));
          nav.tell(`已导入并切换。${currentBook()}`);
        } catch (error) {
          nav.tell(`导入失败：${error.message}`);
          return false;
        }
      },
    );
  }

  /** Preview a small group without starting a fight or counting an answer. */
  function preview() {
    /** Build the unseen list once for this visit. */
    const deck = Study.preview();
    /** Zero-based position in this deck, not the full word list. */
    let page = 0;
    /** Reveal both languages initially, then let the learner test recall. */
    let visible = true;
    /** @param {number} next Keep the chosen self-test mode when paging. */
    function go(next) {
      page = next;
      nav.tell("");
    }
    nav.open(() => {
      /** Current group and optional practice selection are separate until confirmed. */
      const group = deck.group(page);
      /** Remaining words survive closing this page but not switching books. */
      const pending = Study.practiceWords;
      /** Keep the common self-test action under the cursor. */
      const rows = [
        row(visible ? "隐藏中文" : "显示中文", () => {
          visible = !visible;
          nav.tell("");
        }),
        row("战斗练这组", () => {
          deck.practice(page);
          nav.close();
          nav.tell(`已选 ${group.length} 词，接下来的战斗会优先出题。`);
        }),
      ];
      if (deck.pages > 1)
        rows.push(
          row("下一组", () => go(page + 1), undefined, page + 1 === deck.pages),
          row("上一组", () => go(page - 1), undefined, page === 0),
        );
      if (pending.length)
        rows.push(
          row("取消战斗练习", () => {
            Study.stopPractice();
            nav.tell("已恢复常规出题。");
          }),
        );
      for (/** English remains visible when testing recall. */ const { word, meaning } of group)
        rows.push({
          label: wordLabel(word),
          spokenWord: word,
          detail: visible ? meaning : undefined,
        });
      return screen(
        "study-preview",
        "预习单词",
        rows,
        [
          currentBook(),
          `预习单词 · ${deck.label} · 第 ${page + 1}/${deck.pages} 组 · 选中单词按 p 发音`,
          "预习不计成绩。选中一组后，每词答一次即移出练习，切换词库或退出游戏后清空。",
          ...(pending.length ? [`战斗待练：${pending.join("、")}`] : []),
        ],
        nav.close,
      );
    });
  }

  /** @param {boolean} mistakesOnly Browse the active book or just the pending camp reviews. */
  function browse(mistakesOnly) {
    /** No answers can be recorded while this read-only list is open. */
    const entries = Study.entries(mistakesOnly);
    /** Separate the two lists for screen identity and keyboard focus. */
    const title = mistakesOnly ? "错词本" : "查看全部单词";
    /** Numbered pages allow direct access to distant words. */
    const pages = Math.ceil(entries.length / pageSize);
    /** Zero-based page; only the current slice becomes renderable rows. */
    let page = 0;

    /** @param {number} index Keep the selected paging command in focus for repeated Enter. */
    function go(index) {
      page = index;
      nav.tell("");
    }

    /** Accept the same one-based page numbers shown in the list. */
    function jump() {
      nav.ask(`跳至第几页？（1–${pages}）`, "", (value) => {
        /** Do not accept fractions or out-of-range pages. */
        const number = Number(value);
        if (!Number.isInteger(number) || number < 1 || number > pages) {
          nav.tell(`请输入 1 到 ${pages} 之间的整数。`);
          return false;
        }
        go(number - 1);
      });
    }

    nav.open(() => {
      /** @type {Row[]} Keep navigation above the entries so Home always reaches it. */
      const rows = [];
      /** Distinguish vocabulary size from the number of pending mistakes. */
      const lines = [currentBook()];
      if (mistakesOnly) {
        lines.push(
          entries.length
            ? `${entries.length} 个错词 · 在「营地复习」中拼写正确即可移出错词本。`
            : "暂无错词。战斗中答错的单词会收录在这里。",
        );
      }
      if (pages > 1) {
        lines.push(`第 ${page + 1}/${pages} 页 · Home 回到翻页操作`);
        rows.push(
          row("下一页", () => go(page + 1), undefined, page + 1 === pages),
          row("上一页", () => go(page - 1), undefined, page === 0),
          row("跳至指定页", jump),
        );
      }
      /** Upper bound for the last, potentially partial page. */
      const end = Math.min(entries.length, (page + 1) * pageSize);
      /** Index in the active book or mistake list, not in the menu commands. */
      for (let index = page * pageSize; index < end; index++) {
        /** Each entry reports all answers, including spelling practice. */
        const { word, meaning, status, correct, attempts } = entries[index];
        rows.push({
          label: wordLabel(word),
          spokenWord: word,
          detail: `${meaning} · ${status} · 答对 ${correct}/${attempts}`,
        });
      }
      if (!rows.length) rows.push(row("返回", nav.close));
      return screen(mistakesOnly ? "study-mistakes" : "study-words", title, rows, lines, nav.close);
    });
  }

  /** Display totals for the selected book only, independently of campaign saves. */
  function progress() {
    nav.open(() => {
      /** Counters include both combat answers and camp spelling. */
      const { total, unseen, learning, mastered, mistakes, correct, attempts } = Study.progress;
      return screen(
        "study-progress",
        "学习进度",
        [row("查看全部单词", () => browse(false)), row("错词本", () => browse(true))],
        [
          currentBook(),
          `已掌握 ${mastered}/${total} 词 · 学习中 ${learning} 词 · 未学习 ${unseen} 词`,
          `错词本 ${mistakes} 词 · 累计答题 ${attempts} 次 · 答对 ${correct} 次`,
          `连续答对 ${Study.settings.mastery} 次且不在错词本中，才算已掌握。答错后重新计数。`,
          "所有角色共享学习进度。战斗和营地复习都会自动记录，不随战役存档回退。",
        ],
        nav.close,
      );
    });
  }

  /** Change shared study options without changing the campaign's game settings. */
  function settings() {
    nav.open(() => {
      /** Read from the profile on each repaint so the marks follow successful writes only. */
      const { prioritizeMistakes, mastery } = Study.settings;
      return screen(
        "study-settings",
        "学习设置",
        [
          row(
            `错词优先：${prioritizeMistakes ? "开启" : "关闭"}`,
            () => {
              Study.configure({ prioritizeMistakes: !prioritizeMistakes });
              nav.tell("已保存学习设置。");
            },
            "有错词时，答题回合的候选单词中优先放入一个错词。",
          ),
          ...[1, 2, 3, 4, 5].map((count) =>
            row(`${mastery === count ? "✓ " : ""}连续答对 ${count} 次`, () => {
              Study.configure({ mastery: count });
              nav.tell(`已保存：连续答对 ${count} 次，错词还须在营地拼对。`);
            }),
          ),
        ],
        [
          `掌握标准：连续答对 ${mastery} 次，错词还须在营地拼对。`,
          "战斗答题和营地复习都计入连续次数，答错后重新计数。学习设置对所有角色生效。",
        ],
        nav.close,
      );
    });
  }

  /** @returns {Row[]} Keep the current book and any profile warning above the actions. */
  function rows() {
    return [
      { heading: "词库管理", label: currentBook(), detail: Study.problem, icon: "library" },
      { label: "切换词库", run: switchBook, icon: "swap" },
      { label: "预习单词", run: preview, icon: "study" },
      { label: "导入自定义词库", run: importBook, icon: "import" },
      { label: "查看全部单词", run: () => browse(false), icon: "quests" },
      { label: "错词本", run: () => browse(true), icon: "review" },
      { label: "学习进度", run: progress, icon: "progress" },
      { label: "学习设置", run: settings, icon: "sliders" },
    ];
  }

  return { rows };
}
