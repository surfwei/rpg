import assert from "node:assert/strict";
import { test } from "node:test";
import { createStudy } from "./study.js";
import { createRolls } from "./numbers.js";
import { parseBook } from "./wordbook.js";
import { decodeStudy, initialProfile, studyKey, studyLimit } from "../storage/study-v1.js";

/** Isolate each profile, including repeated launches against the same bytes. */
function launch(storage) {
  return createStudy(
    { get: (key) => storage.get(key) ?? null, set: (key, raw) => storage.set(key, raw) },
    assert.fail,
  );
}

/** Minimal book with punctuation and a key also present on Object.prototype. */
const sample = { apple: "苹果", pear: "梨", constructor: "构造器", "don't": "不要" };

test("JSON, CSV and TXT normalize casing, headers, quoted punctuation and BOM", () => {
  /** Both JSON representations should round-trip with the same vocabulary. */
  const records = Object.entries(sample).map(([word, meaning]) => ({ word, meaning }));
  for (/** A supported two-column format. */ const [name, text] of [
    ["词库.json", JSON.stringify(sample)],
    ["词库.JSON", JSON.stringify(records)],
    [
      "词库.csv",
      '\uFEFFword,meaning\r\n"Apple","苹果"\r\npear,梨\r\nconstructor,构造器\r\ndon\'t,不要',
    ],
    ["词库.txt", "Apple 苹果\n\npear\t梨\nconstructor,构造器\ndon't 不要"],
  ]) {
    assert.deepEqual({ ...parseBook(name, text).entries }, sample);
  }
  assert.equal(parseBook("a.csv", 'a,"甲,乙"\nb,丙\nc,丁\nd,戊').entries.a, "甲,乙");
});

test("invalid, oversized and duplicate imports cannot replace a valid selected book", () => {
  /** A rejected file should leave both the selection and persisted data intact. */
  const storage = new Map();
  /** Active library with a prior answer. */
  const study = launch(storage);
  study.importFile("原词库.json", JSON.stringify(sample));
  study.answer("constructor", "构造器");
  /** Original serialized book and counters. */
  const previous = storage.get(studyKey);
  for (/** Invalid input or conflicting filename. */ const [name, text] of [
    ["原词库.json", JSON.stringify(sample)],
    ["x.xml", ""],
    ["x.json", "{"],
    ["x.json", "[]"],
    ["x.csv", "a,甲\nb,乙\nc,丙"],
    ["x.txt", "a 甲\nb 乙\nc 丙\nA 丁"],
    ["x.csv", "a,甲\nb,乙\nc,丙\nd,甲"],
    ["x.json", JSON.stringify({ ...sample, bad: [] })],
    ["x.txt", "词".repeat(180000)],
  ])
    assert.throws(() => study.importFile(name, text));
  assert.equal(study.current.name, "原词库");
  assert.equal(storage.get(studyKey), previous);
  assert.equal(launch(storage).progress.correct, 1);
});

test("progress and mistake priority follow the selected book across restarts", () => {
  /** A deterministic stream also exercises the minimum-size deck without retry loops. */
  const rolls = createRolls(() => 0);
  /** Persist all selections and study attempts, not campaign state. */
  const storage = new Map();
  /** Independent histories even for two books with identical words. */
  const study = launch(storage);
  study.importFile("甲.json", JSON.stringify(sample));
  study.configure({ mastery: 2, prioritizeMistakes: true });
  study.answer("don't", "梨");
  assert.ok(study.board(rolls).some((card) => card.word === "don't"));
  study.configure({ prioritizeMistakes: false });
  assert.ok(!study.board(rolls).some((card) => card.word === "don't"));
  study.importFile("乙.json", JSON.stringify(sample));
  assert.equal(study.prompt(), null);
  assert.equal(study.progress.unseen, 4);
  study.select("甲");
  /** Reloading cannot lose the queue or turn the missed word into a learned one. */
  const restored = launch(storage);
  assert.equal(restored.prompt().meaning, "不要");
  assert.equal(restored.settings.prioritizeMistakes, false);
  assert.equal(restored.reviewSpelling("DON'T").correct, true);
  assert.equal(restored.progress.learning, 1);
  restored.answer("don't", "不要");
  assert.deepEqual(launch(storage).progress, {
    total: 4,
    unseen: 3,
    learning: 0,
    mastered: 1,
    mistakes: 0,
    correct: 2,
    attempts: 3,
  });
  restored.configure({ mastery: 3 });
  assert.equal(restored.progress.mastered, 0);
  assert.throws(() => restored.configure({ mastery: 0 }));
  assert.throws(() => restored.configure({ mastery: 6 }));
});

