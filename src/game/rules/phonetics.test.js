import assert from "node:assert/strict";
import { test } from "node:test";
import { examBooks } from "../storage/study-v1.js";
import { phonetic } from "./phonetics.js";
import { meanings } from "./vocabulary.js";

test("every playable built-in word displays IPA, not compact speech-engine notation", () => {
  /** Include phrases, abbreviations, and adventure words outside the exam lists. */
  const words = new Set(Object.keys(meanings));
  for (/** Words can belong to more than one exam. */ const book of examBooks.values()) {
    for (/** Preserve the actual spelling passed by the UI. */ const word of book) words.add(word);
  }
  for (/** Check every headword, not just the first preview page. */ const word of words) {
    assert.match(phonetic(word), /^\/[a-zæðŋɑɔəɚɛɝɡɪʃʊʌʒˈˌːθ ]+\/$/u, word);
  }
  assert.equal(phonetic("knight"), "/naɪt/");
  assert.equal(phonetic("abandon"), "/əˈbændən/");
  assert.equal(phonetic("ice cream"), "/ˈaɪs kriːm/");
});

test("normalized imports reuse readings but never display invented or inherited values", () => {
  assert.equal(phonetic("english"), "/ˈɪŋɡlɪʃ/");
  assert.equal(phonetic("English"), phonetic("english"));
  assert.equal(phonetic("constructor"), "");
  assert.equal(phonetic("moonvale"), "");
});
