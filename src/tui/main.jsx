/** @jsxImportSource @opentui/react */
import { createCliRenderer, resolveImageRenderProtocol, TextAttributes } from "@opentui/core";
import { createRoot, useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { installTerminalStorage } from "./storage.js";
import { emblem, statusIcons } from "./icons.js";

/** @typedef {ReturnType<typeof import('./game.js').createTerminalGame>} TerminalGame */
/** @typedef {ReturnType<TerminalGame['getView']>['panels'][number]} Panel */
/** @typedef {import('@opentui/core').ScrollBoxRenderable} ScrollBox */
/** @typedef {{index: number, anchor: string | object}} RowPosition */
/** @typedef {{panelId: string, positions: Record<string, RowPosition>}} ScreenSelection */
/** @typedef {WeakMap<ReturnType<TerminalGame['getView']>['frame'], Map<string, ScreenSelection>>} SelectionMemory */

/** Restrained terminal palette based on the game's gilt and dark stone. */
const tone = {
  transparent: "#00000000",
  meter: { health: "#e76d7d", xp: "#5ab9c7", energy: "#62afea" },
  ink: "#ede2d2",
  muted: "#bfb5a8",
  highlight: "#433727",
  selected: "#91d5bd",
  border: "#645e55",
  gold: "#f3c87b",
  warning: "#ffab97",
};

/** @param {string} word Pass the validated English spelling as one argument, never shell code. */
function startPronunciation(word) {
  /** macOS includes an English voice. Other terminals can use eSpeak NG or eSpeak. */
  const mac = process.platform === "darwin";
  /** Resolve only on demand so missing speech support cannot block game startup. */
  const program = mac ? "/usr/bin/say" : (Bun.which("espeak-ng") ?? Bun.which("espeak"));
  if (!program) throw new Error("未找到英语语音引擎，请安装 eSpeak NG。");
  /** Separate arguments keep apostrophes, hyphens and phrases intact. */
  const cmd = mac
    ? [program, "-v", "Samantha", "-r", "155", word]
    : [program, "-v", "en-us", "-s", "155", word];
  return Bun.spawn(cmd, { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
}

/** Open a TTY before initializing the campaign, so a noninteractive launch cannot change saves. */
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("pnpm tui 需要交互式终端。");
  process.exitCode = 1;
} else {
  await start();
}

/** Initialize the file adapter before importing the campaign singleton. */
async function start() {
  try {
    installTerminalStorage();
    /** Load rules after storage has been selected. */
    const { createTerminalGame } = await import("./game.js");
    /** Window, keyboard and screen restoration are owned by OpenTUI. */
    const renderer = await createCliRenderer({
      backgroundColor: tone.transparent,
      consoleMode: "disabled",
      openConsoleOnError: false,
      exitOnCtrlC: false,
      useMouse: false,
    });
    /** Detach view subscriptions before restoring the terminal. */
    const root = createRoot(renderer);
    renderer.once("destroy", () => root.unmount());
    try {
      /** UI actions work against the same campaign rules as the browser. */
      const game = createTerminalGame({ quit: () => renderer.destroy() });
      root.render(<Terminal game={game} />);
    } catch (error) {
      renderer.destroy();
      throw error;
    }
  } catch (error) {
    console.error(`无法启动中世纪冒险：${error.message}`);
    process.exitCode = 1;
  }
}

/**
 * Render the view snapshot and keep transient focus local to that view.
 * @param {{game: TerminalGame}} props The terminal game presenter.
 */
function Terminal({ game }) {
  /** A presenter notification invalidates the current view. */
  const [, refresh] = useReducer((/** @type {number} */ revision) => revision + 1, 0);
  /** Keep selections only while their root or overlay frame is still reachable. */
  const [memory] = useState(() => /** @type {SelectionMemory} */ (new WeakMap()));
  useEffect(() => game.subscribe(refresh), [game]);
  /** Current screen and actions, derived from the campaign. */
  const view = game.getView();
  return (
    <Workspace
      key={`${view.frame.id}:${view.key ?? view.title}`}
      view={view}
      requestQuit={game.requestQuit}
      memory={memory}
    />
  );
}

/**
 * Render the web game's hero / location / quest-and-log arrangement when it fits.
 * @param {{view: ReturnType<TerminalGame['getView']>, requestQuit: () => void, memory: SelectionMemory}} props Current view.
 */
function Workspace({ view, requestQuit, memory }) {
  /** Terminal dimensions are reported again on resize. */
  const { width, height } = useTerminalDimensions();
  /** Enter the campaign on its location; dialogs start on their first pane. */
  const initialPanel = view.panels.find((panel) => panel.id === "scene") ?? view.panels[0];
  /** Subscreens such as creation steps and filters keep separate selections within one frame. */
  const screenKey = view.key ?? view.title;
  /** Restore focus and row positions when returning to this screen. */
  const [selection, setSelection] = useState(
    () => memory.get(view.frame)?.get(screenKey) ?? { panelId: initialPanel.id, positions: {} },
  );
  /** Action failure (e.g. local file write failed) surfaced above shortcuts. */
  const [error, setError] = useState("");
  /** Only the latest request belongs to this screen. */
  const speaker = useRef(/** @type {ReturnType<typeof startPronunciation> | null} */ (null));
  /** Keep navigation responsive while the system speech engine runs. */
  const [speaking, setSpeaking] = useState("");
  useEffect(
    () => () => {
      speaker.current?.kill();
      speaker.current = null;
    },
    [],
  );

  /** @param {string} word Replaying interrupts the old word instead of queuing speech. */
  async function pronounce(word) {
    speaker.current?.kill();
    speaker.current = null;
    setSpeaking("");
    /** Keep the handle local so a cancelled process cannot clear its replacement's status. */
    const child = startPronunciation(word);
    speaker.current = child;
    setSpeaking(word);
    /** A process stopped by a later keypress or screen change is not an audio failure. */
    const code = await child.exited;
    if (speaker.current !== child) return;
    speaker.current = null;
    setSpeaking("");
    if (code !== 0) throw new Error("发音失败，请检查系统英语语音包和音频输出。");
  }
  /** Live scrollboxes used for keyboard scrolling. */
  const scrollers = useRef(/** @type {Map<string, ScrollBox>} */ (new Map()));
  /** Logical focus stays attached to a panel ID, not a layout coordinate. */
  const active = view.panels.find((panel) => panel.id === selection.panelId) ?? initialPanel;
  /** Index in the navigation order advertised by the shortcut bar. */
  const panelIndex = view.panels.indexOf(active);
  /** Current panel's keyboard-selectable entries. */
  const rows = active.rows ?? [];
  /** Original row and fallback position if the action disappears. */
  const position = selection.positions[active.id];
  /** Fall back to the first usable row when visiting a panel for the first time. */
  const index = position?.index ?? rows.findIndex((row) => !row.disabled);
  /** Follow a surviving action when changed content moves it to another row. */
  const matchingIndex =
    position && (rows[index]?.anchor ?? rows[index]?.label) !== position.anchor
      ? rows.findIndex((row) => (row.anchor ?? row.label) === position.anchor)
      : index;
  /** Stay within the remaining rows. */
  const cursor = Math.max(0, Math.min(matchingIndex < 0 ? index : matchingIndex, rows.length - 1));
  /** Extra panels (map, bag, menu) can replace the central panel without moving the sidebars. */
  const hero = view.panels.find((panel) => panel.id === "hero");
  /** Quest sidebar. */
  const quests = view.panels.find((panel) => panel.id === "quests");
  /** Log sidebar. */
  const log = view.panels.find((panel) => panel.id === "log");
  /** Location view used in the center while a sidebar has focus. */
  const scene = view.panels.find((panel) => panel.id === "scene");
  /** Keep the campaign sidebars and the center connected by arrow keys. */
  const wide = width >= 104 && !view.modal && hero && quests && log && scene;
  /** Paired screens compare choices with a preview, equipment or combat history. */
  const paired = view.panels.length === 2 && width >= 108;
  /** Keep confirmations and short story passages close to their actions. */
  const dialog = view.panels.length === 1 && rows.length <= 2 && (active.lines?.length ?? 0) <= 2;
  /** Keep single-pane prose and menus readable on an ultrawide display. */
  const columns = Math.min(width, wide ? 176 : paired ? 152 : dialog ? 72 : 96);
  /** Center short screens without taking space from scrollable campaign lists. */
  const workspaceHeight = dialog ? Math.min(height, 14) : height;
  /** Leave room for an attribute table in the secondary pane. */
  const primaryWidth = Math.floor(columns * 0.58);
  /** Tabs are only needed when a destination is not already visible. */
  const tabs = !paired && view.panels.length > 1;
  /** Use the selected action, not just the panel type, to advertise Enter. */
  const current = rows[cursor];

  /** @param {ScreenSelection} next Focus to retain when this screen is temporarily covered. */
  function remember(next) {
    /** A frame's visited screens are discarded together when it closes. */
    let screens = memory.get(view.frame);
    if (!screens) {
      screens = new Map();
      memory.set(view.frame, screens);
    }
    screens.set(screenKey, next);
    setSelection(next);
  }

  /** @param {number} index Panel index, cyclic in either direction. */
  function focus(index) {
    /** Number of currently available panels. */
    const count = view.panels.length;
    setError("");
    remember({ ...selection, panelId: view.panels[(index + count) % count].id });
  }

  /** @param {number} index Requested row index. */
  function select(index) {
    /** Clamp before storing the logical row and its fallback position. */
    const nextIndex = Math.max(0, Math.min(index, rows.length - 1));
    /** Row labels identify selections unless the presenter supplies a stable anchor. */
    const nextRow = rows[nextIndex];
    if (!nextRow) return;
    /** Avoid rewriting a selection when activating the same row again. */
    const anchor = nextRow.anchor ?? nextRow.label;
    if (position?.index === nextIndex && position.anchor === anchor) return;
    remember({
      ...selection,
      positions: { ...selection.positions, [active.id]: { index: nextIndex, anchor } },
    });
  }

  /** @param {(() => void | Promise<void>) | undefined} action User-selected game action. */
  async function perform(action) {
    if (!action) return;
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") {
      void perform(requestQuit);
      return;
    }
    if (view.prompt) {
      if (key.name === "escape") void perform(view.prompt.cancel);
      return;
    }
    if (key.name === "escape" || (key.name === "h" && !key.ctrl && !key.meta && !key.repeated)) {
      void perform(view.back);
      return;
    }
    if (key.ctrl || key.meta) return;
    if (key.name === "p" && !key.repeated && current?.spokenWord) {
      void perform(() => pronounce(current.spokenWord));
      return;
    }
    if (key.name === "q" && !key.repeated) {
      void perform(requestQuit);
      return;
    }
    if (key.name === "tab") {
      focus(panelIndex + (key.shift ? -1 : 1));
      return;
    }
    if (key.name === "left" || key.name === "right") {
      /** Left/right follow visible columns; a single pane uses the displayed tab order. */
      const left = key.name === "left";
      if (!wide) {
        focus(panelIndex + (left ? -1 : 1));
        return;
      }
      /** The outer columns end at the edge; the center connects both sides. */
      const inRightColumn = active === quests || active === log;
      const next = left
        ? inRightColumn
          ? scene
          : active === hero
            ? null
            : hero
        : active === hero
          ? scene
          : inRightColumn
            ? null
            : quests;
      if (next) focus(view.panels.indexOf(next));
      return;
    }
    if (/^[1-9]$/.test(key.name) && Number(key.name) <= view.panels.length) {
      focus(Number(key.name) - 1);
      return;
    }
    /** Narrative and choices scroll independently so long descriptions don't hide actions. */
    const textScroll = scrollers.current.get(`${active.id}:text`);
    /** List scrolling is also available when the panel has no narrative. */
    const listScroll = scrollers.current.get(`${active.id}:rows`);
    if (key.name === "pageup" || key.name === "pagedown") {
      /** Scroll long prose first; otherwise page through the selectable rows. */
      const direction = key.name === "pageup" ? -1 : 1;
      if (textScroll && textScroll.scrollHeight > textScroll.viewport.height) {
        textScroll.scrollBy(direction, "viewport");
      } else if (listScroll) {
        select(cursor + direction * Math.max(1, listScroll.viewport.height - 1));
      }
      return;
    }
    if (key.name === "up" || key.name === "k" || key.name === "down" || key.name === "j") {
      /** Move within actions, or scroll the log when it has no actions. */
      const direction = key.name === "up" || key.name === "k" ? -1 : 1;
      if (rows.length) select(cursor + direction);
      else textScroll?.scrollBy(direction);
      return;
    }
    if (key.name === "home" || key.name === "end") {
      /** Jump to the first or last row of the focused panel. */
      const first = key.name === "home";
      if (rows.length) select(first ? 0 : rows.length - 1);
      else textScroll?.scrollTo(first ? 0 : Infinity);
      return;
    }
    if (
      (key.name === "return" || key.name === "o" || key.name === "l") &&
      !key.repeated &&
      !rows[cursor]?.disabled
    ) {
      select(cursor);
      void perform(rows[cursor]?.run);
    }
  });

  /** Keep unsupported terminals on text art, rather than painting opaque image blocks. */
  const renderer = useRenderer();
  /** Native image protocol can become available after the terminal answers capability queries. */
  const [imageProtocol, setImageProtocol] = useState("blocks");
  useEffect(() => {
    /** Synchronize with current capabilities and the pixel resolution required by sixel. */
    function update() {
      setImageProtocol(
        resolveImageRenderProtocol("auto", renderer.capabilities, Boolean(renderer.resolution)),
      );
    }
    update();
    renderer.on("capabilities", update);
    renderer.on("resize", update);
    return () => {
      renderer.off("capabilities", update);
      renderer.off("resize", update);
    };
  }, [renderer]);

  /**
   * @param {Panel} panel Panel to render in the chosen slot.
   * @param {number} columns Available width before borders and padding.
   */
  function pane(panel, columns) {
    return (
      <Pane
        key={panel.id}
        panel={panel}
        shortcut={view.panels.length > 1 ? view.panels.indexOf(panel) + 1 : undefined}
        columns={columns}
        focused={panel === active}
        cursor={panel === active ? cursor : -1}
        scrollers={scrollers.current}
        imageProtocol={imageProtocol}
      />
    );
  }

  return (
    <box
      width={columns}
      height={workspaceHeight}
      marginTop={Math.floor((height - workspaceHeight) / 2)}
      alignSelf="center"
      flexDirection="column"
    >
      <box
        flexDirection="row"
        flexWrap="wrap"
        justifyContent="space-between"
        flexShrink={0}
        paddingX={1}
        columnGap={2}
      >
        <box flexDirection="row" flexWrap="wrap" maxWidth="100%" columnGap={1}>
          <text fg={tone.gold} attributes={TextAttributes.BOLD} wrapMode="none">
            {view.title}
          </text>
          {view.status.map(({ text, icon }, index) => (
            <box key={index} maxWidth="100%" flexDirection="row" gap={1}>
              {icon && (columns >= 64 || icon === "gold") && (
                <StatusMark icon={icon} protocol={imageProtocol} />
              )}
              <text fg={tone.ink} minWidth={0} wrapMode="none" truncate>
                {text}
              </text>
            </box>
          ))}
        </box>
        {tabs && (
          <box flexDirection="row" flexWrap="wrap" maxWidth="100%" columnGap={1}>
            {view.panels.map((panel, index) => (
              <text
                key={panel.id}
                maxWidth="100%"
                fg={panel === active ? tone.gold : tone.muted}
                attributes={panel === active ? TextAttributes.BOLD : 0}
                minWidth={0}
                wrapMode="none"
                truncate
              >
                {`[${index + 1}] ${panel.id === "scene" ? "地点" : panel.title.split(" · ", 1)[0]}`}
              </text>
            ))}
          </box>
        )}
      </box>
      {wide ? (
        <box flexDirection="row" flexGrow={1} minHeight={0}>
          <box width="24%" flexShrink={0} flexDirection="column">
            {pane(hero, columns * 0.24)}
          </box>
          <box flexBasis={0} flexGrow={1} minWidth={0} flexDirection="column">
            {pane([hero, quests, log].includes(active) ? scene : active, columns * 0.48)}
          </box>
          <box width="28%" flexShrink={0} flexDirection="column">
            {pane(quests, columns * 0.28)}
            {pane(log, columns * 0.28)}
          </box>
        </box>
      ) : paired ? (
        <box flexDirection="row" flexGrow={1} minHeight={0}>
          <box width={primaryWidth}>{pane(view.panels[0], primaryWidth)}</box>
          <box width={columns - primaryWidth}>{pane(view.panels[1], columns - primaryWidth)}</box>
        </box>
      ) : (
        pane(active, columns)
      )}
      {view.prompt && (
        <box border borderColor={tone.gold} paddingX={1} flexShrink={0}>
          <text fg={tone.gold}>{view.prompt.label}</text>
          <input
            key={view.prompt.id}
            value={view.prompt.initial ?? ""}
            focused
            textColor={tone.ink}
            focusedTextColor={tone.ink}
            focusedBackgroundColor={tone.transparent}
            onSubmit={(value) => void perform(() => view.prompt.submit(value))}
          />
        </box>
      )}
      {(error || view.notice) && (
        <text fg={error ? tone.warning : tone.gold} flexShrink={0} paddingX={1}>
          {error || view.notice}
        </text>
      )}
      <box flexDirection="row" flexWrap="wrap" columnGap={2} paddingX={1} flexShrink={0}>
        {view.prompt ? (
          <text fg={tone.gold}>Enter 确认 Esc 取消</text>
        ) : (
          <>
            {current?.disabled ? (
              <text fg={tone.warning}>不可用</text>
            ) : current?.run ? (
              <text fg={tone.gold}>{current.choice ? "o/Enter 选定" : "o 打开 Enter 确认"}</text>
            ) : null}
            {(speaking || current?.spokenWord) && (
              <text fg={tone.gold}>{speaking ? `正在发音：${speaking}` : "p 发音"}</text>
            )}
            <text fg={tone.muted}>{rows.length ? "↑↓ 移动" : "↑↓ 滚动"}</text>
            {view.panels.length > 1 && (
              <text fg={tone.muted}>
                {columns < 64 ? "Tab 切栏" : `Tab/1–${view.panels.length} 切栏`}
              </text>
            )}
            {view.back && <text fg={tone.muted}>{scene ? "Esc 暂停" : "Esc 返回"}</text>}
            {height >= 16 && (active.facts || rows.length > 8 || active.lines?.length) ? (
              <text fg={tone.muted}>PgUp/Dn 翻页</text>
            ) : null}
            <text fg={tone.muted}>q 退出</text>
          </>
        )}
      </box>
    </box>
  );
}

