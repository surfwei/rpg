import React from "react";
import { Button } from "@carbon/react";
import { BookOpen, FolderOpen, Play, Settings } from "@withicons/react";
import { useStore } from "zustand";
import { shellStore } from "../state/shell.js";
import { GameOverlays, RegionContent } from "./presentation.jsx";

/** Panel keys, labels, and region IDs used by the mobile navigation. */
const panels = [
  ["scene", "地点", "scene"],
  ["hero", "英雄", "panel-hero"],
  ["quests", "任务", "panel-quests"],
  ["log", "日志", "panel-log"],
];

/**
 * Render the start menu and its lifetime statistics.
 * @param {{hidden: boolean}} props Whether a campaign is active.
 */
function TitleScreen({ hidden }) {
  return (
    <main id="title-screen" className="title-screen grid place-items-center p-24px" hidden={hidden}>
      <div className="w-[min(35rem,100%)] bg-panel p-[clamp(1.125rem,5vw,2.5rem)] text-center [border-top:3px_solid_var(--cds-border-interactive)] [box-shadow:var(--shadow)]">
        <p className="title-kicker font-title text-gold uppercase">角色扮演游戏</p>
        <h1 className="title-name font-title mt-6px mx-0 mb-8px font-bold text-ink">中世纪冒险</h1>
        <p className="text-ink-soft mb-26px italic">踏入剑与阴影交织的王国，亲手书写你的命运。</p>
        <div className="grid gap-2 text-left [&>button]:w-full [&>button]:max-w-none">
          <div id="continue-slot" className="[&>button]:w-full [&>button]:max-w-none">
            <RegionContent id="continue-slot" />
          </div>
          <div className="flex flex-wrap gap-2 [&>button]:grow [&>button]:max-w-none">
            <Button kind="secondary" data-action="start-new" renderIcon={Play}>
              新游戏
            </Button>
            <Button kind="ghost" data-action="open-load" renderIcon={FolderOpen}>
              读取存档
            </Button>
          </div>
          <Button
            kind="tertiary"
            data-action="open-study"
            renderIcon={BookOpen}
            aria-labelledby="study-label"
            aria-describedby="current-book"
          >
            <span className="flex flex-wrap items-baseline gap-x-12px gap-y-4px min-w-0">
              <span id="study-label">词库管理</span>
              <small id="current-book" className="whitespace-normal [overflow-wrap:anywhere]">
                <RegionContent id="current-book" />
              </small>
            </span>
          </Button>
          <div className="flex flex-wrap gap-1">
            <Button kind="ghost" data-action="open-settings" renderIcon={Settings}>
              设置
            </Button>
            <Button kind="ghost" data-action="open-help">
              玩法说明
            </Button>
          </div>
        </div>
        <dl className="title-stats grid gap-8px mt-26px pt-18px" aria-label="累计统计">
          <div>
            <dt>游戏时长</dt>
            <dd id="stat-playtime">
              <RegionContent id="stat-playtime" />
            </dd>
          </div>
          <div>
            <dt>已完成任务</dt>
            <dd id="stat-quests">
              <RegionContent id="stat-quests" />
            </dd>
          </div>
          <div>
            <dt>成就</dt>
            <dd id="stat-achievements">
              <RegionContent id="stat-achievements" />
            </dd>
          </div>
        </dl>
        <a className="back-link inline-block mt-18px text-muted no-underline" href="index.html">
          ← 返回首页
        </a>
      </div>
    </main>
  );
}

/**
 * Render the mobile panel selector with the current selection.
 * @param {{panel: string}} props Selected panel key.
 */
function PanelNavigation({ panel }) {
  return (
    <nav className="tabbar fixed z-60 grid-cols-4" aria-label="游戏面板">
      {panels.map(
        /** Renders one full-width panel selector. */ ([id, label, region]) => (
          <button
            key={id}
            type="button"
            className="grid place-items-center py-0 px-4px text-size-sm leading-tight text-center cursor-pointer"
            data-action="panel"
            data-panel={id}
            aria-controls={region}
            aria-pressed={id === panel}
          >
            {label}
          </button>
        ),
      )}
    </nav>
  );
}

/** Renders landmarks and mounts for view content owned by the game controller. */
export function GameShell() {
  /** Which main screen is displayed. */
  const screen = useStore(shellStore, (state) => state.screen);
  /** Active mobile game region. */
  const panel = useStore(shellStore, (state) => state.panel);
  /** Loading overlay transition state. */
  const boot = useStore(shellStore, (state) => state.boot);
  /** Latest temporary save feedback. */
  const saveIndicator = useStore(shellStore, (state) => state.saveIndicator);
  return (
    <>
      <a className="skip-link" href="#scene">
        跳到游戏内容
      </a>
      {boot !== "ready" && (
        <div
          id="boot"
          className={`boot fixed inset-0 z-3000 grid place-items-center${boot === "leaving" ? " opacity-0 pointer-events-none" : ""}`}
          role="status"
          aria-live="polite"
        >
          <div className="text-center text-gold">
            <div
              className="spinner size-44px mt-0 mx-auto mb-14px rounded-50%"
              aria-hidden="true"
            />
            <p className="font-title">正在加载游戏…</p>
          </div>
        </div>
      )}
      <TitleScreen hidden={screen !== "title"} />
      <div id="game" className="game flex flex-col" hidden={screen !== "game"} data-panel={panel}>
        <header
          id="topbar"
          className="topbar sticky top-0 z-50 flex items-center gap-14px py-8px px-16px"
        >
          <RegionContent id="topbar" />
        </header>
        <div className="game-grid flex-1 grid gap-16px w-full max-w-1560px my-0 mx-auto p-16px">
          <section
            id="panel-hero"
            className="panel panel-hero sticky top-72px"
            data-panel-id="hero"
            aria-label="英雄"
          >
            <RegionContent id="panel-hero" />
          </section>
          <main
            id="scene"
            className="panel panel-scene"
            data-panel-id="scene"
            aria-label="当前地点"
          >
            <RegionContent id="scene" />
          </main>
          <aside className="col-right grid gap-16px">
            <section
              id="panel-quests"
              className="panel panel-quests max-h-420px overflow-auto"
              data-panel-id="quests"
              aria-labelledby="quests-h"
            >
              <h2
                id="quests-h"
                className="panel-title font-title text-size-base text-ink-soft mb-10px pb-8px uppercase"
              >
                任务
              </h2>
              <div id="panel-quests-body">
                <RegionContent id="panel-quests-body" />
              </div>
            </section>
            <section
              id="panel-log"
              className="panel panel-log max-h-420px overflow-auto"
              data-panel-id="log"
              aria-labelledby="log-h"
            >
              <h2
                id="log-h"
                className="panel-title font-title text-size-base text-ink-soft mb-10px pb-8px uppercase"
              >
                冒险日志
              </h2>
              <div id="panel-log-body">
                <RegionContent id="panel-log-body" />
              </div>
            </section>
          </aside>
        </div>
        <PanelNavigation panel={panel} />
        <div
          id="save-indicator"
          className={`save-indicator fixed right-18px bottom-14px py-4px px-12px rounded-999px text-gold pointer-events-none z-40 ${saveIndicator ? "opacity-100" : "opacity-0"}`}
          role="status"
          aria-live="polite"
        >
          {saveIndicator}
        </div>
      </div>
      <GameOverlays />
    </>
  );
}
