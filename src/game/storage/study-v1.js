import examData from "../rules/exam-words.json" with { type: "json" };
import { meanings } from "../rules/vocabulary.js";
import { dictionary, validBookName } from "../rules/wordbook.js";

/** Independent of character save slots, even in local shared storage. */
export const studyKey = "mq.study.v1";
/** Maximum UTF-8 size of a serialized learning profile. */
export const studyLimit = 2 * 1024 * 1024;

/** @typedef {{attempts:number, correct:number, streak:number}} History */
/** @typedef {{name:string, entries?:Record<string,string>, records:Record<string,History>, mistakes:string[]}} Book */
/** @typedef {{mastery:number, prioritizeMistakes:boolean}} Preferences */
/** @typedef {{version:1, selected:string, settings:Preferences, books:Book[], migrated:string[]}} Profile */

/** Reserved first-book identity across profile versions. */
const builtIn = "中世纪冒险";

/** Shared offline definitions; overlapping exam lists never duplicate translations in saves. */
export const examBooks = new Map(Object.entries(examData.books));
/** @type {Record<string, string>} Case-preserving keys, including proper nouns. */
export const examGlosses = examData.glosses;

/** Keep the existing live counter interface without serializing 38,855 sets of field names. */
export class ExamHistory {
  /** @param {number} attempts @param {number} correct @param {number} streak */
  constructor(attempts = 0, correct = 0, streak = 0) {
    this.attempts = attempts;
    this.correct = correct;
    this.streak = streak;
  }

  /** Compact exam-only representation; original and imported records retain their v1 format. */
  toJSON() {
    return [this.attempts, this.correct, this.streak];
  }
}

/** @param {string} name Static content is referenced only by its title. @returns {Book} */
function emptyBook(name) {
  return { name, records: {}, mistakes: [] };
}

/** The built-in vocabulary is never copied into the stored profile. @returns {Profile} */
export function initialProfile() {
  return {
    version: 1,
    selected: builtIn,
    settings: { mastery: 3, prioritizeMistakes: true },
    books: [emptyBook(builtIn), ...Array.from(examBooks.keys(), emptyBook)],
    migrated: [],
  };
}

/** @param {Preferences} settings */
export function checkSettings(settings) {
  if (
    !Number.isInteger(settings?.mastery) ||
    settings.mastery < 1 ||
    settings.mastery > 5 ||
    typeof settings.prioritizeMistakes !== "boolean"
  )
    throw new Error("掌握标准应为连续答对 1–5 次。");
}

/** @param {unknown} value A dictionary rather than an array or a scalar. */
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @param {string[]} list @param {(word:string)=>boolean} contains */
function validQueue(list, contains) {
  return (
    Array.isArray(list) &&
    new Set(list).size === list.length &&
    list.every((word) => typeof word === "string" && contains(word))
  );
}

/** Merge shipped titles into older profiles without overwriting identically named imports.
 * @param {Profile} profile @param {Set<string>} names
 */
function mergeExams(profile, names) {
  /** Catalog order is the same for upgraded and new players. */
  const installed = new Map();
  /** Preserve user-defined order after the built-ins. */
  const imports = [];
  for (/** A validated personal or shipped book. */ const book of profile.books) {
    if (!book.entries) {
      installed.set(book.name, book);
      continue;
    }
    if (examBooks.has(book.name)) {
      /** Older versions allowed users to import any future exam title. */
      const previous = book.name;
      /** Preserve both selection and records, even if the first suffix is taken. */
      let suffix = 1;
      do {
        book.name = `${previous}（自定义${suffix++}）`;
      } while (names.has(book.name));
      names.add(book.name);
      if (profile.selected === previous) profile.selected = book.name;
    }
    imports.push(book);
  }
  profile.books = [profile.books[0]];
  for (/** A bundled exam identifier. */ const name of examBooks.keys())
    profile.books.push(installed.get(name) ?? emptyBook(name));
  profile.books.push(...imports);
}

/** @param {string} raw Only return a profile whose progress belongs to valid words. @returns {Profile} */
export function decodeStudy(raw) {
  /** Parsed disk/browser data, including any externally edited fields. */
  const profile = JSON.parse(raw);
  if (
    profile?.version !== 1 ||
    !Array.isArray(profile.books) ||
    profile.books[0]?.name !== builtIn ||
    !validQueue(profile.migrated, (word) => Object.hasOwn(meanings, word))
  )
    throw new Error("学习档案版本或结构错误。");
  checkSettings(profile.settings);
  /** Book names double as selection keys. */
  const names = new Set();
  for (/** Data shipped with the game has no entries field. */ const book of profile.books) {
    if (!validBookName(book?.name) || names.has(book.name) || !record(book.records))
      throw new Error("词库数据损坏。");
    names.add(book.name);
    /** An existing import may predate a shipped book with exactly the same title. */
    const exam = book.entries === undefined && examBooks.get(book.name);
    if (book.name === builtIn) {
      if (book.entries !== undefined) throw new Error("内置词库数据损坏。");
    } else if (!exam) {
      if (!record(book.entries)) throw new Error("词库数据损坏。");
      book.entries = dictionary(Object.entries(book.entries));
    }
    /** Index only exam lists with actual progress to validate. */
    let members;
    /** @param {string} word A key from a different exam is not valid here. */
    const contains = (word) =>
      exam ? (members ??= new Set(exam)).has(word) : Object.hasOwn(book.entries ?? meanings, word);
    if (!validQueue(book.mistakes, contains)) throw new Error("错词本数据损坏。");
    for (/** Individual answer counters. */ const [word, value] of Object.entries(book.records)) {
      if (exam && (!Array.isArray(value) || value.length !== 3))
        throw new Error("考试词库进度损坏。");
      /** Restore compact counters only for built-in exam books. */
      const stats = exam ? new ExamHistory(...value) : value;
      if (
        !contains(word) ||
        !Number.isSafeInteger(stats?.attempts) ||
        !Number.isSafeInteger(stats.correct) ||
        !Number.isSafeInteger(stats.streak) ||
        stats.streak < 0 ||
        stats.streak > stats.correct ||
        stats.correct > stats.attempts
      )
        throw new Error("学习进度损坏。");
      if (exam) book.records[word] = stats;
    }
  }
  if (!names.has(profile.selected)) throw new Error("当前词库不存在。");
  mergeExams(profile, names);
  return profile;
}