/**
 * Let the terminal wrap prose normally. For compound descriptions that just miss
 * fitting, keep the final phrase intact on the second line.
 * @param {string} text
 * @param {number} width Available terminal cells.
 */
function wrapDetail(text, width) {
  /** Preserve deliberate line breaks such as save timestamps and quest objectives. */
  if (text.includes("\n")) return text;
  /** Only split on an authored boundary if the last phrase will fit on its own. */
  const split = text.lastIndexOf(" · ");
  if (split < 0 || Bun.stringWidth(text) <= width) return text;
  /** Keep even a long final phrase intact when it fits the column. */
  const phrase = text.slice(split + 3);
  return Bun.stringWidth(phrase) <= width ? `${text.slice(0, split)}\n${phrase}` : text;
}

/** @param {import('./presentation.js').StatusIcon} icon Return a one-cell fallback for informative badges. */
function compactStatusMark(icon) {
  /** Decorative icons can be dropped without losing information. */
  const mark = statusIcons[icon];
  return "compact" in mark ? mark.cells : undefined;
}

/** @param {{icon: import('./presentation.js').StatusIcon, protocol: import('@opentui/core').ImageRenderProtocol}} props */
function StatusMark({ icon, protocol }) {
  /** Local icon data in both supported terminal formats. */
  const { image, cells } = statusIcons[icon];
  return protocol === "blocks" ? (
    <text width={3} height={1} flexShrink={0} wrapMode="none" textAlign="center" fg={tone.gold}>
      {cells}
    </text>
  ) : (
    <image source={image} width={3} height={1} flexShrink={0} protocol={protocol} />
  );
}

