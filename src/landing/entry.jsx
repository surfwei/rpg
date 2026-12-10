import React, { useEffect, useRef } from "react";
import { Button, Tile } from "@carbon/react";
import { createRoot } from "react-dom/client";
import "../styles/carbon.scss";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "../styles/style.css";
import gameplay from "../../docs/gameplay.png";
import { startEmbers } from "./embers.js";

/** Titles and descriptions of the game's main activities. */
const features = [
  ["创建你的英雄", "四种族、四职业、四种出身，决定你的属性、装备和能力。"],
  ["书写你的故事", "主线有四个结局，支线选择也会改变你与各个阵营的关系。"],
  ["回合制战斗", "使用职业技能和状态效果，挑战首领，并在战斗日志中查看每回合的结果。"],
  ["交易与制作", "与商人买卖物品，锻造武器和护甲，调制药剂。"],
  ["探索荒野", "走访八个地点，经历昼夜更替、随机事件和伏击。"],
  ["保存进度", "自动存档加三个手动存档位，全部保存在你的浏览器中。"],
];

/** Renders the public introduction and entry point to the game. */
function Landing() {
  /** Decorative canvas owned by this page. */
  const canvas = useRef(null);
  useEffect(
    /** Start animation only after React mounts its canvas. */ () => startEmbers(canvas.current),
    [],
  );
  return (
    <>
      <canvas id="embers" ref={canvas} aria-hidden="true" />
      <header className="landing-hero">
        <p className="title-kicker font-title">角色扮演游戏</p>
        <h1 className="title-name font-title">中世纪冒险</h1>
        <p className="landing-tag">踏入剑与阴影交织的王国，亲手书写你的命运。</p>
        <div className="landing-cta">
          <Button href="game.html">进入王国</Button>
          <Button href="https://github.com/arifaydin12/medieval-quest-rpg" kind="secondary">
            查看源码
          </Button>
        </div>
      </header>
      <main className="landing-main">
        <section className="landing-features" aria-label="游戏特色">
          {features.map(
            /** Renders a feature tile. */ ([title, detail]) => (
              <Tile as="article" key={title}>
                <h2>{title}</h2>
                <p>{detail}</p>
              </Tile>
            ),
          )}
        </section>
        <section className="landing-shot">
          <img
            src={gameplay}
            alt="游戏场景、英雄面板和任务追踪界面的原版截图"
            width="1440"
            height="900"
            loading="lazy"
          />
        </section>
      </main>
      <footer className="landing-footer">
        <p>《中世纪冒险》以 MIT 许可证开源。</p>
      </footer>
    </>
  );
}
/** React root for the landing page. */
const root = createRoot(document.getElementById("app"));
root.render(<Landing />);
