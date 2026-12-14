import assert from "node:assert/strict";
import { test } from "node:test";
import { DATA } from "./gamedata.js";
import { Combat, Game, Store, Study, Util } from "./system.js";
import { meanings } from "./vocabulary.js";

/** A fresh campaign per encounter; node's session adapter keeps saves off disk. */
function encounter(cls = "knight", enemy = "wolf") {
  Game.settings.autoSave = false;
  Game.newGame({ name: "旅人", race: "human", cls, background: "soldier" });
  return Combat.start(enemy);
}

/** Submit an option from the actual board, not a test-only action. */
function answer(card, correct = true) {
  /** Both the intended answer and distractors must be selectable. */
  const choice = card.choices.find((option) => (option === meanings[card.word]) === correct);
  return Combat.playerAction("answer", { card, choice });
}

test("a miss spends the turn, not energy, and a stale card cannot act again", (t) => {
  t.mock.method(Util, "rand", () => 0.2);
  /** A fixed draw repeats the same word next turn, testing identity and deduplication. */
  const fight = encounter();
  /** Skill with sufficient energy. */
  const card = fight.board[1];
  assert.equal(new Set(fight.board.map((entry) => entry.word)).size, 3);
  for (/** Candidate visible before committing. */ const entry of fight.board) {
    assert.equal(new Set(entry.choices).size, 4);
    assert.ok(entry.choices.includes(meanings[entry.word]));
  }
  assert.equal(Combat.playerAction("attack").ok, false);
  assert.equal(Combat.playerAction("answer", { card, choice: "" }).ok, false);
  /** Feedback precedes the enemy turn even when no skill was fired. */
  const result = answer(card, false);
  assert.ok(result.ok && result.beats[0].text.includes(meanings[card.word]));
  assert.equal(fight.energy, fight.maxEnergy);
  assert.equal(fight.enemy.hp, fight.enemy.maxHp);
  assert.equal(answer(card).ok, false);
  /** A missed answer must leave the enemy able to strike. */
  const hp = Game.state.hero.hp;
  Combat.enemyTurn();
  assert.ok(Game.state.hero.hp < hp);
  assert.ok(Combat.startPlayerTurn().canAct);
  assert.equal(answer(card).ok, false);
  /** The next board must offer the miss even when the skill is unavailable. */
  const retry = fight.board.find((entry) => entry.word === card.word);
  assert.ok(retry && answer(retry, false).ok);
  assert.deepEqual(Study.prompt(), { count: 1, meaning: meanings[card.word] });
  assert.equal(Study.entries(true)[0].attempts, 2);
  assert.ok(Game.reviewSpelling(card.word).correct);
});

test("a low-energy skill leaves defence available; a lethal attack prevents retaliation", (t) => {
  t.mock.method(Util, "chance", () => true);
  /** A hero unable to pay for a skill can still regain energy by guarding. */
  const fight = encounter();
  fight.energy = 0;
  assert.equal(answer(fight.board[1]).ok, false);
  assert.ok(answer(fight.board[2]).ok);
  assert.ok(fight.player.defending);
  assert.equal(fight.energy, 3);
  Combat.enemyTurn();
  Combat.startPlayerTurn();
  fight.enemy.hp = 1;
  assert.ok(answer(fight.board[0]).ok);
  assert.equal(fight.over, "victory");
  assert.deepEqual(Combat.enemyTurn(), []);
});

test("each class pays its own skill cost only on a correct answer", () => {
  for (/** Playable class and its combat profile. */ const [cls, profile] of Object.entries(
    DATA.classes,
  )) {
    /** High-health opponent survives a single skill. */
    const fight = encounter(cls, "bandit_captain");
    assert.ok(answer(fight.board[1]).ok);
    assert.equal(fight.energy, fight.maxEnergy - profile.ability.cost);
    assert.ok(fight.enemy.hp < fight.enemy.maxHp);
  }
});

test("items and fleeing need no answer but retain boss restrictions", (t) => {
  /** The blocked attempts must not consume the item or turn. */
  const boss = encounter("rogue", "bandit_captain");
  assert.equal(Combat.playerAction("flee").ok, false);
  assert.equal(Combat.playerAction("item", "smoke_bomb").ok, false);
  assert.equal(Game.state.hero.inventory.smoke_bomb, 1);
  assert.ok(answer(boss.board[2]).ok);
  encounter("rogue");
  assert.ok(Combat.playerAction("item", "smoke_bomb").ok);
  assert.equal(Combat.finish().result, "fled");
  encounter();
  t.mock.method(Util, "chance", () => true);
  assert.ok(Combat.playerAction("flee").ok);
  assert.equal(Combat.finish().result, "fled");
});

test("legacy misses migrate once; campaign exchange and new heroes do not reset learning", () => {
  Game.settings.autoSave = false;
  Game.newGame({ name: "旅人", race: "human", cls: "rogue", background: "soldier" });
  /** An old campaign containing duplicates and an unknown word. */
  const legacy = JSON.parse(Store.exportSlot("auto"));
  legacy.state.missedWords = ["castle", "bridge", "castle", "unknown"];
  Store.importSlot("1", JSON.stringify(legacy));
  assert.ok(Game.loadSlot("1"));
  assert.deepEqual(Study.prompt(), { count: 2, meaning: "城堡" });
  /** Practice must not advance the camp rest clock. */
  const time = Game.world.time;
  assert.equal(Game.reviewSpelling("  ").correct, false);
  assert.ok(Game.reviewSpelling("incorrect").text.includes("castle"));
  assert.equal(Study.prompt().meaning, "桥梁");
  assert.ok(Game.reviewSpelling(" BRIDGE ").correct);
  assert.equal(Game.world.time, time);
  Game.newGame({ name: "骑士", race: "human", cls: "knight", background: "soldier" });
  assert.deepEqual(Study.prompt(), { count: 1, meaning: "城堡" });
  assert.ok(Game.reviewSpelling("castle").correct);
  assert.ok(Game.loadSlot("1"));
  assert.equal(Study.prompt(), null);
  Game.saveSlot("2");
  assert.equal(JSON.parse(Store.exportSlot("2")).state.missedWords, undefined);
});

test("combat and camp use the same custom book without modifying the default book", (t) => {
  /** Four words are enough even though the three cards need twelve option slots. */
  const fruit = { apple: "苹果", pear: "梨", lemon: "柠檬", grape: "葡萄" };
  /** Restore selection for unrelated campaign tests. */
  const original = Study.current.name;
  t.after(() => Study.select(original));
  Study.importFile("水果.json", JSON.stringify(fruit));
  /** Every candidate and distractor must come from the active book. */
  const fight = encounter();
  assert.equal(new Set(fight.board.map((entry) => entry.word)).size, 3);
  for (/** Candidate with all four fruit meanings. */ const entry of fight.board)
    assert.deepEqual(new Set(entry.choices), new Set(Object.values(fruit)));
  /** A wrong answer persists independently of the hero. */
  const card = fight.board[0];
  assert.ok(
    Combat.playerAction("answer", {
      card,
      choice: card.choices.find((value) => value !== fruit[card.word]),
    }).ok,
  );
  Game.newGame({ name: "新角色", race: "human", cls: "knight", background: "soldier" });
  assert.deepEqual(Study.prompt(), { count: 1, meaning: fruit[card.word] });
  assert.ok(Game.reviewSpelling(card.word).correct);
  assert.equal(Study.progress.attempts, 2);
  assert.equal(Study.progress.mistakes, 0);
});
