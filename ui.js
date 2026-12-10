/* Medieval Quest's React rendering adapter, dialogs, notifications and screen views. */
import { cloneElement, createElement, isValidElement, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Button, Checkbox, Select, SelectItem, TextInput } from '@carbon/react';
import { Backpack, BookOpen, Close, Hammer, Map as MapIcon, Menu, Save, User, Volume, VolumeOff } from '@withicons/react';
import { useSetState } from 'ahooks';
import parse, { attributesToProps, domToReact } from 'html-react-parser';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn.js';
import { DATA } from './gamedata.js';
import { audio } from './audio.js';
import { Bag, Crafting, Economy, Game, Hero, Quests, Rep, Store, Util, World } from './system.js';

/** Escapes text interpolated into internally authored templates. */
const esc = Util.escape;
/** URLs that have finished loading at least once. */
export const ImageCache = new Set();
/** @type {WeakMap<Element, import('react-dom/client').Root>} React roots owned by this module. */
const roots = new WeakMap();

/** App controls use WithIcons while adventure art and item glyphs keep their game identity. */
const controlIcons = { map: MapIcon, bag: Backpack, craft: Hammer, journal: BookOpen, hero: User, save: Save, menu: Menu, sound: Volume, muted: VolumeOff };

/** Keep the current location's image visible once loaded, without inline script attributes. */
function SceneImage({ src, className, ...props }) {
    /** Whether the browser has resolved the current image. */
    const [loaded, setLoaded] = useState(() => ImageCache.has(src));
    return createElement('img', {
        ...props, src, className: `${className}${loaded ? ' loaded' : ''}`,
        /** Mark a successfully loaded location image as cached and visible. */
        onLoad: () => { ImageCache.add(src); setLoaded(true); },
        /** Reveal the image area when a load fails so the skeleton does not persist. */
        onError: () => setLoaded(true)
    });
}

/** Turn authored markup into React elements without assigning HTML to the DOM. */
const markupOptions = {
    /** Upgrade ordinary action buttons and the character-name field to Carbon. */
    replace(node) {
        if (node.type !== 'tag') return;
        /** The parsed, trusted template attributes. */
        const { attribs } = node;
        if (node.name === 'span' && attribs['data-ui-icon']) {
            return createElement('span', { className: 'ui-icon', 'aria-hidden': true },
                createElement(controlIcons[attribs['data-ui-icon']], { size: 18 }));
        }
        /** Existing game styling and layout hooks. */
        const classes = attribs.class?.split(/\s+/) ?? [];
        if (node.name === 'button' && classes.includes('btn')) {
            /** Carbon's variant mirrors the button's intent. */
            const kind = classes.includes('btn-danger') ? 'danger' : classes.includes('btn-gold') ? 'primary' :
                classes.includes('btn-ghost') ? 'ghost' : 'secondary';
            return createElement(Button, {
                ...attributesToProps(attribs), kind,
                size: classes.includes('btn-small') ? 'sm' : 'md'
            }, domToReact(node.children, markupOptions));
        }
        if (node.name === 'input' && attribs.id === 'hero-name') {
            /** The controller reads this uncontrolled value and explicitly replaces it for Random. */
            const { value, ...inputAttrs } = attribs;
            return createElement(TextInput, {
                ...attributesToProps(inputAttrs, 'input'), defaultValue: value, labelText: '英雄名字', hideLabel: true
            });
        }
        if (node.name === 'img' && classes.includes('scene-img')) {
            return createElement(SceneImage, { ...attributesToProps(attribs), key: attribs.src });
        }
    },
    /** Keep keyed game rows and actions stable when neighbors are added or removed. */
    transform(element, node) {
        if (!isValidElement(element) || !node.attribs) return element;
        /** Explicit identity is required for rows and for buttons with shared selectors. */
        const attrs = node.attribs;
        /** Dynamic controls otherwise fall back to their delegated action identity. */
        const key = attrs['data-react-key'] || attrs.id || attrs['data-focus-key'] ||
            (attrs['data-action'] && `${attrs['data-action']}:${attrs['data-id'] ?? attrs['data-npc'] ?? attrs['data-slot'] ?? attrs['data-tab'] ?? attrs['data-filter'] ?? ''}`);
        return key ? cloneElement(element, { key }) : element;
    }
};

/**
 * Synchronously render a React node or an internally authored template into a shell host.
 * @param {Element} host Dedicated region with no other React-managed children.
 * @param {import('react').ReactNode} markup React content or template source.
 * @returns {void}
 */
export function renderMarkup(host, markup) {
    /** The host's root remains stable across controller renders. */
    let root = roots.get(host);
    if (!root) { root = createRoot(host); roots.set(host, root); }
    /** Resolve templates to elements before committing, so focus can be managed immediately. */
    const tree = typeof markup === 'string' ? parse(markup, markupOptions) : markup;
    flushSync(() => root.render(tree));
}

/** @typedef {{id: string, title: string, body: import('react').ReactNode, size?: string, closable?: boolean, className?: string, onClose?: (() => void) | null, noHeader?: boolean}} DialogOptions */
/** @typedef {DialogOptions & {overlay: HTMLDialogElement, host: HTMLDivElement, opener: Element | null}} DialogEntry */
/** Controls that can receive initial focus within a modal. */
const focusable = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Discovered game toasts stay above the top-layer dialog and in its accessibility tree. */
const toastIcons = { success: '✔', error: '⚠', quest: '📜', achievement: '🏆', info: 'ℹ', levelup: '⭐' };

/** Timed React notifications, moving as a unit between the shell and the top dialog. */
export const Toast = {
    /** @type {HTMLDivElement | null} Private host, independent of shell and dialog React ownership. */
    layer: null,
    /** @type {{id: number, msg: string, type: string, leaving: boolean}[]} Visible notifications. */
    items: [],
    /** Monotonic notification identity. */
    sequence: 0,

    /** Attach the notification host to the visible, non-inert layer. */
    relocate() {
        /** The active dialog, if any, takes precedence over the shell's toast region. */
        const overlay = Modal.top()?.overlay;
        /** The destination inherits positioning from the fixed toast class. */
        const parent = overlay ?? document.getElementById('toast-root');
        if (!parent) return;
        if (!Toast.layer) Toast.layer = document.createElement('div');
        Toast.layer.className = overlay ? 'toast-root' : '';
        Toast.layer.style.display = overlay ? '' : 'contents';
        if (overlay) Toast.layer.setAttribute('role', 'status');
        else Toast.layer.removeAttribute('role');
        if (Toast.layer.parentNode !== parent) parent.append(Toast.layer);
    },

    /** Render the existing toast styling with text children, not HTML. */
    render() {
        if (!Toast.layer) return;
        renderMarkup(Toast.layer, Toast.items.map(({ id, msg, type, leaving }) =>
            createElement('div', { key: id, className: `toast toast-${type}${leaving ? ' leaving' : ''}` },
                createElement('span', { className: 'toast-icon', 'aria-hidden': true }, toastIcons[type] ?? toastIcons.info),
                createElement('span', null, msg))));
    },

    /**
     * Announce a short notification, retaining only the three latest messages.
     * @param {string} msg Plain message text.
     * @param {string} [type] Visual notification category.
     */
    show(msg, type = 'info') {
        Toast.relocate();
        /** Animation and identity are local to this notification. */
        const item = { id: ++Toast.sequence, msg, type, leaving: false };
        Toast.items.push(item);
        if (Toast.items.length > 3) Toast.items.shift();
        Toast.render();
        setTimeout(() => {
            if (!Toast.items.includes(item)) return;
            item.leaving = true;
            Toast.render();
            setTimeout(() => {
                Toast.items = Toast.items.filter(current => current !== item);
                Toast.render();
            }, 300);
        }, 3800);
    }
};

