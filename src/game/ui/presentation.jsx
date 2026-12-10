import React, { useRef } from "react";
import { flushSync } from "react-dom";
import { Close } from "@withicons/react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { audio } from "../audio.js";

/** @typedef {{id: string, title: import('react').ReactNode, body: import('react').ReactNode, size?: string, closable?: boolean, className?: string, onClose?: (() => void) | null, noHeader?: boolean}} DialogOptions */
/** @typedef {DialogOptions & {overlay: HTMLDialogElement | null, opener: Element | null}} DialogEntry */
/** @typedef {{id: number, msg: string, type: string, leaving: boolean}} Notification */

/** Published JSX for existing shell regions, independently subscribed by region ID. */
const regions = createStore(() => /** @type {Record<string, import('react').ReactNode>} */ ({}));
/** Transient dialog and announcement state never serialized with an adventure. */
const overlays = createStore(() => ({
  stack: /** @type {DialogEntry[]} */ ([]),
  notices: /** @type {Notification[]} */ ([]),
}));

/**
 * Publish JSX before controller actions such as focus inspect the committed region.
 * @param {Record<string, import('react').ReactNode>} content The changed region contents by ID.
 */
export function renderRegions(content) {
  flushSync(/** Commit all changed regions together. */ () => regions.setState(content));
}

/** @param {{id: string}} props The shell region's address. */
export function RegionContent({ id }) {
  return useStore(regions, (state) => state[id] ?? null);
}

/** Supported notification marks, kept decorative for the live region. */
const toastIcons = {
  success: "✔",
  error: "⚠",
  warning: "⚠",
  achievement: "🏆",
  quest: "📜",
  levelup: "★",
  info: "ℹ",
};
/** Page-local identity for notification transitions. */
let nextNotice = 0;

/** Timed game notifications shown on the topmost accessible surface. */
export const Toast = {
  /** @param {string} msg Text to announce. @param {string} [type] Visual category. */
  show(msg, type = "info") {
    /** The latest notification. */
    const notice = { id: ++nextNotice, msg, type, leaving: false };
    overlays.setState(
      /** Limit the number of simultaneous messages. */ ({ notices }) => ({
        notices: [...notices.slice(-2), notice],
      }),
    );
    setTimeout(() => {
      overlays.setState(
        /** Start the fade if this message is still mounted. */ (state) =>
          state.notices.some((item) => item.id === notice.id)
            ? {
                notices: state.notices.map((item) =>
                  item.id === notice.id ? { ...item, leaving: true } : item,
                ),
              }
            : state,
      );
      setTimeout(
        () =>
          overlays.setState(
            /** Remove the faded message. */ ({ notices }) => ({
              notices: notices.filter((item) => item.id !== notice.id),
            }),
          ),
        300,
      );
    }, 3800);
  },
};

/** Render notifications inside the modal when the root document is inert. */
function ToastRegion() {
  /** Notifications active on the current top layer. */
  const notices = useStore(overlays, (state) => state.notices);
  return (
    <div
      id="toast-root"
      className="toast-root fixed bottom-52px right-16px z-1500 flex flex-col gap-8px pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {notices.map(({ id, msg, type, leaving }) => (
        <div
          key={id}
          className={`toast flex gap-10px items-start py-10px px-14px toast-${type}${leaving ? " leaving opacity-0" : ""}`}
        >
          <span className="flex-none" aria-hidden="true">
            {toastIcons[type] ?? toastIcons.info}
          </span>
          <span>{msg}</span>
        </div>
      ))}
    </div>
  );
}

/** Keyboard controls eligible for initial dialog focus. */
const focusable =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Width limits for each dialog size. Complete utility names allow static extraction. */
const modalWidths = {
  sm: "max-w-440px",
  md: "max-w-620px",
  lg: "max-w-940px",
  xl: "max-w-1120px",
};

