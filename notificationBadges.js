import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Simgeyi, köşesinde bildirim sayısı duran bir kaba koyar
export function badgeHolder(icon) {
    const holder = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        x_align: Clutter.ActorAlign.CENTER,
        x_expand: false,
        y_expand: false,
    });
    const badge = new St.Label({
        style_class: 'modular-dock-badge',
        x_expand: true,
        y_expand: true,
        x_align: Clutter.ActorAlign.END,
        y_align: Clutter.ActorAlign.START,
        visible: false,
    });
    holder.add_child(icon);
    holder.add_child(badge);
    return {holder, badge};
}

export function setBadge(badge, count) {
    badge.visible = count > 0;
    badge.text = count > 99 ? '99+' : `${count}`;
}

// GNOME, balonu gösterdiği anda bildirimi "görüldü" sayıyor; bu yüzden okunanlar
// ayrıca tutulur: uygulamaya odaklanınca ya da bildirim listesi açılınca okunur
const read = new WeakSet();

// Kaynağın uygulaması bildirim türüne göre app ya da _app alanındadır
const sourceApp = source => source.app ?? source._app;

function notificationsOf(app) {
    return Main.messageTray.getSources()
        .filter(s => sourceApp(s)?.get_id() === app.get_id())
        .flatMap(s => s.notifications);
}

export function unreadCount(app) {
    return notificationsOf(app).filter(n => !read.has(n)).length;
}

export function watchNotifications(owner, onChange) {
    const tray = Main.messageTray;
    const tracker = Shell.WindowTracker.get_default();
    const calendar = Main.panel.statusArea.dateMenu.menu;
    const sources = new Set();

    const markRead = notifications => notifications.forEach(n => read.add(n));
    const readFocused = () => {
        if (tracker.focus_app)
            markRead(notificationsOf(tracker.focus_app));
    };

    const watch = source => {
        sources.add(source);
        source.connectObject(
            'notification-added', () => {
                // Zaten önümüzdeki uygulamanın bildirimi sayılmaz
                readFocused();
                onChange();
            },
            'notification-removed', onChange,
            owner);
    };

    tray.getSources().forEach(watch);
    tray.connectObject(
        'source-added', (_tray, source) => {
            watch(source);
            onChange();
        },
        'source-removed', (_tray, source) => {
            sources.delete(source);
            source.disconnectObject(owner);
            onChange();
        },
        owner);
    tracker.connectObject('notify::focus-app', () => {
        readFocused();
        onChange();
    }, owner);
    calendar.connectObject('open-state-changed', (_menu, isOpen) => {
        if (!isOpen)
            return;
        markRead(tray.getSources().flatMap(s => s.notifications));
        onChange();
    }, owner);

    return () => {
        tray.disconnectObject(owner);
        tracker.disconnectObject(owner);
        calendar.disconnectObject(owner);
        sources.forEach(source => source.disconnectObject(owner));
        sources.clear();
    };
}
