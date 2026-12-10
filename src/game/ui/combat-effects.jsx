import React, { useLayoutEffect, useRef } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/** Transient combat playback, independent of the already-resolved fight state. */
const effects = createStore(() => ({ log: [], floats: [], shakes: {} }));
/** Monotonic identity so timers for a closed encounter cannot clear a later one. */
let sequence = 0;

/** Playback commands consumed by the combat controller. */
export const CombatEffects = {
  /** Clear the previous encounter before the next is mounted. */
  reset() {
    effects.setState(effects.getInitialState());
  },
  /** @param {string} text One combat transcript entry. @param {string} [type] Semantic emphasis. */
  log(text, type = "info") {
    effects.setState(
      /** Append the beat to the transcript. */ ({ log }) => ({
        log: [...log, { id: ++sequence, text, type }],
      }),
    );
  },
  /** @param {string} target Fighter side. @param {string} text Floating value. @param {string} cls Animation class. */
  float(target, text, cls) {
    /** Visual cue kept until its animation completes. */
    const cue = {
      id: ++sequence,
      target,
      text,
      cls,
      drift: `${Math.round((Math.random() - 0.5) * 40)}px`,
    };
    effects.setState(
      /** Add the cue without mutating the last rendered list. */ ({ floats }) => ({
        floats: [...floats, cue],
      }),
    );
    setTimeout(
      () =>
        effects.setState(
          /** Ignore timers from previously closed encounters. */ (state) =>
            state.floats.includes(cue)
              ? { floats: state.floats.filter((item) => item !== cue) }
              : state,
        ),
      1200,
    );
  },
  /** @param {string} target The portrait whose shake should restart. */
  shake(target) {
    effects.setState(
      /** A new animation identity restarts only this portrait. */ ({ shakes }) => ({
        shakes: { ...shakes, [target]: ++sequence },
      }),
    );
  },
};

/** The chronological combat transcript, announced as new lines arrive. */
export function CombatLog() {
  /** Mounted scroll container. */
  const container = useRef(null);
  /** Current transcript entries. */
  const log = useStore(effects, (state) => state.log);
  useLayoutEffect(
    /** Keep the newest beat visible after React commits it. */ () => {
      if (container.current) container.current.scrollTop = container.current.scrollHeight;
    },
    [log],
  );
  return (
    <div
      ref={container}
      className="combat-log h-150px overflow-y-auto py-10px px-14px mb-14px"
      id="combat-log"
      role="log"
      aria-live="polite"
      aria-label="战斗日志"
    >
      {log.map((line) => (
        <p
          key={line.id}
          className={`log-${line.type}${line.type === "crit" ? " font-semibold" : line.type === "muted" ? " italic" : ""} py-2px px-0`}
        >
          {line.text}
        </p>
      ))}
    </div>
  );
}

/** @param {{side: string, children: import('react').ReactNode}} props Fighter side and portrait art. */
export function FighterPortrait({ side, children }) {
  /** Animation identity scoped to this portrait. */
  const shake = useStore(effects, (state) => state.shakes[side]);
  return (
    <div
      key={shake}
      className={`fighter-portrait${shake ? " shake" : ""} size-112px rounded-50% grid place-items-center`}
      id={`portrait-${side}`}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

/** @param {{side: string}} props Fighter whose combat cues appear here. */
export function FloatingValues({ side }) {
  /** Values still animating on either fighter. */
  const floats = useStore(effects, (state) => state.floats);
  return (
    <div
      className="float-layer absolute inset-0 pointer-events-none overflow-visible"
      id={`float-${side}`}
      aria-hidden="true"
    >
      {floats.map((cue) =>
        cue.target === side ? (
          <span
            key={cue.id}
            className={`float-num absolute left-50% top-30px font-bold z-5 ${cue.cls}`}
            style={{ "--dx": cue.drift }}
          >
            {cue.text}
          </span>
        ) : null,
      )}
    </div>
  );
}
