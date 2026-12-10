import { defineConfig } from "vite-plus";
import UnoCSS from "unocss/vite";

export default defineConfig({
  plugins: [UnoCSS()],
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
