import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';

// Uygulamalar indirme/kopyalama ilerlemesini Unity LauncherEntry sinyaliyle yayınlar
const IFACE = 'com.canonical.Unity.LauncherEntry';
const entries = new Map();

export function watchProgress(onChange) {
    const bus = Gio.DBus.session;
    // Bazı uygulamalar yalnızca bu adın sahibi varken yayın yapar
    const owner = Gio.bus_own_name_on_connection(bus, 'com.canonical.Unity',
        Gio.BusNameOwnerFlags.NONE, null, null);
    const signal = bus.signal_subscribe(null, IFACE, 'Update', null, null,
        Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _name, params) => {
            const [uri, props] = params.recursiveUnpack();
            const id = uri.replace('application://', '');
            const entry = entries.get(id) ?? {progress: 0, visible: false};
            if ('progress' in props)
                entry.progress = Math.max(0, Math.min(1, props.progress));
            if ('progress-visible' in props)
                entry.visible = props['progress-visible'];
            entries.set(id, entry);
            onChange();
        });

    return () => {
        bus.signal_unsubscribe(signal);
        Gio.bus_unown_name(owner);
        entries.clear();
    };
}

// İş sürdüğü sürece noktaların yerini ilerleme çubuğu alır
export function updateProgress(button, size) {
    const id = button.app.get_id();
    // Kapanan uygulamadan bayat çubuk kalmasın
    if (button.app.state === Shell.AppState.STOPPED)
        entries.delete(id);
    const entry = entries.get(id);
    const active = entry?.visible === true;

    if (active && !button.progressBar) {
        button.progressBar = new St.Widget({style_class: 'modular-dock-progress'});
        button.progressFill = new St.Widget({style_class: 'modular-dock-progress-fill'});
        button.progressBar.add_child(button.progressFill);
        button.dotRow.add_child(button.progressBar);
    }
    for (const child of button.dotRow.get_children())
        child.visible = (child === button.progressBar) === active;

    if (active) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        button.progressBar.set_size(size * scale, 4 * scale);
        button.progressFill.set_size(Math.round(size * scale * entry.progress), 4 * scale);
    }
}
