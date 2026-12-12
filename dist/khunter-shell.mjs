// CargoAlert K-Hunter Shell Controller
// Handles collapsible left rail (208px <-> 64px) with persistence & top toolbar status sync.

const RAIL_KEY = 'cargoalert.rail.collapsed.v1';

function initCollapsibleRail() {
  const toggleBtn = document.getElementById('railCollapseToggle');
  if (!toggleBtn) return;

  const apply = (collapsed) => {
    document.documentElement.dataset.railCollapsed = collapsed ? 'true' : 'false';
    toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    toggleBtn.setAttribute('title', collapsed ? '展開導覽' : '收合導覽');
    const lbl = toggleBtn.querySelector('.rail-toggle-text');
    if (lbl) lbl.textContent = collapsed ? '展開導覽' : '收合導覽';
  };

  let saved = false;
  try { saved = localStorage.getItem(RAIL_KEY) === '1'; } catch {}
  apply(saved);

  toggleBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.railCollapsed !== 'true';
    try { localStorage.setItem(RAIL_KEY, next ? '1' : '0'); } catch {}
    apply(next);
  });
}

function initToolbarStatusSync() {
  const pill = document.getElementById('toolbarAlertPill');
  const pillText = document.getElementById('toolbarAlertText');
  const alarmBanner = document.getElementById('alarmBanner') || document.getElementById('remoteAlarmBanner');
  const liveBadge = document.getElementById('liveBadge') || document.getElementById('remoteBadge');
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
      pillText.textContent = '雙側監測正常';
    } else if (st === 'warning' || st === 'confirming') {
      pill.dataset.tone = 'warn';
      pillText.textContent = '偏移確認中';
    } else {
      pill.dataset.tone = 'idle';
      pillText.textContent = '待命監測';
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

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initCollapsibleRail();
    initToolbarStatusSync();
    initToolbarActionProxies();
  }, { once: true });
} else {
  initCollapsibleRail();
  initToolbarStatusSync();
  initToolbarActionProxies();
}