test("small imports reuse distractors but never repeat a prompt or an option", () => {
  for (/** Both sides of the distractor and full-board boundaries. */ const size of [
    4, 5, 6, 11, 12,
  ]) {
    /** Synthetic keys with unique translations. */
    const pairs = Array.from(
      { length: size },
      (_, index) => `${String.fromCharCode(97 + index)} 词${index}`,
    );
    /** Each draw should remain inside this book even at the ends of the random interval. */
    const study = launch(new Map());
    study.importFile("练习.txt", pairs.join("\n"));
    for (/** First or last available index. */ const roll of [0, 0.999999]) {
      /** All action labels must point to distinct, answerable questions. */
      const board = study.board(createRolls(() => roll));
      assert.equal(new Set(board.map(({ word }) => word)).size, 3);
      for (/** A card must have a unique valid answer. */ const card of board) {
        assert.equal(new Set(card.choices).size, 4);
        assert.ok(card.choices.includes(`词${card.word.charCodeAt(0) - 97}`));
      }
      if (size === 12) assert.equal(new Set(board.flatMap(({ choices }) => choices)).size, 12);
    }
  }
});

test("each offline exam deals only its own words and unambiguous translations", () => {
  /** Real vocabulary should be available before saving or importing anything. */
  const study = launch(new Map());
  for (/** A distinctive tagged word and conservative coverage floor. */ const [
    name,
    example,
    minimum,
  ] of [
    ["大学英语四级 CET-4", "ability", 3800],
    ["大学英语六级 CET-6", "abbreviation", 5300],
    ["考研英语", "abdomen", 4700],
    ["高考英语", "abandon", 3600],
    ["中考英语", "apple", 1500],
    ["雅思 IELTS", "abolish", 5000],
    ["托福 TOEFL", "abandoned", 6900],
    ["GRE", "abase", 7400],
  ]) {
    study.select(name);
    /** The entire list must work for reverse spelling as well as multiple choice. */
    const glossary = new Map(study.entries().map(({ word, meaning }) => [word, meaning]));
    assert.ok(glossary.size >= minimum, name);
    assert.equal(glossary.size, study.progress.total);
    assert.match(glossary.get(example), /\p{Script=Han}/u);
    /** Identical meanings would be ambiguous even on different boards at camp. */
    const meanings = new Set(glossary.values());
    assert.equal(meanings.size, glossary.size);
    for (/** Exercise both ends of the sampling range. */ const roll of [0, 0.999999]) {
      for (/** All options, not just the answer, must belong to this book. */ const card of study.board(
        createRolls(() => roll),
      )) {
        assert.ok(card.choices.includes(glossary.get(card.word)));
        assert.equal(new Set(card.choices).size, 4);
        assert.ok(card.choices.every((choice) => meanings.has(choice)));
      }
    }
  }
});

test("CET progress survives restart without leaking between overlapping lists", () => {
  /** One learner practicing the same word at two levels. */
  const storage = new Map();
  /** Start from the original adventure book. */
  const study = launch(storage);
  study.select("大学英语四级 CET-4");
  assert.match(study.answer("abandon", "错误"), /放弃/);
  study.answer("Africa", "错误");
  study.select("大学英语六级 CET-6");
  assert.equal(study.prompt(), null);
  assert.equal(study.progress.attempts, 0);
  study.answer("abandon", "错误");
  study.select("大学英语四级 CET-4");
  /** The dictionaries themselves would exceed this by orders of magnitude. */
  const restored = launch(storage);
  assert.ok(storage.get(studyKey).length < 4096);
  assert.equal(restored.current.name, "大学英语四级 CET-4");
  assert.equal(restored.progress.mistakes, 2);
  assert.ok(restored.reviewSpelling("ABANDON").correct);
  assert.equal(restored.board(createRolls(() => 0))[0].word, "Africa");
  assert.ok(restored.reviewSpelling("africa").correct);
  assert.equal(launch(storage).progress.correct, 2);
  restored.select("大学英语六级 CET-6");
  assert.match(restored.prompt().meaning, /放弃/);
  assert.equal(restored.progress.attempts, 1);
});

test("a legacy import named GRE keeps its selection, words and prior attempts", () => {
  /** Simulate a user who already took both the shipped name and the first suffix. */
  const profile = initialProfile();
  profile.books = [
    profile.books[0],
    {
      name: "GRE",
      entries: sample,
      records: { apple: { attempts: 1, correct: 0, streak: 0 } },
      mistakes: ["apple"],
    },
    { name: "GRE（自定义1）", entries: sample, records: {}, mistakes: [] },
  ];
  profile.selected = "GRE";
  /** Upgrading must never turn the imported book into an exam. */
  const storage = new Map([[studyKey, JSON.stringify(profile)]]);
  /** Access the old and new books by different names after upgrade. */
  const study = launch(storage);
  assert.equal(study.current.name, "GRE（自定义2）");
  assert.equal(study.prompt().meaning, "苹果");
  assert.equal(study.progress.attempts, 1);
  study.select("GRE");
  assert.equal(study.prompt(), null);
  assert.ok(study.progress.total > 7000);
  study.select("GRE（自定义2）");
  assert.ok(launch(storage).reviewSpelling("apple").correct);
});

