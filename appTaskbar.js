import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Mtk from 'gi://Mtk';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import { DockModule, dockButton } from './dockModule.js';
import { attachAppMenu } from './appContextMenu.js';
import { EASING, grow, shrink } from './animations.js';
import { createReorder } from './appDrag.js';
import { arrange } from './order.js';
import { setUrgent } from './urgency.js';
import { updateProgress, watchProgress } from './launcherProgress.js';
import { attachPreviews } from './windowPreviews.js';
import { badgeHolder, setBadge, unreadCount, watchNotifications } from './notificationBadges.js';

const DOT_WIDTH = 4;
const FOCUSED_DOT_WIDTH = 10;

// Sabitlenmemiş uygulamaların sürüklenen yeri; kilit ekranından sonra da korunur
let order = [];
// Her ekranın görev çubuğu; birinde sıra değişince hepsi yenilenir
const refreshers = new Set();

// Uygulamanın görev çubuğunda sayılan pencereleri, açılış sırasıyla
function appWindows(app, isolate) {
    return app.get_windows()
        .filter(w => !w.skip_taskbar)
        // Ayrık modda yalnızca etkin çalışma alanındaki pencereler sayılır
        .filter(w => !isolate ||
            w.located_on_workspace(global.workspace_manager.get_active_workspace()))
        .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
}

// Düğme bir kez oluşturulur; pencere durumu updateButton ile güncellenir
function appButton(app, size, module, reorder, isolate) {
    const icon = app.create_icon_texture(size);
    const {holder, badge} = badgeHolder(icon);
    const button = dockButton(holder, app.get_name());
    button.badge = badge;
    button.app = app;
    button.dots = new Map();
    button.button_mask = St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE;
    const openMenu = attachAppMenu(button, app, module);
    button.connect('clicked', (_button, mouseButton) => {
        if (mouseButton === Clutter.BUTTON_SECONDARY) {
            openMenu();
            return;
        }

        if (mouseButton === Clutter.BUTTON_MIDDLE) {
            if (app.can_open_new_window())
                app.open_new_window(-1);
            else
                app.activate();
            Main.overview.hide();
            return;
        }

        // En son kullanılan pencere önde gelecek sırayla
        const windows = app.get_windows().filter(w => !w.skip_taskbar);
        const workspace = global.workspace_manager.get_active_workspace();
        const here = windows.filter(w => w.located_on_workspace(workspace));
        const focus = global.display.get_focus_window();
        if (!Main.overview.visible && focus && here.includes(focus)) {
            // Odaktaki uygulamaya tıklamak bu alandaki pencerelerini küçültür
            here.filter(w => w.can_minimize()).forEach(w => w.minimize());
            return;
        }

        // Alanlar ayrık ve uygulama yalnızca başka alanda çalışıyor
        if (isolate && here.length === 0 && windows.length > 0) {
            if (app.can_open_new_window()) {
                app.open_new_window(-1);
            } else {
                // İkinci pencere açılamıyorsa mevcut pencere buraya alınır
                windows[0].change_workspace(workspace);
                Main.activateWindow(windows[0]);
            }
            return;
        }

        const target = here.find(w => !w.minimized) ?? here[0] ?? windows[0];
        // Ayrım kapalıyken başka alandaki pencere taşınmaz, o alana gidilir
        if (target)
            Main.activateWindow(target);
        else
            app.activate();
    });

    // Silinen düğmenin nabız zamanlayıcısı kalmasın
    button.connect('destroy', () => setUrgent(button, false));
    attachPreviews(button, module, () => appWindows(app, isolate));
    reorder.attach(button, app, icon);

    return button;
}

function updateButton(button, isolate, size) {
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
    const focus = global.display.get_focus_window();
    const open = appWindows(button.app, isolate);
    setBadge(button.badge, unreadCount(button.app));

    // Kapanan pencerelerin noktaları küçülerek kaybolur
    for (const [win, dot] of button.dots) {
        if (open.includes(win))
            continue;
        button.dots.delete(win);
        dot.ease({...EASING, width: 0, opacity: 0, onComplete: () => dot.destroy()});
    }

    for (const win of open) {
        let dot = button.dots.get(win);
        if (!dot) {
            dot = new St.Widget({style_class: 'modular-dock-dot', width: 0, opacity: 0});
            button.dotRow.add_child(dot);
            button.dots.set(win, dot);
        }

        const focused = win === focus;
        if (focused)
            dot.add_style_class_name('focused');
        else
            dot.remove_style_class_name('focused');

        dot.ease({
            ...EASING,
            width: (focused ? FOCUSED_DOT_WIDTH : DOT_WIDTH) * scale,
            opacity: 255,
        });
    }

    updateProgress(button, size);
    setUrgent(button, open.some(w => w.demands_attention || w.urgent));

    if (open.includes(focus))
        button.add_style_class_name('focused');
    else
        button.remove_style_class_name('focused');
}

