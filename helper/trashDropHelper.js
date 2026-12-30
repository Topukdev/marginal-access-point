// Wayland'da bırakılan dosyanın verisi Shell'e ulaşmaz. Bu küçük GTK penceresi
// sürükleme sırasında çöp kutusunun üstüne getirilir ve dosyayı kendisi çöpe taşır.
// Eklentiye standart çıktıdan haber verir: enter, motion, leave, drop
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

// Tümüyle saydam pencere için GTK hiç çizim yapmaz, o yüzden %1 opak
const CSS = `
window.trash-drop, window.trash-drop.background {
    background: rgba(0, 0, 0, 0.01);
    box-shadow: none;
    border: none;
}
window.trash-drop *:drop(active) { outline: none; box-shadow: none; border: none; }
`;

const app = new Gtk.Application({
    application_id: 'org.marginal.AccessPoint.TrashDrop',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});

app.connect('activate', () => {
    const provider = new Gtk.CssProvider();
    provider.load_from_string(CSS);
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(),
        provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    const window = new Gtk.Window({
        application: app,
        title: 'Trash Drop',
        decorated: false,
        focusable: false,
        default_width: 64,
        default_height: 64,
    });
    window.add_css_class('trash-drop');
    const area = new Gtk.Box({hexpand: true, vexpand: true});
    window.set_child(area);

    const target = Gtk.DropTarget.new(Gdk.FileList.$gtype,
        Gdk.DragAction.COPY | Gdk.DragAction.MOVE);
    target.connect('enter', () => {
        print('enter');
        return Gdk.DragAction.COPY;
    });
    target.connect('motion', () => {
        print('motion');
        return Gdk.DragAction.COPY;
    });
    target.connect('leave', () => print('leave'));
    target.connect('drop', (_target, value) => {
        for (const file of value.get_files()) {
            file.trash_async(GLib.PRIORITY_DEFAULT, null, (source, result) => {
                try {
                    source.trash_finish(result);
                } catch (e) {
                    logError(e, 'Trash Drop');
                }
            });
        }
        print('drop');
        return true;
    });
    area.add_controller(target);
    window.present();
});

System.exit(app.run([System.programInvocationName]));
