import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import { DockModule, actionIcon, dockButton } from './dockModule.js';
import { grow, shrink } from './animations.js';
import { isNetworkMount } from './networkMounts.js';
import { mountIconName } from './mountIcons.js';
import { attachMountMenu } from './mountMenu.js';

function mountButton(mount, size, module) {
    const button = dockButton(actionIcon(mountIconName(mount), size).bin, mount.get_name());
    button.button_mask = St.ButtonMask.ONE | St.ButtonMask.THREE;
    const openMenu = attachMountMenu(button, mount, module);
    button.connect('clicked', (_button, mouseButton) => {
        if (mouseButton === Clutter.BUTTON_SECONDARY) {
            openMenu();
            return;
        }

        const root = mount.get_default_location();
        if (root)
            Gio.AppInfo.launch_default_for_uri(root.get_uri(), null);
    });

    return button;
}

export function createStorageModule(onChanged, size, showNetwork) {
    let actorRef;
    const module = new DockModule({
        name: 'storage-network',
        scrollable: true,
        build: actor => {
            actorRef = actor;
            actor.add_style_class_name('modular-dock-storage');
        },
    });

    const volumeMonitor = Gio.VolumeMonitor.get();

    let ready = false;
    let closing = false;
    const keyOf = mount => `${mount.get_default_location()?.get_uri()}\n${mount.get_name()}`;

    const refresh = () => {
        const mounts = volumeMonitor.get_mounts()
            .filter(m => !m.is_shadowed() && (showNetwork || !isNetworkMount(m)))
            .slice(0, 8);

        if (mounts.length === 0) {
            const clear = () => {
                closing = false;
                actorRef.destroy_all_children();
                actorRef.width = -1;
                module.setEmpty(true);
                onChanged();
            };
            if (!ready || module.empty) {
                clear();
            } else if (!closing) {
                // Son disk çıkınca modülün tamamı kapanır
                closing = true;
                actorRef.get_children().forEach(b => b.closeMenu?.());
                shrink(actorRef, clear, false);
            }
            return;
        }

        if (closing) {
            closing = false;
            actorRef.remove_transition('width');
            actorRef.width = -1;
        }

        const appearing = module.empty;
        const existing = new Map(actorRef.get_children()
            .filter(b => !b.leaving).map(b => [b.key, b]));
        let previous = null;
        for (const mount of mounts) {
            const key = keyOf(mount);
            let button = existing.get(key);
            if (button) {
                existing.delete(key);
            } else {
                button = mountButton(mount, size, module);
                button.key = key;
                if (previous)
                    actorRef.insert_child_above(button, previous);
                else
                    actorRef.insert_child_at_index(button, 0);
                if (ready && !appearing)
                    grow(button);
            }
            previous = button;
        }
        for (const button of existing.values()) {
            button.leaving = true;
            button.closeMenu();
            button.reactive = false;
            shrink(button, () => button.destroy());
        }

        module.setEmpty(false);
        if (ready && appearing)
            grow(actorRef, false);
        onChanged();
    };

    const originalEnable = module.enable.bind(module);
    module.enable = () => {
        originalEnable();
        volumeMonitor.connectObject(
            'mount-added', refresh,
            'mount-removed', refresh,
            'mount-changed', refresh,
            module);
        refresh();
        ready = true;
    };

    const originalDisable = module.disable.bind(module);
    module.disable = () => {
        volumeMonitor.disconnectObject(module);
        originalDisable();
    };

    return module;
}