/**
 * Keep a mark beside its text even when the next ingredient wraps to a new line.
 * @param {{line: import('./presentation.js').MarkedText, protocol: import('@opentui/core').ImageRenderProtocol, fg: string}} props
 */
function MarkedLine({ line, protocol, fg }) {
  return (
    <box flexDirection="row" gap={1} maxWidth="100%">
      <StatusMark icon={line.icon} protocol={protocol} />
      <text fg={fg} minWidth={0} wrapMode="char">
        {line.text}
      </text>
    </box>
  );
}

/** @param {{meter: NonNullable<import('./presentation.js').Fact[2]>, width: number}} props */
function ResourceMeter({ meter, width }) {
  /** Keep any nonempty, nonfull meter visually distinct from its endpoints. */
  const filled =
    meter.ratio <= 0
      ? 0
      : meter.ratio >= 1
        ? width
        : Math.max(1, Math.min(width - 1, Math.round(meter.ratio * width)));
  return (
    <text flexShrink={0} wrapMode="none">
      <span fg={tone.meter[meter.kind]}>{"█".repeat(filled)}</span>
      <span fg={tone.border}>{"█".repeat(width - filled)}</span>
    </text>
  );
}

/**
 * Align headings and values in terminal cells without padding the authored text.
 * @param {{table: import('./presentation.js').Table, width: number, label: string, values?: string[], fg: string}} props
 */
