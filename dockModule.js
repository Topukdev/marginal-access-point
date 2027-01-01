import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { attachTooltip } from './tooltip.js';
import { PressureEdge } from './pressureEdge.js';

export const HIDE_DURATION = 180;
export const REVEAL_STRIP = 3;
const BOTTOM_MARGIN = 18;
const NARROW_BOTTOM_MARGIN = 10;
// Klavyeyle seçilen görünür modülün vurgulanma süresi (saniye)
const HIGHLIGHT_SECONDS = 2;
// Normal görünümde simge, seçili boyutun bu oranında çizilir
const ICON_RATIO = 0.92;
// Sembolik butonların boyutu bu orana göre hesaplanır, uygulama simgelerinden bağımsız
const ACTION_BASE_RATIO = 0.85;

let narrow = false;
let iconInset = 0;
let settingSize = 0;

// Modüller kurulmadan önce çağrılır, çizilecek simge boyutunu döndürür.
// Küçülen simgeden boşalan yer iç boşluk olur: dock'un boyu aynı kalır.
export function setSizing(size, isNarrow) {
    narrow = isNarrow;
    settingSize = size;
    const glyph = narrow ? size : 2 * Math.round(size * ICON_RATIO / 2);
    iconInset = (size - glyph) / 2;
    return glyph;
}

// Sembolik simgeler tuvallerini uygulama simgelerinden daha çok doldurur ve
// 16 piksellik ızgaraya çizilmiştir: daha küçük ve 8'in katında çizilirlerse
// hem orantılı hem net görünürler. Kutu yine uygulama simgesi kadar yer tutar.
const SYMBOLIC_RATIO = 0.72;
// 44 ve altındaki ayarlarda aynı oran simgeleri fazla küçültür
const SMALL_SYMBOLIC_RATIO = 0.86;

