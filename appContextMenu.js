import St from 'gi://St';
import { AppMenu } from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// GNOME'un kendi uygulama menüsü: pencereler, .desktop eylemleri, sabitleme, çıkış.
// Menü ilk açılışta oluşturulur ve düğmeyle birlikte yok edilir
export function attachAppMenu(button, app, module) {
    let menu = null;
    let manager = null;

    const open = () => {
        if (!menu) {
            menu = new AppMenu(button, St.Side.BOTTOM, {
                favoritesSection: true,
                showSingleWindows: true,
            });
            menu.setApp(app);
            menu.connect('open-state-changed', (_menu, isOpen) => {
                module.setMenuOpen(button, isOpen);
                if (!isOpen)
                    button.sync_hover();
            });
            Main.overview.connectObject('hiding', () => menu.close(), button);
            Main.uiGroup.add_child(menu.actor);
            manager = new PopupMenu.PopupMenuManager(button);
            manager.addMenu(menu);
        }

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
