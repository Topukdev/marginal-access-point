import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// Boşaltmayı Dosyalar uygulaması yapar; onay penceresini de o gösterir
function emptyTrash() {
    Gio.DBus.session.call(
        'org.gnome.Nautilus',
        '/org/gnome/Nautilus/FileOperations2',
        'org.gnome.Nautilus.FileOperations2',
        'EmptyTrash',
        new GLib.Variant('(ba{sv})', [true, {}]),
        null, Gio.DBusCallFlags.NONE, -1, null,
        (connection, result) => {
            try {
                connection.call_finish(result);
            } catch (e) {
                Main.notifyError(_('Could not empty the trash'), e.message);
            }
        });
}

// Menü ilk sağ tıkta oluşturulur ve düğmeyle birlikte yok edilir
export function attachTrashMenu(button, module, isFull) {
    let menu = null;
    let manager = null;

    const open = () => {
        if (!menu) {
            menu = new PopupMenu.PopupMenu(button, 0.5, St.Side.BOTTOM);
            menu.addAction(_('Empty Trash'), emptyTrash);
            menu.connect('open-state-changed', (_menu, isOpen) => {
                module.setMenuOpen(button, isOpen);
                if (!isOpen)
                    button.sync_hover();
            });
            Main.overview.connectObject('hiding', () => menu.close(), button);
            Main.uiGroup.add_child(menu.actor);
            menu.actor.hide();
            manager = new PopupMenu.PopupMenuManager(button);
            manager.addMenu(menu);
        }

        // Boş çöp kutusunda seçenek soluk görünür
        menu.firstMenuItem.setSensitive(isFull());
        button.hideTooltip();
        menu.open(BoxPointer.PopupAnimation.FULL);
    };

    button.connect('popup-menu', () => {
        open();
        menu.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
    });
    button.connect('destroy', () => {
        module.setMenuOpen(button, false);
        menu?.destroy();
        menu = null;
    });

    return open;
}