export function createAppTaskbarModule(onChanged, size, isolate) {
    let actorRef;
    const module = new DockModule({
        name: 'app-taskbar',
        scrollable: true,
        build: actor => {
            actorRef = actor;
            actor.add_style_class_name('modular-dock-apps');
        },
    });

    const favorites = AppFavorites.getAppFavorites();
    const appSystem = Shell.AppSystem.get_default();

    let ready = false;
    // Başka çalışma alanına taşınmasını izlediğimiz pencereler
    const tracked = new Set();
    const laters = global.compositor.get_laters();

    const reorder = createReorder({
        module,
        box: actorRef,
        size,
        createButton: app => {
            const button = appButton(app, size, module, reorder, isolate);
            updateButton(button, isolate, size);
            return button;
        },
        onDrop: (dragged, pin) => {
            order = actorRef.get_children()
                .filter(b => !b.leaving).map(b => b.app.get_id());
            const id = dragged.app.get_id();
            const position = order
                .filter(i => i === id || favorites.isFavorite(i)).indexOf(id);

            if (!pin) {
                if (favorites.isFavorite(id))
                    favorites.moveFavoriteToPos(id, position);
                return;
            }

            // Izgara, sürükleme bitmeden simgesini yok etmesin diye ertele
            laters.add(Meta.LaterType.BEFORE_REDRAW, () => {
                if (favorites.isFavorite(id))
                    favorites.moveFavoriteToPos(id, position);
                else
                    favorites.addFavoriteAtPos(id, position);
                return GLib.SOURCE_REMOVE;
            });
        },
        onEnd: () => {
            refreshers.forEach(queue => queue());
        },
    });

    const refresh = () => {
        // Sürükleme sürerken sıra elimizin altından değişmesin
        if (reorder.active) {
            return;
        }

        const pinned = favorites.getFavorites();
        const byId = new Map(pinned.map(app => [app.get_id(), app]));
        for (const app of appSystem.get_running()) {
            if (!byId.has(app.get_id()))
                byId.set(app.get_id(), app);
        }
        const ids = arrange([...byId.keys()], pinned.map(a => a.get_id()), order);

        const existing = new Map(actorRef.get_children()
            .filter(b => !b.leaving).map(b => [b.app, b]));
        let previous = null;
        for (const id of ids) {
            const app = byId.get(id);
            let button = existing.get(app);
            const isNew = !button;
            if (isNew) {
                button = appButton(app, size, module, reorder, isolate);
                actorRef.add_child(button);
            } else {
                existing.delete(app);
            }
            if (previous)
                actorRef.set_child_above_sibling(button, previous);
            else
                actorRef.set_child_below_sibling(button, null);
            updateButton(button, isolate, size);
            if (isNew && ready)
                grow(button);
            previous = button;
        }
        for (const button of existing.values()) {
            button.leaving = true;
            button.reactive = false;
            shrink(button, () => button.destroy());
        }
        if (isolate)
            trackWindows([...byId.values()]);
        onChanged();
    };

    const trackWindows = apps => {
        for (const win of apps.flatMap(app => app.get_windows())) {
            if (tracked.has(win))
                continue;
            tracked.add(win);
            win.connectObject(
                'workspace-changed', () => queueRefresh(),
                'unmanaged', () => tracked.delete(win),
                tracked);
        }
    };

    // Art arda gelen sinyalleri bir sonraki karede tek yenilemede topla
    let refreshSource = 0;
    const queueRefresh = () => {
        if (refreshSource || !ready)
            return;
        refreshSource = laters.add(Meta.LaterType.BEFORE_REDRAW, () => {
            refreshSource = 0;
            refresh();
            return GLib.SOURCE_REMOVE;
        });
    };
    const tracker = Shell.WindowTracker.get_default();

    let unwatch = null;
    let unwatchProgress = null;
    // Küçültme/geri getirme animasyonunun hedefi: uygulamanın düğmesi
    module.updateIconGeometry = wanted => {
        const area = module._rect;
        if (!area)
            return;

        for (const button of actorRef.get_children()) {
            const [x] = button.get_transformed_position();
            const [width] = button.get_transformed_size();
            if (Number.isNaN(x) || width <= 0)
                continue;
            const rect = new Mtk.Rectangle({
                // Kaydırılıp görünmez kalan düğme için modülün kenarı hedeflenir
                x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
                y: area.y,
                width: Math.round(width),
                height: Math.round(width),
            });
            button.app.get_windows().filter(wanted)
                .forEach(win => win.set_icon_geometry(rect));
        }
    };

    const originalEnable = module.enable.bind(module);
    module.enable = () => {
        originalEnable();
        favorites.connectObject('changed', queueRefresh, module);
        appSystem.connectObject(
            'app-state-changed', queueRefresh,
            'installed-changed', queueRefresh,
            module);
        tracker.connectObject('tracked-windows-changed', queueRefresh, module);
        global.display.connectObject(
            'notify::focus-window', queueRefresh,
            'window-demands-attention', queueRefresh,
            'window-marked-urgent', queueRefresh,
            module);
        global.workspace_manager.connectObject(
            'active-workspace-changed', queueRefresh, module);
        unwatch = watchNotifications(module, () => {
            for (const button of actorRef.get_children())
                setBadge(button.badge, unreadCount(button.app));
        });
        unwatchProgress = watchProgress(() => {
            for (const button of actorRef.get_children())
                updateProgress(button, size);
        });
        refreshers.add(queueRefresh);
        refresh();
        ready = true;
    };

    const originalDisable = module.disable.bind(module);
    module.disable = () => {
        refreshers.delete(queueRefresh);
        unwatch?.();
        unwatch = null;
        unwatchProgress?.();
        unwatchProgress = null;
        favorites.disconnectObject(module);
        appSystem.disconnectObject(module);
        tracker.disconnectObject(module);
        global.display.disconnectObject(module);
        global.workspace_manager.disconnectObject(module);
        tracked.forEach(win => win.disconnectObject(tracked));
        tracked.clear();
        if (refreshSource) {
            laters.remove(refreshSource);
            refreshSource = 0;
        }
        ready = false;
        reorder.destroy();
        originalDisable();
    };

    return module;
}
