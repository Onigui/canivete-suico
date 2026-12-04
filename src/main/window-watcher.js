'use strict';
/**
 * Vigia de janelas: lista TODAS as janelas abertas e visíveis (programa, título, posição,
 * se está minimizada) e qual está em primeiro plano. Assim cada nota fixada aparece enquanto
 * a janela dela estiver aberta, em qualquer monitor, e some só quando ela é minimizada/fechada.
 *
 * Um único processo PowerShell fica rodando e chama a API do Windows (user32/dwmapi) via C#,
 * sem módulos nativos para compilar. Só roda enquanto alguém precisa (nota fixada ou escolhendo janela).
 */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { screen } = require('electron');

// Atenção: sem crases (`) dentro deste script, porque ele está numa template string do JS.
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class CvW {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetInt(IntPtr h, int a, out int v, int size);

  static Dictionary<uint, string> names = new Dictionary<uint, string>();

  static string Name(uint pid) {
    string n;
    if (!names.TryGetValue(pid, out n)) {
      try { n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { n = ""; }
      names[pid] = n;
    }
    return n;
  }

  static string Line(IntPtr h) {
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    StringBuilder t = new StringBuilder(512);
    GetWindowText(h, t, 512);
    StringBuilder c = new StringBuilder(128);
    GetClassName(h, c, 128);
    RECT r;
    if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r);
    string title = t.ToString().Replace("\\r", " ").Replace("\\n", " ");
    return h.ToInt64() + "|" + pid + "|" + Name(pid) + "|" + c + "|" + (IsIconic(h) ? 1 : 0) + "|" +
      r.L + "|" + r.T + "|" + r.R + "|" + r.B + "|" + title;
  }

  public static string Snapshot() {
    StringBuilder sb = new StringBuilder();
    sb.Append("F|").Append(Line(GetForegroundWindow())).Append('\\n');
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true; // janela de ferramenta
      int cloaked;
      if (DwmGetInt(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // oculta (outra área de trabalho, app suspenso)
      sb.Append("W|").Append(Line(h)).Append('\\n');
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}
"@
[void][CvW]::SetProcessDpiAwarenessContext([IntPtr](-4))
$nl = [string][char]10
$last = ''
while ($true) {
  $s = [CvW]::Snapshot()
  if ($s -ne $last) {
    [Console]::Out.Write('BEGIN' + $nl + $s + 'END' + $nl)
    [Console]::Out.Flush()
    $last = $s
  }
  Start-Sleep -Milliseconds 150
}
`;

class WindowWatcher extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.users = new Set();
    this.foreground = null;
    this.windows = [];
    this.buffer = '';
    this.block = null;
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
    this.foreground = null;
    this.windows = [];
  }

  _onData(chunk) {
    this.buffer += chunk;
    let i;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i).replace(/\r$/, '');
      this.buffer = this.buffer.slice(i + 1);
      if (line === 'BEGIN') this.block = { foreground: null, windows: [] };
      else if (line === 'END' && this.block) {
        this._apply(this.block);
        this.block = null;
      } else if (this.block) {
        const info = WindowWatcher.parseLine(line.slice(2));
        if (!info) continue;
        if (line.startsWith('F|')) this.block.foreground = info;
        else if (line.startsWith('W|')) this.block.windows.push(info);
      }
    }
  }

  /** Recebe uma "foto" das janelas (também usada nos testes, que simulam o Windows). */
  _apply({ foreground, windows }) {
    const prev = this.foreground;
    this.foreground = foreground;
    this.windows = windows;
    if (foreground && (!prev || prev.hwnd !== foreground.hwnd || prev.title !== foreground.title)) {
      this.emit('foreground', foreground);
    }
    this.emit('snapshot', { foreground, windows });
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