/** Stacked native dialogs with React content and synchronous focus restoration after view updates. */
export const Modal = {
    /** @type {DialogEntry[]} Open dialogs, bottom to top. */
    stack: [],

    /**
     * Mount a dialog and let the browser make everything outside it inert.
     * @param {DialogOptions} options Dialog content and dismissal policy.
     * @returns {DialogEntry} The open dialog and its associated host.
     */
    open({ id, title, body, size = 'md', closable = true, className = '', onClose = null, noHeader = false }) {
        if (Modal.get(id)) Modal.close(id, true);
        /** Native dialog host remains outside the React tree it contains. */
        const overlay = document.createElement('dialog');
        /** Dedicated host isolates the dialog content from the movable toast layer. */
        const host = document.createElement('div');
        host.style.display = 'contents';
        overlay.className = `modal-overlay ${className}`;
        overlay.dataset.modal = id;
        overlay.setAttribute('aria-labelledby', `modal-title-${id}`);
        overlay.setAttribute('closedby', closable ? 'closerequest' : 'none');
        overlay.append(host);
        /** Retain rendering state; the browser remembers the opening focus target. */
        const entry = { id, title, body, size, overlay, host, closable, onClose, noHeader, opener: document.activeElement };
        overlay.addEventListener('cancel', event => {
            event.preventDefault();
            if (closable) Modal.close(id);
        });
        if (closable) {
            /** Light dismiss requires both the press and release to occur on the overlay. */
            let pressedOutside = false;
            overlay.addEventListener('pointerdown', event => { pressedOutside = event.target === overlay || event.target === host; });
            overlay.addEventListener('pointercancel', () => { pressedOutside = false; });
            overlay.addEventListener('click', event => {
                if (pressedOutside && (event.target === overlay || event.target === host)) Modal.close(id);
                pressedOutside = false;
            });
        }
        document.getElementById('modal-root').append(overlay);
        Modal.stack.push(entry);
        Modal.render(entry);
        /** Select the body's preferred control for native initial focus. */
        const target = Modal.firstControl(entry);
        target.setAttribute('autofocus', '');
        overlay.showModal();
        target.removeAttribute('autofocus');
        Toast.relocate();
        audio.play('open');
        return entry;
    },

    /** Find the dialog with this stable game ID. */
    get(id) { return Modal.stack.find(entry => entry.id === id) ?? null; },

    /** Return the highest open dialog. */
    top() { return Modal.stack.at(-1) ?? null; },

    /** Report whether the named dialog is open. */
    isOpen(id) { return Modal.get(id) !== null; },

    /** Report whether global game shortcuts should yield to a dialog. */
    anyOpen() { return Modal.stack.length > 0; },

    /** Render the header and body together while keeping their DOM identity. */
    render(entry) {
        /** The heading may contain trusted inline styling, such as an NPC subtitle. */
        const header = entry.noHeader ? null : createElement('header', { className: 'modal-header' },
            createElement('h2', { id: `modal-title-${entry.id}`, className: 'font-title' }, parse(entry.title, markupOptions)),
            entry.closable && createElement('button', {
                type: 'button', className: 'icon-btn', 'data-action': 'close-modal', 'aria-label': '关闭对话框'
            }, createElement(Close, { size: 16, 'aria-hidden': true })));
        /** Resolving the template here keeps the dialog itself React-owned. */
        const body = typeof entry.body === 'string' ? parse(entry.body, markupOptions) : entry.body;
        renderMarkup(entry.host, createElement('div', { className: `modal modal-${entry.size}`, tabIndex: -1 },
            header, createElement('div', { className: 'modal-body' }, body)));
    },

    /** Replace dialog contents without resetting its scroll or displacing a surviving focused control. */
    update(id, body, title) {
        /** A closed view does not need rendering. */
        const entry = Modal.get(id);
        if (!entry || (entry.body === body && (title === undefined || title === entry.title))) return;
        /** The modal body keeps a stable React identity across updates. */
        const content = entry.overlay.querySelector('.modal-body');
        /** Remember whether a focused child was replaced or disabled. */
        const active = document.activeElement;
        /** Do not move focus into a lower stacked dialog. */
        const hadFocus = entry === Modal.top() && content.contains(active);
        /** Stable controller focus identity, distinct from React's implicit positional keys. */
        const key = hadFocus ? active.dataset.focusKey : null;
        /** Restore scroll if a rendered view changes the body's height. */
        const scroll = content.scrollTop;
        entry.body = body;
        if (title !== undefined) entry.title = title;
        Modal.render(entry);
        content.scrollTop = scroll;
        if (hadFocus && (!content.contains(active) || active.matches(':disabled') || active.closest('[hidden]'))) {
            /** Reuse the same logical action whenever it still exists in the new view. */
            const target = key && content.querySelector(`[data-focus-key="${CSS.escape(key)}"]:not(:disabled)`);
            if (target) target.focus({ preventScroll: true });
            else Modal.focusFirst(entry, false);
        }
    },

    /** Choose an explicit target first, then a visible action or the dialog content itself. */
    firstControl(entry, preferBody = true) {
        /** The rendered panel excludes the decorative, click-to-dismiss backdrop. */
        const panel = entry.overlay.querySelector('.modal');
        /** Exclude hidden item pickers and currently unavailable actions. */
        const visible = node => node.tabIndex >= 0 && !node.closest('[hidden]') && !node.matches(':disabled');
        /** Prefer semantic controls within the body instead of the header's dismiss button. */
        const body = panel.querySelector('.modal-body');
        return Array.from(body.querySelectorAll('[data-autofocus]')).find(visible)
            || (preferBody && Array.from(body.querySelectorAll(focusable)).find(visible))
            || Array.from(panel.querySelectorAll(focusable)).find(visible) || panel;
    },

    /** Move focus into newly presented dialog content without moving the scroll position. */
    focusFirst(entry, preferBody = true) {
        Modal.firstControl(entry, preferBody).focus({ preventScroll: true });
    },

    /** Dismiss by ID; silent transitions suppress the close callback but retain native focus return. */
    close(id, silent = false) {
        /** Only open dialogs have roots or native top-layer entries to remove. */
        const index = Modal.stack.findIndex(entry => entry.id === id);
        if (index < 0) return;
        /** Remove before callbacks, which may synchronously open another dialog. */
        const [entry] = Modal.stack.splice(index, 1);
        entry.overlay.close();
        Toast.relocate();
        roots.get(entry.host).unmount();
        roots.delete(entry.host);
        entry.overlay.remove();
        if (!silent) entry.onClose?.();
        /** If the browser cannot return to a removed invoker, focus the still-visible view. */
        const next = Modal.top();
        if (next && !next.overlay.contains(document.activeElement)) Modal.focusFirst(next);
        else if (!next && !silent && !entry.opener?.isConnected) {
            document.querySelector('[data-focus-fallback]')?.focus({ preventScroll: true });
        }
    },

    /** Dismiss all dialogs during an explicit screen transition. */
    closeAll() {
        while (Modal.stack.length) Modal.close(Modal.top().id, true);
    }
};

/* ---------------------------------------------------------------------------
   Small builders
   --------------------------------------------------------------------------- */

