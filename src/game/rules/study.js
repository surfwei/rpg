import {
  checkSettings,
  decodeStudy,
  ExamHistory,
  examBooks,
  examGlosses,
  initialProfile,
  studyKey,
  studyLimit,
} from "../storage/study-v1.js";
import { dealBoard, meanings } from "./vocabulary.js";
import { parseBook } from "./wordbook.js";

/** @typedef {import('../storage/study-v1.js').Book} Book */
/** @typedef {import('../storage/study-v1.js').Profile} Profile */
/** @typedef {import('../storage/study-v1.js').Preferences} Preferences */

/** @param {Book} book @param {string} word Avoid inherited properties for valid words like constructor. */
function historyFor(book, word) {
  return Object.hasOwn(book.records, word) ? book.records[word] : undefined;
}

/**
 * One learning profile per storage namespace. Campaign loading and autosaving
 * never replace this object. Only validated management actions can switch books.
 * @param {Pick<typeof import('../storage/save-v1.js').Store, 'get'|'set'>} store
 * @param {(message:string)=>void} report Learning errors must not interrupt combat playback.
 */
export function createStudy(store, report) {
  /** Never replace an unreadable archive with an empty one. */
  let blocked = "";
  /** Last synchronous storage failure, cleared after a successful write. */
  let problem = "";
  /** @type {Profile} Independent from the active hero. */
  let profile = initialProfile();
  try {
    /** Raw serialized profile or null on first use. */
    const raw = store.get(studyKey);
    if (raw !== null) profile = decodeStudy(raw);
  } catch {
    blocked = "无法读取学习档案。已保留原数据，本次学习记录无法保存。";
  }
  /** @type {Book} Selected book and its own counters. */
  let book = profile.books.find((item) => item.name === profile.selected);
  /** @param {Book} item Only the selected exam's words can be dealt from the shared glosses. */
  function contentOf(item) {
    /** Exam arrays are already ordered; custom books retain their import order. */
    const exam = examBooks.get(item.name);
    /** Prompt and answer lookups share the word list's definitions. */
    const definitions = exam ? examGlosses : (item.entries ?? meanings);
    return { exam, definitions, words: exam ?? Object.keys(definitions) };
  }
  /** Cached active content for combat, browsing and spelling. */
  let { exam, definitions, words } = contentOf(book);
  /** @type {number[]} Session-only word indices, consumed on answer rather than on deal. */
  let practice = [];
  /** Counts for inactive books need not be recomputed on each render. */
  const catalog = profile.books.map((item) => ({
    name: item.name,
    count: examBooks.get(item.name)?.length ?? Object.keys(item.entries ?? meanings).length,
  }));

  /** @param {Profile} next Persist before publishing management changes. */
  function save(next) {
    if (blocked) throw new Error(blocked);
    /** Serialized size is bounded in bytes, not UTF-16 code units. */
    const raw = JSON.stringify(next);
    if (raw.length > studyLimit / 3 && new TextEncoder().encode(raw).length > studyLimit)
      throw new Error("学习档案超过 2 MiB，请使用较小的词库。");
    try {
      store.set(studyKey, raw);
    } catch {
      throw new Error("学习档案写入失败，请检查存储空间和写入权限。");
    }
    profile = next;
    problem = "";
  }

  /** Preserve valid answers in memory even if storage becomes unavailable. */
  function checkpoint() {
    try {
      save(profile);
    } catch (error) {
      problem = error.message;
      report(problem);
    }
  }

  /** @param {Book} next @param {boolean} adding True only after validating a new file. */
  function activate(next, adding) {
    /** Complete the switch only after the storage adapter accepts the new selection. */
    const books = adding ? [...profile.books, next] : profile.books;
    save({ ...profile, selected: next.name, books });
    book = next;
    practice = [];
    ({ exam, definitions, words } = contentOf(book));
    if (adding) catalog.push({ name: book.name, count: words.length });
  }

  /** @param {string} word @param {boolean} correct One accepted choice or spelling attempt. */
  function recordAnswer(word, correct) {
    /** A camp answer also counts if the player chose an already studied group. */
    const index = practice.findIndex((position) => words[position] === word);
    if (index >= 0) practice.splice(index, 1);
    /** The first attempt creates a sparse record. */
    const stats =
      historyFor(book, word) ??
      (book.records[word] = exam ? new ExamHistory() : { attempts: 0, correct: 0, streak: 0 });
    stats.attempts++;
    if (correct) {
      stats.correct++;
      stats.streak++;
    } else {
      stats.streak = 0;
      if (!book.mistakes.includes(word)) book.mistakes.push(word);
    }
    checkpoint();
  }

  /**
   * A recognition streak never bypasses an outstanding spelling review.
   * @param {string} word
   * @param {import('../storage/study-v1.js').History} stats
   * @param {Set<string>} pending
   */
  function mastered(word, stats, pending) {
    return stats.streak >= profile.settings.mastery && !pending.has(word);
  }

  return {
    get problem() {
      return blocked || problem;
    },
    get current() {
      return { name: book.name, count: words.length };
    },
    get books() {
      return catalog;
    },
    get settings() {
      return profile.settings;
    },
    /** @param {string} name Existing unique display name. */
    select(name) {
      /** Avoid switching to a removed or mistyped selection. */
      const next = profile.books.find((item) => item.name === name);
      if (!next) throw new Error("找不到该词库。");
      if (next !== book) activate(next, false);
    },
    /** @param {string} filename @param {string} text */
    importFile(filename, text) {
      /** Fully validate a temporary book before selecting it. */
      const parsed = parseBook(filename, text);
      if (profile.books.some((item) => item.name === parsed.name))
        throw new Error("同名词库已存在，请修改文件名后再导入。");
      activate({ ...parsed, records: {}, mistakes: [] }, true);
    },
    /** @param {Partial<Preferences>} changes */
    configure(changes) {
      /** Settings are common to all books; changing the threshold does not reset history. */
      const settings = { ...profile.settings, ...changes };
      checkSettings(settings);
      save({ ...profile, settings });
    },
    /** Open a read-only deck while the game is paused. Only explicit practice changes combat. */
    preview() {
      /** Six pairs fit beside the controls on a short terminal. */
      const size = 6;
      /** Cache only indices, not thousands of glossary objects. */
      const unseen = [];
      /** Preserve the order shown in the full book. */
      for (let index = 0; index < words.length; index++) {
        if (!historyFor(book, words[index])) unseen.push(index);
      }
      /** When every word has been attempted, allow the whole book to be practised again. */
      const total = unseen.length || words.length;
      /** @param {number} page Zero-based group number. */
      function indices(page) {
        /** First position in the filtered list. */
        const start = page * size;
        return unseen.length
          ? unseen.slice(start, start + size)
          : Array.from({ length: Math.min(size, total - start) }, (_, i) => start + i);
      }
      return {
        pages: Math.ceil(total / size),
        label: unseen.length ? "未学习" : "已全部学过，回顾全书",
        /** @param {number} page Render only the current group. */
        group(page) {
          return indices(page).map((index) => ({
            word: words[index],
            meaning: definitions[words[index]],
          }));
        },
        /** @param {number} page Replace the previous practice selection, never the mistake list. */
        practice(page) {
          practice = indices(page);
        },
      };
    },
    /** Words remaining in this session, independently of saved learning statistics. */
    get practiceWords() {
      return practice.map((index) => words[index]);
    },
    /** Restore normal random draws without changing any word's progress. */
    stopPractice() {
      practice = [];
    },
    /** @param {boolean} [mistakesOnly] Review order rather than dictionary order. */
    entries(mistakesOnly = false) {
      /** Index the review queue once rather than scanning it for every word. */
      const pending = new Set(book.mistakes);
      return (mistakesOnly ? book.mistakes : words).map((word) => {
        /** Only answered words carry counters. */
        const stats = historyFor(book, word);
        return {
          word,
          meaning: definitions[word],
          status: !stats ? "未学习" : mastered(word, stats, pending) ? "已掌握" : "学习中",
          correct: stats?.correct ?? 0,
          attempts: stats?.attempts ?? 0,
        };
      });
    },
    get progress() {
      /** Aggregate only words that have been attempted. */
      const seen = Object.keys(book.records);
      /** Membership checks keep aggregation linear for large review queues. */
      const pending = new Set(book.mistakes);
      /** Remaining words are unseen regardless of how often they appeared as distractors. */
      const total = words.length;
      /** Combined combat and camp results for this book. */
      const result = {
        total,
        unseen: total - seen.length,
        learning: 0,
        mastered: 0,
        mistakes: book.mistakes.length,
        correct: 0,
        attempts: 0,
      };
      for (/** A prompt with at least one attempt. */ const word of seen) {
        result.attempts += book.records[word].attempts;
        result.correct += book.records[word].correct;
        if (mastered(word, book.records[word], pending)) result.mastered++;
        else result.learning++;
      }
      return result;
    },
    /** @param {ReturnType<typeof import('./numbers.js').createRolls>} rolls */
    board(rolls) {
      /** Mistakes keep the free attack slot; a preview can fill the remaining slots. */
      const priority = [];
      /** A whole-book refresher may include the same mistake as the review queue. */
      const mistake =
        profile.settings.prioritizeMistakes && book.mistakes.length
          ? words.indexOf(rolls.pick(book.mistakes))
          : -1;
      if (mistake >= 0) priority.push(mistake);
      for (/** Next unanswered practice word. */ const index of practice) {
        if (index !== mistake) priority.push(index);
        if (priority.length === 3) break;
      }
      return dealBoard(rolls, words, definitions, priority);
    },
    /** @param {string} word @param {string} choice Only called after board and energy checks. */
    answer(word, choice) {
      /** Resolve against the current book, not the built-in dictionary. */
      const meaning = definitions[word];
      recordAnswer(word, choice === meaning);
      return meaning;
    },
    /** A camp prompt never exposes the English spelling. */
    prompt() {
      return book.mistakes.length
        ? { meaning: definitions[book.mistakes[0]], count: book.mistakes.length }
        : null;
    },
    /** @param {string} input A miss re-enters the queue at the back. */
    reviewSpelling(input) {
      /** Letter case and outer whitespace do not count as mistakes. */
      const spelling = input.trim().toLowerCase();
      if (!spelling) return { correct: false, text: "请先输入英文单词。" };
      /** Retire the current prompt; recordAnswer requeues only incorrect spellings. */
      const word = book.mistakes.shift();
      if (!word) return { correct: false, text: "没有待复习的错词。" };
      /** A correct spelling is required even after multiple correct combat choices. */
      const correct = spelling === word.toLowerCase();
      recordAnswer(word, correct);
      return {
        correct,
        text: `${correct ? "拼对了！" : "拼错了！正确拼写："}${word} · ${definitions[word]}`,
      };
    },
    /** @param {unknown} queue Import each old spelling obligation once, never resurrect it on reload. */
    migrate(queue) {
      if (!Array.isArray(queue) || !queue.length) return;
      /** All pre-library encounters used the built-in vocabulary. */
      const original = profile.books[0];
      /** Batch all valid old entries into one profile write. */
      const before = profile.migrated.length;
      for (/** An untrusted legacy save key. */ const word of queue) {
        if (
          typeof word !== "string" ||
          !Object.hasOwn(meanings, word) ||
          profile.migrated.includes(word)
        )
          continue;
        profile.migrated.push(word);
        if (!original.mistakes.includes(word)) original.mistakes.push(word);
        original.records[word] ??= { attempts: 1, correct: 0, streak: 0 };
      }
      if (before !== profile.migrated.length) checkpoint();
    },
  };
}
