import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';
import { Extension, gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { createTrashModule } from './trashModule.js';
import { createAppTaskbarModule } from './appTaskbar.js';
import { createStorageModule } from './storageModule.js';
import { createShowAppsModule } from './showAppsModule.js';
import { DesktopIconsArea } from './desktopIcons.js';
import { overrideShellStrings } from './shellStrings.js';
import { setSizing } from './dockModule.js';
import { TrashDrop } from './trashDrop.js';
import { PanelBar } from './panelBar.js';
import { raisePreviewTitles } from './previewTitles.js';

const EDGE = 16;
const PANEL_EDGE = 4;
const GAP = 12;
// Köşe bölümü ile yanındaki ayraç arasındaki boşluk
const SEPARATOR_GAP = 4;
// Modüllerin yanlarındaki görünmez seçme payı
const HIT_PADDING = 24;
// Modülün üstündeki pay (alt boşluk zaten modül yüksekliğine dahil)
const EXTRA_SPACE = 6;

export default class ModularDockExtension extends Extension {
    enable() {
        // metadata.json çevrilemediği için Uzantılar uygulamasındaki ad burada ayarlanır
        const {metadata} = Main.extensionManager.lookup(this.uuid);
        metadata.name = _('Marginal Access Point');
        metadata.description = _('Four independent access modules with per-module intelligent autohide.');

        this._restoreStrings = overrideShellStrings();
        this._restoreTitles = raisePreviewTitles();
        this._settings = this.getSettings();
        this._createDock();
        this._trashDrop = new TrashDrop(this.path, () => (this._docks ?? []).map(dock => ({
            module: dock.trash,
            button: dock.trash.box.get_first_child(),
            panel: dock.panel,
        })));
        this._settings.connectObject(
            'changed::icon-size', () => this._recreateDock(),
            'changed::isolate-workspaces', () => this._recreateDock(),
            'changed::show-network-mounts', () => this._recreateDock(),
            'changed::all-monitors', () => this._recreateDock(),
            'changed::narrow', () => this._recreateDock(),
            'changed::panel-mode', () => this._recreateDock(),
            'changed::swap-corners', () => this._relayout(),
            'changed::background-opacity', () => this._applySettings(),
            'changed::autohide', () => {
                this._applySettings();
                this._relayout();
            },
            this);
    }

    disable() {
        this._settings.disconnectObject(this);
        this._trashDrop.destroy();
        this._trashDrop = null;
        this._destroyDock();
        this._restoreTitles();
        this._restoreTitles = null;
        this._restoreStrings();
        this._restoreStrings = null;
        this._settings = null;
    }

    _recreateDock() {
        this._trashDrop?.reset();
        this._destroyDock();
        this._createDock();
    }

    _applySettings() {
        const opacity = this._settings.get_double('background-opacity');
        const autohide = this._settings.get_boolean('autohide');
        for (const dock of this._docks) {
            this._setStrut(dock, !autohide);
            for (const module of dock.modules)
                module.apply(opacity, autohide);
            dock.panel?.apply(opacity, autohide);
        }
    }

    // Alan yalnızca otomatik gizleme kapalıyken ayrılır
    _setStrut(dock, enabled) {
        if (dock.strutAdded === enabled)
            return;

        if (enabled) {
            Main.layoutManager.addChrome(dock.strut, {
                affectsStruts: true,
                trackFullscreen: true,
            });
        } else {
            Main.layoutManager.removeChrome(dock.strut);
        }
        dock.strutAdded = enabled;
    }

    // Dock kurulacak ekranların numaraları
    _monitorIndices() {
        const {monitors, primaryIndex} = Main.layoutManager;
        if (this._settings.get_boolean('all-monitors'))
            return monitors.map((_monitor, i) => i);
        return primaryIndex < 0 ? [] : [primaryIndex];
    }

    _createDock() {
        // Genel görünüm: Dash'in içini gizle, kutusunu dock kadar yer tutucu yap
        const dash = Main.overview.dash;
        this._dashChildren = dash.get_children().filter(child => child.visible);
        this._dashChildren.forEach(child => child.hide());

        this._desktopIcons = new DesktopIconsArea(this.uuid);

        const size = setSizing(this._settings.get_int('icon-size'),
            this._settings.get_boolean('narrow'));
        this._docks = this._monitorIndices().map(index => this._buildDock(index, size));
        this._lastScroll = 0;
        this._applySettings();
        this._addFocusGroups(this._docks[0]);
        for (const dock of this._docks) {
            for (const module of dock.modules)
                module.enable();

            const actors = dock.modules.map(m => m.actor);
            if (dock.panel)
                actors.push(dock.panel.actor);
            for (const actor of actors)
                actor.connect('scroll-event', (_actor, event) => this._onScroll(event));
        }

        const check = () => this._docks?.forEach(
            dock => dock.modules.forEach(m => m.scheduleCheck()));

        global.display.connectObject(
            'window-created', (_display, win) => {
                this._trackWindow(win, check);
                check();
            },
            'restacked', () => {
                check();
                this._queueIconGeometry();
            },
            'in-fullscreen-changed', check,
            this);
        global.workspace_manager.connectObject('active-workspace-changed', check, this);
        Main.overview.connectObject('showing', check, 'hidden', check, this);
        Main.layoutManager.connectObject('monitors-changed', () => {
            // Ekran takılıp çıkınca dock sayısı ya da yeri değişir
            const now = this._monitorIndices().join();
            if (now === this._docks.map(d => d.index).join())
                this._relayout();
            else
                this._recreateDock();
        }, this);

        for (const actor of global.get_window_actors())
            this._trackWindow(actor.meta_window, check);

        this._relayout();
    }

    // Modüller ya da panel Ctrl+Alt+Tab listesine eklenir; yok edilen yok edilince kendiliğinden çıkar.
    // Liste yinelenmesin diye yalnızca ilk dock eklenir
    _addFocusGroups(dock) {
        if (!dock)
            return;

        // Panel modunda tek seçenek: panelin tamamı
        const {panel} = dock;
        if (panel) {
            Main.ctrlAltTabManager.addGroup(panel.actor, _('Panel'), 'user-desktop-symbolic',
                {focusCallback: () => panel.focusFromKeyboard()});
            return;
        }

        const groups = [
            [dock.showApps, _('Show Apps'), 'view-app-grid-symbolic'],
            [dock.apps, _('Apps'), 'application-x-executable-symbolic'],
            [dock.storage, _('Disks'), 'drive-harddisk-symbolic'],
            [dock.trash, _('Trash'), 'user-trash-symbolic'],
        ];
        for (const [module, name, icon] of groups) {
            Main.ctrlAltTabManager.addGroup(module.actor, name, icon,
                {focusCallback: () => module.focusFromKeyboard()});
        }
    }

    // Bir ekranın dock'u: dört modül, varsa panel ve yer ayıran şerit
    _buildDock(index, size) {
        const dock = {
            index,
            // Görünmez bir şeritle çalışma alanından yer ayır
            strut: new St.Widget({reactive: false}),
            strutAdded: false,
        };
        const relayout = () => this._relayout();
        // Arka plan modüllerden önce eklenir ki altlarında kalsın
        dock.panel = this._settings.get_boolean('panel-mode') ? new PanelBar() : null;
        dock.trash = createTrashModule(size);
        dock.apps = createAppTaskbarModule(relayout, size,
            this._settings.get_boolean('isolate-workspaces'));
        dock.storage = createStorageModule(relayout, size,
            this._settings.get_boolean('show-network-mounts'));
        dock.showApps = createShowAppsModule(size);
        dock.modules = [dock.trash, dock.apps, dock.storage, dock.showApps];

        for (const module of dock.modules) {
            module.onResize = relayout;
            if (dock.panel)
                module.setPanel(dock.panel);
        }
        return dock;
    }

    _trackWindow(win, check) {
        win.connectObject(
            'position-changed', check,
            'size-changed', check,
            'notify::minimized', check,
            'unmanaged', check,
            this);
    }

    // Dock üstünde tekerlek: yukarı önceki, aşağı sonraki çalışma alanı
    _onScroll(event) {
        if (!this._settings.get_boolean('scroll-workspaces'))
            return Clutter.EVENT_PROPAGATE;

        const motion = {
            [Clutter.ScrollDirection.UP]: Meta.MotionDirection.LEFT,
            [Clutter.ScrollDirection.LEFT]: Meta.MotionDirection.LEFT,
            [Clutter.ScrollDirection.DOWN]: Meta.MotionDirection.RIGHT,
            [Clutter.ScrollDirection.RIGHT]: Meta.MotionDirection.RIGHT,
        }[event.get_scroll_direction()];
        // Yumuşak kaydırma olayları sayılmaz, yalnızca adımlı olanlar
        if (motion === undefined)
            return Clutter.EVENT_PROPAGATE;

        // Hızlı çevrilen tekerlek alanları uçurmasın
        const time = event.get_time();
        if (time - this._lastScroll < 200)
            return Clutter.EVENT_STOP;
        this._lastScroll = time;

        const active = global.workspace_manager.get_active_workspace();
        const next = active.get_neighbor(motion);
        if (next !== active)
            Main.wm.actionMoveWorkspace(next);
        return Clutter.EVENT_STOP;
    }

    _relayout() {
        if (!this._docks)
            return;

        const margins = {};
        for (const dock of this._docks) {
            const monitor = Main.layoutManager.monitors[dock.index];
            if (monitor)
                margins[dock.index] = this._placeDock(dock, monitor);
        }
        // Genel görünüm ve masaüstü simgeleri de dock alanının üstünde kalsın
        const [reserved] = Object.values(margins);
        if (reserved)
            Main.overview.dash.set_height(reserved);
        this._desktopIcons.setBottomMargins(margins);
        this._queueIconGeometry();
    }

    // Ortadaki grup köşe modüllerine binecekse görev çubuğu ve diskler kaydırılır
    _fitModules(dock, monitor, left, right, hasStorage, scale) {
        const corner = Math.max(left.measure() - left.padRight,
            right.measure() - right.padLeft);
        let space = monitor.width - 2 * (corner + GAP * scale) - dock.apps.chromeWidth();
        if (hasStorage) {
            space -= GAP + dock.storage.chromeWidth();
            // Diskler yerin en az üçte birini, görev çubuğu boş bırakırsa fazlasını alır
            const storage = Math.min(dock.storage.contentWidth(),
                Math.max(space * 0.3, space - dock.apps.contentWidth()));
            dock.storage.fit(storage);
            space -= storage;
        }
        dock.apps.fit(space);
    }

    // Allocation bitmeden düğme konumları okunamaz, o yüzden biraz beklenir
    _queueIconGeometry() {
        if (this._geometrySource)
            return;

        this._geometrySource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._geometrySource = 0;
            const docks = this._docks ?? [];
            for (const dock of docks) {
                dock.apps.updateIconGeometry(win => {
                    const monitor = win.get_monitor();
                    // Kendi ekranında dock yoksa ilk dock hedeflenir
                    return docks.some(d => d.index === monitor)
                        ? monitor === dock.index : dock === docks[0];
                });
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    // Modülleri verilen ekrana yerleştirir, ayrılan yüksekliği döndürür
    _placeDock(dock, monitor) {
        const height = dock.trash.measureHeight();
        const reserved = height + (dock.panel ? 0 : EXTRA_SPACE);
        const edge = dock.panel ? PANEL_EDGE : EDGE;
        dock.panel?.place(monitor, height);
        dock.strut.set_position(monitor.x, monitor.y + monitor.height - reserved);
        dock.strut.set_size(monitor.width, reserved);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const hit = HIT_PADDING * scale;

        // Kenar modüllerinin hitbox'ı ekran köşesine kadar uzanır
        const swap = this._settings.get_boolean('swap-corners');
        const left = swap ? dock.trash : dock.showApps;
        const right = swap ? dock.showApps : dock.trash;
        left.setPadding(edge, hit);
        left.place(monitor, monitor.x);
        right.setPadding(hit, edge);
        right.place(monitor, monitor.x + monitor.width - right.measure());

        // Görev çubuğu + (varsa) disk modülü tek grup olarak ortalanır;
        // bitişik kenarlarda paylar çakışmasın diye boşluk ikiye bölünür
        const hasStorage = !dock.storage.empty;
        dock.apps.setPadding(hit, hasStorage ? GAP / 2 : hit);
        dock.storage.setPadding(GAP / 2, hit);

        this._fitModules(dock, monitor, left, right, hasStorage, scale);

        const visibleWidth = module => module.measure() - module.padLeft - module.padRight;
        const appsWidth = visibleWidth(dock.apps);
        const total = appsWidth + (hasStorage ? GAP + visibleWidth(dock.storage) : 0);
        const x = monitor.x + Math.round((monitor.width - total) / 2);

        dock.apps.place(monitor, x - dock.apps.padLeft);
        dock.storage.place(monitor, x + appsWidth + GAP - dock.storage.padLeft);

        if (dock.panel) {
            // Köşe ayraçları köşe bölümünün hemen yanında, üçüncüsü
            // uygulamalarla disklerin tam ortasında durur (panele göre x)
            const gap = SEPARATOR_GAP * scale;
            const positions = [
                left.measure() - left.padRight + gap,
                monitor.width - right.measure() + right.padLeft - gap - scale,
            ];
            if (hasStorage)
                positions.push(x - monitor.x + appsWidth + Math.round((GAP - scale) / 2));
            dock.panel.setSeparators(positions, scale);
        }
        return reserved;
    }

    _destroyDock() {
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        for (const actor of global.get_window_actors())
            actor.meta_window?.disconnectObject(this);

        if (this._geometrySource) {
            GLib.source_remove(this._geometrySource);
            this._geometrySource = 0;
        }
        for (const dock of this._docks) {
            // Dock kalkınca pencereler eski hedefe küçülmesin
            global.get_window_actors().forEach(
                a => a.meta_window.set_icon_geometry(null));
            for (const module of dock.modules)
                module.disable();
            dock.panel?.destroy();
            this._setStrut(dock, false);
            dock.strut.destroy();
        }
        this._docks = null;

        this._desktopIcons.destroy();
        this._desktopIcons = null;

        Main.overview.dash.set_height(-1);
        this._dashChildren.forEach(child => child.show());
        this._dashChildren = null;
    }
}
