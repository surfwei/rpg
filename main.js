/* =============================================================================
   Medieval Quest - game controller
   Connects the rules (system.js) to the screens (ui.js): title screen,
   character creation, dialogue, shops, exploration events and combat.
   ============================================================================= */
import { Button } from '@carbon/react';
import { createElement } from 'react';
import { audio } from './audio.js';
import { DATA } from './gamedata.js';
import { Achievements, Bus, Combat, Crafting, Economy, Game, Hero, Quests, Store, Util, World } from './system.js';
import { Modal, Toast, View, Screens, renderMarkup } from './ui.js';

/** Resolve a stable game host by its DOM ID. */
const $ = id => document.getElementById(id);
/** Delay a combat animation beat, capped by the reduced-motion preference. */
const wait = ms => new Promise(resolve => setTimeout(resolve, Game.settings.reduceMotion ? Math.min(ms, 120) : ms));

/** Escape text before interpolating it into a controller-authored template. */
const esc = Util.escape;

/* ---------------------------------------------------------------------------
   Rendering
   --------------------------------------------------------------------------- */

/** Maintain screen render caches and coalesce rules updates. */
const Render = {
    /** Last rendered template for each game region. */
    last: {},
    /** Whether a scheduled frame is already pending. */
    scheduled: false,

    /** Reconcile a shell region and preserve the active control. */
    region(id, html) {
        /** The React host for this region. */
        const el = $(id);
        if (!el || Render.last[id] === html) return;
        /** The active control before updating the view. */
        const active = document.activeElement;
        /** Match the same game action if a React update replaces the focused control. */
        const key = active && el.contains(active) ? `${active.dataset.action}|${active.dataset.id || active.dataset.npc || active.dataset.panel || ''}` : null;
        renderMarkup(el, html);
        Render.last[id] = html;
        if (key && document.activeElement !== active) {
            /** The focused action type and target identifier. */
            const [action, id2] = key.split('|');
            /** Find the replacement control with the same action and target. */
            const again = [...el.querySelectorAll('[data-action]')].find(n => n.dataset.action === action && (n.dataset.id || n.dataset.npc || n.dataset.panel || '') === id2);
            if (again && !again.disabled) again.focus({ preventScroll: true });
        }
    },

    /** Refresh the visible game regions, lighting and dependent dialogs. */
    all() {
        if (!Game.state || $('game').hidden) return;
        Render.region('topbar', Screens.topbar());
        Render.region('panel-hero', Screens.heroPanel());
        Render.region('panel-quests-body', Screens.questTracker());
        Render.region('panel-log-body', Screens.chronicle());
        Render.region('scene', Screens.scene());
        document.body.classList.toggle('night', World.isNight());
        Render.refreshOpenModals();
    },

    /** Update dialogs whose contents depend on mutable hero or quest state. */
    refreshOpenModals() {
        if (Modal.isOpen('inventory')) Modal.update('inventory', Screens.inventory(UIState.invFilter));
        if (Modal.isOpen('character')) Modal.update('character', Screens.character());
        if (Modal.isOpen('journal')) Modal.update('journal', Screens.journal(UIState.journalTab));
        if (Modal.isOpen('craft')) Modal.update('craft', Screens.craft());
    },

    /** Batch multiple rules updates into one repaint. */
    schedule() {
        if (Render.scheduled) return;
        Render.scheduled = true;
        requestAnimationFrame(() => { Render.scheduled = false; Render.all(); });
    }
};

/** UI-only selections, open-screen context, and pending confirmation state. */
const UIState = {
    invFilter: 'all', journalTab: 'active', shop: null, dialogue: null, event: null,
    creation: null, panel: 'scene', confirmResolve: null, pendingEnding: null
};

/* ---------------------------------------------------------------------------
   Confirmation dialog
   --------------------------------------------------------------------------- */

/** Open a safe-by-default confirmation and resolve the user's choice. */
function confirmDialog({ title, text, confirmLabel = '确认', danger = false }) {
    return new Promise(resolve => {
        /** Clear the callback before native focus returns to the invoker. */
        const finish = value => { UIState.confirmResolve = null; resolve(value); };
        Modal.open({
            id: 'confirm', title, size: 'sm',
            body: `<p>${esc(text)}</p><div class="modal-actions">
                <button class="btn" data-action="confirm-no" data-autofocus>取消</button>
                <button class="btn ${danger ? 'btn-danger' : 'btn-gold'}" data-action="confirm-yes">${esc(confirmLabel)}</button></div>`,
            /** Resolve a dismissal as a declined confirmation. */
            onClose: () => finish(false)
        });
        UIState.confirmResolve = value => { finish(value); Modal.close('confirm', true); };
    });
}

/* ---------------------------------------------------------------------------
   Title screen
   --------------------------------------------------------------------------- */

/** Coordinate the title screen and its save snapshot. */
const Title = {
    /** Hide the game and put focus on the first available start action. */
    show() {
        Modal.closeAll();
        $('game').hidden = true;
        $('title-screen').hidden = false;
        document.body.dataset.screen = 'title';
        Game.state = null;
        Title.render();
        /** Prefer Continue over New Game when the browser has a save. */
        const first = $('title-screen').querySelector('[data-action="continue"]:not([disabled])') || $('title-screen').querySelector('[data-action="start-new"]');
        if (first) first.focus({ preventScroll: true });
    },

    /** Render the latest local save and lifetime statistics. */
    render() {
        /** Latest save metadata, displayed without loading the save. */
        const summary = Store.latest()?.record.summary;
        renderMarkup($('continue-slot'), createElement(Button, {
            'data-action': 'continue', disabled: !summary
        }, createElement('span', { 'aria-hidden': true }, '⚔️'), '继续游戏',
        createElement('small', null, summary ? `${summary.name} · ${summary.level} 级 · 第 ${summary.day} 天` : '还没有存档')));
        /** Aggregate statistics retained across journeys. */
        const meta = Game.meta;
        /** Express playtime in whole hours and minutes. */
        const h = Math.floor(meta.playSeconds / 3600), m = Math.floor((meta.playSeconds % 3600) / 60);
        renderMarkup($('stat-playtime'), h ? `${h} 小时 ${m} 分钟` : `${m} 分钟`);
        renderMarkup($('stat-quests'), meta.quests);
        renderMarkup($('stat-achievements'), `${Achievements.count()}/${Object.keys(DATA.achievements).length}`);
    }
};

/* ---------------------------------------------------------------------------
   Character creation
   --------------------------------------------------------------------------- */

/** Character names suggested by the Random action. */
const RANDOM_NAMES = ['奥尔德温', '布伦娜', '塞德里克', '达拉', '艾拉', '芬尼安', '格温', '哈德里安', '伊索尔德', '约伦', '凯斯特尔', '莱拉', '马雷克', '内莎', '奥斯里克', '佩特拉', '罗温', '西格丽德', '塔姆辛', '乌尔里克', '维斯珀', '伍尔夫', '雅拉'];

