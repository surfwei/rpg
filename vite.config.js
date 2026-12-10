import { defineConfig } from 'vite-plus';

export default defineConfig({
    base: './',
    build: {
        rolldownOptions: {
            input: { landing: 'index.html', game: 'game.html' }
        }
    }
});