function TableCells({ table, width, label, values, fg }) {
  /** Reserve space for the name and share tight widths across secondary columns. */
  const limit = Math.max(4, Math.floor((width - 6) / table.columns.length) - 2);
  return (
    <box width={width} gap={2} flexDirection="row">
      <text fg={fg} flexBasis={0} flexGrow={1} minWidth={0}>
        {label}
      </text>
      {table.columns.map((column, index) => (
        <text
          key={column.label}
          width={Math.min(column.width, limit)}
          flexShrink={0}
          fg={fg}
          textAlign={column.numeric ? "right" : "left"}
          wrapMode="none"
          truncate
        >
          {values?.[index] ?? column.label}
        </text>
      ))}
    </box>
  );
}

/**
 * Draw one bounded pane; selection navigation reveals the whole selected row.
 * @param {{panel: Panel, shortcut?: number, columns: number, focused: boolean, cursor: number, scrollers: Map<string, ScrollBox>, imageProtocol: import('@opentui/core').ImageRenderProtocol}} props Pane state.
 */
function Pane({ panel, shortcut, columns, focused, cursor, scrollers, imageProtocol }) {
  /** Native descendant IDs let OpenTUI account for wrapped CJK text. */
  const rowId = `${panel.id}:row:${cursor}`;
  /** Scroll keys are local to the owning panel. */
  const textKey = `${panel.id}:text`;
  /** Scroll keys are local to the owning panel. */
  const rowsKey = `${panel.id}:rows`;
  /** Narrative and action visibility are independent. */
  const hasRows = Boolean(panel.rows?.length);
  /** Bordered pane, padding and scrollbar take five cells from the available width. */
  const textWidth = Math.max(1, Math.floor(columns) - 5);
  /** Give the entire list an icon column or leave it out. */
  const showFactIcons = textWidth >= 20 && panel.facts?.every(([, , meter, icon]) => meter || icon);
  /** Emblems decorate the prose block without taking space away from stats and actions. */
  const art = panel.emblem && textWidth >= 20 ? emblem(panel.emblem) : undefined;
  /** The 6×3 emblem is approximately square with typical terminal cells. */
  const proseWidth = art ? textWidth - 7 : textWidth;
  /** The height calculation must reserve the same four cells as the rendered mark. */
  const showLineIcons = proseWidth >= 16;
  /** Align both ends of every meter and reserve space for the exact numeric values. */
  let meterLabelWidth = 0;
  let meterValueWidth = 0;
  for (const [label, value, meter] of panel.facts ?? []) {
    if (!meter) continue;
    meterLabelWidth = Math.max(meterLabelWidth, Bun.stringWidth(label));
    meterValueWidth = Math.max(meterValueWidth, Bun.stringWidth(value));
  }
  /** At very narrow widths prefer exact values to a token-sized meter. */
  const meterWidth = Math.min(
    24,
    textWidth - meterLabelWidth - meterValueWidth - (showFactIcons ? 6 : 2),
  );
  /** Objectives and log entries already contain their own line breaks. */
  const stackedDetails = panel.id === "quests" || panel.id === "log";
  /** Align row labels; on narrow terminals retain only meaningful badges. */
  const rowIconWidth =
    textWidth >= 16
      ? panel.rows?.some(({ icon }) => icon)
        ? 4
        : 0
      : panel.rows?.some(({ icon }) => icon && compactStatusMark(icon))
        ? 2
        : 0;
  /** Available width after the selection marker and icon gutter. */
  const rowInset = 2 + rowIconWidth;
  /** Leave room for a column gap between the label and the detail. */
  const rowWidth = Math.max(1, textWidth - rowInset);
  /** Keep short labels together. An unusually long label stacks instead of widening every row. */
  const labelLimit = Math.min(32, Math.floor(rowWidth * 0.4), rowWidth - 30);
  /** Width in terminal cells, including the committed-choice marker. */
  let labelWidth = 0;
  if (!stackedDetails && labelLimit > 0) {
    for (const row of panel.rows ?? []) {
      if (!row.detail || row.cells) continue;
      /** A Chinese character occupies two terminal cells. */
      const size = Bun.stringWidth(row.label) + (row.choice ? 2 : 0);
      if (size <= labelLimit) labelWidth = Math.max(labelWidth, size);
    }
  }
  /** A table needs enough space for names, fixed cells and a readable description. */
  const splitTable = panel.table && rowWidth >= panel.table.maxWidth + 26;
  /** The header and item cells always share a width, even with stacked details. */
  const tableWidth = panel.table ? Math.min(panel.table.maxWidth, rowWidth) : 0;
  /** Inspect one option at a time; outside the choice group describe the committed one. */
  const inspected = panel.rows?.[cursor]?.choice;
  /** Short descriptions should not reserve the full scrollable region. */
  const textHeight = hasRows
    ? Math.max(
        art ? 3 : 0,
        panel.lines?.reduce((height, line) => {
          /** Only marked lines have an inset. */
          const width = typeof line === "string" || !showLineIcons ? proseWidth : proseWidth - 4;
          /** Plain paragraphs and marked balances can both wrap. */
          const text = typeof line === "string" ? line : line.text;
          return height + Math.max(1, Math.ceil(Bun.stringWidth(text) / width));
        }, 0) ?? 0,
      ) + (panel.facts?.length ?? 0)
    : undefined;
  /** Register a mounted scrollbox and drop stale references on unmount. */
  function connect(/** @type {string} */ key, /** @type {ScrollBox | null} */ box) {
    if (box) scrollers.set(key, box);
    else scrollers.delete(key);
  }

  useLayoutEffect(() => {
    if (cursor >= 0) scrollers.get(rowsKey)?.scrollChildIntoView(rowId);
  }, [columns, cursor, rowId, rowsKey, scrollers]);

  return (
    <box
      border
      borderStyle={focused ? "double" : "single"}
      borderColor={focused ? tone.gold : tone.border}
      title={shortcut === undefined ? ` ${panel.title} ` : ` [${shortcut}] ${panel.title} `}
      titleAlignment="left"
      flexBasis={0}
      flexGrow={1}
      minHeight={0}
      paddingX={1}
      flexDirection="column"
    >
      {Boolean(panel.lines?.length || panel.facts?.length) && (
        <scrollbox
          ref={(box) => connect(textKey, box)}
          flexGrow={hasRows ? 0 : 1}
          height={textHeight}
          minHeight={0}
          maxHeight={hasRows ? (panel.facts || panel.rows.length <= 2 ? "70%" : "45%") : undefined}
          marginBottom={hasRows && !panel.actionHeading ? 1 : 0}
        >
          {panel.lines && (
            <box flexDirection="row" width="100%" gap={1}>
              {art &&
                (imageProtocol === "blocks" ? (
                  <text width={6} height={3} flexShrink={0} wrapMode="none" fg={tone.gold}>
                    {art.cells}
                  </text>
                ) : (
                  <image
                    source={art.image}
                    width={6}
                    height={3}
                    flexShrink={0}
                    protocol={imageProtocol}
                  />
                ))}
              <box flexDirection="column" flexBasis={0} flexGrow={1} minWidth={0}>
                {panel.lines.map((line, index) =>
                  typeof line !== "string" && showLineIcons ? (
                    <MarkedLine key={index} line={line} protocol={imageProtocol} fg={tone.ink} />
                  ) : (
                    <text key={index} fg={tone.ink} wrapMode="char">
                      {typeof line === "string" ? line || " " : line.text}
                    </text>
                  ),
                )}
              </box>
            </box>
          )}
          {panel.facts?.map(([label, value, meter, icon = meter?.kind]) => (
            <box key={label} width="100%" flexDirection="row" gap={1}>
              {showFactIcons && icon && <StatusMark icon={icon} protocol={imageProtocol} />}
              <text
                fg={tone.muted}
                width={meter && meterWidth >= 4 ? meterLabelWidth : undefined}
                flexShrink={0}
                wrapMode="none"
              >
                {label}
              </text>
              {meter && meterWidth >= 4 && <ResourceMeter meter={meter} width={meterWidth} />}
              <text
                fg={tone.ink}
                flexGrow={1}
                flexBasis={0}
                minWidth={0}
                wrapMode="none"
                truncate
                textAlign="right"
              >
                {value}
              </text>
            </box>
          ))}
        </scrollbox>
      )}
      {panel.table && (
        <box flexShrink={0} paddingLeft={rowInset}>
          <TableCells
            table={panel.table}
            width={tableWidth}
            label={panel.table.label}
            fg={tone.muted}
          />
        </box>
      )}
      {panel.actionHeading && (
        <text fg={tone.muted} flexShrink={0} wrapMode="none">
          {panel.actionHeading}
        </text>
      )}
      {hasRows && (
        <scrollbox ref={(box) => connect(rowsKey, box)} flexGrow={1} minHeight={0}>
          {panel.rows.map((row, index) => {
            /** Include a section heading in the scroll target of its first action. */
            const id = `${panel.id}:row:${index}`;
            /** Always show the primary benefit, and expand the inspected option's context. */
            const { detail, choice } = row;
            /** Keep ingredient and description contrast in sync on selection. */
            const detailFg = index === cursor || choice?.selected ? tone.ink : tone.muted;
            /** Browsing must not change the draft or its check mark. */
            const expanded = choice && (inspected ? index === cursor : choice.selected);
            /** In stacked lists, only rows with an icon need its gutter. */
            const showIconGutter = rowIconWidth > 0 && (!stackedDetails || row.icon);
            /** Give a wrapped label and its detail separate lines at the full available width. */
            const splitDetail =
              detail &&
              (row.cells
                ? splitTable
                : labelWidth > 0 && Bun.stringWidth(row.label) + (choice ? 2 : 0) <= labelWidth);
            /** Wrap a long explanation at its last separator rather than orphaning punctuation. */
            const detailWidth =
              rowWidth - (splitDetail ? (row.cells ? tableWidth : labelWidth) + 2 : 0);
            /** Disabled actions remain inspectable, with a distinct focus marker. */
            const fg = row.disabled
              ? tone.muted
              : index === cursor
                ? tone.gold
                : choice?.selected
                  ? tone.selected
                  : tone.ink;
            /** Rows without a heading do not need an extra layout box. */
            const content = (
              <box
                id={row.heading ? undefined : id}
                key={index}
                flexShrink={0}
                flexDirection="row"
                marginTop={panel.rows[index - 1]?.choice && !choice ? 1 : 0}
                backgroundColor={index === cursor ? tone.highlight : tone.transparent}
              >
                <text width={2} flexShrink={0} fg={row.disabled ? tone.warning : tone.gold}>
                  {index === cursor ? "›" : row.disabled ? "–" : " "}
                </text>
                {showIconGutter && (
                  <box width={rowIconWidth} flexShrink={0}>
                    {row.icon &&
                      (rowIconWidth === 4 ? (
                        <StatusMark icon={row.icon} protocol={imageProtocol} />
                      ) : (
                        <text fg={tone.gold}>{compactStatusMark(row.icon)}</text>
                      ))}
                  </box>
                )}
                <box
                  flexBasis={0}
                  flexGrow={1}
                  minWidth={0}
                  flexDirection={splitDetail ? "row" : "column"}
                  columnGap={2}
                >
                  {panel.table && row.cells ? (
                    <TableCells
                      table={panel.table}
                      width={tableWidth}
                      label={row.label}
                      values={row.cells}
                      fg={fg}
                    />
                  ) : (
                    <text
                      fg={fg}
                      attributes={index === cursor || choice?.selected ? TextAttributes.BOLD : 0}
                      width={splitDetail ? labelWidth : undefined}
                      flexShrink={0}
                      wrapMode="char"
                    >
                      {choice && (
                        <span fg={choice.selected ? tone.selected : tone.muted}>
                          {choice.selected ? "✓ " : "○ "}
                        </span>
                      )}
                      {row.label}
                    </text>
                  )}
                  {detail && (
                    <box
                      flexBasis={splitDetail ? 0 : undefined}
                      flexGrow={splitDetail ? 1 : 0}
                      minWidth={0}
                    >
                      {row.requirements && (
                        <box flexDirection="row" flexWrap="wrap" columnGap={2}>
                          {row.requirements.map((line, part) =>
                            detailWidth >= 48 ? (
                              <MarkedLine
                                key={part}
                                line={line}
                                protocol={imageProtocol}
                                fg={detailFg}
                              />
                            ) : (
                              <text key={part} fg={detailFg} maxWidth="100%" wrapMode="char">
                                {line.text}
                              </text>
                            ),
                          )}
                        </box>
                      )}
                      <text fg={detailFg} wrapMode="char">
                        {wrapDetail(detail, detailWidth)}
                      </text>
                      {expanded && (
                        <>
                          <text fg={tone.selected} wrapMode="char">
                            {choice.stats}
                          </text>
                          <text fg={tone.muted} wrapMode="char">
                            {choice.description}
                          </text>
                        </>
                      )}
                    </box>
                  )}
                </box>
              </box>
            );
            return row.heading ? (
              <box id={id} key={index} flexShrink={0} flexDirection="column">
                <text
                  fg={tone.gold}
                  attributes={TextAttributes.BOLD}
                  marginTop={index > 0 ? 1 : 0}
                  wrapMode="char"
                >
                  {row.heading}
                </text>
                {content}
              </box>
            ) : (
              content
            );
          })}
        </scrollbox>
      )}
    </box>
  );
}
