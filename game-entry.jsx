import React from 'react';
import { Button } from '@carbon/react';
import { FolderOpen, Play, Settings } from '@withicons/react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import './carbon.scss';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import './style.css';
import shell from './game-shell.module.css';

/** Panel keys, labels, and region IDs used by the mobile navigation. */
const panels = [['scene', '地点', 'scene'], ['hero', '英雄', 'panel-hero'], ['quests', '任务', 'panel-quests'], ['log', '日志', 'panel-log']];

/** Renders the start menu and its lifetime statistics. */
function TitleScreen() {
    return <main id="title-screen" className="title-screen">
        <div className={shell.titleCard}>
            <p className="title-kicker font-title">角色扮演游戏</p>
            <h1 className="title-name font-title">中世纪冒险</h1>
            <p className="title-tag">踏入剑与阴影交织的王国，亲手书写你的命运。</p>
            <div className={shell.menu}>
                <div id="continue-slot" className={shell.continueSlot}/>
                <Button kind="secondary" data-action="start-new" renderIcon={Play}>新游戏</Button>
                <div className={shell.secondaryActions}>
                    <Button kind="ghost" data-action="open-load" renderIcon={FolderOpen}>读取存档</Button>
                    <Button kind="ghost" data-action="open-settings" renderIcon={Settings}>设置</Button>
                    <Button kind="ghost" data-action="open-help">玩法说明</Button>
                </div>
            </div>
            <dl className="title-stats" aria-label="累计统计">
                <div><dt>游戏时长</dt><dd id="stat-playtime"/></div>
                <div><dt>已完成任务</dt><dd id="stat-quests"/></div>
                <div><dt>成就</dt><dd id="stat-achievements"/></div>
            </dl>
            <a className="back-link" href="index.html">← 返回首页</a>
        </div>
    </main>;
}

/** Renders the initial panel selector; the controller changes the active panel. */
function PanelNavigation() {
    return <nav className="tabbar" aria-label="游戏面板">
        {panels.map(/** Renders one full-width panel selector. */ ([id, label, region]) =>
            <button key={id} type="button" data-action="panel" data-panel={id} aria-controls={region} aria-pressed={id === 'scene'}>{label}</button>)}
    </nav>;
}

/** Renders landmarks and mounts for view content owned by the game controller. */
function GameShell() {
    return <>
        <a className="skip-link" href="#scene">跳到游戏内容</a>
        <div id="boot" className="boot" role="status" aria-live="polite">
            <div className="boot-inner"><div className="spinner" aria-hidden="true"/><p className="font-title">正在加载游戏…</p></div>
        </div>
        <TitleScreen/>
        <div id="game" className="game" hidden data-panel="scene">
            <header id="topbar" className="topbar"/>
            <div className="game-grid">
                <section id="panel-hero" className="panel panel-hero" data-panel-id="hero" aria-label="英雄"/>
                <main id="scene" className="panel panel-scene" data-panel-id="scene" aria-label="当前地点"/>
                <aside className="col-right">
                    <section id="panel-quests" className="panel panel-quests" data-panel-id="quests" aria-labelledby="quests-h">
                        <h2 id="quests-h" className="panel-title font-title">任务</h2><div id="panel-quests-body"/>
                    </section>
                    <section id="panel-log" className="panel panel-log" data-panel-id="log" aria-labelledby="log-h">
                        <h2 id="log-h" className="panel-title font-title">冒险日志</h2><div id="panel-log-body"/>
                    </section>
                </aside>
            </div>
            <PanelNavigation/>
            <div id="save-indicator" className="save-indicator" role="status" aria-live="polite"/>
        </div>
        <div id="modal-root"/>
        <div id="toast-root" className="toast-root" role="status" aria-live="polite"/>
    </>;
}

/** React root for the lifetime of the game page. */
const root = createRoot(document.getElementById('app'));
flushSync(/** Mounts the shell before the controller resolves its DOM hosts. */ () => root.render(<GameShell/>));
void import('./main.js');