/** Manage the character draft until it is committed. */
const Creation = {
    /** Create the default draft and open the first step. */
    open() {
        UIState.creation = { step: 1, error: '', choice: { name: '', race: 'human', cls: 'knight', background: 'soldier' } };
        Modal.open({ id: 'creation', title: '创建你的英雄', body: Creation.body(), size: 'lg', className: 'creation-overlay' });
    },
    /** Compose the current wizard step, live preview and navigation. */
    body() {
        /** Step number, draft choices and name validation message. */
        const { step, choice, error } = UIState.creation;
        /** Direction controls appropriate to this stage of the wizard. */
        const nav = `<div class="modal-actions creation-nav">
            ${step > 1 ? '<button class="btn" data-action="creation-back">← 上一步</button>' : '<span></span>'}
            ${step < 4 ? '<button class="btn btn-gold" data-action="creation-next" data-focus-key="creation-next">下一步 →</button>'
                : '<button class="btn btn-gold" data-action="creation-begin" data-focus-key="creation-begin">踏上旅程 ⚔️</button>'}
        </div>`;
        return `${Screens.creationSteps(step)}
            <div class="creation-grid">
                <div class="creation-main">${Screens.creationStep(step, choice, error)}</div>
                <aside class="creation-preview" aria-label="英雄预览">${Screens.creationPreview(choice)}</aside>
            </div>${nav}`;
    },
    /** Refresh the step and apply intentional, programmatic changes to the uncontrolled name. */
    render() {
        Modal.update('creation', Creation.body());
        /** Keep the user's caret when React reconciles the screen. */
        const input = $('hero-name');
        if (input && input.value !== UIState.creation.choice.name) input.value = UIState.creation.choice.name;
    },
    /** Read the current browser value before moving away from the name field. */
    readName() {
        /** Name field, present only in the first step. */
        const input = $('hero-name');
        if (input) UIState.creation.choice.name = input.value;
    },
    /** Normalize and validate a proposed character name. */
    validName(name) {
        /** The name with surrounding and repeated whitespace removed. */
        const trimmed = name.replace(/\s+/g, ' ').trim();
        if (!trimmed) return { ok: false, error: '请为你的英雄取个名字。' };
        if (trimmed.length < 2) return { ok: false, error: '名字至少需要两个字符。' };
        if (/[<>&"]/.test(trimmed)) return { ok: false, error: '名字不能包含 < > & " 这些字符。' };
        return { ok: true, name: trimmed };
    },
    /** Validate the current step and continue through the wizard. */
    next() {
        Creation.readName();
        /** Current character creation draft. */
        const state = UIState.creation;
        if (state.step === 1) {
            /** Validation outcome and normalized name when valid. */
            const v = Creation.validName(state.choice.name);
            if (!v.ok) {
                state.error = v.error;
                Creation.render();
                /** First invalid field to refocus after displaying feedback. */
                const input = $('hero-name');
                if (input) input.focus();
                return;
            }
            state.choice.name = v.name;
            state.error = '';
        }
        state.step = Math.min(4, state.step + 1);
        Creation.render();
        Creation.scrollTop();
    },
    /** Return to the previous step without clearing choices. */
    back() { Creation.readName(); UIState.creation.step = Math.max(1, UIState.creation.step - 1); Creation.render(); Creation.scrollTop(); },
    /** Clear the old step's scroll position. */
    scrollTop() { /** The scrollable wizard body. */ const body = document.querySelector('[data-modal="creation"] .modal-body'); if (body) body.scrollTop = 0; },
    /** Start a journey with the reviewed character. */
    begin() {
        /** The completed character choices used to initialize the rules. */
        const choice = UIState.creation.choice;
        Modal.close('creation', true);
        Game.newGame(choice);
        Prologue.start();
    }
};

/* ---------------------------------------------------------------------------
   Prologue and entering the game
   --------------------------------------------------------------------------- */

/** Track the prologue page while the game loads behind it. */
const Prologue = {
    /** Zero-based index of the displayed prologue page. */
    page: 0,
    /** Begin the opening story over the newly initialized game. */
    start() {
        Prologue.page = 0;
        Modal.open({ id: 'prologue', title: '序章', body: Prologue.body(), size: 'md', closable: false, className: 'story-overlay', noHeader: true });
        enterGame();
    },
    /** Render the opening story page and its navigation. */
    body() {
        /** Whether this page advances to gameplay rather than another page. */
        const last = Prologue.page >= DATA.prologue.length - 1;
        return `<div class="story">
            <p class="story-kicker font-title">序章 · ${Prologue.page + 1}/${DATA.prologue.length}</p>
            <h2 id="modal-title-prologue" class="font-title">召见</h2>
            <p class="story-text">${esc(DATA.prologue[Prologue.page])}</p>
            <div class="modal-actions">
                <button class="btn btn-ghost" data-action="prologue-skip">跳过</button>
                <button class="btn btn-gold" data-action="prologue-next" data-autofocus>${last ? '进入埃瑟尔加德' : '继续'}</button>
            </div></div>`;
    },
    /** Advance the prologue, ending it after the last page. */
    next() {
        Prologue.page += 1;
        if (Prologue.page >= DATA.prologue.length) return Prologue.end();
        Modal.update('prologue', Prologue.body());
    },
    /** Reveal the starting location after the story is read or skipped. */
    end() {
        Modal.close('prologue', true);
        Toast.show(`第一个任务：前往${DATA.locations.throne_room.name}寻找奥德里克宰相。打开地图即可前往。`, 'quest');
        /** The game heading to receive focus after the dialog closes. */
        const focus = document.querySelector('[data-focus-fallback]');
        if (focus) focus.focus({ preventScroll: true });
    }
};

/** Keep sound volume and animation behavior aligned with stored settings. */
function applySettings() {
    /** The current settings snapshot. */
    const s = Game.settings;
    document.body.classList.toggle('reduce-motion', !!s.reduceMotion);
    audio.setVolumes(s.musicVolume, s.sfxVolume);
    if (s.musicVolume > 0 && Game.state && audio.ctx) audio.startMusic();
}

/**
 * Reveal the active journey and refresh all game regions.
 * @param {string} [panel='scene'] Panel to show on narrow screens.
 */
function enterGame(panel = 'scene') {
    $('title-screen').hidden = true;
    $('game').hidden = false;
    document.body.dataset.screen = 'game';
    UIState.panel = panel;
    Render.last = {};
    applySettings();
    Render.all();
    updateTabbar();
    if (!Modal.anyOpen()) {
        /** Keep focus on a visible panel control when resuming outside the scene. */
        const tab = panel === 'scene' ? null : document.querySelector('.tabbar [aria-pressed="true"]');
        if (tab?.offsetWidth) tab.focus({ preventScroll: true });
        else focusStage();
    }
}

/* ---------------------------------------------------------------------------
   Save / load
   --------------------------------------------------------------------------- */

/** Handle local save, restore and deletion flows. */
const Saves = {
    /** Offer manual saves outside combat. */
    openSave() {
        if (Combat.active) return Toast.show('战斗中无法保存游戏。', 'error');
        Modal.open({ id: 'save', title: '保存游戏', body: Screens.saveSlots('save'), size: 'md' });
    },
    /** Show all readable saves, including autosave. */
    openLoad() {
        Modal.open({ id: 'load', title: '读取存档', body: Screens.saveSlots('load'), size: 'md' });
    },
    /** Reconcile the open save or load list after storage changes. */
    refresh(mode) { Modal.update(mode, Screens.saveSlots(mode)); },

    /** Write the journey to a slot after confirming any overwrite. */
    async saveTo(slot) {
        /** Previous contents of the requested manual slot. */
        const existing = Store.readSlot(slot);
        if (existing) {
            /** Whether to replace the existing journey. */
            const ok = await confirmDialog({ title: '覆盖存档？', text: `存档 ${slot} 中已有 ${existing.summary.name}（${existing.summary.level} 级）的进度。确定覆盖吗？`, confirmLabel: '覆盖', danger: true });
            if (!ok) return;
        }
        if (Game.saveSlot(slot) !== null) {
            Toast.show(`已保存到存档 ${slot}。`, 'success');
            audio.play('success');
            Saves.refresh('save');
        }
    },

    /** Restore the requested slot and enter the game. */
    load(slot) {
        if (!Game.loadSlot(slot)) {
            Toast.show('无法读取这个存档，文件可能已损坏。', 'error');
            audio.play('error');
            return;
        }
        Modal.closeAll();
        enterGame();
        Toast.show(`欢迎回来，${Game.state.hero.name}。`, 'success');
    },

    /** Delete a manual slot only after confirmation. */
    async remove(slot) {
        /** Whether to permanently remove this slot. */
        const ok = await confirmDialog({ title: '删除存档？', text: `存档 ${slot} 将被永久删除。`, confirmLabel: '删除', danger: true });
        if (!ok) return;
        Store.deleteSlot(slot);
        /** Whichever save manager is still open after confirmation closes. */
        const mode = Modal.isOpen('load') ? 'load' : 'save';
        Saves.refresh(mode);
        if (document.body.dataset.screen === 'title') Title.render();
        Toast.show('存档已删除。', 'info');
    }
};

/* ---------------------------------------------------------------------------
   Modals: map, inventory, character, journal, crafting, menu, settings, help
   --------------------------------------------------------------------------- */

/** Group game navigation and utility windows. */
const Windows = {
    /** Open the map and destination list. */
    map() { Modal.open({ id: 'map', title: '世界地图', body: Screens.map(), size: 'xl' }); },
    /** Open equipment and the currently selected backpack filter. */
    inventory() { Modal.open({ id: 'inventory', title: '背包', body: Screens.inventory(UIState.invFilter), size: 'lg' }); },
    /** Show attributes, traits, achievements and reputation. */
    character() { Modal.open({ id: 'character', title: '角色', body: Screens.character(), size: 'lg' }); },
    /** Open the currently selected quest journal tab. */
    journal() { Modal.open({ id: 'journal', title: '任务日志', body: Screens.journal(UIState.journalTab), size: 'lg' }); },
    /** Show all recipes and the crafting stations available here. */
    craft() {
        /** Location used in the crafting dialog heading. */
        const here = DATA.locations[Game.state.world.location];
        Modal.open({ id: 'craft', title: `制作 · ${esc(here.name)}`, body: Screens.craft(), size: 'lg' });
    },
    /** Open preferences and persist each change through the controller. */
    settings() { Modal.open({ id: 'settings', title: '设置', body: Screens.settings(setSetting), size: 'sm' }); },
    /** Open keyboard and gameplay instructions. */
    help() { Modal.open({ id: 'help', title: '玩法说明', body: Screens.help(), size: 'md' }); },
    /** Present the in-game menu and its navigation actions. */
    menu() {
        Modal.open({
            id: 'menu', title: '菜单', size: 'sm',
            body: `<div class="menu-list">
                <button class="btn btn-block" data-action="open-map">🗺️ 世界地图</button>
                <button class="btn btn-block" data-action="open-inventory">🎒 背包</button>
                <button class="btn btn-block" data-action="open-craft">⚒️ 制作</button>
                <button class="btn btn-block" data-action="open-journal">📖 任务日志</button>
                <button class="btn btn-block" data-action="open-character">🧙 角色</button>
                <hr>
                <button class="btn btn-block" data-action="open-save">💾 保存游戏</button>
                <button class="btn btn-block" data-action="open-load">📂 读取存档</button>
                <button class="btn btn-block" data-action="open-settings">⚙️ 设置</button>
                <button class="btn btn-block" data-action="open-help">❓ 玩法说明</button>
                <hr>
                <button class="btn btn-block btn-danger" data-action="return-title">🏠 返回标题画面</button>
            </div>`
        });
    }
};

/** Return to title only after confirmation and the configured autosave step. */
async function returnToTitle() {
    if (Combat.active) return Toast.show('请先结束战斗！', 'error');
    /** Whether to leave the active journey. */
    const ok = await confirmDialog({ title: '返回标题画面？', text: '开启自动存档时，当前进度会自动保存。你可以从标题画面继续游戏。', confirmLabel: '返回标题画面' });
    if (!ok) return;
    if (Game.settings.autoSave) Game.saveSlot('auto');
    audio.stopMusic();
    Title.show();
}

/* ---------------------------------------------------------------------------
   Events (exploration results, foraging, camping, ambushes)
   --------------------------------------------------------------------------- */

/** Present world event choices and their possible follow-up encounters. */
const Events = {
    /** Show an event. `event` is a data event (with or without choices) or a custom summary. */
    show({ title, text, event = null, resolved = null, onDone = null, icon = '📜' }) {
        UIState.event = { title, text, event, resolved, onDone, icon };
        Modal.open({ id: 'event', title: esc(title), body: Events.body(), size: 'md', closable: false, className: 'event-overlay' });
        Render.schedule();
    },
    /** Build the current event's actions and visible outcome. */
    body() {
        /** World event currently shown to the player. */
        const e = UIState.event;
        /** Result lines revealed once a choice has been resolved. */
        const lines = e.resolved ? e.resolved.lines : [];
        /** Compact presentation of the event's rewards or costs. */
        const chips = lines.length ? `<ul class="reward-chips" aria-label="结果">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '';
        /** Actions differ between unresolved choices and completed events. */
        let actions;
        if (e.event && e.event.choices && !e.resolved) {
            actions = `<div class="choice-list">${e.event.choices.map((c, i) => {
                /** Availability and any reason this choice cannot be made. */
                const a = World.choiceAvailable(c);
                return `<button class="btn btn-block choice-btn" data-action="event-choice" data-index="${i}" data-focus-key="choice-${i}" ${a.ok ? '' : 'disabled'}>${esc(c.label)}${a.ok ? '' : `<small>${esc(a.reason)}</small>`}</button>`;
            }).join('')}</div>`;
        } else {
            /** An encounter that will begin when the results are dismissed. */
            const fight = e.resolved && e.resolved.fight;
            actions = `<div class="modal-actions"><button class="btn btn-gold" data-action="event-continue" data-autofocus>${fight ? '拔出武器 ⚔️' : '继续'}</button></div>`;
        }
        /** Resolved outcome text supersedes the initial event description. */
        const text = e.resolved ? e.resolved.text : e.text;
        return `<div class="event"><div class="event-icon" aria-hidden="true">${e.icon}</div><p class="event-text">${esc(text)}</p>${chips}${actions}</div>`;
    },
    /** Apply a selected world event outcome and focus the next action. */
    choose(index) {
        /** Event whose choice was selected. */
        const e = UIState.event;
        /** Rules outcome for the selected choice, if available. */
        const resolved = World.resolveEvent(e.event, index);
        if (!resolved) return;
        e.resolved = resolved;
        Game.log(resolved.text, 'event');
        Game.requestAutosave();
        Modal.update('event', Events.body());
        /** Continue control that replaces the choice list. */
        const btn = document.querySelector('#modal-root [data-action="event-continue"]');
        if (btn) btn.focus();
    },
    /** Resume exploration or open the encounter triggered by an event. */
    done() {
        /** Final event state, needed after the dialog is dismissed. */
        const e = UIState.event;
        Modal.close('event', true);
        UIState.event = null;
        Render.all();
        /** Encounter deferred until the player acknowledges the result. */
        const fight = e.resolved && e.resolved.fight;
        if (fight) beginCombat(fight, { source: 'event' });
        else if (e.onDone) e.onDone();
        else focusStage();
    }
};

/** Put keyboard focus on the current location heading. */
function focusStage() {
    /** The scene heading used as a focus fallback after navigation. */
    const h = document.querySelector('[data-focus-fallback]');
    if (h) h.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------------------
   Location actions
   --------------------------------------------------------------------------- */

/** Dispatch a location action to the relevant rules or game dialog. */
function runLocationAction(action) {
    if (Combat.active) return;
    /** Location whose actions and encounter pool are available. */
    const loc = World.location();
    switch (action.type) {
        case 'shop': Shop.open(action.shop); break;
        case 'craft': Windows.craft(); break;
        case 'rest': {
            /** Result of trying to pay for a room and rest. */
            const r = World.rest();
            if (!r.ok) { Toast.show(r.reason, 'error'); audio.play('error'); break; }
            Events.show({ title: '一夜好眠', icon: '🛏️', text: '你向玛尔塔付过房钱，踩着吱呀作响的楼梯上楼，在稻草床上躺下。楼下炉火噼啪作响，你一觉睡到晨钟敲响。', resolved: { text: '一觉醒来，你神清气爽，准备继续上路。', lines: [`-${r.cost} 金币`, `+${r.healed} 生命值`] } });
            audio.play('heal');
            break;
        }
        case 'explore': {
            /** Chosen exploration event and its immediate resolution, if any. */
            const r = World.explore(action);
            Events.show({ title: r.event.title, text: r.event.text, event: r.event, resolved: r.resolved, icon: loc.icon });
            audio.play(r.resolved && r.resolved.fight ? 'attack' : 'click');
            break;
        }
        case 'fight': {
            World.advance((action.hours || 1) * 60);
            /** The foe chosen from this location's weighted pool. */
            const enemy = Util.weightedPick(loc.enemyPool, e => e[1])[0];
            beginCombat(enemy, { source: 'hunt' });
            break;
        }
        case 'forage': {
            /** Items found and any ambush while foraging. */
            const r = World.forage();
            /** Narrative based on whether the search produced materials. */
            const text = r.found.length ? '你花了两个小时，在树根、苔藓和溪床间仔细搜寻。' : '你搜寻了两个小时，却没找到值得带走的东西。';
            Events.show({
                title: '采集', icon: '🌿', text,
                resolved: { text, lines: r.found.length ? r.found.map(f => `找到${f}`) : ['一无所获'], fight: r.ambush },
                onDone: null
            });
            break;
        }
        case 'camp': {
            /** Rest benefit and any ambush while camping. */
            const r = World.camp(action);
            /** Camp narrative reflecting whether the night was interrupted. */
            const text = r.ambush ? '你刚在篝火旁安顿下来，黑暗中就传来了动静……' : '你生起一堆小火，守到天亮。这一夜平安无事。';
            Events.show({ title: '扎营', icon: '⛺', text, resolved: { text, lines: [`+${r.healed} 生命值`], fight: r.ambush } });
            break;
        }
        case 'boss': {
            /** Whether the hero may start this boss encounter. */
            const req = World.questRequirementMet(action);
            if (!req.ok) { Toast.show(req.reason, 'error'); break; }
            World.advance((action.hours || 1) * 60);
            beginCombat(action.enemy, { source: 'boss' });
            break;
        }
        default: break;
    }
    Render.schedule();
}

/** Travel to a destination and present any resulting ambush. */
async function travelTo(id) {
    if (Combat.active) return;
    /** Rules outcome of attempting the trip. */
    const r = World.travel(id);
    if (!r.ok) return Toast.show(r.reason, 'info');
    Modal.close('map', true);
    Render.all();
    audio.play('click');
    /** Destination used in the arrival message. */
    const loc = DATA.locations[id];
    if (r.ambush) {
        /** Shared arrival narration shown when the ambush interrupts travel. */
        const text = `走了 ${r.hours} 小时，你终于抵达${loc.name}。可这里不只你一人，有东西早就在等着你。`;
        Events.show({
            title: '遭遇伏击！', icon: '⚠️',
            text,
            resolved: { text, lines: [], fight: r.ambush }
        });
    } else {
        Toast.show(`你走了 ${r.hours} 小时，抵达${loc.name}。`, 'info');
        focusStage();
    }
}

/* ---------------------------------------------------------------------------
   Dialogue
   --------------------------------------------------------------------------- */

/** Coordinate the active NPC conversation and any resulting quest ending. */
const Dialogue = {
    /** Start a conversation and acknowledge talk objectives. */
    open(npcId) {
        /** The NPC being approached. */
        const npc = DATA.npcs[npcId];
        UIState.dialogue = { npc: npcId, view: 'root', quest: null, line: Util.pick(npc.greeting), notice: '' };
        Quests.onTalk(npcId);
        Modal.open({ id: 'dialogue', title: `${esc(npc.name)} <small class="title-sub">${esc(npc.title)}</small>`, body: Dialogue.body(), size: 'md', className: 'dialogue-overlay', onClose: Dialogue.afterClose });
    },

    /** Render the speaker's portrait or named emblem. */
    portrait(npc) {
        return npc.portrait ? `<img class="dialogue-portrait" src="${npc.portrait}" alt="${esc(npc.name)}的肖像" width="160" height="160">`
            : `<div class="dialogue-portrait emoji" role="img" aria-label="${esc(npc.name)}的肖像">${npc.icon}</div>`;
    },

    /** Build a conversation view from the current branch. */
    body() {
        /** Active conversation and selected quest. */
        const d = UIState.dialogue;
        /** NPC speaking in the current conversation. */
        const npc = DATA.npcs[d.npc];
        /** Speech and available actions for the current branch. */
        let text = '', actions = '';
        if (d.view === 'root') {
            text = d.line;
            /** Ready hand-ins, available offers and ongoing quests for this NPC. */
            const ready = Quests.readyAt(d.npc), offers = Quests.offeredBy(d.npc), active = Quests.activeAt(d.npc);
            actions += ready.map(q => `<button class="btn btn-block dlg-btn ready" data-action="dlg-turnin" data-id="${q.id}" data-focus-key="dlg-ready-${q.id}"><span class="npc-marker ready inline" aria-hidden="true">?</span> 汇报：${esc(q.title)}</button>`).join('');
            actions += offers.map(q => `<button class="btn btn-block dlg-btn offer" data-action="dlg-offer" data-id="${q.id}" data-focus-key="dlg-offer-${q.id}"><span class="npc-marker offer inline" aria-hidden="true">!</span> ${esc(q.title)}</button>`).join('');
            actions += active.map(q => `<button class="btn btn-block dlg-btn" data-action="dlg-progress" data-id="${q.id}" data-focus-key="dlg-active-${q.id}">📜 询问：${esc(q.title)}</button>`).join('');
            if (npc.shop) actions += `<button class="btn btn-block dlg-btn" data-action="dlg-shop" data-focus-key="dlg-shop">🛒 看看商品</button>`;
            actions += `<button class="btn btn-block dlg-btn" data-action="dlg-rumor" data-focus-key="dlg-rumor">💬 打听消息</button>`;
            actions += `<button class="btn btn-block dlg-btn" data-action="close-modal" data-focus-key="dlg-leave">告辞</button>`;
        } else if (d.view === 'rumor') {
            text = d.line;
            actions = `<button class="btn btn-block dlg-btn" data-action="dlg-rumor" data-focus-key="dlg-rumor">💬 再打听一条消息</button>
                <button class="btn btn-block dlg-btn" data-action="dlg-back" data-focus-key="dlg-back">← 返回</button>`;
        } else if (d.view === 'offer') {
            /** Quest whose offered objectives are shown. */
            const q = DATA.quests[d.quest];
            text = q.offer;
            /** Recommended-level warning for a lower-level hero. */
            const warn = q.minLevel && Game.state.hero.level < q.minLevel ? `<p class="level-warn" role="note">⚠ 建议达到 ${q.minLevel} 级，你目前是 ${Game.state.hero.level} 级。</p>` : '';
            /** Reward summary or an explanation that it will depend on the choice. */
            const reward = q.choices ? '奖励取决于你的选择' : View.rewardLine(q.reward);
            actions = `${warn}<div class="quest-offer"><h4 class="font-title">${esc(q.title)}</h4><ul class="objectives">${q.objectives.map(o => `<li><span class="check" aria-hidden="true">○</span>${esc(o.text)}${(o.count || 1) > 1 ? `（${o.count}）` : ''}</li>`).join('')}</ul><p class="muted small">奖励：${esc(reward)}</p></div>
                <button class="btn btn-block btn-gold" data-action="dlg-accept" data-id="${q.id}" data-autofocus>接受任务</button>
                <button class="btn btn-block" data-action="dlg-back">暂不接受</button>`;
        } else if (d.view === 'progress') {
            /** Quest whose status and objectives the NPC is discussing. */
            const q = DATA.quests[d.quest];
            text = `“${q.summary}”`;
            actions = `<ul class="objectives">${q.objectives.map((o, i) => View.objectiveLine(q.id, i)).join('')}</ul>
                <button class="btn btn-block" data-action="dlg-back" data-autofocus>← 返回</button>`;
        } else if (d.view === 'turnin') {
            /** Quest eligible for hand-in at this NPC. */
            const q = DATA.quests[d.quest];
            text = q.complete;
            if (q.choices) {
                actions = `<p class="muted small">选择任务的结局：</p>` + q.choices.map(c => {
                    /** Whether the selected hand-in choice is available and why. */
                    const a = Quests.choiceAvailable(c);
                    return `<button class="btn btn-block choice-btn" data-action="dlg-complete" data-id="${q.id}" data-choice="${c.id}" data-focus-key="choice-${c.id}" ${a.ok ? '' : 'disabled'}>${esc(c.label)}${a.ok ? `<small>${esc(View.rewardLine(c.reward))}</small>` : `<small>${esc(a.reason)}</small>`}</button>`;
                }).join('');
            } else {
                actions = `<p class="muted small">奖励：${esc(View.rewardLine(q.reward))}</p>
                    <button class="btn btn-block btn-gold" data-action="dlg-complete" data-id="${q.id}" data-autofocus>完成任务</button>
                    <button class="btn btn-block" data-action="dlg-back">暂不提交</button>`;
            }
        } else if (d.view === 'result') {
            text = d.result.choice ? d.result.choice.text : '干得好。';
            actions = `<p class="result-title font-title">任务完成：${esc(d.result.quest.title)}</p>
                <ul class="reward-chips">${d.result.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
                <button class="btn btn-block btn-gold" data-action="dlg-back" data-autofocus>继续</button>`;
        }
        return `<div class="dialogue">
            <div class="dialogue-head">${Dialogue.portrait(npc)}<blockquote class="speech">${esc(text)}</blockquote></div>
            ${d.notice ? `<p class="dlg-notice" role="status">${esc(d.notice)}</p>` : ''}
            <div class="dialogue-actions">${actions}</div></div>`;
    },

    /** Show another conversation branch and focus its primary action. */
    go(view, extra = {}) {
        Object.assign(UIState.dialogue, { view }, extra);
        Modal.update('dialogue', Dialogue.body());
        /** Explicitly designated next action in this conversation view. */
        const target = Modal.get('dialogue').overlay.querySelector('[data-autofocus]');
        if (target) target.focus();
    },

    /** Cycle through the NPC's rumors and retain focus on the rumor button. */
    rumor() {
        /** Active conversation state used to store the next line. */
        const d = UIState.dialogue;
        /** NPC whose rumors are being cycled. */
        const npc = DATA.npcs[d.npc];
        /** Persisted world flags store per-NPC rumor indices. */
        const flags = Game.state.world.flags;
        /** Next entry in this NPC's rotating rumor sequence. */
        const idx = flags[`rumor:${d.npc}`] || 0;
        flags[`rumor:${d.npc}`] = idx + 1;
        d.line = npc.rumors[idx % npc.rumors.length];
        Dialogue.go('rumor');
        /** Rumor action in the refreshed conversation. */
        const btn = Modal.get('dialogue').overlay.querySelector('[data-focus-key="dlg-rumor"]');
        if (btn) btn.focus();
    },

    /** Accept the named quest and return to the conversation root. */
    accept(id) {
        Quests.start(id);
        /** Quest title shown in the acceptance acknowledgment. */
        const q = DATA.quests[id];
        Dialogue.go('root', { line: `“很好，办妥了再回来。”《${q.title}》已记入你的任务日志。`, notice: '' });
        Render.schedule();
    },

    /** Complete the selected hand-in and defer any epilogue until the conversation ends. */
    complete(id, choice) {
        /** Quest result and rewards produced by the selected hand-in. */
        const result = Quests.turnIn(id, choice);
        if (!result) return Toast.show('暂时无法完成这个任务。', 'error');
        UIState.dialogue.result = result;
        Dialogue.go('result');
        Render.all();
        if (result.choice && result.choice.ending) UIState.pendingEnding = result.choice.ending;
    },

    /** Leave the conversation through the normal focus and cleanup path. */
    close() { Modal.close('dialogue'); },

    /** Release conversation state, showing a deferred ending when one was earned. */
    afterClose() {
        UIState.dialogue = null;
        Render.all();
        if (UIState.pendingEnding) { /** Ending waiting to be shown after this conversation. */ const e = UIState.pendingEnding; UIState.pendingEnding = null; Ending.show(e); }
        else focusStage();
    }
};

/** Present completed story outcomes and post-ending choices. */
const Ending = {
    /** Open the epilogue for the selected story outcome. */
    show(id) {
        /** Title and narrative of the ending that was earned. */
        const e = DATA.ENDINGS[id];
        Modal.open({
            id: 'ending', title: '尾声', size: 'md', closable: false, className: 'story-overlay', noHeader: true,
            body: `<div class="story">
                <p class="story-kicker font-title">尾声</p>
                <h2 id="modal-title-ending" class="font-title">${esc(e.title)}</h2>
                <p class="story-text">${esc(e.text)}</p>
                <p class="muted">${esc(Game.state.hero.name)}，感谢你游玩。你仍可自由探索这个王国。还有支线任务、秘密和几位强敌等着你。</p>
                <div class="modal-actions"><button class="btn" data-action="ending-title">返回标题画面</button><button class="btn btn-gold" data-action="ending-continue" data-autofocus>继续探索</button></div></div>`
        });
        audio.play('levelup');
    }
};

/* ---------------------------------------------------------------------------
   Shops
   --------------------------------------------------------------------------- */

/** Manage the current merchant and transaction tab. */
const Shop = {
    /** Open the merchant's Buy tab. */
    open(shopId) {
        UIState.shop = { id: shopId, tab: 'buy' };
        Modal.open({ id: 'shop', title: esc(DATA.shops[shopId].title), body: Screens.shop(shopId, 'buy'), size: 'lg', className: 'shop-overlay' });
    },
    /** Reconcile the stock, price and gold display. */
    render() { /** The current merchant and selected tab. */ const s = UIState.shop; Modal.update('shop', Screens.shop(s.id, s.tab)); },
    /** Buy an item and show the updated stock and gold. */
    buy(id) {
        /** Rules outcome of attempting the purchase. */
        const r = Economy.buy(UIState.shop.id, id);
        if (!r.ok) { Toast.show(r.reason, 'error'); audio.play('error'); return; }
        Toast.show(`已购买${DATA.items[id].name}（-${r.price} 金币）`, 'success');
        Shop.render(); Render.schedule();
    },
    /** Sell a backpack item and reconcile the merchant view. */
    sell(id) {
        /** Rules outcome of trying to sell this item. */
        const r = Economy.sell(UIState.shop.id, id);
        if (!r.ok) { Toast.show(r.reason, 'error'); audio.play('error'); return; }
        Toast.show(`已出售${DATA.items[id].name}（+${r.price} 金币）`, 'success');
        Shop.render(); Render.schedule();
    }
};

/* ---------------------------------------------------------------------------
   Combat screen
   --------------------------------------------------------------------------- */

/** Drive the timed battle view independently of the rules' already-resolved turn. */
const CombatUI = {
    /** Whether actions are locked while animations play. */
    busy: false,
    /** Whether the combat item picker is visible. */
    pickerOpen: false,
    /** @type {{playerHp: number, enemyHp: number, energy: number, playerStatuses: string[], enemyStatuses: string[]} | null} Currently displayed combat resources. */
    beat: null,

    /** Open combat with the initial resources and the current arena. */
    open() {
        /** Active encounter, already initialized by the rules. */
        const c = Combat.active;
        CombatUI.busy = false;
        CombatUI.pickerOpen = false;
        CombatUI.beat = { playerHp: Game.state.hero.hp, enemyHp: c.enemy.hp, energy: c.energy, playerStatuses: [], enemyStatuses: [] };
        Modal.open({
            id: 'combat', title: c.def.boss ? `首领战：${esc(c.def.name)}` : `战斗：${esc(c.def.name)}`, size: 'xl', closable: false, className: 'combat-overlay',
            body: CombatUI.body()
        });
        CombatUI.log(c.def.intro, 'info');
        if (c.ambush) CombatUI.log('你遭到了伏击！', 'bad');
        CombatUI.log('第 1 回合：轮到你了。按 1–5 键或点击按钮选择行动。', 'muted');
    },

    /** Build the current battle view, leaving the incremental log and floating numbers alone. */
    body() {
        /** Displayed resources may trail the end-of-turn rules state. */
        const { beat, pickerOpen } = CombatUI;
        /** Encounter details such as maximum resources and foe appearance. */
        const c = Combat.active;
        /** Hero identity and class portrait. */
        const hero = Game.state.hero;
        /** Scene art used behind the encounter. */
        const loc = World.location();
        /** Supply location art through the arena's existing styling hook. */
        const bg = loc.image ? `style="--arena-bg:url('${loc.image}')"` : '';
        /** Build active round-status tokens for one fighter. */
        const statusHtml = list => list.map(id => `<span class="status status-${id}" title="${DATA.STATUSES[id].name}">${DATA.STATUSES[id].icon} ${DATA.STATUSES[id].name}</span>`).join('');
        /** Energy is displayed as numeric text plus decorative pips. */
        const pips = Array.from({ length: c.maxEnergy }, (_, i) => `<span class="pip ${i < beat.energy ? 'on' : ''}"></span>`).join('');
        return `<div class="combat" ${bg}>
            <div class="arena">
                <div class="fighter player">
                    <div class="float-layer" id="float-player" aria-hidden="true"></div>
                    <div class="fighter-portrait" id="portrait-player" aria-hidden="true">${DATA.classes[hero.cls].icon}</div>
                    <div class="fighter-info"><h3 class="font-title">${esc(hero.name)}</h3>
                        <div id="cbar-player">${View.bar('生命值', Math.max(0, beat.playerHp), Hero.maxHp(), 'bar-hp')}</div>
                        <div class="status-row" id="status-player" aria-live="off">${statusHtml(beat.playerStatuses)}</div></div>
                </div>
                <div class="vs font-title" aria-hidden="true">对决</div>
                <div class="fighter enemy ${c.def.boss ? 'boss' : ''}">
                    <div class="float-layer" id="float-enemy" aria-hidden="true"></div>
                    <div class="fighter-portrait" id="portrait-enemy" aria-hidden="true">${c.def.icon}</div>
                    <div class="fighter-info"><h3 class="font-title">${esc(c.def.name)}${c.def.boss ? ' <span class="tag tag-boss">首领</span>' : ''}</h3>
                        <div id="cbar-enemy">${View.bar('生命值', Math.max(0, beat.enemyHp), c.enemy.maxHp, 'bar-enemy')}</div>
                        <div class="status-row" id="status-enemy" aria-live="off">${statusHtml(beat.enemyStatuses)}</div></div>
                </div>
            </div>
            <div class="energy-row" id="energy-row"><span class="energy-label">能量 <b>${beat.energy}/${c.maxEnergy}</b></span><span class="pips" role="img" aria-label="能量：${beat.energy} / ${c.maxEnergy}">${pips}</span></div>
            <div class="combat-log" id="combat-log" role="log" aria-live="polite" aria-label="战斗日志"></div>
            <div class="combat-actions" id="combat-actions">${CombatUI.actionButtons()}</div>
            <div class="item-picker" id="item-picker"${pickerOpen ? '' : ' hidden'}>${pickerOpen ? CombatUI.picker() : ''}</div>
        </div>`;
    },

    /** Render action availability in sync with the animation beat and encounter rules. */
    actionButtons() {
        /** The hero's class move. */
        const ability = DATA.classes[Game.state.hero.cls].ability;
        /** Boss encounters cannot be fled. */
        const boss = Combat.active.def.boss;
        /** Common disabled state during enemy and player animations. */
        const disabled = CombatUI.busy ? 'disabled' : '';
        return `
            <button class="btn combat-btn" data-action="combat" data-kind="attack" data-focus-key="c-attack" data-autofocus ${disabled}><kbd>1</kbd><span aria-hidden="true">⚔️</span> 攻击</button>
            <button class="btn combat-btn" data-action="combat" data-kind="ability" data-focus-key="c-ability" title="${esc(ability.text)}" ${CombatUI.beat.energy < ability.cost ? 'disabled' : disabled}><kbd>2</kbd><span aria-hidden="true">${ability.icon}</span> ${esc(ability.name)} <small>${ability.cost} 点能量</small></button>
            <button class="btn combat-btn" data-action="combat" data-kind="defend" data-focus-key="c-defend" title="受到的伤害减半，并恢复 3 点能量" ${disabled}><kbd>3</kbd><span aria-hidden="true">🛡️</span> 防御</button>
            <button class="btn combat-btn" data-action="combat" data-kind="item" data-focus-key="c-item" aria-expanded="${CombatUI.pickerOpen}" aria-controls="item-picker" ${disabled}><kbd>4</kbd><span aria-hidden="true">🧪</span> 道具</button>
            <button class="btn combat-btn" data-action="combat" data-kind="flee" data-focus-key="c-flee" ${boss ? 'disabled title="无法逃离首领战"' : disabled}><kbd>5</kbd><span aria-hidden="true">🏃</span> 逃跑</button>`;
    },

    /** Reconcile battle controls and resources without replacing the log or float layers. */
    render() { Modal.update('combat', CombatUI.body()); },

    /** Apply one beat's resource snapshot to the visible battle. */
    sync(beat) { CombatUI.beat = beat; CombatUI.render(); },

    /** Append one live-log line without re-rendering the full combat transcript. */
    log(text, type = 'info') {
        /** Scrollable live combat transcript. */
        const log = $('combat-log');
        if (!log) return;
        /** One newly announced combat log entry. */
        const p = document.createElement('p');
        p.className = `log-${type}`;
        p.textContent = text;
        log.appendChild(p);
        log.scrollTop = log.scrollHeight;
    },

    /** Animate a transient value in a React-owned, otherwise empty host. */
    float(target, text, cls) {
        /** The selected fighter's animation layer. */
        const layer = $(`float-${target}`);
        if (!layer) return;
        /** Floating hit, healing or status indicator. */
        const el = document.createElement('span');
        el.className = `float-num ${cls}`;
        el.textContent = text;
        el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 40)}px`);
        layer.appendChild(el);
        setTimeout(() => el.remove(), 1200);
    },

    /** Restart the portrait shake unless reduced motion is enabled. */
    shake(target) {
        /** Portrait to animate after the beat resolves. */
        const el = $(`portrait-${target}`);
        if (!el || Game.settings.reduceMotion) return;
        el.classList.remove('shake');
        void el.offsetWidth;
        el.classList.add('shake');
    },

    /** Animate and announce one domain combat beat. */
    applyBeat(beat) {
        /** Transcript category associated with this beat and its target. */
        const logType = { hit: beat.target === 'player' ? 'bad' : 'good', crit: 'crit', miss: 'muted', heal: 'good', dot: 'bad', status: 'warn', guard: 'info', end: 'info', energy: 'info', info: 'info' }[beat.kind] || 'info';
        CombatUI.log(beat.text, logType);
        if (beat.kind === 'hit' || beat.kind === 'crit' || beat.kind === 'dot') {
            CombatUI.float(beat.target, `-${beat.amount}`, beat.kind === 'crit' ? 'crit' : (beat.target === 'player' ? 'dmg-player' : 'dmg-enemy'));
            CombatUI.shake(beat.target);
            audio.play(beat.kind === 'crit' ? 'crit' : (beat.target === 'player' ? 'hit' : 'attack'));
        } else if (beat.kind === 'miss') {
            CombatUI.float(beat.target, '未命中', 'miss');
            audio.play('miss');
        } else if (beat.kind === 'heal') {
            CombatUI.float('player', `+${beat.amount}`, 'heal');
            audio.play('heal');
        } else if (beat.kind === 'status') {
            CombatUI.float(beat.target, beat.statusId ? DATA.STATUSES[beat.statusId].name : '已抵抗', 'status');
        } else if (beat.kind === 'guard') {
            audio.play('click');
        }
        CombatUI.sync(beat);
    },

    /** Present each combat beat at the configured animation pace. */
    async play(beats) {
        for (/** Current beat being presented to the player. */ const beat of beats) {
            CombatUI.applyBeat(beat);
            await wait(beat.kind === 'end' ? 500 : 650);
        }
    },

    /** Lock or unlock actions after the turn timeline and restore combat focus. */
    setBusy(busy) {
        CombatUI.busy = busy;
        CombatUI.render();
        if (!busy && !CombatUI.pickerOpen) Modal.focusFirst(Modal.get('combat'));
    },

    /** Build the combat item picker from the current backpack. */
    picker() {
        /** The rules filter the backpack to usable combat items. */
        const items = Combat.usableItems();
        return `<h4 class="font-title">使用道具</h4>` + (items.length
            ? `<ul>${items.map(({ item, qty }) => `<li data-react-key="${item.id}"><button class="btn btn-block picker-btn" data-action="combat-item" data-id="${item.id}" data-focus-key="pick-${item.id}">${View.itemIcon(item, 'sm')}<span><b>${esc(item.name)}</b> ×${qty}<small>${esc(item.desc)}</small></span></button></li>`).join('')}</ul>`
            : '<p class="muted">没有可用的道具。</p>')
            + '<button class="btn btn-small" data-action="combat-item-close">取消</button>';
    },

    /** Reveal or dismiss the item picker and move focus to or from its controls. */
    togglePicker(open) {
        CombatUI.pickerOpen = open;
        CombatUI.render();
        /** The item command is the invoker for both hotkey and pointer paths. */
        const selector = open ? '#item-picker button' : '#combat-actions [data-kind="item"]';
        document.querySelector(selector)?.focus({ preventScroll: true });
    },

    /** Run a player move and respond with enemy turns until combat ends or the player acts again. */
    async act(kind, arg) {
        if (CombatUI.busy || !Combat.active || Combat.active.over) return;
        if (kind === 'item' && arg === undefined) {
            CombatUI.togglePicker(!CombatUI.pickerOpen);
            return;
        }
        /** Keep this encounter through its asynchronous turn sequence. */
        const c = Combat.active;
        /** Result of submitting the player's action to the rules. */
        const res = Combat.playerAction(kind, arg);
        if (!res.ok) {
            if (res.reason) { CombatUI.log(res.reason, 'warn'); Toast.show(res.reason, 'error'); audio.play('error'); }
            return;
        }
        CombatUI.pickerOpen = false;
        CombatUI.setBusy(true);
        await CombatUI.play(res.beats);
        while (!c.over) {
            await wait(250);
            await CombatUI.play(Combat.enemyTurn());
            if (c.over) break;
            /** Start-of-turn updates and whether the player can act. */
            const start = Combat.startPlayerTurn();
            await CombatUI.play(start.beats);
            if (c.over || start.canAct) break;
        }
        if (c.over) { await wait(400); CombatUI.finish(); return; }
        CombatUI.log(`第 ${c.round} 回合：轮到你了。`, 'muted');
        CombatUI.setBusy(false);
    },

    /** Resolve victory, defeat or escape and show the corresponding result. */
    finish() {
        /** Final rules result, including rewards or respawn details. */
        const summary = Combat.finish();
        /** Foe shown in the end-of-combat message. */
        const e = summary.enemy;
        /** The victory or defeat result displayed in the combat dialog. */
        let body;
        if (summary.result === 'victory') {
            /** Items gained in the fight, with their quantities. */
            const loot = summary.loot.map(l => `<li>${View.itemIcon(DATA.items[l.id], 'sm')} ${esc(DATA.items[l.id].name)}${l.qty > 1 ? ' ×' + l.qty : ''}</li>`).join('');
            body = `<div class="result victory"><div class="result-icon" aria-hidden="true">🏆</div><h2 class="font-title">胜利！</h2>
                <p>你击败了${esc(e.name)}。</p>
                <ul class="reward-chips"><li>+${summary.xp} 经验值</li><li>+${summary.gold} 金币</li></ul>
                ${loot ? `<h3 class="section-label">战利品</h3><ul class="loot-list">${loot}</ul>` : ''}
                <div class="modal-actions"><button class="btn btn-gold" data-action="combat-done" data-autofocus>继续</button></div></div>`;
            audio.play('success');
        } else if (summary.result === 'defeat') {
            body = `<div class="result defeat"><div class="result-icon" aria-hidden="true">💀</div><h2 class="font-title">你倒下了</h2>
                <p>你眼前一黑，失去了知觉。几小时后，你头痛欲裂地在${esc(DATA.locations.tavern.name)}醒来。玛尔塔说，是几个好心的陌生人把你抬来的。</p>
                <ul class="reward-chips"><li>-${summary.respawn.lost} 金币</li><li>已在${esc(DATA.locations.tavern.name)}重生</li></ul>
                <div class="modal-actions"><button class="btn btn-gold" data-action="combat-done" data-autofocus>重新站起来</button></div></div>`;
            audio.play('defeat');
        } else {
            Modal.close('combat', true);
            Toast.show(`你成功逃离了${e.name}。`, 'info');
            Render.all();
            focusStage();
            return;
        }
        /** The still-open combat dialog that holds the result. */
        const modal = Modal.get('combat');
        Modal.update('combat', body);
        Modal.focusFirst(modal);
        Render.all();
    },

    /** Dismiss the combat result and return to the current location. */
    done() {
        Modal.close('combat', true);
        Render.all();
        focusStage();
    }
};

/** Initialize an encounter and open its battle view. */
function beginCombat(enemyId, opts) {
    Combat.start(enemyId, opts);
    CombatUI.open();
    Render.schedule();
}

/* ---------------------------------------------------------------------------
   Click handling
   --------------------------------------------------------------------------- */

/** Synchronize the mobile panel selector with the current region. */
function updateTabbar() {
    /** Region selected by the player. */
    const panel = UIState.panel;
    $('game').dataset.panel = panel;
    document.querySelectorAll('.tabbar [data-panel]').forEach(b => {
        /** Whether this tab is the current panel. */
        const on = b.dataset.panel === panel;
        b.setAttribute('aria-pressed', on);
    });
}

/** Delegated handlers keyed by the actions rendered into the React views. */
const Actions = {
    /** Dismiss the current dialog if it allows dismissal. */
    'close-modal': () => { /** The topmost open dialog. */ const t = Modal.top(); if (t && t.closable) Modal.close(t.id); },
    /** Accept the pending confirmation. */
    'confirm-yes': () => UIState.confirmResolve && UIState.confirmResolve(true),
    /** Decline the pending confirmation. */
    'confirm-no': () => UIState.confirmResolve && UIState.confirmResolve(false),

    /** Unlock audio and begin a new character draft. */
    'start-new': () => { audio.unlock(); Creation.open(); },
    /** Continue from the newest readable save. */
    'continue': () => { audio.unlock(); /** Newest readable save, if available. */ const l = Store.latest(); if (l) Saves.load(l.slot); },
    /** Open the local save picker after unlocking audio. */
    'open-load': () => { audio.unlock(); Saves.openLoad(); },
    /** Open the settings window. */
    'open-settings': () => Windows.settings(),
    /** Open gameplay instructions. */
    'open-help': () => Windows.help(),
    /** Open the in-game navigation menu. */
    'open-menu': () => Windows.menu(),
    /** Switch from the menu to the world map when combat is inactive. */
    'open-map': () => { if (Combat.active) return; Modal.close('menu', true); Windows.map(); },
    /** Switch from the menu to the backpack. */
    'open-inventory': () => { Modal.close('menu', true); Windows.inventory(); },
    /** Switch from the menu to the crafting window. */
    'open-craft': () => { Modal.close('menu', true); Windows.craft(); },
    /** Switch from the menu to the journal. */
    'open-journal': () => { Modal.close('menu', true); Windows.journal(); },
    /** Switch from the menu to the character window. */
    'open-character': () => { Modal.close('menu', true); Windows.character(); },
    /** Switch from the menu to Save Game. */
    'open-save': () => { Modal.close('menu', true); Saves.openSave(); },
    /** Confirm leaving the journey after closing the menu. */
    'return-title': () => { Modal.close('menu', true); returnToTitle(); },
    /** Toggle mute and update the HUD's sound state. */
    'toggle-mute': () => { audio.unlock(); audio.setMuted(!audio.muted); Render.last.topbar = null; Render.all(); },
    /** Switch to the selected mobile game region. */
    'panel': el => { UIState.panel = el.dataset.panel; updateTabbar(); },

    /** Open conversation with the selected NPC. */
    'talk': el => Dialogue.open(el.dataset.npc),
    /** Find and perform the chosen location action. */
    'location-action': el => {
        /** Location action referenced by the clicked control. */
        const a = World.location().actions.find(x => x.id === el.dataset.id);
        if (a) runLocationAction(a);
    },
    /** Attempt travel to the selected destination. */
    'travel': el => travelTo(el.dataset.id),

    /** Equip the chosen item and refresh equipment-dependent views. */
    'equip': el => {
        /** Rules outcome of attempting to equip the selected item. */
        const r = Hero.equip(el.dataset.id);
        if (!r.ok) { Toast.show(r.reason, 'error'); audio.play('error'); return; }
        audio.play('click');
        Render.all();
    },
    /** Unequip the slot and refresh the affected views. */
    'unequip': el => { Hero.unequip(el.dataset.slot); audio.play('click'); Render.all(); },
    /** Use a healing item from the backpack outside combat. */
    'use-item': el => {
        /** Result and amount healed by the selected consumable. */
        const r = Hero.useItem(el.dataset.id);
        if (!r.ok) { Toast.show(r.reason, 'error'); audio.play('error'); return; }
        audio.play('heal');
        Toast.show(`恢复了 ${r.healed} 点生命值。`, 'success');
        Game.requestAutosave();
        Render.all();
    },
    /** Select a backpack filter and reconcile its results. */
    'inv-filter': el => { UIState.invFilter = el.dataset.filter; Modal.update('inventory', Screens.inventory(UIState.invFilter)); },
    /** Spend an available point on the selected attribute. */
    'spend-point': el => { if (Hero.spendPoint(el.dataset.attr)) { audio.play('click'); Game.requestAutosave(); Render.all(); } },
    /** Activate the selected journal tab. */
    'journal-tab': el => { UIState.journalTab = el.dataset.tab; Modal.update('journal', Screens.journal(UIState.journalTab)); },

    /** Buy the selected merchant item. */
    'buy': el => Shop.buy(el.dataset.id),
    /** Sell the selected backpack item. */
    'sell': el => Shop.sell(el.dataset.id),
    /** Change between the merchant's Buy and Sell tabs. */
    'shop-tab': el => { UIState.shop.tab = el.dataset.tab; Shop.render(); },
    /** Craft the selected recipe and announce the result. */
    'craft': el => {
        /** Rules outcome of attempting the selected recipe. */
        const r = Crafting.craft(el.dataset.id);
        if (!r.ok) { Toast.show(r.reason, 'error'); audio.play('error'); return; }
        Toast.show(`已制作${r.item.name}。`, 'success');
        Render.all();
    },

    /** Save to the selected manual slot. */
    'save-slot': el => Saves.saveTo(el.dataset.slot),
    /** Restore the save in the selected slot. */
    'load-slot': el => Saves.load(el.dataset.slot),
    /** Confirm deletion of the selected slot. */
    'delete-slot': el => Saves.remove(el.dataset.slot),
    /** Confirm deletion of all local data and restore default preferences. */
    'erase-data': async () => {
        /** Whether the player explicitly confirmed erasing all data. */
        const ok = await confirmDialog({ title: '清除所有数据？', text: '此浏览器中的所有存档、累计统计和设置都将被删除。', confirmLabel: '全部清除', danger: true });
        if (!ok) return;
        Store.clearAll();
        window.mqAppearance.set('system');
        Game.settings = Store.loadSettings();
        Game.meta = Store.loadMeta();
        applySettings();
        Modal.close('settings', true);
        if (Game.state) { Game.state = null; audio.stopMusic(); Title.show(); } else Title.render();
        Toast.show('所有数据已清除。', 'info');
    },

    /** Select the race while retaining the typed name. */
    'pick-race': el => { Creation.readName(); UIState.creation.choice.race = el.dataset.id; Creation.render(); },
    /** Select the character class. */
    'pick-cls': el => { Creation.readName(); UIState.creation.choice.cls = el.dataset.id; Creation.render(); },
    /** Change the character background. */
    'pick-background': el => { Creation.readName(); UIState.creation.choice.background = el.dataset.id; Creation.render(); },
    /** Suggest a new name and clear the previous validation error. */
    'random-name': () => { UIState.creation.choice.name = Util.pick(RANDOM_NAMES); UIState.creation.error = ''; Creation.render(); },
    /** Advance the character wizard. */
    'creation-next': () => Creation.next(),
    /** Return to the previous creation step. */
    'creation-back': () => Creation.back(),
    /** Start the journey with the reviewed character. */
    'creation-begin': () => Creation.begin(),
    /** Advance to the next prologue page. */
    'prologue-next': () => Prologue.next(),
    /** Bypass the rest of the prologue. */
    'prologue-skip': () => Prologue.end(),

    /** Resolve the selected world event choice. */
    'event-choice': el => Events.choose(Number(el.dataset.index)),
    /** Continue after reading the event result. */
    'event-continue': () => Events.done(),

    /** Show the NPC's offer for the selected quest. */
    'dlg-offer': el => Dialogue.go('offer', { quest: el.dataset.id }),
    /** Ask about an ongoing quest. */
    'dlg-progress': el => Dialogue.go('progress', { quest: el.dataset.id }),
    /** Report back to the NPC with a ready quest. */
    'dlg-turnin': el => Dialogue.go('turnin', { quest: el.dataset.id }),
    /** Accept the NPC's quest. */
    'dlg-accept': el => Dialogue.accept(el.dataset.id),
    /** Complete a quest using the chosen hand-in option. */
    'dlg-complete': el => Dialogue.complete(el.dataset.id, el.dataset.choice),
    /** Return to the NPC's greeting and main actions. */
    'dlg-back': () => Dialogue.go('root', { line: Util.pick(DATA.npcs[UIState.dialogue.npc].greeting) }),
    /** Ask the NPC for another rumor. */
    'dlg-rumor': () => Dialogue.rumor(),
    /** Close the conversation and open the NPC's shop. */
    'dlg-shop': () => { /** Merchant NPC in the current conversation. */ const npc = DATA.npcs[UIState.dialogue.npc]; Dialogue.close(); Shop.open(npc.shop); },

    /** Dismiss the epilogue and keep exploring. */
    'ending-continue': () => { Modal.close('ending', true); focusStage(); },
    /** Leave the epilogue for the title screen. */
    'ending-title': () => { Modal.close('ending', true); audio.stopMusic(); Title.show(); },

    /** Submit the chosen combat action. */
    'combat': el => CombatUI.act(el.dataset.kind),
    /** Use the selected combat consumable. */
    'combat-item': el => CombatUI.act('item', el.dataset.id),
    /** Close the item picker without spending a turn. */
    'combat-item-close': () => CombatUI.togglePicker(false),
    /** Dismiss the battle result. */
    'combat-done': () => CombatUI.done()
};

/** Route delegated clicks from game markup to their controller actions. */
document.addEventListener('click', e => {
    /** Nearest actionable control, including clicks on nested icons. */
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    audio.unlock();
    if (Game.state) audio.startMusic();
    /** Controller handler for the dispatched action. */
    const handler = Actions[el.dataset.action];
    if (!handler) return;
    if (!['combat', 'combat-item', 'buy', 'sell'].includes(el.dataset.action)) audio.play('click');
    handler(el);
});

/** Persist and apply one user-facing setting from the React form. */
function setSetting(key, value) {
    Game.settings[key] = value;
    if (key === 'musicVolume' && value > 0 || key === 'sfxVolume') audio.unlock();
    Store.saveSettings(Game.settings);
    applySettings();
    if (key === 'musicVolume' && value > 0) audio.startMusic();
    if (key === 'sfxVolume') audio.play('coin');
}

/** Keep the wizard's hero preview current while the name field is edited. */
document.addEventListener('input', event => {
    /** The uncontrolled Carbon name field owns its current browser value. */
    const target = event.target;
    if (target.id !== 'hero-name') return;
    UIState.creation.choice.name = target.value;
    Creation.render();
});

/** Navigate a radio group or tablist with arrow keys and activate the adjacent item. */
function navigateGroup(event) {
    /** DOM roles identify the few widgets with non-native keyboard navigation. */
    const role = event.target.getAttribute('role');
    if (role !== 'tab' && role !== 'radio') return false;
    /** Radio groups are often displayed vertically, so accept either arrow axis. */
    const previous = event.key === 'ArrowLeft' || role === 'radio' && event.key === 'ArrowUp';
    /** Horizontal tablists intentionally leave Up and Down to scrolling. */
    const forward = event.key === 'ArrowRight' || role === 'radio' && event.key === 'ArrowDown';
    if (!previous && !forward && event.key !== 'Home' && event.key !== 'End') return false;
    /** Members stay keyed and retain their identity when a selection updates the view. */
    const members = Array.from(event.target.closest(role === 'tab' ? '[role="tablist"]' : '[role="radiogroup"]').querySelectorAll(`[role="${role}"]`));
    /** Current index is relative to the widget, not the dialog's total focus order. */
    const index = members.indexOf(event.target);
    /** Wrap arrow navigation at either end. */
    const next = event.key === 'Home' ? members[0] : event.key === 'End' ? members.at(-1) :
        members[(index + (previous ? -1 : 1) + members.length) % members.length];
    event.preventDefault();
    next.click();
    next.focus({ preventScroll: true });
    return true;
}

/** Map the combat's 1–5 shortcuts to its available actions. */
const combatKeys = { '1': 'attack', '2': 'ability', '3': 'defend', '4': 'item', '5': 'flee' };
/** Map exploration shortcuts to their in-game windows. */
const gameKeys = {
    m: Windows.map, i: Windows.inventory, c: Windows.character, j: Windows.journal,
    k: Windows.craft, s: Saves.openSave, '?': Windows.help, Escape: Windows.menu
};

/** Handle game-specific shortcuts while leaving native dialog Escape and Tab to the browser. */
document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Enter' && event.target.id === 'hero-name') {
        // Safari may report the IME confirmation after composition has ended.
        if (event.keyCode === 229) return;
        event.preventDefault();
        Creation.next();
        return;
    }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || navigateGroup(event)) return;
    if (Modal.top()?.id === 'combat' && Combat.active) {
        if (event.key === 'Escape' && CombatUI.pickerOpen) {
            event.preventDefault();
            CombatUI.togglePicker(false);
        } else if (combatKeys[event.key]) {
            event.preventDefault();
            CombatUI.act(combatKeys[event.key]);
        }
        return;
    }
    if (document.body.dataset.screen !== 'game' || Modal.anyOpen()) return;
    /** Use case-insensitive alphabetic shortcuts while preserving named keys. */
    const action = gameKeys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (action) {
        event.preventDefault();
        audio.unlock();
        audio.startMusic();
        action();
    }
});

