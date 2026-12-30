import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SHOW_DELAY = 400;
const HIDE_DELAY = 250;
const WIDTH = 200;
const HEIGHT = 130;
const GAP = 14;

// Aynı anda yalnızca bir ön izleme açık kalır
let closeCurrent = null;

// getWindows boş dönerse ön izleme açılmaz, düğmenin adı gösterilir
export function attachPreviews(button, module, getWindows) {
    let popup = null;
    let source = 0;

    const clearTimer = () => {
        if (source) {
            GLib.source_remove(source);
            source = 0;
        }
    };
    const startTimer = (delay, callback) => {
        clearTimer();
        source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            source = 0;
            callback();
            return GLib.SOURCE_REMOVE;
        });
    };

    const close = () => {
        clearTimer();
        if (!popup)
            return;

        const closing = popup;
        popup = null;
        closeCurrent = null;
        global.display.disconnectObject(closing);
        Main.overview.disconnectObject(closing);
        closing.windows.forEach(w => w.disconnectObject(closing));
        Main.layoutManager.removeChrome(closing);
        closing.destroy();
        module.setMenuOpen(closing, false);
    };

    // Fare düğmeden de ön izlemeden de ayrılınca kapanır
    const hoverChanged = () => {
        if (button.hover || popup?.hover) {
            if (popup)
                clearTimer();
            else if (getWindows().length > 0 && !Main.overview.visible)
                startTimer(SHOW_DELAY, open);
        } else if (popup) {
            startTimer(HIDE_DELAY, close);
        } else {
            clearTimer();
        }
    };

    const open = () => {
        const windows = getWindows();
        if (windows.length === 0 || !button.mapped)
            return;

        closeCurrent?.();
        closeCurrent = close;
        button.hideTooltip();

        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const monitor = Main.layoutManager.findMonitorForActor(button) ??
            Main.layoutManager.primaryMonitor;
        // Çok pencere varsa kareler ekrana sığacak kadar daralır
        const width = Math.min(WIDTH * scale,
            Math.floor((monitor.width - 40 * scale) / windows.length) - 20 * scale);
        const height = HEIGHT * scale;

        popup = new St.BoxLayout({
            style_class: 'modular-dock-previews',
            reactive: true,
            track_hover: true,
            opacity: 0,
        });
        popup.windows = windows;

        for (const win of windows) {
            const actor = win.get_compositor_private();
            if (!actor)
                continue;

            const ratio = Math.min(width / actor.width, height / actor.height, 1);
            const frame = new St.Bin({
                child: new Clutter.Clone({
                    source: actor,
                    width: actor.width * ratio,
                    height: actor.height * ratio,
                    x_align: Clutter.ActorAlign.CENTER,
                    y_align: Clutter.ActorAlign.CENTER,
                }),
            });
            frame.set_size(width, height);

            const title = new St.Label({
                text: win.get_title() ?? '',
                x_align: Clutter.ActorAlign.CENTER,
            });
            title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            title.style = `max-width: ${Math.floor(width / scale)}px;`;

            const column = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
            column.add_child(frame);
            column.add_child(title);

            const item = new St.Button({
                style_class: 'modular-dock-preview',
                child: column,
                can_focus: true,
                track_hover: true,
            });
            item.connect('clicked', () => {
                close();
                Main.activateWindow(win);
            });

            // Kapatma düğmesi ön izlemenin sağ üst köşesinde durur
            const cell = new St.Widget({layout_manager: new Clutter.BinLayout()});
            cell.add_child(item);
            if (win.can_close()) {
                const closeButton = new St.Button({
                    style_class: 'modular-dock-preview-close',
                    child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 16}),
                    accessible_name: _('Close Window'),
                    can_focus: true,
                    x_expand: true,
                    y_expand: true,
                    x_align: Clutter.ActorAlign.END,
                    y_align: Clutter.ActorAlign.START,
                });
                closeButton.connect('clicked', () => win.delete(global.get_current_time()));
                cell.add_child(closeButton);
            }
            popup.add_child(cell);
            // Kapanan pencerenin karesi kalkar; hiç kalmazsa ön izleme kapanır
            win.connectObject('unmanaged', () => {
                cell.destroy();
                if (popup.get_n_children() === 0)
                    close();
            }, popup);
        }

        popup.connect('notify::hover', hoverChanged);
        global.display.connectObject('in-fullscreen-changed', close, popup);
        Main.overview.connectObject('showing', close, popup);
        Main.layoutManager.addTopChrome(popup);
        module.setMenuOpen(popup, true);

        const [x, y] = button.get_transformed_position();
        const [buttonWidth] = button.get_transformed_size();
        const [, popupWidth] = popup.get_preferred_width(-1);
        const [, popupHeight] = popup.get_preferred_height(-1);
        popup.set_position(
            Math.round(Math.max(monitor.x, Math.min(x + (buttonWidth - popupWidth) / 2,
                monitor.x + monitor.width - popupWidth))),
            Math.round(y - popupHeight - GAP * scale));
        popup.ease({
            opacity: 255,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    };

    // Tıklama, menü ve sürükleme adı gizlerken ön izlemeyi de kapatır
    const hideTooltip = button.hideTooltip;
    button.hideTooltip = () => {
        hideTooltip();
        close();
    };

    button.connect('notify::hover', hoverChanged);
    button.connect('clicked', close);
    button.connect('notify::mapped', () => {
        if (!button.mapped)
            close();
    });
    button.connect('destroy', close);
    button.hasPreview = () => getWindows().length > 0;
}