/** @param {{entry: DialogEntry, top: boolean}} props One entry in the native modal stack. */
function DialogView({ entry, top }) {
  /** Backdrop click requires both pointer down and up on the overlay. */
  const pressedOutside = useRef(false);
  /** Always give the native dialog a heading, even for full-bleed scenes. */
  const heading = (
    <h2
      id={`modal-title-${entry.id}`}
      className={entry.noHeader ? "sr-only" : "font-title text-gold-bright"}
    >
      {entry.title}
    </h2>
  );
  return (
    <dialog
      ref={(node) => {
        entry.overlay = node;
      }}
      className={`modal-overlay fixed inset-0 z-500 [&[open]]:grid place-items-center p-20px m-0 size-full max-w-none max-h-none overscroll-contain ${entry.className ?? ""}`}
      data-modal={entry.id}
      aria-labelledby={`modal-title-${entry.id}`}
      closedby={entry.closable ? "closerequest" : "none"}
      onCancel={(event) => {
        event.preventDefault();
        if (entry.closable) Modal.close(entry.id);
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onPointerCancel={() => {
        pressedOutside.current = false;
      }}
      onClick={(event) => {
        if (entry.closable && pressedOutside.current && event.target === event.currentTarget)
          Modal.close(entry.id);
        pressedOutside.current = false;
      }}
    >
      <div className={`modal w-full flex flex-col ${modalWidths[entry.size] ?? ""}`} tabIndex={-1}>
        {entry.noHeader ? (
          heading
        ) : (
          <header className="modal-header flex items-center justify-between gap-12px py-14px px-20px flex-none">
            {heading}
            {entry.closable && (
              <button
                type="button"
                className="icon-btn"
                data-action="close-modal"
                aria-label="关闭对话框"
              >
                <Close size={16} aria-hidden="true" />
              </button>
            )}
          </header>
        )}
        <div className="modal-body pt-18px px-20px pb-20px overflow-y-auto flex-1">
          {entry.body}
        </div>
      </div>
      {top && <ToastRegion />}
    </dialog>
  );
}

/** Render the native dialog stack and place announcements on its topmost surface. */
export function GameOverlays() {
  /** Open entries, ordered from bottom to top. */
  const stack = useStore(overlays, (state) => state.stack);
  return (
    <>
      <div id="modal-root">
        {stack.map((entry, index) => (
          <DialogView key={entry.id} entry={entry} top={index === stack.length - 1} />
        ))}
      </div>
      {!stack.length && <ToastRegion />}
    </>
  );
}

/** Native dialog commands: React renders the elements; the browser owns modality and focus. */
export const Modal = {
  /** @param {DialogOptions} options Content, identity and policy of the requested dialog. */
  open(options) {
    if (Modal.get(options.id)) Modal.close(options.id, true);
    /** @type {DialogEntry} Entry populated with its DOM ref by React. */
    const entry = {
      size: "md",
      closable: true,
      ...options,
      overlay: null,
      opener: document.activeElement,
    };
    flushSync(
      /** Mount before calling the native modal method. */ () =>
        overlays.setState(({ stack }) => ({ stack: [...stack, entry] })),
    );
    entry.overlay.showModal();
    Modal.focusFirst(entry);
    audio.play("open");
    return entry;
  },
  /** @param {string} id Stable dialog ID. */
  get(id) {
    return overlays.getState().stack.find((entry) => entry.id === id) ?? null;
  },
  /** Return the dialog that owns focus. */
  top() {
    return overlays.getState().stack.at(-1) ?? null;
  },
  /** @param {string} id Stable dialog ID. */
  isOpen(id) {
    return Modal.get(id) !== null;
  },
  /** Report whether the game shortcuts should yield to a dialog. */
  anyOpen() {
    return !!Modal.top();
  },
  /** @param {string} id Stable dialog ID. @param {import('react').ReactNode} body Next body. @param {import('react').ReactNode} [title] Next heading. */
  update(id, body, title) {
    /** The mounted dialog being refreshed. */
    const entry = Modal.get(id);
    if (!entry || (entry.body === body && (title === undefined || title === entry.title))) return;
    /** Stable scroller and active element before React reconciles the controls. */
    const content = entry.overlay.querySelector(".modal-body");
    /** Focus is only managed by the topmost dialog. */
    const active =
      entry === Modal.top() && content.contains(document.activeElement)
        ? document.activeElement
        : null;
    /** Controller focus identity for a replaced element. */
    const key = active?.dataset.focusKey;
    /** Keep the dialog scroller at its current logical position. */
    const scroll = content.scrollTop;
    entry.body = body;
    if (title !== undefined) entry.title = title;
    flushSync(
      /** Refresh React output while retaining dialog element identity. */ () =>
        overlays.setState(({ stack }) => ({ stack: stack.slice() })),
    );
    content.scrollTop = scroll;
    if (
      active &&
      (!content.contains(active) || active.matches(":disabled") || active.closest("[hidden]"))
    ) {
      /** Prefer the replacement for the same action before falling back to the first control. */
      const replacement =
        key && content.querySelector(`[data-focus-key="${CSS.escape(key)}"]:not(:disabled)`);
      if (replacement) replacement.focus({ preventScroll: true });
      else Modal.focusFirst(entry, false);
    }
  },
  /** @param {DialogEntry} entry Mounted dialog. @param {boolean} [preferBody] Prefer its first body control. */
  focusFirst(entry, preferBody = true) {
    /** Dialog panel used as the final fallback. */
    const panel = entry.overlay.querySelector(".modal");
    /** Game actions rendered inside the panel body. */
    const body = panel.querySelector(".modal-body");
    /** @param {HTMLElement} node Possible focus target. */
    const visible = (node) =>
      node.tabIndex >= 0 && !node.closest("[hidden]") && !node.matches(":disabled");
    /** First usable option in the caller's preferred order. */
    const target =
      Array.from(body.querySelectorAll("[data-autofocus]")).find(visible) ||
      (preferBody && Array.from(body.querySelectorAll(focusable)).find(visible)) ||
      Array.from(panel.querySelectorAll(focusable)).find(visible) ||
      panel;
    target.focus({ preventScroll: true });
  },
  /** @param {string} id Stable dialog ID. @param {boolean} [silent] Suppress the close callback on transitions. */
  close(id, silent = false) {
    /** Dialog and opener captured before React unmounts the ref. */
    const entry = Modal.get(id);
    if (!entry) return;
    entry.overlay.close();
    flushSync(
      /** Remove before callbacks that may synchronously open another dialog. */ () =>
        overlays.setState(({ stack }) => ({ stack: stack.filter((item) => item !== entry) })),
    );
    if (!silent) entry.onClose?.();
    /** Restore focus when the browser could not return it to the previous control. */
    const next = Modal.top();
    if (next && !next.overlay.contains(document.activeElement)) Modal.focusFirst(next);
    else if (!next && !silent && !entry.opener?.isConnected)
      document.querySelector("[data-focus-fallback]")?.focus({ preventScroll: true });
  },
  /** Dismiss all dialogs during an explicit screen transition. */
  closeAll() {
    while (Modal.top()) Modal.close(Modal.top().id, true);
  },
};