export function actionIcon(iconName, size) {
    const base = narrow ? size : 2 * Math.round(settingSize * ACTION_BASE_RATIO / 2);
    const glyph = settingSize >= 48
        ? 8 * Math.round(base * SYMBOLIC_RATIO / 8)
        : 2 * Math.round(base * SMALL_SYMBOLIC_RATIO / 2);
    const icon = new St.Icon({
        icon_name: iconName,
        icon_size: Math.max(16, glyph),
        style_class: 'modular-dock-icon',
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const bin = new St.Bin({child: icon, style: `width: ${size}px; height: ${size}px;`});
    return {icon, bin};
}

// Tüm modüllerin ortak düğmesi: ikon + altında nokta satırı.
// Nokta satırı boşken de yer kaplar, böylece modüller aynı yükseklikte kalır.
export function dockButton(icon, label) {
    const button = new St.Button({
        style_class: 'modular-dock-item',
        reactive: true,
        can_focus: true,
        track_hover: true,
        accessible_name: label,
    });
    const content = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
    const row = new St.BoxLayout({
        style_class: 'modular-dock-dots',
        x_align: Clutter.ActorAlign.CENTER,
    });
    content.style = `padding: ${iconInset}px;`;
    content.add_child(icon);
    content.add_child(row);
    button.set_child(content);
    button.dotRow = row;
    attachTooltip(button, label);
    return button;
}

// Etkin çalışma alanında bu dikdörtgenin üstüne binen pencere var mı
export function isCovered({x, y, width, height}) {
    return global.workspace_manager.get_active_workspace().list_windows().some(win => {
        if (win.minimized || !win.showing_on_its_workspace())
            return false;

        const type = win.get_window_type();
        if (type === Meta.WindowType.DESKTOP || type === Meta.WindowType.DOCK)
            return false;

        const f = win.get_frame_rect();
        return f.x < x + width && f.x + f.width > x &&
            f.y < y + height && f.y + f.height > y;
    });
}

export class DockModule {
    constructor({name, build, scrollable = false}) {
        // actor: ekran kenarına kadar uzanan görünmez hitbox
        // box: görünen arka plan
        this.actor = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            track_hover: true,
        });
        this.box = new St.BoxLayout({
            name: `modular-dock-${name}`,
            style_class: 'modular-dock-module',
        });
        // Kutunun iki yanındaki görünmez paylar hitbox'ı yatayda genişletir
        this._leftPad = new St.Widget();
        this._rightPad = new St.Widget();
        const row = new St.BoxLayout();
        row.add_child(this._leftPad);
        row.add_child(this.box);
        row.add_child(this._rightPad);
        this.actor.add_child(row);
        this._margin = new St.Widget({height: narrow ? NARROW_BOTTOM_MARGIN : BOTTOM_MARGIN});
        this.actor.add_child(this._margin);
        this.panel = null;
        this.empty = false;
        this._hidden = false;
        this._checkSource = 0;
        this._openMenus = new Set();
        this._disabled = false;
        this._later = 0;
        this._opacity = 1;
        this._highlightSource = 0;
        this.padLeft = 0;
        this.padRight = 0;
        this.onResize = null;

        this.narrow = narrow;
        if (narrow)
            this.box.add_style_class_name('narrow');

        this._view = null;
        build(scrollable ? this._createStrip() : this.box);

        this._edge = null;
        this._pressure = false;
        this._pushed = false;

        this.actor.connect('notify::hover', () => this.scheduleCheck());
        global.stage.connectObject('notify::key-focus', () => this._onKeyFocus(), this);
        // Bir pencere odak alınca klavye dock'tan çıkar
        global.display.connectObject('notify::focus-window', () => {
            if (this.hasKeyFocus && global.display.get_focus_window())
                global.stage.set_key_focus(null);
        }, this);
        this.actor.connect('key-press-event',
            (_actor, event) => this._onKeyPress(event.get_key_symbol()));
        // Boyut sonradan değişirse (stil uygulanınca, düğme eklenince) yeniden yerleş
        this.actor.connect('notify::width', () => this._queueResize());
        this.actor.connect('notify::height', () => this._queueResize());
        Main.layoutManager.addChrome(this.actor, {
            affectsStruts: false,
            trackFullscreen: false,
        });
    }

    // Sığmayınca kaydırılan şerit: [ok] görünür alan [ok]
    _createStrip() {
        const strip = new St.BoxLayout({style_class: 'modular-dock-strip'});
        this._strip = strip;
        this._view = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.EXTERNAL,
            vscrollbar_policy: St.PolicyType.NEVER,
            // Tekerlek çalışma alanı değiştirmeye kalsın
            enable_mouse_scrolling: false,
            child: strip,
        });

        const arrow = (iconName, direction) => {
            const button = new St.Button({
                style_class: 'modular-dock-arrow',
                child: new St.Icon({icon_name: iconName, icon_size: 16}),
                y_align: Clutter.ActorAlign.CENTER,
                can_focus: true,
                visible: false,
            });
            button.connect('clicked', () => this._scroll(direction));
            return button;
        };
        this._prev = arrow('pan-start-symbolic', -1);
        this._next = arrow('pan-end-symbolic', 1);

        this._row = new St.BoxLayout();
        this._row.add_child(this._prev);
        this._row.add_child(this._view);
        this._row.add_child(this._next);
        this.box.add_child(this._row);

        const adjustment = this._view.hadjustment;
        const sync = () => {
            const atStart = adjustment.value <= 0;
            const atEnd = adjustment.value >= adjustment.upper - adjustment.page_size - 1;
            for (const [button, disabled] of [[this._prev, atStart], [this._next, atEnd]]) {
                button.reactive = !disabled;
                button.opacity = disabled ? 80 : 255;
            }
        };
        adjustment.connect('changed', sync);
        adjustment.connect('notify::value', () => {
            sync();
            this._queueResize();
        });
        for (const signal of ['child-added', 'child-removed', 'notify::width'])
            strip.connect(signal, () => this._queueResize());
        return strip;
    }

    _scroll(direction) {
        const adjustment = this._view.hadjustment;
        const target = adjustment.value + direction * adjustment.page_size * 0.8;
        adjustment.ease(
            Math.max(0, Math.min(target, adjustment.upper - adjustment.page_size)), {
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
    }

    // Simgelerin kaydırma olmadan kapladığı genişlik
    contentWidth() {
        const [, width] = this._strip.get_preferred_width(-1);
        return Math.ceil(width);
    }

    // Arka planın kenar payları: ölçümden görünmez paylar ve içerik çıkarılır
    chromeWidth() {
        const [, row] = this._row.get_preferred_width(-1);
        return this.measure() - this.padLeft - this.padRight - Math.ceil(row);
    }

    // İçeriği verilen genişliğe sığdırır; sığmıyorsa okları gösterir
    fit(maxWidth) {
        const overflow = this.contentWidth() > maxWidth;
        this._prev.visible = overflow;
        this._next.visible = overflow;
        if (!overflow) {
            this._view.width = -1;
            return;
        }
        const [, arrow] = this._prev.get_preferred_width(-1);
        this._view.width = Math.max(0, Math.floor(maxWidth - 2 * arrow));
    }

    // Panel modunda alt boşluk ve modülün kendi arka planı kalkar
    setPanel(panel) {
        this.panel = panel;
        panel.modules.push(this);
        this._margin.height = 0;
    }

    apply(opacity, autohide) {
        this.autohide = autohide;
        this._opacity = opacity;
        this._updateStyle();
        this.scheduleCheck();
    }

    _updateStyle() {
        const opacity = this._opacity;
        const highlight = this._highlightSource !== 0;
        if (this.panel) {
            this.box.style = 'background-color: transparent; border-width: 0px;' +
                'box-shadow: none; border-radius: 0px;' +
                `padding: ${this.narrow ? '1px 4px' : '3px 4px'};`;
            return;
        }
        const color = highlight ? '70, 70, 80' : '24, 24, 28';
        const border = highlight
            ? '-st-accent-color' : `rgba(255, 255, 255, ${(0.12 * opacity).toFixed(2)})`;
        this.box.style =
            `background-color: rgba(${color}, ${opacity.toFixed(2)});` +
            `border-color: ${border};` +
            `box-shadow: 0 5px 18px rgba(0, 0, 0, ${(0.3 * opacity).toFixed(2)});`;
    }

    get hasKeyFocus() {
        const focus = global.stage.key_focus;
        return focus !== null && this.actor.contains(focus);
    }

    // Ctrl+Alt+Tab: gizli modül odakla birlikte belirir, görünür olan vurgulanır
    focusFromKeyboard() {
        const visible = !this._hidden;
        this.box.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
        if (visible)
            this._highlight();
        this.scheduleCheck();
    }

    _highlight() {
        this._clearHighlight();
        this._highlightSource = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            HIGHLIGHT_SECONDS, () => {
                this._highlightSource = 0;
                this._updateStyle();
                return GLib.SOURCE_REMOVE;
            });
        this._updateStyle();
    }

    _clearHighlight() {
        if (this._highlightSource) {
            GLib.source_remove(this._highlightSource);
            this._highlightSource = 0;
        }
    }

    _onKeyPress(key) {
        if (key === Clutter.KEY_Escape) {
            global.stage.set_key_focus(null);
            return Clutter.EVENT_STOP;
        }

        // Panel modunda oklar ve Tab modüller arasında da geçer
        const step = {
            [Clutter.KEY_Left]: -1,
            [Clutter.KEY_ISO_Left_Tab]: -1,
            [Clutter.KEY_Right]: 1,
            [Clutter.KEY_Tab]: 1,
        }[key];
        if (!this.panel || !step)
            return Clutter.EVENT_PROPAGATE;

        this.panel.moveFocus(step);
        return Clutter.EVENT_STOP;
    }

    _onKeyFocus() {
        const focus = global.stage.key_focus;
        // Kaydırılan şeritte odaktaki düğme görünür alana getirilir
        if (focus && this._view && focus.get_parent() === this._strip) {
            const {x1, x2} = focus.get_allocation_box();
            this._view.hadjustment.clamp_page(x1, x2);
        }
        this.scheduleCheck();
    }

    enable() {
        this.scheduleCheck();
    }

    setPadding(left, right) {
        this.padLeft = left;
        this.padRight = right;
        this._leftPad.width = left;
        this._rightPad.width = right;
    }

    setEmpty(empty) {
        this.empty = empty;
        if (empty) {
            // Boş modülde kalan gizlenme durumunu sıfırla
            this._hidden = false;
            this.actor.remove_all_transitions();
            this.box.remove_all_transitions();
            this.actor.translation_y = 0;
            this.box.opacity = 255;
        }
        // Ölçümden önce görünür olmalı ki yeni düğmelerin stili uygulansın
        this._updateVisibility();
    }

    _updateVisibility() {
        this.actor.visible = !this.empty &&
            (Main.overview.visible || !this._monitor?.inFullscreen);
    }

    // Yerleşim sırasında konum değiştirmemek için bir sonraki çizime ertele
    _queueResize() {
        if (this._later || this._disabled)
            return;

        this._later = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._later = 0;
            this.onResize?.();
            return GLib.SOURCE_REMOVE;
        });
    }

    measure() {
        const [, width] = this.actor.get_preferred_width(-1);
        return Math.ceil(width);
    }

    measureHeight() {
        const [, height] = this.actor.get_preferred_height(-1);
        return Math.ceil(height);
    }

    place(monitor, x) {
        this._monitor = monitor;
        const height = this.measureHeight();
        this._rect = {
            x,
            y: monitor.y + monitor.height - height,
            width: this.measure(),
            height,
        };

        // Kayma burada animasyonlanmaz: genişlik her karede değiştikçe yerleşim izler
        this.actor.set_position(x, this._rect.y);
        // Gizli panele sonradan katılan modül de gizli başlar
        if (this.panel?.hidden && !this._hidden) {
            this._hidden = true;
            this.box.opacity = 0;
        }
        if (this._hidden)
            this.actor.translation_y = height - REVEAL_STRIP;
        // Panel modunda engel panelindir
        if (!this.panel) {
            this._edge ??= new PressureEdge(() => {
                this._pushed = true;
                this.scheduleCheck();
            });
            this._pressure = this._edge.update(monitor, x,
                Math.min(x + this._rect.width, monitor.x + monitor.width));
        }
        this.scheduleCheck();
    }

    scheduleCheck() {
        // Bekleyen kontrol varsa erteleme: pencere sürüklenirken de çalışsın
        if (this._checkSource || this._disabled)
            return;

        this._checkSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._checkSource = 0;
            this._check();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Menüsü açık olan modül gizlenmez
    setMenuOpen(button, isOpen) {
        if (isOpen)
            this._openMenus.add(button);
        else if (!this._openMenus.delete(button))
            return;

        if (!isOpen && !this._disabled)
            this.actor.sync_hover();
        this.scheduleCheck();
    }

    _check() {
        if (this.panel) {
            this.panel.scheduleCheck();
            return;
        }
        if (!this._monitor)
            return;

        const inOverview = Main.overview.visible;
        this._updateVisibility();

        const r = this._rect;
        // Görünmez yan paylar ve alt boşluk "üstüne pencere bindi" sayılmaz
        const covered = this.autohide && !inOverview && isCovered({
            x: r.x + this.padLeft,
            y: r.y,
            width: r.width - this.padLeft - this.padRight,
            height: r.height - this._margin.height,
        });

        // Gizliyken yalnızca değmek yetmez, fare kenara ittirilmeli
        const hovered = this.actor.hover &&
            (!this._hidden || this._pushed || !this._pressure);
        this._pushed = false;
        this._setHidden(covered && !hovered && !this.hasKeyFocus &&
            this._openMenus.size === 0);
    }

    _setHidden(hidden) {
        if (this._hidden === hidden)
            return;

        this._hidden = hidden;
        this.actor.ease({
            translation_y: hidden ? this._rect.height - REVEAL_STRIP : 0,
            duration: HIDE_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            // Tıklama alanı gizlenen konuma göre güncellensin
            onComplete: () => Main.layoutManager._queueUpdateRegions(),
        });
        // Kenarda kalan şerit yalnızca fareyi yakalar; arka plan ve gölge görünmez
        this.box.ease({
            opacity: hidden ? 0 : 255,
            duration: HIDE_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    disable() {
        this._disabled = true;
        global.stage.disconnectObject(this);
        global.display.disconnectObject(this);
        this._clearHighlight();
        this._edge?.destroy();
        if (this._checkSource) {
            GLib.source_remove(this._checkSource);
            this._checkSource = 0;
        }
        if (this._later) {
            global.compositor.get_laters().remove(this._later);
            this._later = 0;
        }
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
