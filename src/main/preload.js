'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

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
  'calc:get', 'calc:set-text', 'calc:new-sheet', 'calc:select', 'calc:rename', 'calc:delete-sheet', 'calc:settings', 'calc:copy', 'calc:close', 'calc:example',
  'shelf:get', 'shelf:drop', 'shelf:paste', 'shelf:remove', 'shelf:clear', 'shelf:clear-missing', 'shelf:after-drag', 'shelf:open-item',
  'shelf:reveal',
  'docfill:get', 'docfill:add', 'docfill:pick', 'docfill:remove', 'docfill:rename', 'docfill:reveal', 'docfill:fields', 'docfill:generate',
  'docfill:preview', 'docfill:cep', 'docfill:cnpj', 'docfill:ficha-save', 'docfill:ficha-get', 'docfill:ficha-delete', 'docfill:settings',
  'docfill:outdir', 'docfill:pdf-engine', 'docfill:pick-screen', 'pick:window-at', 'pick:selected', 'pick:cancel-select', 'docfill:folder-new', 'docfill:folder-rename', 'docfill:folder-delete', 'docfill:move',
  'docfill:sheet-pick', 'docfill:sheet-open', 'docfill:batch', 'docfill:opendir', 'docfill:pin', 'docfill:close',
  'steps:list', 'steps:get', 'steps:image', 'steps:save', 'steps:delete', 'steps:start', 'steps:bar', 'steps:export', 'steps:reveal',
  'steps:settings', 'steps:pin', 'steps:close', 'shelf:copy', 'shelf:icon', 'shelf:settings', 'shelf:close', 'launcher:drop', 'sentinel-page:mark', 'sentinel-page:reload', 'sentinel-page:cancel'
]);
const EVENTS = new Set(['ruler:update', 'settings:refresh', 'launcher:collapse', 'launcher:update-badge', 'postit:state', 'postit:flash', 'postit:central-refresh', 'postit:format', 'sentinel:config', 'sentinel:flash', 'sentinel:state', 'sentinel-page:url', 'translate:state', 'calc:state', 'shelf:state', 'docfill:progress', 'steps:rec', 'steps:show', 'launcher:drop-hover']);
const SEND = new Set(['shelf:drag-out']);

contextBridge.exposeInMainWorld('canivete', {
  invoke(channel, ...args) {
    if (!INVOKE.has(channel)) throw new Error(`Canal não permitido: ${channel}`);
    return ipcRenderer.invoke(channel, ...args);
  },
  // Arraste para fora precisa ser imediato (durante o "dragstart"), por isso é send e não invoke.
  send(channel, ...args) {
    if (!SEND.has(channel)) throw new Error(`Canal não permitido: ${channel}`);
    ipcRenderer.send(channel, ...args);
  },
  /** Caminho real de um arquivo solto do Explorer ('' se veio do navegador sem caminho). */
  pathForFile(file) {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  on(channel, cb) {
    if (!EVENTS.has(channel)) throw new Error(`Evento não permitido: ${channel}`);
    const fn = (_e, ...args) => cb(...args);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  }
});
