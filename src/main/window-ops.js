'use strict';
/**
 * Ações em janelas de outros programas (Windows).
 * sendToBack: tira a janela do estado minimizado SEM ativá-la e coloca atrás de todas as outras.
 * Assim o Windows continua desenhando a janela (minimizada ele para) e a Sentinela consegue vigiá-la.
 */
const { execFile } = require('child_process');

// Sem crases dentro do script (está numa template string).
const script = (hwnd) => `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CvOps {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
}
"@
$h = [IntPtr]${Number(hwnd)}
if ([CvOps]::IsIconic($h)) { [void][CvOps]::ShowWindow($h, 4) }  # SW_SHOWNOACTIVATE: restaura sem roubar o foco
# HWND_BOTTOM = 1; SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE = 0x13
[void][CvOps]::SetWindowPos($h, [IntPtr]1, 0, 0, 0, 0, 0x13)
'ok'
`;

function sendToBack(hwnd) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !/^\d+$/.test(String(hwnd))) return resolve(false);
    const encoded = Buffer.from(script(hwnd), 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 15000 },
      (err, stdout) => resolve(!err && String(stdout).includes('ok'))
    );
  });
}

module.exports = { sendToBack, _script: script };
