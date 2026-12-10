import React from "react";
import { Button } from "@carbon/react";
import { FolderOpen, Play, Settings } from "@withicons/react";
import { useStore } from "zustand";
import { shellStore } from "../state/shell.js";
import shell from "./game-shell.module.css";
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
    <main id="title-screen" className="title-screen" hidden={hidden}>
      <div className={shell.titleCard}>
        <p className="title-kicker font-title">角色扮演游戏</p>
        <h1 className="title-name font-title">中世纪冒险</h1>
        <p className="title-tag">踏入剑与阴影交织的王国，亲手书写你的命运。</p>
        <div className={shell.menu}>
          <div id="continue-slot" className={shell.continueSlot}>
            <RegionContent id="continue-slot" />
          </div>
          <Button kind="secondary" data-action="start-new" renderIcon={Play}>
            新游戏
          </Button>
          <div className={shell.secondaryActions}>
            <Button kind="ghost" data-action="open-load" renderIcon={FolderOpen}>
              读取存档
            </Button>
            <Button kind="ghost" data-action="open-settings" renderIcon={Settings}>
              设置
            </Button>
            <Button kind="ghost" data-action="open-help">
              玩法说明
            </Button>
          </div>
        </div>
        <dl className="title-stats" aria-label="累计统计">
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
        <a className="back-link" href="index.html">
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
    <nav className="tabbar" aria-label="游戏面板">
      {panels.map(
        /** Renders one full-width panel selector. */ ([id, label, region]) => (
          <button
            key={id}
            type="button"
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
          className={`boot${boot === "leaving" ? " done" : ""}`}
          role="status"
          aria-live="polite"
        >
          <div className="boot-inner">
            <div className="spinner" aria-hidden="true" />
            <p className="font-title">正在加载游戏…</p>
          </div>
        </div>
      )}
      <TitleScreen hidden={screen !== "title"} />
      <div id="game" className="game" hidden={screen !== "game"} data-panel={panel}>
        <header id="topbar" className="topbar">
          <RegionContent id="topbar" />
        </header>
        <div className="game-grid">
          <section
            id="panel-hero"
            className="panel panel-hero"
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
          <aside className="col-right">
            <section
              id="panel-quests"
              className="panel panel-quests"
              data-panel-id="quests"
              aria-labelledby="quests-h"
            >
              <h2 id="quests-h" className="panel-title font-title">
                任务
              </h2>
              <div id="panel-quests-body">
                <RegionContent id="panel-quests-body" />
              </div>
            </section>
            <section
              id="panel-log"
              className="panel panel-log"
              data-panel-id="log"
              aria-labelledby="log-h"
            >
              <h2 id="log-h" className="panel-title font-title">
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
          className={`save-indicator${saveIndicator ? " show" : ""}`}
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
