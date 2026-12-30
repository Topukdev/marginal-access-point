// Desktop Icons NG'ye "altta şu kadar yer kaplıyorum" bilgisini gönderir.
// Protokol DING'in desktopIconsIntegration.js dosyasından uyarlanmıştır
// (Copyright (C) 2021 Sergio Costas, 1-clause BSD).
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { ExtensionState } from 'resource:///org/gnome/shell/misc/extensionUtils.js';

const DING_IDENTIFIER = '130cbc66-235c-4bd6-8571-98d2d8bba5e2';

export class DesktopIconsArea {
    constructor(uuid) {
        this._uuid = uuid;
        this._margins = {};
        this._source = 0;
        // DING bizden sonra etkinleşirse payı ona da bildir
        Main.extensionManager.connectObject('extension-state-changed',
            () => this._queueSend(), this);
    }

    // bottoms: {ekran numarası: alttan ayrılan yükseklik}
    setBottomMargins(bottoms) {
        const margins = {};
        for (const [index, bottom] of Object.entries(bottoms))
            margins[index] = {top: 0, bottom, left: 0, right: 0};
        if (JSON.stringify(margins) === JSON.stringify(this._margins))
            return;

        this._margins = margins;
        this._queueSend();
    }

    destroy() {
        Main.extensionManager.disconnectObject(this);
        if (this._source) {
            GLib.source_remove(this._source);
            this._source = 0;
        }
        this._margins = null;
        this._send();
    }

    _queueSend() {
        if (this._source)
            return;

        this._source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._source = 0;
            this._send();
            return GLib.SOURCE_REMOVE;
        });
    }

    _send() {
        for (const uuid of Main.extensionManager.getUuids()) {
            const extension = Main.extensionManager.lookup(uuid);
            if (extension?.state !== ExtensionState.ACTIVE)
                continue;

            const area = extension.stateObj?.DesktopIconsUsableArea;
            if (area?.uuid === DING_IDENTIFIER)
                area.setMarginsForExtension(this._uuid, this._margins);
        }
    }
}
