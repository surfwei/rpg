import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { installTerminalStorage, readSaveFile, writeSaveFile } from "../../tui/storage.js";
import { Store } from "./save-v1.js";

/** A save exchange must not modify settings, pass corrupt progress through, or clobber files. */
test("v1 campaign exchange preserves the destination on invalid input", async (t) => {
  /** Fresh source, destination, and exchange paths independent of the player's data. */
  const directory = mkdtempSync(join(tmpdir(), "medieval-quest-save-"));
  /** Keep this test usable when launched with a caller-defined data directory. */
  const previousDirectory = process.env.MQ_TUI_DATA_DIR;
  t.after(() => {
    if (previousDirectory === undefined) delete process.env.MQ_TUI_DATA_DIR;
    else process.env.MQ_TUI_DATA_DIR = previousDirectory;
    rmSync(directory, { recursive: true, force: true });
  });

  process.env.MQ_TUI_DATA_DIR = join(directory, "source");
  installTerminalStorage();
  /** Initialize the campaign only after the source file adapter is installed. */
  const { Game } = await import("../rules/system.js");
  Game.settings.autoSave = false;
  Game.newGame({ name: "双端旅人", race: "human", cls: "knight", background: "soldier" });
  Game.saveSlot("1");
  /** Export the first campaign before starting a different one in the destination. */
  const source = Store.exportSlot("1");
  /** The player chooses this path when exporting from the terminal. */
  const path = join(directory, "hero.json");
  writeSaveFile(path, source);
  assert.throws(() => writeSaveFile(path, "{}"), { code: "EEXIST" });
  assert.equal(readSaveFile(path), source);

  process.env.MQ_TUI_DATA_DIR = join(directory, "destination");
  installTerminalStorage();
  Game.newGame({ name: "本地角色", race: "human", cls: "knight", background: "soldier" });
  Game.saveSlot("2");
  Store.saveSettings({ ...Game.settings, difficulty: "hard" });
  Store.saveMeta({ ...Game.meta, quests: 7 });
  /** Existing destination progress must survive a file that fails validation. */
  const existing = Store.exportSlot("2");
  /** Well-formed JSON with an unsupported envelope version must also be rejected. */
  const newer = JSON.stringify({ ...JSON.parse(source), version: 2 });
  assert.throws(() => Store.importSlot("2", "{"), /JSON/);
  assert.throws(() => Store.importSlot("2", newer), /v1/);
  assert.equal(Store.exportSlot("2"), existing);
  assert.equal(Store.readSlot("1"), null);

  Store.importSlot("2", readSaveFile(path));
  assert.equal(Game.state.hero.name, "本地角色");
  assert.equal(Game.loadSlot("2"), true);
  assert.equal(Game.state.hero.name, "双端旅人");
  assert.equal(Store.readSlot("2").savedAt, JSON.parse(source).savedAt);
  assert.equal(Store.loadSettings().difficulty, "hard");
  assert.equal(Store.loadMeta().quests, 7);
});
