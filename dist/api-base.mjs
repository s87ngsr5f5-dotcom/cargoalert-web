const CLOUD_API_ORIGIN = 'https://cargoalert-dual-monitor.skybound-global-ops.workers.dev';
const STATIC_WEB_HOSTS = new Set(['cargoalert.pages.dev', 's87ngsr5f5-dotcom.github.io']);
export const API_BASE = typeof location !== 'undefined' && STATIC_WEB_HOSTS.has(location.hostname) ? CLOUD_API_ORIGIN : '';
export const API_CREDENTIALS = API_BASE ? 'include' : 'same-origin';
export const apiUrl = path => API_BASE + (path.startsWith('/') ? path : '/' + path);
