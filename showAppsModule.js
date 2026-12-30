import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { DockModule, actionIcon, dockButton } from './dockModule.js';

export function createShowAppsModule(size) {
    return new DockModule({
        name: 'show-apps',
        build: actor => {
            const button = dockButton(actionIcon('view-app-grid-symbolic', size).bin, _('Show Apps'));
            button.connect('clicked', () => {
                const toggle = Main.overview.dash.showAppsButton;
                if (!Main.overview.visible)
                    Main.overview.showApps();
                else if (toggle.checked)
                    Main.overview.hide();
                else
                    toggle.checked = true;
            });
            actor.add_child(button);
        },
    });
}
