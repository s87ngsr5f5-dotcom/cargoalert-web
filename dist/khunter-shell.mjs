function initToolbarStatusSync() {
  const pill = document.getElementById('toolbarAlertPill');
  const pillText = document.getElementById('toolbarAlertText');
  const alarmBanner = document.getElementById('alarmBanner') || document.getElementById('remoteAlarmBanner');
  const liveBadge = document.getElementById('liveBadge') || document.getElementById('remoteFresh');
  if (!pill || !pillText) return;

  const sync = () => {
    const hasAlarm = alarmBanner && !alarmBanner.hidden;
    if (hasAlarm) {
      pill.dataset.tone = 'alarm';
      pillText.textContent = '束帶鬆脫警報';
      return;
    }
    const st = liveBadge?.dataset?.state || '';
    if (st === 'normal' || st === 'ok') {
      pill.dataset.tone = 'ok';
      pillText.textContent = '正常';
    } else if (st === 'warning' || st === 'confirming') {
      pill.dataset.tone = 'warn';
      pillText.textContent = '偏移確認中';
    } else {
      pill.dataset.tone = 'idle';
      pillText.textContent = ({sensor_error:'感測異常',uncalibrated:'未歸零',stale:'資料逾時',offline:'離線'})[st] || '待連線';
    }
  };

  sync();
  const obs = new MutationObserver(sync);
  if (alarmBanner) obs.observe(alarmBanner, { attributes: true, attributeFilter: ['hidden', 'class'] });
  if (liveBadge) obs.observe(liveBadge, { attributes: true, attributeFilter: ['data-state'], childList: true, characterData: true, subtree: true });

  pill.addEventListener('click', () => {
    if (alarmBanner && !alarmBanner.hidden) {
      alarmBanner.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      const target = document.getElementById('monitor') || document.getElementById('remoteHero');
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

function initToolbarActionProxies() {
  document.querySelectorAll('[data-proxy-click]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-proxy-click');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target && !target.disabled) {
        target.click();
      } else if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  });
}


initToolbarStatusSync();
initToolbarActionProxies();
document.querySelector('#goPair')?.addEventListener('click', () => {
  document.querySelector('[data-tab-target="pair"]').click();
  document.querySelector('#connect')?.focus();
});
const mute = document.querySelector('#ewMuteToggleBtn');
const sound = document.querySelector('#soundToggle, #remoteSoundToggle');
const banner = document.querySelector('#alarmBanner, #remoteAlarmBanner');
if (mute && sound && banner) {
  const sync = () => {
    const alarm = !banner.hidden;
    const on = alarm ? banner.dataset.muted !== 'true' : sound.getAttribute('aria-pressed') === 'true';
    mute.dataset.on = String(on);
    mute.title = alarm ? (on ? '靜音網頁警報' : '警報已靜音') : (on ? '關閉提示音' : '開啟提示音');
    mute.setAttribute('aria-label', mute.title);
  };
  const observer = new MutationObserver(sync);
  observer.observe(sound,{attributes:true,attributeFilter:['aria-pressed']});
  observer.observe(banner,{attributes:true,attributeFilter:['hidden','data-muted']});
  sync();
}
