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
- **Turn-based combat** against 12 enemy types and 2 bosses. Attack, use a class ability (costs energy), defend, use items or flee. Bleeding, poison, burning and stun effects, critical hits, enraged bosses, floating damage numbers and a combat log.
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

Use `l` or `Enter` to activate the selected action, and `h` or `Esc` to go back. Use `Tab`, ←/→, or the numbered shortcuts to switch panels, `j`/`k` or ↑/↓ to move within a panel, and `q` to quit. In text prompts, `h` and `l` type normally; use `Enter` to submit or `Esc` to cancel.

During hero creation, move the cursor to inspect an option’s bonuses and press `Enter` to choose it. The check mark and hero preview reflect your confirmed choice. Wide terminals show the preview beside the choices, equipment beside the backpack, and the battle log beside combat. During exploration they show the hero, location, quests, and log together. Narrow terminals keep the same navigation in one pane.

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