/* ---------------------------------------------------------------------------
   Bus wiring and boot
   --------------------------------------------------------------------------- */

Bus.on('toast', ({ msg, type }) => Toast.show(msg, type));
Bus.on('update', () => Render.schedule());
Bus.on('log', () => Render.schedule());
Bus.on('sfx', name => audio.play(name));
Bus.on('levelup', level => { Toast.show(`升级了！你现在是 ${level} 级。`, 'levelup'); audio.play('levelup'); });
Bus.on('saved', slot => {
    /** Spell out the save status in the game's live region. */
    const el = $('save-indicator');
    if (!el) return;
    renderMarkup(el, slot === 'auto' ? '已自动保存' : '已保存');
    el.classList.add('show');
    clearTimeout(Bus.indicatorTimer);
    Bus.indicatorTimer = setTimeout(() => el.classList.remove('show'), 1400);
});

/** @typedef {{savedAt: number, panel: string}} ReloadCheckpoint Tab-local pointer to a v1 autosave. */

/** Tab-local pointer to the exact autosave written when this page was left. */
const reloadKey = 'mq.reload.v1';

/** Save a safe checkpoint on exit without overwriting manual slots. */
function saveReloadCheckpoint() {
    /** Only arm reload recovery after the current adventure was saved. */
    const savedAt = Game.settings.autoSave ? Game.saveSlot('auto') : null;
    try {
        if (savedAt === null) sessionStorage.removeItem(reloadKey);
        else sessionStorage.setItem(reloadKey, JSON.stringify({ savedAt, panel: UIState.panel }));
    } catch { /* The normal autosave remains available on the title screen. */ }
}

