import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { ShellMountOperation } from 'resource:///org/gnome/shell/ui/shellMountOperation.js';
import { blockDeviceAt } from './networkMounts.js';

const launchContext = () => global.create_app_launch_context(0, -1);

function openWithFiles(mount) {
    const uri = mount.get_default_location().get_uri();
    // Varsayılan klasör uygulaması başka olsa da Dosyalar açılır
    const files = Gio.AppInfo.get_all()
        .find(app => app.get_id() === 'org.gnome.Nautilus.desktop');
    if (files)
        files.launch_uris([uri], launchContext());
    else
        Gio.AppInfo.launch_default_for_uri(uri, launchContext());
}

// Telefonlar da bir aygıt yolu bildirir (/dev/bus/usb/…) ama o bir disk değildir
function isBlockDevice(path) {
    try {
        const info = Gio.File.new_for_path(path)
            .query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null);
        // Dosya türü bitleri: S_IFMT ve S_IFBLK
        return (info.get_attribute_uint32('unix::mode') & 0o170000) === 0o060000;
    } catch {
        return false;
    }
}

// Bölümün blok aygıtı; telefon ve ağ bölümlerinde yoktur
function blockDevice(mount) {
    let device = mount.get_volume()?.get_identifier('unix-device');
    if (!device) {
        const path = mount.get_root().get_path();
        device = path ? blockDeviceAt(path) : null;
    }
    return device && isBlockDevice(device) ? device : null;
}

function openProperties(device) {
    Gio.AppInfo.create_from_commandline(
        `gnome-disks --block-device ${GLib.shell_quote(device)}`, 'GNOME Disks',
        Gio.AppInfoCreateFlags.SUPPORTS_STARTUP_NOTIFICATION)
        .launch([], launchContext());
}

// Aynı sürücüde hâlâ bağlı bir bölüm var mı
const driveInUse = drive => drive.get_volumes().some(v => v.get_mount() !== null);

// Ortamı çıkarılabiliyorsa çıkarır; değilse bağlantıyı keser ve
// sürücüde bağlı bölüm kalmadıysa (USB disk gibi) sürücüyü durdurur
function eject(mount) {
    const name = mount.get_name();
    const drive = mount.get_drive();
    // Aygıt meşgulse ya da veri yazılıyorsa GNOME'un kendi pencereleri çıkar
    const operation = new ShellMountOperation(mount);

    const finish = error => {
        operation.close();
        if (error && !error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.FAILED_HANDLED))
            Main.notifyError(_('Could not eject %s').format(name), error.message);
    };
    const run = (object, method, callback) => {
        object[`${method}_with_operation`](Gio.MountUnmountFlags.NONE,
            operation.mountOp, null, (source, result) => {
                try {
                    source[`${method}_with_operation_finish`](result);
                } catch (e) {
                    finish(e);
                    return;
                }
                callback();
            });
    };

    if (mount.can_eject()) {
        run(mount, 'eject', () => finish());
        return;
    }

    run(mount, 'unmount', () => {
        if (!drive?.can_stop() || driveInUse(drive)) {
            finish();
            return;
        }
        drive.stop(Gio.MountUnmountFlags.NONE, operation.mountOp, null,
            (source, result) => {
                try {
                    source.stop_finish(result);
                    finish();
                } catch (e) {
                    finish(e);
                }
            });
    });
}

// Menü ilk sağ tıkta oluşturulur ve düğmeyle birlikte yok edilir
export function attachMountMenu(button, mount, module) {
    let menu = null;
    let manager = null;
    let ejectItem = null;
    let propertiesItem = null;
    let separator = null;

    const open = () => {
        if (!menu) {
            menu = new PopupMenu.PopupMenu(button, 0.5, St.Side.BOTTOM);
            menu.addAction(_('Open with Files'), () => openWithFiles(mount));
            ejectItem = menu.addAction(_('Eject'), () => eject(mount));
            separator = new PopupMenu.PopupSeparatorMenuItem();
            menu.addMenuItem(separator);
            propertiesItem = menu.addAction(_('Properties'),
                () => openProperties(blockDevice(mount)));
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

        ejectItem.setSensitive(mount.can_eject() || mount.can_unmount());
        // Disks'in açamayacağı bölümlerde seçenek ayracıyla birlikte kalkar
        const hasProperties = GLib.find_program_in_path('gnome-disks') !== null &&
            blockDevice(mount) !== null;
        separator.visible = hasProperties;
        propertiesItem.visible = hasProperties;
        button.hideTooltip();
        menu.open(BoxPointer.PopupAnimation.FULL);
    };

    button.closeMenu = () => menu?.close();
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
