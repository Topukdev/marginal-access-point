import GLib from 'gi://GLib';

const SCHEMES = ['smb', 'sftp', 'ftp', 'ftps', 'nfs', 'dav', 'davs', 'afp',
    'google-drive', 'onedrive', 'network'];
const FILESYSTEMS = ['nfs', 'nfs4', 'cifs', 'smb3', 'smbfs', 'davfs', 'ceph',
    'glusterfs', 'fuse.sshfs', 'fuse.rclone', 'fuse.davfs2', 'fuse.glusterfs'];

// Çekirdeğin bağladığı ağ bölümleri yerel yol gibi görünür; türü bağlama
// tablosundan okunur (ağa dokunmadığı için kabuğu bekletmez)
function entryAt(path) {
    const [, bytes] = GLib.file_get_contents('/proc/self/mounts');
    let entry = null;
    for (const line of new TextDecoder().decode(bytes).split('\n')) {
        const [source, dir, fstype] = line.split(' ');
        const decoded = dir?.replace(/\\([0-7]{3})/g,
            (_match, code) => String.fromCharCode(parseInt(code, 8)));
        // Aynı noktaya üst üste bağlamada sonuncusu geçerli
        if (decoded === path)
            entry = {source, fstype};
    }
    return entry;
}

export function blockDeviceAt(path) {
    const source = entryAt(path)?.source;
    return source?.startsWith('/dev/') ? source : null;
}

export function isNetworkMount(mount) {
    const location = mount.get_root();
    const scheme = location.get_uri_scheme();
    if (scheme !== 'file')
        return SCHEMES.includes(scheme);
    return FILESYSTEMS.includes(entryAt(location.get_path())?.fstype);
}
