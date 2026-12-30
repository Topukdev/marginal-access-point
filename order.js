// ids: sabitliler + çalışanlar (varsayılan sıra)
// favorites: sabitli uygulamaların kayıtlı sırası
// order: kullanıcının son sürüklemeden kalan görünen sırası
export function arrange(ids, favorites, order) {
    const rank = id => {
        const i = order.indexOf(id);
        return i < 0 ? order.length : i;
    };
    const sorted = [...ids].sort((a, b) => rank(a) - rank(b));
    // Sabitlilerin kendi aralarındaki sırası her zaman sistem ayarını izler
    const pinned = favorites.filter(id => ids.includes(id));
    let next = 0;
    return sorted.map(id => favorites.includes(id) ? pinned[next++] : id);
}
