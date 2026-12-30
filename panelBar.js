import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { REVEAL_STRIP, HIDE_DURATION, isCovered } from './dockModule.js';
import { PressureEdge } from './pressureEdge.js';

// Panel modunun tam genişlikte arka planı. Modüller üstünde durur;
// gizlenme kararı hepsi için tek yerden verilir.
export class PanelBar {
    constructor() {
        this.modules = [];
        this._separators = [];
        this.hidden = false;
        this._autohide = true;
        this._checkSource = 0;
        this._pressure = false;
        this._pushed = false;
        this._edge = new PressureEdge(() => {
            this._pushed = true;
            this.scheduleCheck();
        });
        this.actor = new St.Widget({reactive: true, track_hover: true});
        this.actor.connect('notify::hover', () => this.scheduleCheck());
        Main.layoutManager.addChrome(this.actor, {
            affectsStruts: false,
            trackFullscreen: false,
        });
    }

    apply(opacity, autohide) {
        this._autohide = autohide;
        this.actor.style =
            `background-color: rgba(24, 24, 28, ${opacity.toFixed(2)});` +
            `border-top: 1px solid rgba(255, 255, 255, ${(0.12 * opacity).toFixed(2)});`;
        this.scheduleCheck();
    }

    place(monitor, height) {
        this._monitor = monitor;
        this._rect = {x: monitor.x, y: monitor.y + monitor.height - height,
            width: monitor.width, height};
        this.actor.set_position(this._rect.x, this._rect.y);
        this.actor.set_size(monitor.width, height);
        this._pressure = this._edge.update(monitor, monitor.x, monitor.x + monitor.width);
        if (this.hidden)
            this.actor.translation_y = height - REVEAL_STRIP;
        this.scheduleCheck();
    }

    // Yalnızca görsel; panelin çocuğu olduğu için onunla birlikte gizlenir
    setSeparators(positions, scale) {
        const height = Math.round(this._rect.height * 0.6);
        const y = Math.round((this._rect.height - height) / 2);
        while (this._separators.length < positions.length) {
            const separator = new St.Widget({style_class: 'modular-dock-separator'});
            this.actor.add_child(separator);
            this._separators.push(separator);
        }
        this._separators.forEach((separator, i) => {
            separator.visible = i < positions.length;
            if (!separator.visible)
                return;
            separator.set_position(positions[i], y);
            separator.set_size(scale, height);
        });
    }

    scheduleCheck() {
        if (this._checkSource || this._disabled)
            return;

        this._checkSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._checkSource = 0;
            this._check();
            return GLib.SOURCE_REMOVE;
        });
    }

    _check() {
        if (!this._monitor)
            return;

        const inOverview = Main.overview.visible;
        this.actor.visible = inOverview || !this._monitor.inFullscreen;
        this.modules.forEach(m => m._updateVisibility());

        const hovered = (this.actor.hover || this.modules.some(m => m.actor.hover)) &&
            (!this.hidden || this._pushed || !this._pressure);
        this._pushed = false;
        const busy = hovered || this.modules.some(m => m._openMenus.size > 0);
        const hidden = this._autohide && !inOverview && !busy &&
            isCovered(this._rect);

        if (hidden !== this.hidden) {
            this.hidden = hidden;
            this.actor.ease({
                translation_y: hidden ? this._rect.height - REVEAL_STRIP : 0,
                opacity: hidden ? 0 : 255,
                duration: HIDE_DURATION,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => Main.layoutManager._queueUpdateRegions(),
            });
        }
        this.modules.filter(m => !m.empty && m._rect)
            .forEach(m => m._setHidden(hidden));
    }

    destroy() {
        this._disabled = true;
        this._edge.destroy();
        if (this._checkSource) {
            GLib.source_remove(this._checkSource);
            this._checkSource = 0;
        }
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
