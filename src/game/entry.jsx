import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "../styles/entry.js";
import { GameShell } from "./ui/shell.jsx";

/** Mount the game's React shell before its controller starts responding to actions. */
const root = createRoot(document.getElementById("app"));
flushSync(
  /** Mount all game landmarks before the initial refresh. */ () => root.render(<GameShell />),
);
void import("./controller.jsx");
