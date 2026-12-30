import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences, gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class ModularDockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_title(_('Marginal Access Point'));
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const appearance = new Adw.PreferencesGroup({title: _('Appearance')});
        page.add(appearance);

        const opacityRow = new Adw.ActionRow({title: _('Background opacity')});
        const scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0.5, 1, 0.01);
        scale.set_size_request(220, -1);
        scale.set_draw_value(true);
        scale.set_format_value_func((_scale, value) => `${Math.round(value * 100)}%`);
        settings.bind('background-opacity', scale.get_adjustment(), 'value',
            Gio.SettingsBindFlags.DEFAULT);
        opacityRow.add_suffix(scale);
        appearance.add(opacityRow);

        const sizeRow = Adw.SpinRow.new_with_range(24, 64, 4);
        sizeRow.set_title(_('Icon size'));
        settings.bind('icon-size', sizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearance.add(sizeRow);

        const narrowRow = new Adw.SwitchRow({
            title: _('Narrow the Access Point'),
            subtitle: _('Larger icons with less padding around them'),
        });
        settings.bind('narrow', narrowRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearance.add(narrowRow);

        const panelRow = new Adw.SwitchRow({
            title: _('Panel mode'),
            subtitle: _('Merge the modules into a single edge-to-edge panel'),
        });
        settings.bind('panel-mode', panelRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearance.add(panelRow);

        const swapRow = new Adw.SwitchRow({
            title: _('Swap corner modules'),
            subtitle: _('Show Apps on the right, Trash on the left'),
        });
        settings.bind('swap-corners', swapRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearance.add(swapRow);

        const behavior = new Adw.PreferencesGroup({title: _('Behavior')});
        page.add(behavior);

        const hideRow = new Adw.SwitchRow({
            title: _('Autohide'),
            subtitle: _('Hide a module when a window overlaps it'),
        });
        settings.bind('autohide', hideRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behavior.add(hideRow);

        const isolateRow = new Adw.SwitchRow({
            title: _('Isolate workspaces'),
            subtitle: _('Show dots and highlight only for windows on the current workspace'),
        });
        settings.bind('isolate-workspaces', isolateRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behavior.add(isolateRow);

        const scrollRow = new Adw.SwitchRow({
            title: _('Switch Between Workspaces'),
            subtitle: _('Scroll over the dock to change workspace'),
        });
        settings.bind('scroll-workspaces', scrollRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behavior.add(scrollRow);

        const networkRow = new Adw.SwitchRow({
            title: _('Show network locations'),
            subtitle: _('Show SMB and other network drives in the disks module'),
        });
        settings.bind('show-network-mounts', networkRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behavior.add(networkRow);

        const displays = new Adw.PreferencesGroup({title: _('Multiple Displays')});
        page.add(displays);

        const displayRow = new Adw.ComboRow({
            title: _('Show the Access Point on'),
            model: Gtk.StringList.new([_('Primary display only'), _('All displays')]),
            selected: settings.get_boolean('all-monitors') ? 1 : 0,
        });
        displayRow.connect('notify::selected', () =>
            settings.set_boolean('all-monitors', displayRow.selected === 1));
        displays.add(displayRow);
    }
}
