import { isNetworkMount } from './networkMounts.js';

// Bağlı bölümün türüne göre simge
export function mountIconName(mount) {
    if (isNetworkMount(mount))
        return 'network-server-symbolic';

    const scheme = mount.get_root().get_uri_scheme();
    // Sistemin bu bölüm için önerdiği simge adları aygıt türünü de söyler
    const hints = mount.get_symbolic_icon()?.get_names?.().join(' ') ?? '';

    if (scheme === 'mtp' || scheme === 'afc')
        return 'phone-symbolic';
    if (scheme === 'gphoto2')
        return hints.includes('phone') ? 'phone-symbolic' : 'camera-photo-symbolic';
    if (scheme === 'cdda' || hints.includes('optical'))
        return 'media-optical-symbolic';
    if (/usb|removable|flash/.test(hints) || mount.get_drive()?.is_removable())
        return 'drive-removable-media-symbolic';
    return 'drive-harddisk-symbolic';
}
