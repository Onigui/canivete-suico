'use strict';
/**
 * Vigia de janelas: informa qual janela está em primeiro plano (programa, título e posição).
 * Usa um único processo PowerShell que fica rodando e chama a API do Windows (user32/dwmapi),
 * sem módulos nativos para compilar. Só roda enquanto alguém precisa (nota fixada ou escolhendo janela).
 */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { screen } = require('electron');

const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class CvW {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
}
"@
[void][CvW]::SetProcessDpiAwarenessContext([IntPtr](-4))
$names = @{}
$last = ''
while ($true) {
  $h = [CvW]::GetForegroundWindow()
  $procId = [uint32]0
  [void][CvW]::GetWindowThreadProcessId($h, [ref]$procId)
  if (-not $names.ContainsKey($procId)) {
    $p = Get-Process -Id $procId
    $names[$procId] = if ($p) { $p.ProcessName } else { '' }
  }
  $sb = New-Object System.Text.StringBuilder 512
  [void][CvW]::GetWindowText($h, $sb, 512)
  $cb = New-Object System.Text.StringBuilder 128
  [void][CvW]::GetClassName($h, $cb, 128)
  $r = New-Object CvW+RECT
  if ([CvW]::DwmGetWindowAttribute($h, 9, [ref]$r, 16) -ne 0) { [void][CvW]::GetWindowRect($h, [ref]$r) }
  $min = [int][CvW]::IsIconic($h)
  $line = "$h|$procId|$($names[$procId])|$($cb.ToString())|$min|$($r.L)|$($r.T)|$($r.R)|$($r.B)|$($sb.ToString())"
  if ($line -ne $last) { [Console]::Out.WriteLine($line); [Console]::Out.Flush(); $last = $line }
  Start-Sleep -Milliseconds 120
}
`;

class WindowWatcher extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.users = new Set();
    this.current = null;
    this.buffer = '';
    this.restarts = 0;
  }

  /** Pede o vigia ligado para um "usuário" (ex.: id de nota). Liga se for o primeiro. */
  acquire(user) {
    this.users.add(user);
    this._start();
  }

  /** Libera; desliga quando ninguém mais precisa. */
  release(user) {
    this.users.delete(user);
    if (this.users.size === 0) this._stop();
  }

  _start() {
    if (this.proc || process.platform !== 'win32') return;
    const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true
    });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this._onData(chunk));
    this.proc.on('exit', () => {
      this.proc = null;
      // reinicia se ainda há quem precise (com limite, para não ficar em loop)
      if (this.users.size > 0 && this.restarts++ < 5) setTimeout(() => this._start(), 1000);
    });
    this.proc.on('error', () => {
      this.proc = null;
    });
  }

  _stop() {
    if (this.proc) {
      this.proc.removeAllListeners('exit');
      this.proc.kill();
      this.proc = null;
    }
    this.current = null;
  }

  _onData(chunk) {
    this.buffer += chunk;
    let i;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i).replace(/\r$/, '');
      this.buffer = this.buffer.slice(i + 1);
      const info = WindowWatcher.parseLine(line);
      if (info) {
        this.current = info;
        this.emit('foreground', info);
      }
    }
  }

  /** Converte a linha do PowerShell; posição física → DIPs do Electron. */
  static parseLine(line) {
    const parts = line.split('|');
    if (parts.length < 10) return null;
    const [hwnd, pid, processName, className, min, l, t, r, b] = parts;
    const title = parts.slice(9).join('|');
    const phys = { x: +l, y: +t, width: +r - +l, height: +b - +t };
    let bounds = phys;
    try {
      if (screen.screenToDipRect) bounds = screen.screenToDipRect(null, phys);
    } catch {
      /* mantém físico */
    }
    return {
      hwnd,
      pid: +pid,
      process: (processName || '').toLowerCase(),
      className,
      minimized: min === '1',
      title,
      bounds
    };
  }
}

module.exports = new WindowWatcher();
