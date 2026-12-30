import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Açılması için kenarda biriken itme miktarı (piksel) ve süresi (ms)
const THRESHOLD = 40;
const TIMEOUT = 1000;

// Ekranın alt kenarında, fare ittirilince haber veren görünmez engel
export class PressureEdge {
    constructor(onPush) {
        this._onPush = onPush;
        this._pressure = null;
        this._barrier = null;
        this._key = '';
    }

    // Engel kurulamıyorsa false döner; o zaman dokunmak yeterlidir
    update(monitor, x1, x2) {
        const y = monitor.y + monitor.height;
        // Altta başka ekran varsa engel imlecin oraya geçişini keserdi
        const usable =
            !!(global.backend.capabilities & Meta.BackendCapabilities.BARRIERS) &&
            !Main.layoutManager.monitors.some(m =>
                m.y === y && m.x < x2 && m.x + m.width > x1);
        const key = usable ? `${x1},${x2},${y}` : '';
        if (key === this._key)
            return usable;

        this.destroy();
        this._key = key;
        if (!usable)
            return false;

        this._pressure = new Layout.PressureBarrier(THRESHOLD, TIMEOUT,
            Shell.ActionMode.NORMAL);
        this._pressure.connect('trigger', () => this._onPush());
        this._barrier = new Meta.Barrier({
            backend: global.backend,
            x1, x2, y1: y, y2: y,
            directions: Meta.BarrierDirection.NEGATIVE_Y,
        });
        this._pressure.addBarrier(this._barrier);
        return true;
    }

    destroy() {
        this._pressure?.destroy();
        this._barrier?.destroy();
        this._pressure = null;
        this._barrier = null;
        this._key = '';
    }
}
