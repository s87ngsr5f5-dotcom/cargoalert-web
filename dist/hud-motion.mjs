// CargoAlert v8.2 Motion Layer — Apple HIG Expo-Out Curve via GSAP (never bouncy)
// Respects prefers-reduced-motion via gsap.matchMedia(), animates transform/autoAlpha only.

function initAppleMotion() {
  const gsap = typeof window !== 'undefined' ? window.gsap : null;
  if (!gsap) return;

  const mm = gsap.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    const targets = document.querySelectorAll(
      '.hud-command-deck, .hud-channel-unit, .hud-telemetry-tools, .hud-pretrip-deck, #remoteHero, #remoteLogin'
    );
    if (targets.length) {
      gsap.from(targets, {
        y: 16,
        autoAlpha: 0,
        duration: 0.56,
        stagger: 0.06,
        ease: 'expo.out',
        clearProps: 'transform,opacity,visibility',
      });
    }

    const alarmBanner = document.getElementById('alarmBanner') || document.getElementById('remoteAlarmBanner');
    if (alarmBanner && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => {
        if (!alarmBanner.hidden) {
          gsap.fromTo(
            alarmBanner,
            { y: -10, autoAlpha: 0.6 },
            { y: 0, autoAlpha: 1, duration: 0.36, ease: 'expo.out', overwrite: 'auto', clearProps: 'transform,opacity,visibility' }
          );
        }
      });
      obs.observe(alarmBanner, { attributes: true, attributeFilter: ['hidden'] });
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAppleMotion, { once: true });
} else {
  initAppleMotion();
}
