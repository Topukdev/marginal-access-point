import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Ekran dışındaki bekleme yeri
const PARK = -20000;
const END_DELAY = 300;

// getTargets: her ekran için {module, button, panel} — dock yeniden kurulunca değişir
export class TrashDrop {
    constructor(path, getTargets) {
        this._getTargets = getTargets;
        this._window = null;
        this._targets = null;
        this._target = null;
        this._over = false;
        this._endSource = 0;
        this._saved = [];
        this._cancellable = new Gio.Cancellable();

        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE});
        try {
            this._client = Meta.WaylandClient.new_subprocess(global.context, launcher,
                ['gjs', '-m', `${path}/helper/trashDropHelper.js`]);
        } catch (e) {
            logError(e, 'Trash Drop yardımcısı başlatılamadı');
            return;
        }
        this._read(new Gio.DataInputStream({
            base_stream: this._client.get_subprocess().get_stdout_pipe(),
        }));

        global.display.connectObject(
            'window-created', (_display, win) => this._adopt(win),
            'notify::focus-window', () => this._keepFocusAway(),
            this);
        Main.xdndHandler.connectObject(
            'drag-begin', () => this._begin(),
            'drag-end', () => this._scheduleEnd(),
            this);
        global.backend.get_dnd().connectObject(
            'dnd-position-change', (_dnd, x, y) => this._position(x, y),
            this);
    }

    _read(stream) {
        stream.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable, (source, result) => {
            let line;
            try {
                [line] = source.read_line_finish_utf8(result);
            } catch {
                return;
            }
            if (line === null)
                return;

            if (line === 'enter' || line === 'motion') {
                this._cancelEnd();
                this._target?.button.add_style_class_name('drop-target');
            } else if (line === 'leave') {
                this._scheduleEnd();
            } else if (line === 'drop') {
                this._end();
            }
            this._read(source);
        });
    }

    _adopt(win) {
        if (this._window || !this._client.owns_window(win))
            return;

        this._window = win;
        win.hide_from_window_list?.();
        win.set_type?.(Meta.WindowType.DOCK);
        win.make_above();
        win.stick();
        win.connect('unmanaged', () => (this._window = null));
        win.connect('shown', () => this._over || this._park());
    }

    _keepFocusAway() {
        const focus = global.display.focus_window;
        if (focus && focus !== this._window)
            this._lastFocus = focus;
        else if (focus && this._lastFocus?.get_compositor_private())
            this._lastFocus.activate(global.get_current_time());
    }

    // Sürükleme başlayınca gizli çöp kutusu ortaya çıkar
    _begin() {
        this._cancelEnd();
        if (this._targets)
            return;
        this._targets = this._getTargets();
        this._targets.forEach(t => t.module.setMenuOpen(this, true));
    }

    _position(x, y) {
        this._cancelEnd();
        this._begin();
        if (!this._window || !this._targets)
            return;

        // İmlecin altındaki çöp kutusu (hangi ekranda olursa olsun)
        let rect = null;
        const found = this._targets.find(target => {
            const [bx, by] = target.button.get_transformed_position();
            const [width, height] = target.button.get_transformed_size();
            rect = {bx, by, width, height};
            return x >= bx && x < bx + width && y >= by && y < by + height;
        });
        if (this._over && found === this._target)
            return;
        this._leave();
        if (!found)
            return;

        this._target = found;
        const {bx, by, width, height} = rect;
        this._over = true;
        // Dock istemci pencerelerinin üstündedir; bırakma yardımcıya ulaşsın
        // diye sürükleme boyunca fareye kapatılır
        const {module, panel} = this._target;
        this._disableInput(module.actor);
        if (panel)
            this._disableInput(panel.actor);
        this._window.move_resize_frame(false, Math.round(bx), Math.round(by),
            Math.round(width), Math.round(height));
        this._window.raise();
        const actor = this._window.get_compositor_private();
        if (actor)
            actor.opacity = 255;
    }

    _disableInput(actor) {
        if (actor.reactive) {
            actor.reactive = false;
            this._saved.push(actor);
        }
        actor.get_children().forEach(child => this._disableInput(child));
    }

    _park() {
        if (!this._window)
            return;
        this._window.move_resize_frame(false, PARK, PARK, 64, 64);
        const actor = this._window.get_compositor_private();
        if (actor)
            actor.opacity = 0;
    }

    _leave() {
        if (!this._over)
            return;
        this._over = false;
        this._saved.splice(0).forEach(actor => (actor.reactive = true));
        this._target?.button.remove_style_class_name('drop-target');
        this._park();
    }

    _scheduleEnd() {
        this._cancelEnd();
        this._endSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, END_DELAY, () => {
            this._endSource = 0;
            this._end();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelEnd() {
        if (this._endSource) {
            GLib.source_remove(this._endSource);
            this._endSource = 0;
        }
    }

    _end() {
        this._cancelEnd();
        this._leave();
        this._targets?.forEach(t => t.module.setMenuOpen(this, false));
        this._targets = null;
        this._target = null;
    }

    // Dock yok edilmeden önce de çağrılır
    reset() {
        this._end();
    }

    destroy() {
        this._end();
        this._cancellable.cancel();
        global.display.disconnectObject(this);
        Main.xdndHandler.disconnectObject(this);
        global.backend.get_dnd().disconnectObject(this);
        this._client?.get_subprocess().force_exit();
        this._client = null;
    }
}
