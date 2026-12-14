import { defineConfig } from "vite-plus";
import UnoCSS from "unocss/vite";
import { localSavePlugin } from "./src/game/storage/dev-saves.js";

export default defineConfig({
  plugins: [localSavePlugin(), UnoCSS()],
  server: {
    host: "0.0.0.0",
    port: 2225,
  },
  base: "./",
  build: {
    rolldownOptions: {
      input: { landing: "index.html", game: "game.html" },
    },
  },
});
