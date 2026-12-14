import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "../styles/entry.js";
import { connectSharedSaves, isSharedSaveHost } from "./storage/shared-browser.js";
import { GameShell } from "./ui/shell.jsx";

/** Mount the game's React shell before its controller starts responding to actions. */
const root = createRoot(document.getElementById("app"));
flushSync(
  /** Mount all game landmarks before the initial refresh. */ () => root.render(<GameShell />),
);
async function startGame() {
  if (
    import.meta.env.DEV &&
    isSharedSaveHost(location.hostname) &&
    new URLSearchParams(location.search).get("storage") !== "browser"
  ) {
    await connectSharedSaves();
  }
  await import("./controller.jsx");
}
void startGame();