/** Reusable game-view fragments and presentation-only formatting. */
export const View = {
    /** Display an amount with a decorative coin and accessible unit. */
    gold(n) { return `<span class="gold">${n}<span class="coin" aria-hidden="true">●</span><span class="sr-only"> 枚金币</span></span>`; },

    /** Render an item's image or emblem with its rarity styling. */
    itemIcon(item, cls = '') {
        if (item.image) return `<span class="item-icon has-img ${cls} rarity-${item.rarity}"><img src="${item.image}" alt="" loading="lazy" width="48" height="48"></span>`;
        return `<span class="item-icon ${cls} rarity-${item.rarity}" aria-hidden="true">${item.icon}</span>`;
    },

    /** Format weapon damage, armour, bonuses and requirements. */
    statLine(item) {
        /** Stat segments joined only after the applicable values are known. */
        const parts = [];
        if (item.type === 'weapon') parts.push(`伤害 ${item.damage[0]}–${item.damage[1]}`, `受${DATA.STATS[item.scale].short}加成`);
        if (item.armor) parts.push(`护甲 ${item.armor}`);
        if (item.bonus) parts.push(Object.keys(item.bonus).map(k => `+${item.bonus[k]} ${DATA.STATS[k].short}`).join('、'));
        if (item.req) parts.push('需求：' + Object.keys(item.req).map(k => `${DATA.STATS[k].short} ${item.req[k]}`).join('、'));
        return parts.join(' · ');
    },

    /** Build a labeled resource bar with a percentage fill. */
    bar(label, value, max, cls) {
        /** Fill width constrained to the available space. */
        const pct = max > 0 ? Math.round(Util.clamp(value / max, 0, 1) * 100) : 0;
        return `<div class="bar ${cls}" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}">
            <div class="bar-fill" style="width:${pct}%"></div>
            <span class="bar-text">${label} ${value}/${max}</span>
        </div>`;
    },

    /** Format the in-game time and day independently of the device clock. */
    clockText() {
        /** World-clock day, hour, minute and named period. */
        const c = World.clock();
        return `第 ${c.day} 天 · ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')} · ${c.period}`;
    },

    /** Render explanatory content for an empty panel. */
    emptyState(icon, title, text) {
        return `<div class="empty-state"><div class="empty-icon" aria-hidden="true">${icon}</div><h3>${title}</h3><p>${text}</p></div>`;
    },

    /** Show the progress and completion state of a quest objective. */
    objectiveLine(questId, index) {
        /** Objective definition for the relevant quest and step. */
        const obj = DATA.quests[questId].objectives[index];
        /** Amount needed to complete this objective. */
        const need = Quests.objectiveNeeded(obj);
        /** Progress currently recorded for the hero. */
        const have = Quests.objectiveProgress(questId, index);
        /** Whether the objective's progress meets its target. */
        const done = have >= need;
        /** Counter shown only for multi-unit objectives. */
        const progress = need > 1 ? ` <span class="obj-count">${have}/${need}</span>` : '';
        return `<li class="${done ? 'done' : ''}"><span class="check" aria-hidden="true">${done ? '✔' : '○'}</span><span>${esc(obj.text)}${progress}<span class="sr-only">${done ? '（已完成）' : ''}</span></span></li>`;
    },

    /** Format a compact summary of XP, gold and item rewards. */
    rewardLine(reward) {
        /** Reward segments for the values actually present. */
        const parts = [];
        if (reward.xp) parts.push(`${reward.xp} 经验值`);
        if (reward.gold) parts.push(`${reward.gold} 金币`);
        (reward.items || []).forEach(([id, qty]) => parts.push(`${DATA.items[id].name}${qty > 1 ? ' ×' + qty : ''}`));
        return parts.join(' · ');
    }
};

/* ---------------------------------------------------------------------------
   Game screen builders
   --------------------------------------------------------------------------- */

/**
 * Render the settings form using Carbon controls with local, immediately reflected edits.
 * @param {{onSetting: (key: string, value: number | string | boolean) => void}} props Settings persistence callback.
 * @returns {import('react').ReactElement} The settings form.
 */
function SettingsForm({ onSetting }) {
    /** A snapshot for the lifetime of this settings dialog. */
    const [settings, setSettings] = useSetState(() => ({ ...Game.settings }));
    /** The display preference applies immediately across both game pages. */
    const appearance = useSyncExternalStore(window.mqAppearance.subscribe, window.mqAppearance.get);
    /** Update the field before handing the new value to the controller for persistence. */
    const change = (key, value) => { setSettings({ [key]: value }); onSetting(key, value); };
    /** Build a labeled slider and expose its current percentage. */
    const volume = (id, key, label, outputId) => createElement('div', { className: 'field' },
        createElement('label', { htmlFor: id }, label,
            createElement('output', { id: outputId, htmlFor: id }, `${Math.round(settings[key] * 100)}%`)),
        createElement('input', {
            id, type: 'range', min: 0, max: 1, step: 0.05, value: settings[key],
            /** Save the slider's numeric value. */
            onChange: event => change(key, Number(event.currentTarget.value))
        }));
    /** Create a controlled Carbon checkbox using its native checked state. */
    const check = (id, key, labelText) => createElement('div', { className: 'field check' },
        createElement(Checkbox, {
            id, labelText, checked: settings[key],
            /** Persist the checkbox's native checked state. */
            onChange: event => change(key, event.currentTarget.checked)
        }));
    return createElement('form', { className: 'settings-form', 'data-form': 'settings', /** Keep settings interactions from navigating or submitting the page. */ onSubmit: event => event.preventDefault() },
        createElement('div', { className: 'field' },
            createElement(Select, {
                id: 'set-color-scheme', labelText: '外观', value: appearance,
                /** Persist the preferred display theme independently of game rules. */
                onChange: event => window.mqAppearance.set(event.currentTarget.value)
            },
            createElement(SelectItem, { value: 'system', text: '跟随系统' }),
            createElement(SelectItem, { value: 'light', text: '浅色' }),
            createElement(SelectItem, { value: 'dark', text: '深色' }))),
        volume('set-music', 'musicVolume', '音乐音量', 'out-music'),
        volume('set-sfx', 'sfxVolume', '音效音量', 'out-sfx'),
        createElement('div', { className: 'field' },
            createElement(Select, {
                id: 'set-diff', labelText: '难度', value: settings.difficulty,
                'aria-describedby': 'diff-hint', /** Persist the selected difficulty key. */ onChange: event => change('difficulty', event.currentTarget.value)
            }, Object.entries(DATA.DIFFICULTY).map(([value, { name }]) =>
                createElement(SelectItem, { key: value, value, text: name }))),
            createElement('small', { className: 'muted', id: 'diff-hint' },
                `${DATA.DIFFICULTY[settings.difficulty].hint} 难度变更将在下一场战斗生效。`)),
        check('set-auto', 'autoSave', '在重要事件后自动保存'),
        check('set-motion', 'reduceMotion', '减少动画效果'),
        createElement('hr'),
        createElement(Button, { type: 'button', kind: 'danger', className: 'btn btn-danger', 'data-action': 'erase-data' }, '清除所有存档和设置'));
}

