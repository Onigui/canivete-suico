'use strict';
/**
 * Descobre quantos DIPs (pixels lógicos do Windows) cabem em 1 mm real em cada monitor.
 *
 * 1) Lê o EDID de cada monitor ativo (tamanho físico gravado de fábrica, em mm).
 * 2) Divide a resolução física atual pelo tamanho em mm → pixels por mm.
 * 3) Divide pela escala do Windows (125%, 150%...) → DIPs por mm.
 * 4) Aplica o fator de calibração salvo para aquele monitor (ajuste fino feito pelo usuário).
 */
const { screen } = require('electron');
const { execFile } = require('child_process');
const store = require('./store');
const RM = require('../shared/ruler-math');

let monitors = []; // [{id, manufacturer, productCode, widthMm, heightMm, nativeW, nativeH, precision}]
let loaded = false;

// PowerShell: monitores ativos (WMI, sem precisar de admin) + EDID bruto do registro.
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$list = @()
$active = Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorBasicDisplayParams | Where-Object { $_.Active }
foreach ($m in $active) {
  $inst = $m.InstanceName -replace '_\\d+$', ''
  $key = "HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\$inst\\Device Parameters"
  $edid = (Get-ItemProperty -Path $key -Name EDID).EDID
  $b64 = $null
  if ($edid) { $b64 = [Convert]::ToBase64String([byte[]]$edid) }
  $list += [pscustomobject]@{ id = $inst; edid = $b64; wcm = $m.MaxHorizontalImageSize; hcm = $m.MaxVerticalImageSize }
}
ConvertTo-Json -InputObject @($list) -Compress
`;

function runPowerShell() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    execFile(
      'powershell.exe',
      // -EncodedCommand evita qualquer problema de aspas na linha de comando.
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS_SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 15000 },
      (err, stdout) => {
        if (err) return resolve([]);
        try {
          const parsed = JSON.parse(String(stdout).trim() || '[]');
          resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
          resolve([]);
        }
      }
    );
  });
}

async function refreshMonitors() {
  const raw = await runPowerShell();
  monitors = raw
    .map((r) => {
      let info = null;
      if (r.edid) info = RM.parseEdid(Buffer.from(r.edid, 'base64'));
      if (!info && r.wcm > 0 && r.hcm > 0) {
        info = { manufacturer: '', productCode: 0, widthMm: r.wcm * 10, heightMm: r.hcm * 10, nativeW: 0, nativeH: 0, precision: 'cm' };
      }
      return info ? { id: r.id, ...info } : null;
    })
    .filter(Boolean);
  loaded = true;
  return monitors;
}

function screenInfo(display) {
  return {
    physW: Math.round(display.size.width * display.scaleFactor),
    physH: Math.round(display.size.height * display.scaleFactor),
    scaleFactor: display.scaleFactor
  };
}

function calibrationKey(display, monitor) {
  const si = screenInfo(display);
  const base = monitor ? monitor.id : `display-${display.id}`;
  return `${base}@${si.physW}x${si.physH}`;
}

/** Métricas completas para uma tela do Electron. */
function metricsFor(display) {
  const si = screenInfo(display);
  const monitor = RM.matchMonitor(si, monitors, screen.getAllDisplays().length);
  const key = calibrationKey(display, monitor);
  const factor = store.get().calibration[key] || 1;
  const dipPerMm = RM.computeDipPerMm(si, monitor, factor);
  return {
    displayId: display.id,
    key,
    factor,
    dipPerMm: { x: dipPerMm.x, y: dipPerMm.y },
    source: dipPerMm.source,
    calibrated: factor !== 1,
    monitor: monitor
      ? { widthMm: monitor.widthMm, heightMm: monitor.heightMm, name: `${monitor.manufacturer} ${monitor.productCode.toString(16).toUpperCase()}`.trim(), precision: monitor.precision }
      : null,
    screen: si
  };
}

function metricsForBounds(bounds) {
  return metricsFor(screen.getDisplayMatching(bounds));
}

function setCalibration(key, factor) {
  const cal = store.get().calibration;
  if (!factor || Math.abs(factor - 1) < 1e-6) delete cal[key];
  else cal[key] = factor;
  store.save();
}

module.exports = {
  refreshMonitors,
  metricsFor,
  metricsForBounds,
  setCalibration,
  isLoaded: () => loaded,
  getMonitors: () => monitors
};
