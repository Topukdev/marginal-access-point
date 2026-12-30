import GLib from 'gi://GLib';

// Yarım nabız süresi (ms); stylesheet'teki transition-duration ile aynı
const PULSE = 700;

// Açılıp kapanan sınıflar arasındaki geçişi CSS yumuşatır
export function setUrgent(button, urgent) {
    if (urgent === Boolean(button.pulseSource))
        return;

    if (!urgent) {
        GLib.source_remove(button.pulseSource);
        button.pulseSource = 0;
        button.remove_style_class_name('urgent');
        button.remove_style_class_name('urgent-on');
        return;
    }

    button.add_style_class_name('urgent');
    button.add_style_class_name('urgent-on');
    let on = true;
    button.pulseSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PULSE, () => {
        on = !on;
        if (on)
            button.add_style_class_name('urgent-on');
        else
            button.remove_style_class_name('urgent-on');
        return GLib.SOURCE_CONTINUE;
    });
}
