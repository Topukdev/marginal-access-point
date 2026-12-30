import Clutter from 'gi://Clutter';
import { InjectionManager } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { WindowPreview } from 'resource:///org/gnome/shell/ui/windowPreview.js';

// Genel görünümdeki pencere adları overview katmanında, dock ise onun üstünde
// çizilir. Ad görünürken en üste bir kopyası (Clutter.Clone) konur.
// Dönen işlev her şeyi eski haline getirir.
export function raisePreviewTitles() {
    const injections = new InjectionManager();
    const copies = new Map();
    let updateId = 0;

    // Kopya, asıl etiketin konumunu, boyutunu ve solmasını her karede izler
    const sync = () => {
        for (const [title, {clone}] of copies) {
            const [x, y] = title.get_transformed_position();
            const [width, height] = title.get_transformed_size();
            if (Number.isNaN(x) || Number.isNaN(width))
                continue;
            clone.set_position(x, y);
            clone.set_size(width, height);
            clone.opacity = title.get_paint_opacity();
        }
    };

    const remove = title => {
        const copy = copies.get(title);
        if (!copy)
            return;

        copies.delete(title);
        copy.ids.forEach(id => title.disconnect(id));
        copy.clone.destroy();
        if (copies.size === 0) {
            global.stage.disconnect(updateId);
            updateId = 0;
        }
    };

    const add = title => {
        const {uiGroup} = Main.layoutManager;
        const copy = copies.get(title);
        if (copy) {
            uiGroup.set_child_above_sibling(copy.clone, null);
            return;
        }
        if (!title.mapped)
            return;

        const clone = new Clutter.Clone({source: title, opacity: 0});
        uiGroup.add_child(clone);
        const ids = [
            title.connect('notify::mapped', () => {
                if (!title.mapped)
                    remove(title);
            }),
            title.connect('destroy', () => remove(title)),
        ];
        copies.set(title, {clone, ids});
        if (!updateId)
            updateId = global.stage.connect('before-update', sync);
    };

    injections.overrideMethod(WindowPreview.prototype, 'showOverlay', original =>
        function (animate) {
            original.call(this, animate);
            if (this._title)
                add(this._title);
        });

    return () => {
        injections.clear();
        [...copies.keys()].forEach(remove);
    };
}
