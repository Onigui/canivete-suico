'use strict';
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
document.getElementById('mark').onclick = () => api.invoke('sentinel-page:mark', id);
document.getElementById('reload').onclick = () => api.invoke('sentinel-page:reload', id);
document.getElementById('cancel').onclick = () => api.invoke('sentinel-page:cancel', id);
api.on('sentinel-page:url', (u) => (document.getElementById('url').textContent = u));
