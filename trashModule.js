import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import { DockModule, actionIcon, dockButton } from './dockModule.js';
import { attachTrashMenu } from './trashMenu.js';

export function createTrashModule(size) {
    const {icon, bin} = actionIcon('user-trash-symbolic', size);
    const module = new DockModule({
        name: 'trash',
        build: actor => {
            const button = dockButton(bin, _('Trash'));
            button.button_mask = St.ButtonMask.ONE | St.ButtonMask.THREE;
            // build, module atanmadan önce çalışır; menü açılırken erişilir
            const openMenu = attachTrashMenu(button, {
                setMenuOpen: (...args) => module.setMenuOpen(...args),
            }, () => icon.icon_name === 'user-trash-full-symbolic');
            button.connect('clicked', (_button, mouseButton) => {
                if (mouseButton === Clutter.BUTTON_SECONDARY)
                    openMenu();
                else
                    Gio.AppInfo.launch_default_for_uri('trash:///', null);
            });
            actor.add_child(button);
        },
    });

    const trash = Gio.File.new_for_uri('trash:///');
    const cancellable = new Gio.Cancellable();
    let monitor = null;

    // Çöp kutusundaki öğe sayısına göre boş / dolu simge
    const update = () => {
        trash.query_info_async('trash::item-count', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, cancellable, (file, result) => {
                try {
                    const info = file.query_info_finish(result);
                    const full = info.get_attribute_uint32('trash::item-count') > 0;
                    icon.icon_name = full
                        ? 'user-trash-full-symbolic' : 'user-trash-symbolic';
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        logError(e, 'Trash state could not be read');
                }
            });
    };

    const originalEnable = module.enable.bind(module);
    module.enable = () => {
        originalEnable();
        try {
            monitor = trash.monitor_directory(Gio.FileMonitorFlags.NONE, null);
            monitor.connect('changed', update);
        } catch (e) {
            logError(e, 'Trash cannot be monitored');
        }
        update();
    };

    const originalDisable = module.disable.bind(module);
    module.disable = () => {
        cancellable.cancel();
        monitor?.cancel();
        monitor = null;
        originalDisable();
    };

    return module;
}
