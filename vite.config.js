import { defineConfig } from "vite-plus";

export default defineConfig({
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
