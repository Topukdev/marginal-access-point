import Clutter from 'gi://Clutter';

export const DURATION = 140;
export const EASING = {duration: DURATION, mode: Clutter.AnimationMode.EASE_OUT_CUBIC};

// Genişliği sıfırdan açar; modül her karede yeniden ortalandığı için
// komşular da aynı anda, ayrı bir animasyon olmadan yer açar
export function grow(actor, fade = true) {
    const [, width] = actor.get_preferred_width(-1);
    actor.clip_to_allocation = true;
    actor.width = 0;
    if (fade)
        actor.opacity = 0;
    actor.ease({
        ...EASING,
        width,
        ...fade ? {opacity: 255} : {},
        onComplete: () => {
            actor.width = -1;
            actor.clip_to_allocation = false;
        },
    });
}

export function shrink(actor, onComplete, fade = true) {
    actor.clip_to_allocation = true;
    actor.ease({
        ...EASING,
        width: 0,
        ...fade ? {opacity: 0} : {},
        onComplete,
    });
}
