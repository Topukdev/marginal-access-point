import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DELAY = 300;
const DURATION = 120;
const GAP = 14;

// Düğmenin üstünde adını gösterir; etiket yalnızca görünürken var olur
export function attachTooltip(button, text) {
    let label = null;
    let source = 0;

    const hide = () => {
        if (source) {
            GLib.source_remove(source);
            source = 0;
        }
        label?.destroy();
        label = null;
    };

    const show = () => {
        // Pencere ön izlemesi açılacaksa ad etiketi gösterilmez
        if (button.hasPreview?.())
            return;

        label = new St.Label({style_class: 'dash-label', text, opacity: 0});
        Main.layoutManager.uiGroup.add_child(label);

        const [x, y] = button.get_transformed_position();
        const [width] = button.get_transformed_size();
        const left = x + Math.floor((width - label.width) / 2);
        label.set_position(
            Math.max(0, Math.min(left, global.stage.width - label.width)),
            y - label.height - GAP);
        label.ease({
            opacity: 255,
            duration: DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    };

    button.connect('notify::hover', () => {
        hide();
        if (!button.hover)
            return;

        source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DELAY, () => {
            source = 0;
            show();
            return GLib.SOURCE_REMOVE;
        });
    });
    button.connect('notify::mapped', () => {
        if (!button.mapped)
            hide();
    });
    button.connect('clicked', hide);
    button.connect('destroy', hide);

    button.hideTooltip = hide;
}
