import { defineConfig, presetWind3 } from "unocss";

export default defineConfig({
  presets: [presetWind3({ preflight: false })],
  theme: {
    colors: {
      bg: "var(--bg)",
      panel: "var(--panel)",
      "panel-2": "var(--panel-2)",
      "panel-3": "var(--panel-3)",
      line: "var(--line)",
      "line-strong": "var(--line-strong)",
      ink: "var(--ink)",
      "ink-soft": "var(--ink-soft)",
      muted: "var(--muted)",
      gold: "var(--gold)",
      "gold-bright": "var(--gold-bright)",
      green: { DEFAULT: "var(--green)" },
    },
  },
});
