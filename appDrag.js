import St from 'gi://St';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { EASING, shrink } from './animations.js';

// Görev çubuğunda sürükle-bırakla sıralama
export function createReorder({module, box, size, createButton, onDrop, onEnd}) {
    let dragged = null;
    let origin = 0;
    // Uygulamalar görünümünden gelen simgenin önizlemesi: {app, item, added}
    let preview = null;

    const spacing = () => box.get_theme_node().get_length('spacing');

    // Simgeyi yeni sıraya alır; komşular eski yerlerinden kayarak gelir
    const moveTo = (button, index) => {
        const children = box.get_children();
        if (children[index] === button)
            return;

        const before = new Map(children.map(c => [c, c.allocation.x1 + c.translation_x]));
        let x = Math.min(...children.map(c => c.allocation.x1));
        box.set_child_at_index(button, index);
        for (const child of box.get_children()) {
            child.translation_x = before.get(child) - x;
            child.ease({...EASING, translation_x: 0});
            x += child.allocation.get_width() + spacing();
        }
    };

    const slotAt = pointer => {
        const children = box.get_children();
        const index = children.findIndex(c => pointer < c.allocation.x2 + spacing() / 2);
        return index < 0 ? children.length - 1 : index;
    };

    // Dışarıdan gelen ve dock'a eklenebilecek uygulama (yoksa null)
    const externalApp = source => {
        const app = source?.app;
        if (!app || source.button || app.is_window_backed?.() !== false ||
            !global.settings.is_writable('favorite-apps'))
            return null;
        return app;
    };

    const showPreview = (app, pointer) => {
        if (preview) {
            moveTo(preview.item, slotAt(pointer));
            return;
        }

        const children = box.get_children().filter(c => !c.leaving);
        // Uygulama zaten açıksa (dock'ta duruyorsa) kendi düğmesi taşınır
        const existing = children.find(c => c.app === app);
        if (existing) {
            preview = {app, item: existing, added: false};
            origin = box.get_children().indexOf(existing);
            existing.opacity = 0;
            moveTo(existing, slotAt(pointer));
            return;
        }

        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const width = children[0]?.allocation.get_width() || (size + 16) * scale;
        const item = new St.Widget({width: 0});
        const next = box.get_children().find(
            c => pointer < c.allocation.x1 + c.allocation.get_width() / 2);
        if (next)
            box.insert_child_below(item, next);
        else
            box.add_child(item);
        preview = {app, item, added: true};
        // Boş widget'ın doğal genişliği sıfır: genişlik açık kalmalı
        item.ease({...EASING, width});
    };

    const clearPreview = () => {
        if (!preview)
            return;

        const {item, added} = preview;
        preview = null;
        if (added) {
            item.leaving = true;
            shrink(item, () => item.destroy(), false);
        } else {
            item.opacity = 255;
            moveTo(item, origin);
        }
    };

    // İmleç modülden çıkınca önizleme geri alınır
    const monitor = {
        dragMotion: event => {
            if (!module.actor.contains(event.targetActor)) {
                if (dragged)
                    moveTo(dragged, origin);
                else
                    clearPreview();
            }
            return DND.DragMotionResult.CONTINUE;
        },
    };

    const pointerIn = x => {
        const [actorX] = module.actor.get_transformed_position();
        const [boxX] = box.get_transformed_position();
        return actorX + x - boxX;
    };

    module.actor._delegate = {
        handleDragOver: (source, _actor, x) => {
            if (dragged && source?.button === dragged) {
                moveTo(dragged, slotAt(pointerIn(x)));
                return DND.DragMotionResult.MOVE_DROP;
            }

            const app = externalApp(source);
            if (!app)
                return DND.DragMotionResult.CONTINUE;

            showPreview(app, pointerIn(x));
            return DND.DragMotionResult.MOVE_DROP;
        },
        acceptDrop: (source, _actor, x) => {
            if (dragged && source?.button === dragged) {
                onDrop(dragged, false);
                return true;
            }

            const app = externalApp(source);
            if (!app)
                return false;

            showPreview(app, pointerIn(x));
            let {item} = preview;
            if (preview.added) {
                // Boşluğun yerine gerçek düğme; ikinci bir animasyon olmaz
                const button = createButton(app);
                box.insert_child_below(button, item);
                item.destroy();
                item = button;
            }
            item.opacity = 255;
            preview = null;
            onDrop(item, true);
            return true;
        },
    };

    // Izgaradan (veya arama sonuçlarından) başlayan sürüklemeler
    const endExternal = () => {
        DND.removeDragMonitor(monitor);
        clearPreview();
        onEnd();
    };
    Main.overview.connectObject(
        'item-drag-begin', () => DND.addDragMonitor(monitor),
        'item-drag-end', endExternal,
        monitor);

    return {
        get active() {
            return dragged !== null || preview !== null;
        },

        attach(button, app, icon) {
            button._delegate = {
                button,
                getDragActor: () => app.create_icon_texture(size),
                getDragActorSource: () => icon,
            };
            const draggable = DND.makeDraggable(button, {timeoutThreshold: 200});
            draggable.connectObject(
                'drag-begin', () => {
                    dragged = button;
                    origin = box.get_children().indexOf(button);
                    button.hideTooltip();
                    button.opacity = 0;
                    // Sürüklerken modül gizlenmesin
                    module.setMenuOpen(button, true);
                    DND.addDragMonitor(monitor);
                },
                'drag-end', () => {
                    DND.removeDragMonitor(monitor);
                    dragged = null;
                    button.opacity = 255;
                    module.setMenuOpen(button, false);
                    button.sync_hover();
                    onEnd();
                },
                button);
            button._draggable = draggable;
        },

        destroy() {
            Main.overview.disconnectObject(monitor);
            DND.removeDragMonitor(monitor);
            delete module.actor._delegate;
            dragged = null;
            preview = null;
        },
    };
}
