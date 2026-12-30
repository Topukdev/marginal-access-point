import { InjectionManager, gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import { AppMenu } from 'resource:///org/gnome/shell/ui/appMenu.js';

// GNOME'un "Dash" diyen menü ve bildirim metinlerini Erişim Noktası'na uyarlar.
// Dönen işlev her şeyi eski haline getirir.
export function overrideShellStrings() {
    const injections = new InjectionManager();
    const favorites = Object.getPrototypeOf(AppFavorites.getAppFavorites());

    // Hem dock'un hem de uygulamalar görünümünün sağ tık menüsü
    injections.overrideMethod(AppMenu.prototype, '_updateFavoriteItem', original =>
        function () {
            original.call(this);
            if (!this._toggleFavoriteItem.visible)
                return;

            this._toggleFavoriteItem.label.text =
                this._appFavorites.isFavorite(this._app.get_id())
                    ? _('Unpin from the Access Point')
                    : _('Pin to the Access Point');
        });

    injections.overrideMethod(favorites, 'addFavoriteAtPos', () =>
        function (appId, pos) {
            if (!this._addFavorite(appId, pos))
                return;

            const name = this.getFavoriteMap()[appId].get_name();
            this._showNotification(
                _('%s has been pinned to the Access Point.').format(name),
                null,
                () => this._removeFavorite(appId));
        });

    injections.overrideMethod(favorites, 'removeFavorite', () =>
        function (appId) {
            const pos = Object.keys(this.getFavoriteMap()).indexOf(appId);
            const app = this.getFavoriteMap()[appId];
            if (!this._removeFavorite(appId))
                return;

            this._showNotification(
                _('%s has been unpinned from the Access Point.').format(app.get_name()),
                null,
                () => this._addFavorite(appId, pos));
        });

    return () => injections.clear();
}