test("all exam histories and queues fit together, but cross-book progress is rejected", () => {
  /** Fill every exam with one missed attempt using the same representation as real play. */
  const study = launch(new Map());
  /** Exam snapshots deliberately omit bundled dictionary data. */
  const profile = initialProfile();
  for (/** Simulate progress across every exam without repeated intermediate saves. */ const book of profile.books.slice(
    1,
  )) {
    study.select(book.name);
    book.mistakes = study.entries().map(({ word }) => word);
    book.records = Object.fromEntries(book.mistakes.map((word) => [word, [1, 0, 0]]));
  }
  /** Apply the same byte limit as the Web and terminal stores. */
  const raw = JSON.stringify(profile);
  assert.ok(new TextEncoder().encode(raw).length <= studyLimit);
  assert.deepEqual(JSON.parse(JSON.stringify(decodeStudy(raw))), profile);
  profile.books[2].records.ability = [1, 1, 1];
  assert.throws(() => decodeStudy(JSON.stringify(profile)), /学习进度损坏/);
});

test("preview skips attempted words and reserves only the group chosen for practice", () => {
  /** Compare the serialized profile before and after browsing. */
  const storage = new Map();
  /** Use a real built-in exam to catch mixed-up indices after filtering. */
  const study = launch(storage);
  study.select("大学英语四级 CET-4");
  study.answer("ability", "能力；才干");
  /** Previewing and dealing are not learning attempts. */
  const saved = storage.get(studyKey);
  /** Only unattempted words should be offered. */
  const deck = study.preview();
  assert.ok(!deck.group(0).some(({ word }) => word === "ability"));
  /** Choose a noninitial group and check the answer key, not just its length. */
  const group = deck.group(1);
  assert.equal(group.length, 6);
  assert.deepEqual(study.practiceWords, []);
  deck.practice(1);
  for (/** A second deal after a skipped turn. */ const roll of [0, 0.99]) {
    /** Distractors must remain disjoint even with reserved indices. */
    const board = study.board(createRolls(() => roll));
    assert.equal(new Set(board.flatMap(({ choices }) => choices)).size, 12);
    board.forEach(({ word, choices }, index) => {
      assert.equal(word, group[index].word);
      assert.ok(choices.includes(group[index].meaning));
    });
  }
  assert.equal(storage.get(studyKey), saved);
  assert.deepEqual(launch(storage).practiceWords, []);
  study.answer(group[1].word, "错误");
  /** The missed card takes the first slot ahead of the remaining practice words. */
  const rolls = createRolls(() => 0);
  assert.deepEqual(
    study.practiceWords,
    group.filter((_, i) => i !== 1).map(({ word }) => word),
  );
  assert.deepEqual(
    study.board(rolls).map(({ word }) => word),
    [group[1].word, group[0].word, group[2].word],
  );
  study.stopPractice();
  assert.equal(study.board(rolls)[0].word, group[1].word);
  assert.deepEqual(study.practiceWords, []);
  deck.practice(0);
  study.select("中世纪冒险");
  assert.deepEqual(study.practiceWords, []);
});

test("a partial preview and a fully attempted small book stay playable", () => {
  /** The one outstanding mistake can also appear in a whole-book refresher. */
  const study = launch(new Map());
  study.importFile("短词表.json", JSON.stringify(sample));
  study.answer("apple", "苹果");
  study.answer("pear", "梨");
  study.answer("constructor", "梨");
  /** Only one word is new, so the remaining combat slots must still be filled. */
  const last = study.preview();
  assert.deepEqual(last.group(0), [{ word: "don't", meaning: "不要" }]);
  last.practice(0);
  /** Deterministic board after reserving one review and one preview index. */
  const rolls = createRolls(() => 0);
  assert.deepEqual(
    study.board(rolls).map(({ word }) => word),
    ["constructor", "don't", "apple"],
  );
  study.answer("don't", "不要");
  assert.deepEqual(study.practiceWords, []);
  /** Refresh all words when no new ones remain. */
  const review = study.preview();
  assert.deepEqual(
    review.group(0).map(({ word }) => word),
    Object.keys(sample),
  );
  review.practice(0);
  /** The reserved mistake must never be duplicated or retired by recognition alone. */
  const board = study.board(rolls);
  assert.deepEqual(
    board.map(({ word }) => word),
    ["constructor", "apple", "pear"],
  );
  for (/** A tiny book must present every option exactly once. */ const card of board)
    assert.deepEqual(new Set(card.choices), new Set(Object.values(sample)));
  study.answer("constructor", "构造器");
  assert.equal(study.prompt().meaning, "构造器");
  study.configure({ prioritizeMistakes: false });
  assert.deepEqual(
    study.board(rolls).map(({ word }) => word),
    ["apple", "pear", "don't"],
  );
  study.importFile("另一份.json", JSON.stringify(sample));
  assert.deepEqual(study.practiceWords, []);
});

test("an unreadable learning profile is not overwritten", () => {
  /** Preserve the original bytes for recovery. */
  const storage = new Map([[studyKey, "{bad"]]);
  /** An unreadable file must not look like an empty, writable library. */
  const study = launch(storage);
  assert.match(study.problem, /无法读取/);
  assert.throws(() => study.importFile("合法.json", JSON.stringify(sample)));
  assert.equal(storage.get(studyKey), "{bad");
});
