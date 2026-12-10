import { createStore } from "zustand/vanilla";

/** @typedef {{screen: 'title' | 'game', panel: string, boot: 'loading' | 'leaving' | 'ready', saveIndicator: string}} ShellState */

/** @type {import('zustand/vanilla').StoreApi<ShellState>} Transient shell state, independent of the saved campaign. */
export const shellStore = createStore(() => ({
  screen: "title",
  panel: "scene",
  boot: "loading",
  saveIndicator: "",
}));
