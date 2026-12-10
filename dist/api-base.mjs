const CLOUD_API_ORIGIN = 'https://cargoalert-dual-monitor.skybound-global-ops.workers.dev';
export const API_BASE = typeof location !== 'undefined' && location.hostname === 's87ngsr5f5-dotcom.github.io' ? CLOUD_API_ORIGIN : '';
export const API_CREDENTIALS = API_BASE ? 'include' : 'same-origin';
export const apiUrl = path => API_BASE + (path.startsWith('/') ? path : '/' + path);