/** @returns {ReloadCheckpoint | null} This tab's one-shot checkpoint, available only on reload. */
function takeReloadCheckpoint() {
    try {
        /** Stored metadata, not a second copy of the save. */
        const raw = sessionStorage.getItem(reloadKey);
        if (!raw) return null;
        sessionStorage.removeItem(reloadKey);
        if (!Game.settings.autoSave || performance.getEntriesByType('navigation')[0]?.type !== 'reload') return null;
        /** @type {ReloadCheckpoint | null} */
        const checkpoint = JSON.parse(raw);
        return Number.isFinite(checkpoint?.savedAt) ? checkpoint : null;
    } catch { return null; }
}

/** Start the clock and restore a valid reload checkpoint or open the title. */
function boot() {
    setInterval(() => { if (document.visibilityState === 'visible') Game.tick(); }, 1000);
    window.addEventListener('pagehide', saveReloadCheckpoint);
    /** Only this tab's latest successful exit save is eligible for automatic load. */
    const checkpoint = takeReloadCheckpoint();
    if (checkpoint && Game.loadSlot('auto', checkpoint.savedAt)) {
        /** Resolve the saved panel against the currently supported controls. */
        const panel = document.querySelector(`.tabbar [data-panel="${CSS.escape(checkpoint.panel)}"]`)?.dataset.panel;
        enterGame(panel);
    } else {
        applySettings();
        Title.show();
        if (checkpoint) Toast.show('无法恢复刷新前的进度，可从标题画面读取存档。', 'error');
    }
    document.body.classList.add('ready');
    /** The initial loading overlay to fade out after boot. */
    const boot = $('boot');
    if (boot) { boot.classList.add('done'); setTimeout(() => boot.remove(), 400); }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
