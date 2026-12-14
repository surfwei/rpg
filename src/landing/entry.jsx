import React, { useEffect, useRef } from "react";
import { Button, Tile } from "@carbon/react";
import { createRoot } from "react-dom/client";
import "../styles/entry.js";
import gameplay from "../../docs/gameplay.png";
import { startEmbers } from "./embers.js";

/** Titles and descriptions of the game's main activities. */
const features = [
  ["创建你的英雄", "四种族、四职业、四种出身，决定你的属性、装备和能力。"],
  ["书写你的故事", "主线有四个结局，支线选择也会改变你与各个阵营的关系。"],
  [
    "答题回合",
    "挑选英文单词，答对词义就能攻击、施放职业技能或防御。回到营地，拼写战斗中答错的单词。",
  ],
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
      <canvas
        id="embers"
        className="pointer-events-none fixed inset-0 z-0"
        ref={canvas}
        aria-hidden="true"
      />
      <header className="relative z-1 grid min-h-78vh content-center justify-items-center px-20px pb-40px pt-60px text-center">
        <p className="title-kicker font-title text-gold uppercase">角色扮演游戏</p>
        <h1 className="title-name font-title mt-6px mx-0 mb-8px font-bold text-ink [&.title-name]:text-size-[clamp(2.6rem,10vw,5.6rem)]">
          中世纪冒险
        </h1>
        <p className="mb-30px mt-6px max-w-34ch text-ink-soft text-size-[clamp(1rem,2.4vw,1.3rem)] italic">
          踏入剑与阴影交织的王国，亲手书写你的命运。
        </p>
        <div className="landing-cta flex flex-wrap justify-center gap-14px">
          <Button href="game.html">进入王国</Button>
          <Button href="https://github.com/arifaydin12/medieval-quest-rpg" kind="secondary">
            查看源码
          </Button>
        </div>
      </header>
      <main className="relative z-1 mx-auto max-w-1100px px-20px pb-40px">
        <section
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4"
          aria-label="游戏特色"
        >
          {features.map(
            /** Renders a feature tile. */ ([title, detail]) => (
              <Tile as="article" key={title}>
                <h2 className="mb-2 text-ink text-size-lg">{title}</h2>
                <p className="text-ink-soft text-size-0.92rem">{detail}</p>
              </Tile>
            ),
          )}
        </section>
        <section className="landing-shot mt-36px">
          <img
            className="h-auto w-full"
            src={gameplay}
            alt="游戏场景、英雄面板和任务追踪界面的原版截图"
            width="1440"
            height="900"
            loading="lazy"
          />
        </section>
      </main>
      <footer className="relative z-1 px-20px pb-40px pt-24px text-center text-muted text-size-0.85rem">
        <p>《中世纪冒险》以 MIT 许可证开源。</p>
      </footer>
    </>
  );
}
/** React root for the landing page. */
const root = createRoot(document.getElementById("app"));
root.render(<Landing />);
