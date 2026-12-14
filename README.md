# Medieval Quest

A role-playing game set in the kingdom of Aethelgard: create a hero, take quests, fight turn-based battles, trade with merchants, craft gear and decide the fate of a cursed seal. Play in a browser or in a terminal; neither needs a backend.

![Medieval Quest landing page](docs/screenshot.png)

**[Play it in the browser](https://arifaydin12.github.io/medieval-quest-rpg/)**

| Character creation                                 | Exploring                      |
| -------------------------------------------------- | ------------------------------ |
| ![Character creation](docs/character-creation.png) | ![Gameplay](docs/gameplay.png) |
| **Turn-based combat**                              | **Merchants**                  |
| ![Combat against Captain Varrick](docs/combat.png) | ![Shop](docs/shop.png)         |

## What is in the game

- **Character creation** in four steps: 4 races, 4 classes and 4 backgrounds (64 combinations). Each changes your attributes, starting gear, gold and traits, and every class has its own combat ability.
- **A main story and side quests**: 11 quests (5 main, 6 side) with kill, collect, craft, explore and talk objectives, branching turn-ins and 4 different endings. Your choices change your standing with three factions.
- **Vocabulary combat** against 12 enemy types and 2 bosses. Choose an English word for a basic attack, class ability or defence, then pick its Chinese meaning from four options. A correct answer triggers the original action, including hit rolls and energy costs. A wrong answer reveals the meaning and costs the turn, not energy. Items and escape work without a question.
- **Camp review**: wherever you can camp, practise missed words without resting or advancing time. Spell the English word from its Chinese meaning. Correct spellings clear the word; mistakes move it to the end of the queue. Each wordbook keeps its own progress across heroes.
- **Eight locations** across the capital and the wilds, a world map, a day and night cycle, 34 exploration events (some with choices and skill checks), ambushes, foraging and camping.
- **Economy and crafting**: four shops with buy and sell, prices that react to your charisma and reputation, 47 items (weapons, armour, trinkets, consumables, materials, trade goods) and 8 crafting recipes at the forge and alchemy tables.
- **Progression**: 10 levels, attribute points to spend, equipment requirements, and 8 achievements.
- **Saving**: autosave plus three manual slots. The local development Web client and TUI share campaign slots in `data/`; the hosted Web client keeps its browser saves. The clients can also exchange v1 JSON manually.
- **Audio** generated live with the Web Audio API (ambient music and sound effects, no audio files).
- **Accessible and responsive**: keyboard shortcuts (`M` map, `I` inventory, `C` character, `J` journal, `K` crafting, `S` save, `1`-`5` in combat), focus-trapped dialogs, ARIA labels and live regions, reduced-motion support, and a layout that adapts from desktop to phone.

## Run locally

Use Node.js 24.11+ (LTS) and pnpm:

```bash
pnpm install
pnpm dev
```

Open the address printed by `pnpm dev`. Run `pnpm build` to generate `dist/` for a static host, or `pnpm preview` to preview the static build locally.

To play in an interactive terminal, install Bun as well, then run:

```bash
pnpm tui
```

Press `o` to open or activate the selected item (`Enter` and `l` also work), and `h` or `Esc` to go back. Use `Tab`, ←/→, or the numbered shortcuts to switch panels, `j`/`k` or ↑/↓ to move within a panel, and `q` to quit. In text prompts, `o`, `h` and `l` type normally; use `Enter` to submit or `Esc` to cancel.

During hero creation, move the cursor to inspect an option’s bonuses and press `Enter` to choose it. The check mark and hero preview reflect your confirmed choice. Wide terminals show the preview beside the choices, equipment beside the backpack, and the battle log beside combat. During exploration they show the hero, location, quests, and log together. Narrow terminals keep the same navigation in one pane.

### Vocabulary library (词库管理)

Use **词库管理 → 预习单词** before a fight. Browse unattempted words in groups of six and hide or show Chinese meanings for a self-test. Once every word has been attempted, the whole book is available for review. Browsing does not count as an answer.

Preview, word lists, mistakes and combat show a common American IPA reading, e.g. `abandon /əˈbændən/`. Hiding Chinese keeps IPA visible. Camp spelling prompts omit it. Imported words use the same offline lookup when their spelling matches. The transcriptions are adapted from [Misaki 0.7.4](https://github.com/hexgrad/misaki) ([Apache 2.0](public/MISAKI-LICENSE.txt)), with additional readings. System voices may pronounce variants differently.

Press `p` to hear the selected English word in preview, the full list, mistakes or combat. Press again to restart playback without answering or spending a turn. On the Web, click **发音** or focus it with `Tab` and press `p`; during combat select a word and press `p` before answering. The browser uses speech synthesis, preferring installed English voices. The terminal uses macOS `say` (Samantha) or `espeak-ng` / `espeak` on other systems. Text prompts still accept `p` normally.

Choose **战斗练这组** to prioritize that group on upcoming combat turns. The **错词优先** setting still reserves the first slot for a mistake. Answering a word once removes it from the practice group, not from the camp review queue. Reopen the preview to cancel, or select another group to replace it. Switching books or restarting clears the temporary group.

Open **词库管理 → 切换词库** from the title or in-game menu. Choose **中世纪冒险** (72 words), **大学英语四级 CET-4**, **大学英语六级 CET-6**, **考研英语**, **高考英语**, **中考英语**, **雅思 IELTS**, **托福 TOEFL** or **GRE**. All work offline. Switching books changes the battle questions and camp reviews, not your progress in other books.

The exam books are practice lists adapted from [ECDICT](https://github.com/skywind3000/ECDICT) ([MIT license](public/ECDICT-LICENSE.txt)), not official exam syllabi. They use the `cet4`, `cet6`, `ky`, `gk`, `zk`, `ielts`, `toefl` and `gre` tags in `assets/ecdict.csv` from `ecdict@0.0.4`, with spelling corrections and shortened, disambiguated Chinese meanings. A few entries are phrases or abbreviations; keep spaces and punctuation when spelling them. Letter case is ignored.

To add your own book use **导入自定义词库** (not the campaign import). Choose a file in the browser or enter a path in the terminal. A successful import selects the new book. Its filename without extension must be unique. A previously imported book whose name matches a new exam book keeps its progress and gains a **（自定义1）** suffix or the next available number.

Use UTF-8 files up to 512 KiB with at least four unique English words and four distinct meanings. TXT accepts one pair per line separated by a comma, tab or space. CSV accepts two columns with an optional `word,meaning` header. JSON accepts a dictionary or an array of `{"word":"apple","meaning":"苹果"}` records. For example, save this as `水果.json`:

```json
{ "apple": "苹果", "pear": "梨", "grape": "葡萄", "lemon": "柠檬" }
```

Only submitted answers count. **学习设置** controls whether to include a missed word on the board and how many consecutive correct answers count as mastery (1–5, default 3). A missed word also needs a correct camp spelling. Old campaign misses are added once to the built-in book.

The learning profile is saved independently of autosave and campaign JSON. Erasing campaign saves does not erase your books. Local development Web and terminal share `data/mq.study.v1.json` (2 MiB maximum); reopen the other client after switching. Static Web keeps its own browser profile.

### Shared local saves

On the same machine, the Web game opened at the loopback address printed by `pnpm dev` and `pnpm tui` read and write the same four campaign slots in the project's `data/` directory. No JSON transfer is needed when switching between them. Save before switching clients and open the other client's save list again; avoid playing the same campaign in both clients at once. Deleting a shared slot removes it from both clients. Settings and lifetime statistics are not shared.

Existing browser saves are `localStorage` entries tied to a browser profile and exact site origin, including the hostname and port. The first time the local development game connects, it copies existing browser saves into empty shared slots without replacing occupied slots or removing the original browser data. Open `game.html?storage=browser` on the original local development origin to view those originals. Saves on a different origin, such as the hosted site or a different local port, need a one-time JSON export and import. Static builds and `pnpm preview` still use browser local storage.

`data/` save files are ignored by Git. The default shared directory also migrates older TUI saves into empty slots on first use, leaving the original files in place. To use another save directory, set `MQ_TUI_DATA_DIR` to the same absolute path when starting both local commands. Keep that directory outside `public/` and `dist/` so a static build does not publish it.

Contributing? Read the [开发规范（Development standards）](docs/development-standards.md).

## Project structure

```
index.html, game.html  Stable Vite page entries
src/landing/           React landing view and canvas effect
src/game/              React game shell, views, actions and audio
src/game/rules/        Game rules and content, independent of React
src/game/state/        Zustand state for the campaign and game shell
src/game/storage/      Shared v1 save format and browser storage
src/tui/               OpenTUI client
src/styles/            Shared styles and Carbon themes
fonts/                 Local fonts
public/                Stable image URLs and pre-render appearance preferences
docs/                  Development standards and screenshots
```

React renders the game; Zustand owns live state. Game rules do not touch the page, and the storage layer preserves the existing v1 save format. Keep gameplay changes out of renderer and storage changes.

## Notes

- Local settings and lifetime statistics stay with each client; shared campaign slots are affected by erasing saves from either local client.
- Scene, portrait and item art are included in the repository.

## License

[MIT](LICENSE)
