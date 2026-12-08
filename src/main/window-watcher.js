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
const P = require('../shared/postit-logic');

// Atenção: sem crases (`) dentro deste script, porque ele está numa template string do JS.
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Automation;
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
  // endereço/pasta por janela, relido só quando o título muda (troca de aba, navegação)
  static Dictionary<long, string> locTitle = new Dictionary<long, string>();
  static Dictionary<long, string> locValue = new Dictionary<long, string>();
  static HashSet<string> browsers = new HashSet<string>(new string[] {
    "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc", "zen", "librewolf", "waterfox", "chromium", "yandex" });

  // Endereço da aba ativa: lê a barra de endereço pela acessibilidade do Windows (UI Automation).
  static string BrowserUrl(IntPtr h) {
    try {
      Task<string> t = Task.Run(delegate () {
        AutomationElement root = AutomationElement.FromHandle(h);
        Condition c = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
        AutomationElement e = root.FindFirst(TreeScope.Descendants, c);
        if (e == null) return "";
        object p;
        if (e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return ((ValuePattern)p).Current.Value ?? "";
        return "";
      });
      return t.Wait(800) ? t.Result : "";
    } catch { return ""; }
  }

  // Pasta da aba ativa do Explorador de Arquivos (cada aba aparece em Shell.Application.Windows).
  static string ExplorerUrl(IntPtr h, string title) {
    try {
      Type st = Type.GetTypeFromProgID("Shell.Application");
      object shell = Activator.CreateInstance(st);
      object wins = st.InvokeMember("Windows", BindingFlags.InvokeMethod, null, shell, null);
      Type wt = wins.GetType();
      int count = (int)wt.InvokeMember("Count", BindingFlags.GetProperty, null, wins, null);
      string fallback = "";
      for (int i = 0; i < count; i++) {
        object w = wt.InvokeMember("Item", BindingFlags.InvokeMethod, null, wins, new object[] { i });
        if (w == null) continue;
        Type it = w.GetType();
        long hw = Convert.ToInt64(it.InvokeMember("HWND", BindingFlags.GetProperty, null, w, null));
        if (hw != h.ToInt64()) continue;
        string name = Convert.ToString(it.InvokeMember("LocationName", BindingFlags.GetProperty, null, w, null));
        string url = Convert.ToString(it.InvokeMember("LocationURL", BindingFlags.GetProperty, null, w, null));
        if (!String.IsNullOrEmpty(name) && title.StartsWith(name)) return url; // aba ativa = a do título
        if (fallback.Length == 0) fallback = url;
      }
      return fallback;
    } catch { return ""; }
  }

  static string Location(IntPtr h, string proc, string cls, string title) {
    bool isBrowser = browsers.Contains(proc.ToLower());
    bool isFolder = cls == "CabinetWClass";
    if (!isBrowser && !isFolder) return "";
    long k = h.ToInt64();
    string old;
    if (locTitle.TryGetValue(k, out old) && old == title) return locValue[k];
    string v = isBrowser ? BrowserUrl(h) : ExplorerUrl(h, title);
    locTitle[k] = title;
    locValue[k] = v;
    return v;
  }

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
    string name = Name(pid);
    string loc = Location(h, name, c.ToString(), title).Replace("|", "%7C").Replace("\\r", "").Replace("\\n", "");
    return h.ToInt64() + "|" + pid + "|" + name + "|" + c + "|" + (IsIconic(h) ? 1 : 0) + "|" + GetWindowLong(h, -20) + "|" +
      r.L + "|" + r.T + "|" + r.R + "|" + r.B + "|" + loc + "|" + title;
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
    if (parts.length < 12) return null;
    const [hwnd, pid, processName, className, min, exRaw, l, t, r, b, locRaw] = parts;
    const title = parts.slice(11).join('|');
    const ex = parseInt(exRaw, 10) || 0;
    const loc = (locRaw || '').replace(/%7C/g, '|');
    const isFolder = className === 'CabinetWClass';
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
      topmost: (ex & 0x8) !== 0, // "sempre por cima" (não conta como cobrindo a janela da nota)
      clickThrough: (ex & 0x20) !== 0, // camada transparente (sobreposições de jogos, gravadores...)
      title,
      url: isFolder ? '' : loc, // endereço da aba ativa (navegadores)
      folder: isFolder ? P.fileUrlToPath(loc) : '', // pasta da aba ativa (Explorador)
      bounds
    };
  }
}

module.exports = new WindowWatcher();
