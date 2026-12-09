'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Só esses canais podem ser usados pelas telas.
const INVOKE = new Set([
  'tools:list', 'tools:open',
  'launcher:set-expanded', 'launcher:drag-start', 'launcher:drag-move', 'launcher:drag-end', 'launcher:context-menu', 'launcher:hover-icon',
  'ruler:get-state', 'ruler:close', 'ruler:open-settings', 'ruler:nudge',
  'settings:get', 'settings:update-ruler', 'settings:nudge-calibration',
  'settings:calibrate-from-measure', 'settings:reset-calibration', 'settings:close',
  'app:version',
  'tips:should-show', 'tips:dismiss',
  'postit:get', 'postit:set-text', 'postit:update', 'postit:new', 'postit:hide', 'postit:delete',
  'postit:resize-start', 'postit:resize-end', 'postit:start-pick', 'postit:cancel-pick', 'postit:unpin',
  'postit:open-settings', 'postit:close-settings',
  'postit:show', 'postit:restore', 'postit:destroy-forever', 'postit:empty-trash', 'postit:open-central',
  'postit:central-get', 'postit:export', 'postit:import', 'postit:restore-backup',
  'sentinel:window-at', 'sentinel:selected', 'sentinel:cancel-select', 'sentinel:can-sample', 'sentinel:alert',
  'sentinel:toggle', 'sentinel:remove', 'sentinel:update', 'sentinel:get', 'sentinel:hover', 'sentinel:drag-start',
  'sentinel:drag-end', 'sentinel:open-settings', 'sentinel:close-settings', 'sentinel:reselect', 'sentinel:capture-failed',
  'sentinel:view-page', 'sentinel:hello',
  'translate:window-at', 'translate:selected', 'translate:cancel-select', 'translate:copy', 'translate:again', 'translate:close',
  'translate:open-settings', 'translate:close-settings', 'translate:update', 'translate:get-settings', 'translate:hello',
  'calc:get', 'calc:set-text', 'calc:new-sheet', 'calc:select', 'calc:rename', 'calc:delete-sheet', 'calc:settings', 'calc:copy', 'calc:close', 'calc:example', 'sentinel-page:mark', 'sentinel-page:reload', 'sentinel-page:cancel'
]);
const EVENTS = new Set(['ruler:update', 'settings:refresh', 'launcher:collapse', 'launcher:update-badge', 'postit:state', 'postit:flash', 'postit:central-refresh', 'postit:format', 'sentinel:config', 'sentinel:flash', 'sentinel:state', 'sentinel-page:url', 'translate:state', 'calc:state']);

contextBridge.exposeInMainWorld('canivete', {
  invoke(channel, ...args) {
    if (!INVOKE.has(channel)) throw new Error(`Canal não permitido: ${channel}`);
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel, cb) {
    if (!EVENTS.has(channel)) throw new Error(`Evento não permitido: ${channel}`);
    const fn = (_e, ...args) => cb(...args);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  }
});