/** Build each game region from the current rules and controller state. */
export const Screens = {
    /** Build the play HUD, utility controls and sound toggle. */
    topbar() {
        /** Hero supplying gold and unspent points to the HUD. */
        const hero = Game.state.hero;
        /** Extra indication when an attribute point can be spent. */
        const unspent = hero.points > 0 ? `<span class="badge" aria-hidden="true">${hero.points}</span>` : '';
        /** Build a HUD control with its shortcut and accessible name. */
        const btn = (action, icon, label, key) =>
            `<button class="top-btn" data-action="${action}" aria-label="${label}${key ? '（' + key + '）' : ''}" title="${label}${key ? '（' + key + '）' : ''}"><span data-ui-icon="${icon}"></span><span class="top-btn-label">${label}</span></button>`;
        return `
            <div class="brand font-title" aria-hidden="true"><span class="brand-mark">⚜</span> 中世纪冒险</div>
            <div class="hud-chips">
                <div class="hud-chip" title="金币"><span aria-hidden="true">🪙</span> <b>${hero.gold}</b><span class="sr-only"> 枚金币</span></div>
                <div class="hud-chip hud-time" title="当前时间"><span aria-hidden="true">🕒</span> ${View.clockText()}</div>
            </div>
            <div class="top-actions">
                ${btn('open-map', 'map', '地图', 'M')}
                ${btn('open-inventory', 'bag', '背包', 'I')}
                ${btn('open-craft', 'craft', '制作', 'K')}
                ${btn('open-journal', 'journal', '任务日志', 'J')}
                <button class="top-btn" data-action="open-character" aria-label="角色（C）${hero.points ? `，有 ${hero.points} 点属性点可分配` : ''}" title="角色（C）"><span data-ui-icon="hero"></span><span class="top-btn-label">角色</span>${unspent}</button>
                ${btn('open-save', 'save', '保存', 'S')}
                <button class="top-btn" data-action="toggle-mute" aria-label="静音" aria-pressed="${audio.muted}" title="切换静音"><span data-ui-icon="${audio.muted ? 'muted' : 'sound'}"></span></button>
                ${btn('open-menu', 'menu', '菜单', '')}
            </div>`;
    },

    /** Render the hero's quick-reference stats and equipment. */
    heroPanel() {
        /** Current hero, including base attributes and equipped item IDs. */
        const hero = Game.state.hero;
        /** Effective attributes with gear bonuses included. */
        const attrs = Hero.attrs();
        /** Ancestry and class definitions for the hero identity card. */
        const race = DATA.races[hero.race], cls = DATA.classes[hero.cls];
        /** XP threshold for the next level, if one exists. */
        const next = Hero.xpToNext();
        /** XP at the current level to display progress within this level. */
        const xpFloor = Hero.xpForLevel(hero.level);
        /** Active weapon used for the damage preview. */
        const weapon = Hero.weapon();
        /** One slot preview for each equipment position. */
        const slots = Object.keys(DATA.EQUIPMENT_SLOTS).map(slot => {
            /** Item ID occupying this equipment position, if any. */
            const id = hero.equipment[slot];
            /** Item definition and display metadata for the occupied slot. */
            const item = id && DATA.items[id];
            return `<div class="mini-slot" title="${item ? esc(item.name) : DATA.EQUIPMENT_SLOTS[slot].name + '（未装备）'}">${item ? View.itemIcon(item, 'sm') : `<span class="slot-empty" aria-hidden="true">${DATA.EQUIPMENT_SLOTS[slot].icon}</span>`}<span class="sr-only">${DATA.EQUIPMENT_SLOTS[slot].name}：${item ? esc(item.name) : '未装备'}</span></div>`;
        }).join('');
        /** Attribute abbreviations and gear-adjusted values for the summary. */
        const attrRows = Object.keys(DATA.STATS).map(k => {
            /** Base and effective points for this attribute. */
            const base = hero.attrs[k], total = attrs[k];
            return `<li><span title="${DATA.STATS[k].name}">${DATA.STATS[k].short}</span><b class="${total > base ? 'buffed' : ''}">${total}</b></li>`;
        }).join('');
        return `
            <div class="hero-card">
                <div class="medallion" aria-hidden="true">${cls.icon}</div>
                <div class="hero-id">
                    <h2 class="font-title hero-name">${esc(hero.name)}</h2>
                    <p class="hero-sub">${hero.level} 级${race.name}${cls.name}</p>
                </div>
            </div>
            ${View.bar('生命值', hero.hp, Hero.maxHp(), 'bar-hp')}
            ${next ? View.bar('经验值', hero.xp - xpFloor, next - xpFloor, 'bar-xp') : '<div class="max-level">已达到最高等级</div>'}
            <ul class="attr-list" aria-label="属性">${attrRows}</ul>
            <dl class="derived">
                <div><dt>护甲</dt><dd>${Hero.armor()}</dd></div>
                <div><dt>武器伤害</dt><dd>${weapon.damage[0]}–${weapon.damage[1]}</dd></div>
                <div><dt>暴击率</dt><dd>${Math.round(Hero.critChance() * 100)}%</dd></div>
            </dl>
            <div class="mini-slots" aria-label="装备">${slots}</div>
            ${hero.points > 0 ? `<button class="btn btn-gold btn-block" data-action="open-character">★ 分配属性点（${hero.points} 点）</button>` : ''}`;
    },

    /** Show open quests, prioritizing the main story. */
    questTracker() {
        /** Quests that remain active or ready to hand in. */
        const open = Object.keys(Game.state.quests).filter(id => Quests.isOpen(id));
        open.sort((a, b) => (DATA.quests[a].type === 'main' ? 0 : 1) - (DATA.quests[b].type === 'main' ? 0 : 1));
        if (!open.length) return View.emptyState('📜', '暂无进行中的任务', '和埃瑟尔加德的居民交谈，看看谁需要你的帮助。');
        return open.map(id => {
            /** Definition for the tracked quest. */
            const q = DATA.quests[id];
            /** Whether to show a turn-in prompt instead of objective progress. */
            const ready = Quests.status(id) === 'ready';
            return `<article class="tracker-quest ${q.type}" data-react-key="${id}">
                <h4><span class="tag tag-${q.type}">${q.type === 'main' ? '主线' : '支线'}</span> ${esc(q.title)}</h4>
                ${ready ? `<p class="ready-note">可以向${esc(DATA.npcs[q.turnIn].name)}交付任务。</p>`
                    : `<ul class="objectives">${q.objectives.map((o, i) => View.objectiveLine(id, i)).join('')}</ul>`}
            </article>`;
        }).join('');
    },

    /** Show the newest chronicle entries in reverse time order. */
    chronicle() {
        /** Recent log entries selected without mutating game history. */
        const entries = Game.state.log.slice(-14).reverse();
        if (!entries.length) return View.emptyState('🕯️', '冒险纪事尚未落笔', '你的冒险经历会记在这里。');
        return `<ol class="log-list">${entries.map(e => {
            /** One-based day for the game's elapsed-minute timestamp. */
            const day = Math.floor(e.t / 1440) + 1;
            /** Zero-padded hour within the game day. */
            const hh = String(Math.floor((e.t % 1440) / 60)).padStart(2, '0');
            /** Zero-padded minute within the hour. */
            const mm = String(e.t % 60).padStart(2, '0');
            return `<li class="log-${e.type}"><time>第 ${day} 天 ${hh}:${mm}</time> ${esc(e.msg)}</li>`;
        }).join('')}</ol>`;
    },

    /** Determine the most relevant quest marker for an NPC. */
    npcMarker(npcId) {
        if (Quests.readyAt(npcId).length) return { mark: '?', label: '可交付任务', cls: 'ready' };
        if (Quests.offeredBy(npcId).length) return { mark: '!', label: '有任务可接', cls: 'offer' };
        /** Whether an active quest still requires speaking to this NPC. */
        const awaited = Object.keys(Game.state.quests).some(id => Quests.isActive(id)
            && DATA.quests[id].objectives.some((o, i) => o.type === 'talk' && o.npc === npcId && !Quests.objectiveDone(id, i)));
        if (awaited) return { mark: '!', label: '正在等你', cls: 'offer' };
        return null;
    },

    /** Describe an action's visible costs or purpose. */
    actionMeta(action) {
        if (action.type === 'rest') return `${World.restCost()} 金币 · ${action.hours} 小时`;
        if (action.type === 'camp') return `${action.hours} 小时 · 恢复 40% 生命值`;
        if (action.type === 'craft') return '工坊';
        if (action.type === 'shop') return '买卖物品';
        if (action.hours) return `${action.hours} 小时`;
        return '';
    },

    /** Build the current location's art, people, actions and travel shortcut. */
    scene() {
        /** World state points to the active location. */
        const world = Game.state.world;
        /** Display and action configuration for this location. */
        const loc = DATA.locations[world.location];
        /** Whether night changes presentation and encounter danger. */
        const night = World.isNight();
        /** Talk controls for NPCs available at this location. */
        const npcCards = (loc.npcs || []).map(id => {
            /** The NPC represented by this card. */
            const npc = DATA.npcs[id];
            /** Quest marker and accessible hint for the NPC. */
            const marker = Screens.npcMarker(id);
            /** Portrait asset or decorative NPC emblem. */
            const portrait = npc.portrait
                ? `<img src="${npc.portrait}" alt="" width="64" height="64">`
                : `<span class="npc-emoji" aria-hidden="true">${npc.icon}</span>`;
            return `<button class="npc-card" data-action="talk" data-npc="${id}" aria-label="与${esc(npc.name)}交谈${marker ? '（' + marker.label + '）' : ''}">
                <span class="npc-portrait">${portrait}</span>
                <span class="npc-text"><b>${esc(npc.name)}</b><small>${esc(npc.title)}</small></span>
                ${marker ? `<span class="npc-marker ${marker.cls}" aria-hidden="true">${marker.mark}</span>` : ''}
            </button>`;
        }).join('');

        /** Local actions other than NPC conversation. */
        const actions = loc.actions.filter(a => a.type !== 'talk').map(a => {
            /** Availability, explanatory hint and glyph for this action. */
            let disabled = false, hint = Screens.actionMeta(a), icon = a.icon;
            /** Default glyphs for action types without a custom icon. */
            const defaults = { shop: '🛒', rest: '🛏️', camp: '⛺', forage: '🌿', fight: '⚔️', explore: '🧭', boss: '💀' };
            if (a.type === 'craft') icon = DATA.STATIONS[a.id === 'forge' ? 'forge' : 'alchemy'].icon;
            icon = icon || defaults[a.type] || '⚡';
            if (a.type === 'boss') {
                /** Quest gate controlling visibility or availability of this fight. */
                const req = World.questRequirementMet(a);
                if (req.hidden) return '';
                if (!req.ok) { disabled = true; hint = req.reason; }
            }
            if (a.type === 'rest' && Game.state.hero.gold < World.restCost()) { hint = `${World.restCost()} 金币（金币不足）`; disabled = true; }
            return `<button class="action-btn ${a.type === 'boss' ? 'danger' : ''}" data-action="location-action" data-id="${a.id}" ${disabled ? 'disabled' : ''}>
                <span class="action-icon" aria-hidden="true">${icon}</span>
                <span class="action-text"><b>${esc(a.label)}</b><small>${esc(hint)}</small></span>
            </button>`;
        }).join('');

        /** Wilderness warning that includes time-of-day danger. */
        const wildNote = loc.region === 'wild'
            ? `<p class="scene-warning" role="note">⚠ 荒野：敌人随时可能发动袭击。${night ? '夜幕已降临，敌人在黑暗中攻击更猛烈。' : ''}</p>` : '';

        return `
            <div class="scene-hero">
                <div class="skeleton" aria-hidden="true"></div>
                <img class="scene-img" src="${loc.image}" alt="">
                <div class="scene-shade ${night ? 'night' : ''}"></div>
                <div class="scene-title">
                    <span class="scene-kicker">${loc.region === 'city' ? '埃瑟尔加德' : '荒野'} · ${World.clock().period}</span>
                    <h1 class="font-title" tabindex="-1" data-focus-fallback>${loc.icon} ${esc(loc.name)}</h1>
                </div>
            </div>
            <p class="scene-desc">${esc(loc.description)}</p>
            ${wildNote}
            ${npcCards ? `<h3 class="section-label">人物</h3><div class="npc-row">${npcCards}</div>` : ''}
            <h3 class="section-label">你要做什么？</h3>
            <div class="action-grid">${actions}
                <button class="action-btn travel" data-action="open-map"><span class="action-icon" aria-hidden="true">🗺️</span><span class="action-text"><b>旅行</b><small>打开世界地图</small></span></button>
            </div>`;
    },

    /* ---- Character creation ---- */

    /** Render the accessible progression through character creation. */
    creationSteps(step) {
        /** Labels in the wizard's progression order. */
        const names = ['名字与种族', '职业', '出身', '确认'];
        return `<ol class="steps" aria-label="创建进度">${names.map((n, i) =>
            `<li class="${i + 1 === step ? 'current' : ''} ${i + 1 < step ? 'done' : ''}" ${i + 1 === step ? 'aria-current="step"' : ''}><span class="step-num">${i + 1}</span><span class="step-name">${n}</span></li>`).join('')}</ol>`;
    },

    /** Calculate the draft hero's attributes, resources and starting gear. */
    previewAttrs(choice) {
        /** Race, class and background selected in the draft. */
        const r = DATA.races[choice.race], c = DATA.classes[choice.cls], b = DATA.backgrounds[choice.background];
        /** Starting attributes after ancestry, class and background are applied. */
        const attrs = {};
        Object.keys(DATA.STATS).forEach(k => { attrs[k] = DATA.BASE_ATTRIBUTE + (r.stats[k] || 0) + (c.stats[k] || 0) + (b.stats[k] || 0); });
        /** Maximum health for the draft hero. */
        const hp = 12 + attrs.con * 2 + 5 + c.hp;
        /** Combine ancestry and background modifiers. */
        const mods = { armor: 0, energy: 0 };
        [r.mods, b.mods].forEach(m => Object.keys(m || {}).forEach(k => { mods[k] = (mods[k] || 0) + m[k]; }));
        /** Weapon issued by the selected class. */
        const weapon = DATA.items[c.start.weapon];
        /** Armour from starting gear and passive modifiers. */
        const startArmor = ['head', 'chest'].reduce((sum, s) => sum + (c.start[s] ? (DATA.items[c.start[s]].armor || 0) : 0), 0) + mods.armor;
        return { attrs, hp, energy: c.energy + (mods.energy || 0) + Math.floor(attrs.int / 4), armor: startArmor, weapon, gold: b.gold };
    },

    /** Render a keyboard-selectable character creation option. */
    optionCard(group, id, icon, name, desc, extra, selected) {
        return `<button type="button" class="option-card ${selected ? 'selected' : ''}" role="radio" tabindex="${selected ? 0 : -1}" aria-checked="${selected}" data-action="pick-${group}" data-id="${id}" data-focus-key="${group}-${id}">
            <span class="option-icon" aria-hidden="true">${icon}</span>
            <span class="option-body"><b class="font-title">${name}</b><span>${desc}</span>${extra ? `<em>${extra}</em>` : ''}</span>
        </button>`;
    },

    /** Build the current step's fields and review details. */
    creationStep(step, choice, error) {
        /** Content for the active creation step. */
        let body = '';
        if (step === 1) {
            body = `
                <div class="form-row">
                    <label for="hero-name">英雄名字</label>
                    <div class="input-row">
                        <input id="hero-name" type="text" maxlength="20" autocomplete="off" spellcheck="false" placeholder="例如：艾拉·风语" value="${esc(choice.name)}" data-autofocus ${error ? 'aria-invalid="true" aria-describedby="name-error"' : ''}>
                        <button type="button" class="btn btn-ghost" data-action="random-name">🎲 随机取名</button>
                    </div>
                    <p id="name-error" class="form-error" role="alert">${error ? esc(error) : ''}</p>
                </div>
                <h3 class="section-label">选择你的种族</h3>
                <div class="option-grid" role="radiogroup" aria-label="种族">
                    ${Object.values(DATA.races).map(r => Screens.optionCard('race', r.id, r.icon, r.name, r.description,
                        `${Object.keys(r.stats).map(k => `${r.stats[k] > 0 ? '+' : ''}${r.stats[k]} ${DATA.STATS[k].short}`).join('、')} · ${r.trait.name}：${r.trait.text}`, choice.race === r.id)).join('')}
                </div>`;
        } else if (step === 2) {
            body = `<h3 class="section-label">选择你的职业</h3>
                <div class="option-grid" role="radiogroup" aria-label="职业">
                    ${Object.values(DATA.classes).map(c => Screens.optionCard('cls', c.id, c.icon, c.name, c.description,
                        `${c.ability.name}（${c.ability.cost} 点能量）：${c.ability.text}`, choice.cls === c.id)).join('')}
                </div>`;
        } else if (step === 3) {
            body = `<h3 class="section-label">选择你的出身</h3>
                <div class="option-grid" role="radiogroup" aria-label="出身">
                    ${Object.values(DATA.backgrounds).map(b => Screens.optionCard('background', b.id, b.icon, b.name, b.description,
                        `${b.perk.name}：${b.perk.text} · 初始金币 ${b.gold} 枚`, choice.background === b.id)).join('')}
                </div>`;
        } else {
            /** Reviewed race, class and background definitions. */
            const r = DATA.races[choice.race], c = DATA.classes[choice.cls], b = DATA.backgrounds[choice.background];
            /** Calculated preview of reviewed attributes and equipment. */
            const p = Screens.previewAttrs(choice);
            body = `
                <div class="review-card">
                    <div class="medallion big" aria-hidden="true">${c.icon}</div>
                    <div>
                        <h3 class="font-title">${esc(choice.name)}</h3>
                        <p>${r.name}${c.name} · ${b.name}</p>
                        <p class="muted">${r.trait.name}：${r.trait.text}<br>${b.perk.name}：${b.perk.text}<br>${c.ability.name}：${c.ability.text}</p>
                    </div>
                </div>
                <p class="muted review-gear">初始装备：${esc(p.weapon.name)}${c.start.chest ? '、' + esc(DATA.items[c.start.chest].name) : ''}${c.start.head ? '、' + esc(DATA.items[c.start.head].name) : ''} · 初始金币：${p.gold} 枚</p>`;
        }
        return body;
    },

    /** Render the live summary alongside the creation choices. */
    creationPreview(choice) {
        /** Derived attributes and resources for the current draft. */
        const p = Screens.previewAttrs(choice);
        /** Attribute values with labels for wide and narrow layouts. */
        const rows = Object.keys(DATA.STATS).map(k => `<li><span><span class="long">${DATA.STATS[k].name}</span><span class="short">${DATA.STATS[k].short}</span></span><b>${p.attrs[k]}</b></li>`).join('');
        return `<h3 class="section-label">你的英雄</h3>
            <div class="preview-head"><span class="medallion" aria-hidden="true">${DATA.classes[choice.cls].icon}</span>
                <div><b>${esc(choice.name || '无名英雄')}</b><small>${DATA.races[choice.race].name}${DATA.classes[choice.cls].name}</small></div></div>
            <ul class="preview-attrs">${rows}</ul>
            <dl class="derived">
                <div><dt>生命值</dt><dd>${p.hp}</dd></div>
                <div><dt>能量</dt><dd>${p.energy}</dd></div>
                <div><dt>护甲</dt><dd>${p.armor}</dd></div>
            </dl>
            <p class="muted small">每升一级，可自由分配 ${DATA.POINTS_PER_LEVEL} 点属性点。</p>`;
    },

    /* ---- Inventory and character ---- */

    /** Show equipped gear and the selected backpack category. */
    inventory(filter = 'all') {
        /** Hero whose equipment, inventory and currency are displayed. */
        const hero = Game.state.hero;
        /** Equipment rows for each wearable slot. */
        const slots = Object.keys(DATA.EQUIPMENT_SLOTS).map(slot => {
            /** Item ID currently worn in this position. */
            const id = hero.equipment[slot];
            /** Item displayed in the current equipment row, if present. */
            const item = id && DATA.items[id];
            return `<li class="equip-slot ${item ? '' : 'empty'}">
                <span class="slot-name">${DATA.EQUIPMENT_SLOTS[slot].icon} ${DATA.EQUIPMENT_SLOTS[slot].name}</span>
                ${item ? `<div class="equip-item">${View.itemIcon(item)}<span class="item-info"><b class="rarity-text-${item.rarity}">${esc(item.name)}</b><small>${View.statLine(item)}</small></span>
                    <button class="btn btn-small" data-action="unequip" data-slot="${slot}" data-focus-key="unequip-${slot}">卸下</button></div>`
                    : '<span class="muted">未装备</span>'}
            </li>`;
        }).join('');

        /** Match an item to the selected backpack category. */
        const groups = {
            /** Include items of every category. */
            all: () => true,
            /** Include weapon, armour and trinket items. */
            gear: i => ['weapon', 'armor', 'trinket'].includes(i.type),
            /** Include consumable items. */
            consumable: i => i.type === 'consumable',
            /** Include crafting materials and miscellaneous loot. */
            materials: i => i.type === 'material' || i.type === 'junk',
            /** Include quest items. */
            quest: i => i.type === 'quest'
        };
        /** Visible labels for the filter controls. */
        const filterNames = { all: '全部', gear: '装备', consumable: '消耗品', materials: '材料', quest: '任务物品' };
        /** Backpack entries eligible for the current category. */
        const entries = Bag.list().filter(e => groups[filter](e.item));
        /** Filter controls and their pressed states. */
        const tabs = Object.keys(filterNames).map(f => `<button class="chip ${f === filter ? 'active' : ''}" data-action="inv-filter" data-filter="${f}" aria-pressed="${f === filter}">${filterNames[f]}</button>`).join('');

        /** Backpack rows with quantity, gear stats and permitted actions. */
        const rows = entries.map(({ item, qty }) => {
            /** Available interaction controls for this item. */
            let buttons = '';
            if (item.type === 'weapon' || item.type === 'armor' || item.type === 'trinket') {
                /** Hero attribute requirements for equipping this item. */
                const req = Hero.meetsRequirements(item);
                buttons = `<button class="btn btn-small" data-action="equip" data-id="${item.id}" data-focus-key="equip-${item.id}" ${req.ok ? '' : `title="需求：${req.missing.join('、')}"`}>装备${req.ok ? '' : `（${req.missing.join('、')}）`}</button>`;
            } else if (item.type === 'consumable' && !item.combatOnly && item.effect.heal) {
                buttons = `<button class="btn btn-small" data-action="use-item" data-id="${item.id}" data-focus-key="use-${item.id}">使用</button>`;
            }
            return `<li class="bag-row" data-react-key="${item.id}">
                ${View.itemIcon(item)}
                <span class="item-info"><b class="rarity-text-${item.rarity}">${esc(item.name)}${qty > 1 ? ` <span class="qty">×${qty}</span>` : ''}</b>
                <small>${View.statLine(item) || esc(item.desc)}</small>
                ${View.statLine(item) ? `<small class="muted">${esc(item.desc)}</small>` : ''}</span>
                <span class="row-actions">${buttons}</span>
            </li>`;
        }).join('');

        return `<div class="inventory-layout">
            <section aria-labelledby="equip-h"><h3 id="equip-h" class="section-label">装备</h3><ul class="equip-list">${slots}</ul>
                <dl class="derived tight">
                    <div><dt>护甲</dt><dd>${Hero.armor()}</dd></div>
                    <div><dt>武器伤害</dt><dd>${Hero.weapon().damage[0]}–${Hero.weapon().damage[1]}</dd></div>
                    <div><dt>金币</dt><dd>${hero.gold}</dd></div>
                </dl></section>
            <section aria-labelledby="bag-h"><h3 id="bag-h" class="section-label">背包</h3>
                <div class="chips" role="group" aria-label="筛选物品">${tabs}</div>
                ${rows ? `<ul class="bag-list">${rows}</ul>` : View.emptyState('🎒', '没有物品', filter === 'all' ? '你的背包是空的。去找商人买点东西，或出门探索吧。' : '这个类别下没有物品。')}
            </section></div>`;
    },

    /** Render the character sheet, reputation and lifetime achievements. */
    character() {
        /** Hero whose character sheet is displayed. */
        const hero = Game.state.hero;
        /** Effective attributes after bonuses. */
        const attrs = Hero.attrs();
        /** Race, class and background used for identity and traits. */
        const race = DATA.races[hero.race], cls = DATA.classes[hero.cls], bg = DATA.backgrounds[hero.background];
        /** XP required to reach the next level, if one remains. */
        const next = Hero.xpToNext();
        /** Attribute controls enabled only when points are available. */
        const rows = Object.keys(DATA.STATS).map(k => `<li class="attr-row">
            <span class="attr-name"><b>${DATA.STATS[k].name}</b><small>${DATA.STATS[k].hint}</small></span>
            <span class="attr-value">${attrs[k]}${attrs[k] > hero.attrs[k] ? `<small class="buffed">（装备 +${attrs[k] - hero.attrs[k]}）</small>` : ''}</span>
            <button class="icon-btn plus" data-action="spend-point" data-attr="${k}" data-focus-key="plus-${k}" aria-label="提高${DATA.STATS[k].name}" ${hero.points > 0 ? '' : 'disabled'}>+</button>
        </li>`).join('');
        /** Faction standing summaries and their indicators. */
        const rep = Object.keys(DATA.FACTIONS).map(f => {
            /** Current signed reputation with this faction. */
            const v = Rep.value(f);
            /** Convert the signed range into a percentage across the meter. */
            const pct = (v + 100) / 2;
            return `<li class="rep-row"><span><b>${DATA.FACTIONS[f].icon} ${DATA.FACTIONS[f].name}</b><small>${DATA.FACTIONS[f].description}</small></span>
                <span class="rep-meter" role="img" aria-label="${Rep.title(v)}，${v}"><span class="rep-fill ${v < 0 ? 'neg' : 'pos'}" style="width:${pct}%"></span><span class="rep-mid"></span></span>
                <b class="rep-title">${Rep.title(v)}（${v}）</b></li>`;
        }).join('');
        /** Achievement rows shown regardless of completion. */
        const achievements = Object.keys(DATA.achievements).map(id => {
            /** The achievement's title, icon and criterion. */
            const a = DATA.achievements[id];
            /** Whether the achievement is already unlocked. */
            const got = Game.state.achievements[id];
            return `<li class="ach ${got ? 'got' : ''}"><span class="ach-icon" aria-hidden="true">${got ? a.icon : '🔒'}</span><span class="ach-text"><b>${a.name}</b><small>${a.text}</small></span><span class="sr-only">${got ? '已解锁' : '未解锁'}</span></li>`;
        }).join('');
        /** Journey counters shown in the chronicle summary. */
        const s = Game.state.stats;
        /** Whole minutes spent on this hero's journey. */
        const mins = Math.floor(Game.state.playSeconds / 60);
        return `<div class="char-layout">
            <section>
                <div class="hero-card">
                    <div class="medallion big" aria-hidden="true">${cls.icon}</div>
                    <div class="hero-id"><h3 class="font-title">${esc(hero.name)}</h3>
                    <p>${hero.level} 级${race.name}${cls.name}</p><p class="muted">${bg.name}</p></div>
                </div>
                ${next ? View.bar('经验值', hero.xp, next, 'bar-xp') : '<div class="max-level">已达到最高等级</div>'}
                ${View.bar('生命值', hero.hp, Hero.maxHp(), 'bar-hp')}
                <h3 class="section-label">属性 ${hero.points ? `<span class="points-badge">${hero.points} 点可分配</span>` : ''}</h3>
                <ul class="attr-table">${rows}</ul>
                <h3 class="section-label">特质</h3>
                <ul class="trait-list"><li><b>${race.trait.name}</b> ${race.trait.text}</li><li><b>${bg.perk.name}</b> ${bg.perk.text}</li><li><b>${cls.ability.name}</b> ${cls.ability.text}</li></ul>
            </section>
            <section>
                <h3 class="section-label">声望</h3><ul class="rep-list">${rep}</ul>
                <h3 class="section-label">成就（${Object.keys(Game.state.achievements).length}/${Object.keys(DATA.achievements).length}）</h3>
                <ul class="ach-list">${achievements}</ul>
                <h3 class="section-label">冒险纪事</h3>
                <dl class="derived tight"><div><dt>击败敌人</dt><dd>${s.totalKills}</dd></div><div><dt>制作物品</dt><dd>${s.crafted}</dd></div><div><dt>完成任务</dt><dd>${Quests.completedCount()}</dd></div><div><dt>游玩时间</dt><dd>${mins} 分钟</dd></div></dl>
            </section></div>`;
    },

    /** Render active or completed quests for the chosen tab. */
    journal(tab = 'active') {
        /** Quest IDs eligible for this side of the journal. */
        const ids = Object.keys(Game.state.quests).filter(id => tab === 'active' ? Quests.isOpen(id) : Quests.isCompleted(id));
        ids.sort((a, b) => (DATA.quests[a].type === 'main' ? 0 : 1) - (DATA.quests[b].type === 'main' ? 0 : 1));
        /** Tab controls labeled and linked to the current quest panel. */
        const tabs = [['active', '进行中'], ['completed', '已完成']].map(([k, n]) =>
            `<button class="tab ${k === tab ? 'active' : ''}" id="journal-tab-${k}" role="tab" tabindex="${k === tab ? 0 : -1}" aria-controls="journal-tabpanel" aria-selected="${k === tab}" data-action="journal-tab" data-tab="${k}">${n}</button>`).join('');
        /** Summaries and objectives for the current journal tab. */
        const cards = ids.map(id => {
            /** Authored text, requirements and objectives for this quest. */
            const q = DATA.quests[id];
            /** Persisted progress and completion state for this quest. */
            const entry = Quests.entry(id);
            /** Whether to show the completed outcome rather than objectives. */
            const done = entry.state === 'completed';
            /** Ending label chosen during a completed hand-in, if applicable. */
            const choice = done && entry.choice && q.choices ? q.choices.find(c => c.id === entry.choice) : null;
            /** NPC who can accept the completed objectives. */
            const turnIn = DATA.npcs[q.turnIn];
            /** Location name used to direct the hero to the hand-in. */
            const where = DATA.locations[turnIn.location].name;
            return `<article class="quest-card ${q.type}">
                <header><h3 class="font-title">${esc(q.title)}</h3><span class="tag tag-${q.type}">${q.type === 'main' ? '主线任务' : '支线任务'}</span></header>
                <p class="quest-summary">${esc(q.summary)}</p>
                ${done ? `<p class="muted">已完成${choice ? '：' + esc(choice.label) : ''}。</p>`
                    : `<ul class="objectives">${q.objectives.map((o, i) => View.objectiveLine(id, i)).join('')}</ul>
                    <p class="muted small">${entry.state === 'ready' ? '<b class="ready-note">可交付</b> · ' : ''}交付对象：${esc(turnIn.name)}（${esc(where)}）。</p>`}
            </article>`;
        }).join('');
        return `<div class="tabs" role="tablist" aria-label="任务状态">${tabs}</div>
            <div class="quest-list" id="journal-tabpanel" role="tabpanel" aria-labelledby="journal-tab-${tab}">${cards || View.emptyState(tab === 'active' ? '📜' : '🏅', tab === 'active' ? '暂无进行中的任务' : '尚未完成任何任务', tab === 'active' ? '和埃瑟尔加德的居民交谈，看看谁需要你的帮助。' : '完成的任务会记录在这里。')}</div>`;
    },

    /** Render the realm map and each destination's travel cost and status. */
    map() {
        /** World location and prior visits for the destination list. */
        const world = Game.state.world;
        /** Destination actions listed in world-map order. */
        const cards = DATA.LOCATION_ORDER.map(id => {
            /** Destination being described by this card. */
            const loc = DATA.locations[id];
            /** Whether the hero is already at this location. */
            const here = id === world.location;
            /** Estimated travel duration from the hero's current location. */
            const hours = World.travelHours(world.location, id);
            /** Whether the hero has previously visited the destination. */
            const visited = world.visited[id];
            return `<li><button class="dest-card ${here ? 'here' : ''}" data-action="travel" data-id="${id}" data-focus-key="travel-${id}" ${here ? 'disabled aria-current="location"' : ''}>
                <span class="dest-icon" aria-hidden="true">${loc.icon}</span>
                <span class="dest-text"><b>${esc(loc.name)}</b><small>${esc(loc.summary)}</small></span>
                <span class="dest-meta">${here ? '当前位置' : `${hours} 小时`}${loc.region === 'wild' && !here ? '<span class="danger-tag">⚠ 危险</span>' : ''}${!visited ? '<span class="new-tag">未探索</span>' : ''}</span>
            </button></li>`;
        }).join('');
        return `<div class="map-layout">
            <figure class="map-figure"><img src="images/scenes/world-map.jpg" alt="埃瑟尔加德王国的手绘地图，标有埃瑟尔加德城、大铁匠铺、低语森林、霜牙群峰和蛇河。" width="1600" height="873"><figcaption>埃瑟尔加德王国</figcaption></figure>
            <section><h3 class="section-label">目的地</h3>
            <p class="muted small">在城内走动需要一小时。前往荒野要走好几个小时，抵达时可能遭遇伏击${World.isNight() ? '，夜里更要当心' : ''}。</p>
            <ul class="dest-list">${cards}</ul></section></div>`;
    },

    /** Render the merchant, applicable discount, balance and active stock list. */
    shop(shopId, tab = 'buy') {
        /** Shop configuration for the selected merchant. */
        const shop = DATA.shops[shopId];
        /** NPC represented in the shop header. */
        const npc = DATA.npcs[shop.npc];
        /** Hero whose gold constrains purchases. */
        const hero = Game.state.hero;
        /** Percentage discount earned through reputation. */
        const disc = Math.round(Economy.discount(shopId) * 100);
        /** Buy and Sell controls associated with the active panel. */
        const tabs = [['buy', '购买'], ['sell', '出售']].map(([k, n]) =>
            `<button class="tab ${k === tab ? 'active' : ''}" id="shop-tab-${k}" role="tab" tabindex="${k === tab ? 0 : -1}" aria-controls="shop-tabpanel" aria-selected="${k === tab}" data-action="shop-tab" data-tab="${k}">${n}</button>`).join('');
        /** The buyable or sellable inventory rows for this tab. */
        let rows = '';
        if (tab === 'buy') {
            rows = shop.stock.map(id => {
                /** Item available in the merchant's stock. */
                const item = DATA.items[id];
                /** Purchase cost with the merchant's current discount. */
                const price = Economy.buyPrice(id, shopId);
                /** Whether the hero has enough gold to buy this item. */
                const afford = hero.gold >= price;
                return `<li class="shop-row" data-react-key="${id}">${View.itemIcon(item)}
                    <span class="item-info"><b class="rarity-text-${item.rarity}">${esc(item.name)}</b><small>${View.statLine(item) || esc(item.desc)}</small>${View.statLine(item) ? `<small class="muted">${esc(item.desc)}</small>` : ''}
                    ${Bag.count(id) ? `<small class="owned">已拥有 ${Bag.count(id)} 件</small>` : ''}</span>
                    <span class="row-actions"><span class="price ${afford ? '' : 'poor'}">${View.gold(price)}</span>
                    <button class="btn btn-small btn-gold" data-action="buy" data-id="${id}" data-focus-key="buy-${id}" ${afford ? '' : 'disabled'} aria-label="购买${esc(item.name)}，价格 ${price} 枚金币">购买</button></span></li>`;
            }).join('');
        } else {
            /** Backpack entries the merchant may buy from the hero. */
            const sellable = Bag.list().filter(e => Economy.sellable(e.item.id));
            rows = sellable.map(({ item, qty }) => {
                /** Amount the merchant will pay for this item. */
                const price = Economy.sellPrice(item.id, shopId);
                return `<li class="shop-row" data-react-key="${item.id}">${View.itemIcon(item)}
                    <span class="item-info"><b class="rarity-text-${item.rarity}">${esc(item.name)}${qty > 1 ? ` <span class="qty">×${qty}</span>` : ''}</b><small>${View.statLine(item) || esc(item.desc)}</small></span>
                    <span class="row-actions"><span class="price">${View.gold(price)}</span>
                    <button class="btn btn-small" data-action="sell" data-id="${item.id}" data-focus-key="sell-${item.id}" aria-label="出售${esc(item.name)}，可得 ${price} 枚金币">出售</button></span></li>`;
            }).join('');
            if (!rows) rows = `<li>${View.emptyState('💼', '没有可出售的物品', '任务物品和已穿戴的装备无法出售。通过探索和战斗可获得战利品。')}</li>`;
        }
        return `<div class="shop-head">
                ${npc.portrait ? `<img class="shop-portrait" src="${npc.portrait}" alt="" width="72" height="72">` : `<span class="medallion big" aria-hidden="true">${npc.icon}</span>`}
                <div class="shop-quote"><b>${esc(npc.name)}</b><p>${esc(shop.quote)}</p>${disc ? `<small class="buffed">凭你的声望，购买商品可省 ${disc}%。</small>` : ''}</div>
                <div class="shop-gold" aria-live="polite">${View.gold(hero.gold)}</div>
            </div>
            <div class="tabs" role="tablist" aria-label="买卖选项">${tabs}</div>
            <div id="shop-tabpanel" role="tabpanel" aria-labelledby="shop-tab-${tab}"><ul class="shop-list">${rows}</ul></div>`;
    },

    /** Render recipes, station availability and remaining ingredient requirements. */
    craft() {
        /** Crafting stations accessible at the current location. */
        const stations = Crafting.stationsHere();
        /** Availability message listing stations or directing the player to one. */
        const header = stations.length
            ? `<p class="station-note">这里可用的设施：${stations.map(s => `${DATA.STATIONS[s].icon} ${DATA.STATIONS[s].name}`).join('、')}。</p>`
            : `<p class="station-note warn">这里没有制作设施。请前往${esc(DATA.locations.forge.name)}，或找一张炼金台。</p>`;
        /** Recipes and their current item and eligibility details. */
        const rows = Object.values(DATA.recipes).map(r => {
            /** Item produced by this recipe. */
            const item = DATA.items[r.result];
            /** Whether crafting is possible and what requirement is missing. */
            const status = Crafting.status(r.id);
            /** Material progress indicators for this recipe. */
            const mats = Object.keys(r.materials).map(id => {
                /** Quantity owned and required for the current material. */
                const have = Bag.count(id), need = r.materials[id];
                return `<span class="mat ${have >= need ? 'ok' : 'low'}">${DATA.items[id].icon} ${DATA.items[id].name} ${have}/${need}</span>`;
            }).join('');
            return `<li class="recipe">${View.itemIcon(item)}
                <span class="item-info"><b class="rarity-text-${item.rarity}">${esc(item.name)}</b><small>${View.statLine(item) || esc(item.desc)}</small>
                <span class="mats">${mats}</span><small class="muted">${DATA.STATIONS[r.station].icon} ${DATA.STATIONS[r.station].name}</small></span>
                <span class="row-actions"><button class="btn btn-small btn-gold" data-action="craft" data-id="${r.id}" data-focus-key="craft-${r.id}" ${status.ok ? '' : 'disabled'}>${status.ok ? '制作' : esc(status.reason)}</button></span></li>`;
        }).join('');
        return `${header}<ul class="recipe-list">${rows}</ul>`;
    },

    /** Present savable or loadable slots without changing record format. */
    saveSlots(mode) {
        /** Include autosave only in the load picker. */
        const slots = Store.listSlots().filter(s => mode === 'load' || s.slot !== 'auto');
        return `<ul class="slot-list">${slots.map(({ slot, record }) => {
            /** Distinguish the autosave from numbered manual slots. */
            const label = slot === 'auto' ? '自动存档' : `存档 ${slot}`;
            if (!record) {
                return `<li class="slot empty"><div class="slot-info"><b>${label}</b><small>空</small></div>
                    ${mode === 'save' ? `<button class="btn btn-small btn-gold" data-action="save-slot" data-slot="${slot}" data-focus-key="slot-${slot}">保存到此处</button>` : ''}</li>`;
            }
            /** Hero and world metadata displayed without loading the save. */
            const s = record.summary;
            /** Preserve the existing local, 24-hour display without changing the saved timestamp. */
            const when = dayjs(record.savedAt).locale('zh-cn').format('YYYY年MMMD日 HH:mm');
            /** Location name recorded when the game was saved. */
            const locName = DATA.locations[s.location] ? DATA.locations[s.location].name : '未知地点';
            /** Saved class and ancestry used in the hero summary. */
            const cls = DATA.classes[s.cls], race = DATA.races[s.race];
            return `<li class="slot"><span class="medallion" aria-hidden="true">${cls ? cls.icon : '?'}</span>
                <div class="slot-info"><b>${label}：${esc(s.name)}</b>
                <small>${s.level} 级${race ? race.name : ''}${cls ? cls.name : ''} · 第 ${s.day} 天 · ${esc(locName)}</small>
                <small class="muted">${when} · 已游玩 ${Math.floor(s.playSeconds / 60)} 分钟</small></div>
                <div class="slot-actions">
                    ${mode === 'save' ? `<button class="btn btn-small btn-gold" data-action="save-slot" data-slot="${slot}" data-focus-key="slot-${slot}">覆盖</button>`
                        : `<button class="btn btn-small btn-gold" data-action="load-slot" data-slot="${slot}" data-focus-key="slot-${slot}">读取</button>`}
                    ${slot !== 'auto' ? `<button class="btn btn-small btn-danger" data-action="delete-slot" data-slot="${slot}" aria-label="删除${label}">删除</button>` : ''}
                </div></li>`;
        }).join('')}</ul>`;
    },

    /** Create the interactive settings form and route persisted changes to the controller. */
    settings(onSetting) {
        return createElement(SettingsForm, { onSetting });
    },

    /** Present gameplay explanations and keyboard shortcuts. */
    help() {
        return `<div class="help">
            <h3 class="section-label">玩法说明</h3>
            <ul>
                <li><b>探索：</b>不同地点有不同的行动可选。探索、狩猎和采集都会花费时间，也可能触发战斗或事件。</li>
                <li><b>交谈：</b>与头上有 <span class="npc-marker offer inline">!</span> 标记的人交谈可以接任务，有 <span class="npc-marker ready inline">?</span> 标记的人可以接收已完成的任务。</li>
                <li><b>战斗：</b>战斗按回合进行。你可以攻击、消耗能量施展职业技能、防御以减半伤害并恢复能量、使用道具，或尝试逃跑。</li>
                <li><b>准备：</b>向商人买卖物品，在铁匠铺和炼金台制作物品，并换上更好的装备。到${esc(DATA.locations.tavern.name)}休息可以恢复生命值。</li>
                <li><b>保存：</b>游戏可以自动保存，你也可以手动使用三个存档位。</li>
            </ul>
            <h3 class="section-label">键盘快捷键</h3>
            <dl class="keys">
                <div><dt><kbd>M</kbd></dt><dd>地图</dd></div><div><dt><kbd>I</kbd></dt><dd>背包</dd></div>
                <div><dt><kbd>C</kbd></dt><dd>角色</dd></div><div><dt><kbd>J</kbd></dt><dd>任务日志</dd></div>
                <div><dt><kbd>K</kbd></dt><dd>制作</dd></div><div><dt><kbd>S</kbd></dt><dd>保存</dd></div>
                <div><dt><kbd>1</kbd>-<kbd>5</kbd></dt><dd>战斗行动</dd></div><div><dt><kbd>Esc</kbd></dt><dd>关闭窗口</dd></div>
            </dl></div>`;
    }
};
