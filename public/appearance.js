/* Apply the saved preference before either page paints. */
(() => {
    /** Separate appearance from save data so both pages can load it without booting the game. */
    const key = 'mq.color-scheme';
    /** @type {HTMLMetaElement} The first-paint hint and CSS input shared by both entry pages. */
    const scheme = document.querySelector('meta[name="color-scheme"]');
    /** @type {Set<() => void>} Settings views listening for local or cross-tab preference changes. */
    const listeners = new Set();

    /** @returns {'system' | 'light' | 'dark'} The preference, independent of the current system theme. */
    const get = () => scheme.content === 'light dark' ? 'system' : scheme.content;
    /**
     * Update the document and notify open settings views.
     * @param {string | null} value Stored override or a choice from the settings form.
     */
    const apply = value => {
        /** Ignore missing or unrecognized persisted overrides. */
        const content = value === 'light' || value === 'dark' ? value : 'light dark';
        if (scheme.content === content) return;
        scheme.content = content;
        listeners.forEach(listener => listener());
    };

    try { apply(localStorage.getItem(key)); } catch { /* Storage is optional. */ }
    /** Apply preference changes made in another tab on the same origin. */
    window.addEventListener('storage', event => {
        if (event.storageArea === localStorage && (event.key === key || event.key === null)) apply(event.newValue);
    });

    window.mqAppearance = {
        get,
        /**
         * Apply a choice immediately, even if persistence is blocked.
         * @param {'system' | 'light' | 'dark'} value The selected appearance preference.
         */
        set(value) {
            apply(value);
            try {
                if (get() === 'system') localStorage.removeItem(key);
                else localStorage.setItem(key, get());
            } catch { /* Keep the applied choice for this page. */ }
        },
        /**
         * Subscribe until the view unmounts.
         * @param {() => void} listener Called after the displayed preference changes.
         * @returns {() => void} Unsubscribe from preference changes.
         */
        subscribe(listener) {
            listeners.add(listener);
            /** Release the listener when its view unmounts. */
            return () => listeners.delete(listener);
        }
    };
})();
