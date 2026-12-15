// Gravador de passo a passo: ganchos do Windows para cliques e teclas especiais.
// Compilado pelo PowerShell (Add-Type, C# 5 do .NET Framework): sem interpolação "$", sem "?.", sem "=>" em membros.
// Saída: uma linha JSON por evento no stdout. Entrada (stdin): pause, resume, snap, quit.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;

public static class CvRec {
  delegate IntPtr LLProc(int code, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MSLL { public POINT pt; public uint mouseData, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KBLL { public uint vk, scan, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MONINFO { public int cbSize; public RECT mon, work; public uint flags; }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public POINT pt; }

  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, LLProc fn, IntPtr mod, uint tid);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint tid, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT p, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONINFO mi);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);

  class Job {
    public int Seq; public string Kind; public string Button; public string Key;
    public Bitmap Bmp; public RECT Mon; public POINT Pt; public IntPtr Hwnd; public long At;
  }

  static IntPtr mouseHook = IntPtr.Zero, keyHook = IntPtr.Zero;
  static LLProc mouseProc, keyProc; // referências vivas para o coletor de lixo não apagar os ganchos
  static uint ownPid, hookTid;
  static string outDir;
  static int seq = 0;
  static volatile bool paused = false;
  static int downSeq = -1; static POINT downPt; static RECT downMon;
  static bool[] keyDown = new bool[256];
  static long lastType = 0;
  static readonly Stopwatch clock = Stopwatch.StartNew();
  static readonly BlockingCollection<Job> jobs = new BlockingCollection<Job>();
  static readonly object outLock = new object();
  static readonly Dictionary<uint, string> appNames = new Dictionary<uint, string>();

  public static void Run(string dir, int pid) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    outDir = dir; ownPid = (uint)pid;
    Directory.CreateDirectory(outDir);
    hookTid = GetCurrentThreadId();
    Thread worker = new Thread(Work); worker.IsBackground = true; worker.Start();
    Thread input = new Thread(ReadInput); input.IsBackground = true; input.Start();
    mouseProc = MouseCb; keyProc = KeyCb;
    IntPtr mod = GetModuleHandle("user32.dll");
    mouseHook = SetWindowsHookEx(14, mouseProc, mod, 0); // WH_MOUSE_LL
    keyHook = SetWindowsHookEx(13, keyProc, mod, 0);     // WH_KEYBOARD_LL
    if (mouseHook == IntPtr.Zero) { Emit("{\"t\":\"error\",\"msg\":\"hook\",\"code\":" + Marshal.GetLastWin32Error() + "}"); return; }
    Emit("{\"t\":\"ready\"}");
    MSG m;
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
    UnhookWindowsHookEx(mouseHook);
    if (keyHook != IntPtr.Zero) UnhookWindowsHookEx(keyHook);
    jobs.CompleteAdding();
    worker.Join(5000);
    Emit("{\"t\":\"bye\"}");
  }

  static void ReadInput() {
    try {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        line = line.Trim();
        if (line == "pause") paused = true;
        else if (line == "resume") paused = false;
        else if (line == "snap") Snap();
        else if (line == "quit") break;
      }
    } catch { }
    PostThreadMessage(hookTid, 0x12, IntPtr.Zero, IntPtr.Zero); // WM_QUIT (também quando o app fecha)
  }

  static long Now() { return clock.ElapsedMilliseconds; }

  static uint PidOf(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }

  static RECT MonitorAt(POINT p) {
    MONINFO mi = new MONINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONINFO));
    GetMonitorInfo(MonitorFromPoint(p, 2), ref mi);
    return mi.mon;
  }

  static Bitmap Capture(RECT mon) {
    int w = mon.R - mon.L, h = mon.B - mon.T;
    Bitmap bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb);
    using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(mon.L, mon.T, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
    return bmp;
  }

  static void Queue(string kind, string button, string key, POINT pt, IntPtr hwnd) {
    RECT mon = MonitorAt(pt);
    Job j = new Job();
    j.Seq = ++seq; j.Kind = kind; j.Button = button; j.Key = key; j.Pt = pt; j.Hwnd = hwnd; j.Mon = mon; j.At = Now();
    j.Bmp = Capture(mon); // já, antes de a tela reagir ao clique
    if (kind == "click") { downSeq = j.Seq; downPt = pt; downMon = mon; }
    jobs.Add(j);
  }

  static IntPtr MouseCb(int code, IntPtr w, IntPtr l) {
    if (code >= 0 && !paused) {
      try {
        int msg = w.ToInt32();
        MSLL m = (MSLL)Marshal.PtrToStructure(l, typeof(MSLL));
        if (msg == 0x201 || msg == 0x204 || msg == 0x207) {
          IntPtr root = GetAncestor(WindowFromPoint(m.pt), 2);
          if (PidOf(root) == ownPid) downSeq = -1; // clique no próprio canivete: não entra no guia
          else Queue("click", msg == 0x201 ? "left" : (msg == 0x204 ? "right" : "middle"), "", m.pt, root);
        } else if (msg == 0x202 && downSeq > 0) {
          int dx = m.pt.X - downPt.X, dy = m.pt.Y - downPt.Y;
          if (dx * dx + dy * dy > 14 * 14)
            Emit("{\"t\":\"drag\",\"seq\":" + downSeq + ",\"x\":" + (m.pt.X - downMon.L) + ",\"y\":" + (m.pt.Y - downMon.T) + "}");
          downSeq = -1;
        }
      } catch (Exception e) { Err(e); }
    }
    return CallNextHookEx(IntPtr.Zero, code, w, l);
  }

  static bool Held(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }

  static IntPtr KeyCb(int code, IntPtr w, IntPtr l) {
    if (code >= 0) {
      try {
        int msg = w.ToInt32();
        KBLL k = (KBLL)Marshal.PtrToStructure(l, typeof(KBLL));
        int vk = (int)(k.vk & 0xFF);
        if (msg == 0x101 || msg == 0x105) keyDown[vk] = false;
        else if ((msg == 0x100 || msg == 0x104) && !keyDown[vk]) {
          keyDown[vk] = true;
          if (!paused) OnKey(vk);
        }
      } catch (Exception e) { Err(e); }
    }
    return CallNextHookEx(IntPtr.Zero, code, w, l);
  }

  static void OnKey(int vk) {
    if ((vk >= 0x10 && vk <= 0x12) || (vk >= 0xA0 && vk <= 0xA5) || vk == 0x5B || vk == 0x5C || vk == 0x14) return; // modificadores
    IntPtr fg = GetForegroundWindow();
    if (PidOf(fg) == ownPid) return;
    bool altGr = Held(0xA5) && Held(0x11); // no teclado brasileiro AltGr = Ctrl+Alt (/, ?, °)
    bool ctrl = Held(0x11) && !altGr, alt = Held(0x12) && !altGr, win = Held(0x5B) || Held(0x5C), shift = Held(0x10);
    bool special = vk == 0x0D || vk == 0x09 || vk == 0x1B || (vk >= 0x70 && vk <= 0x87);
    if (!(ctrl || alt || win) && !special) {
      long now = Now();
      if (now - lastType > 700) { lastType = now; Emit("{\"t\":\"type\"}"); } // só avisa que digitou; o texto não é gravado
      return;
    }
    string name = "";
    if (ctrl) name += "Ctrl+";
    if (alt) name += "Alt+";
    if (shift && (ctrl || alt || win)) name += "Shift+";
    if (win) name += "Win+";
    name += KeyName(vk);
    RECT r;
    POINT c;
    if (fg != IntPtr.Zero && GetWindowRect(fg, out r)) { c.X = (r.L + r.R) / 2; c.Y = (r.T + r.B) / 2; }
    else GetCursorPos(out c);
    Queue("key", "", name, c, fg);
  }

  static void Snap() {
    POINT c; GetCursorPos(out c);
    IntPtr root = GetAncestor(WindowFromPoint(c), 2);
    try { Queue("snap", "", "", c, PidOf(root) == ownPid ? IntPtr.Zero : root); } catch (Exception e) { Err(e); }
  }

  static string KeyName(int vk) {
    if ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5A)) return ((char)vk).ToString();
    if (vk >= 0x70 && vk <= 0x87) return "F" + (vk - 0x6F);
    if (vk >= 0x60 && vk <= 0x69) return ((char)('0' + vk - 0x60)).ToString();
    switch (vk) {
      case 0x0D: return "Enter"; case 0x09: return "Tab"; case 0x1B: return "Esc"; case 0x20: return "Espaço";
      case 0x08: return "Backspace"; case 0x2E: return "Delete"; case 0x2D: return "Insert";
      case 0x24: return "Home"; case 0x23: return "End"; case 0x21: return "PageUp"; case 0x22: return "PageDown";
      case 0x25: return "←"; case 0x26: return "↑"; case 0x27: return "→"; case 0x28: return "↓";
      case 0x2C: return "PrintScreen"; case 0x6A: return "*"; case 0x6B: return "+"; case 0x6D: return "-"; case 0x6F: return "/";
    }
    uint ch = MapVirtualKey((uint)vk, 2);
    return ch != 0 ? ((char)(ch & 0xFFFF)).ToString() : ("tecla " + vk);
  }

  // ---------- segundo plano: grava a imagem, descobre o que foi clicado e avisa o app ----------
  static void Work() {
    foreach (Job j in jobs.GetConsumingEnumerable()) {
      try {
        string file = Path.Combine(outDir, "passo-" + j.Seq.ToString("D3") + ".png");
        int w = j.Bmp.Width, h = j.Bmp.Height;
        j.Bmp.Save(file, ImageFormat.Png);
        j.Bmp.Dispose();
        string el = "", ct = "";
        if (j.Kind == "click") ElementAt(j.Pt, out el, out ct);
        string title = "", app = "";
        int[] win = null;
        if (j.Hwnd != IntPtr.Zero) {
          StringBuilder sb = new StringBuilder(512);
          GetWindowText(j.Hwnd, sb, 512); title = sb.ToString();
          app = AppName(PidOf(j.Hwnd));
          RECT r;
          if (DwmGetWindowAttribute(j.Hwnd, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0 || GetWindowRect(j.Hwnd, out r))
            win = new int[] { r.L - j.Mon.L, r.T - j.Mon.T, r.R - j.Mon.L, r.B - j.Mon.T };
        }
        StringBuilder o = new StringBuilder();
        o.Append("{\"t\":\"step\",\"seq\":").Append(j.Seq).Append(",\"kind\":").Append(Q(j.Kind));
        o.Append(",\"button\":").Append(Q(j.Button)).Append(",\"key\":").Append(Q(j.Key));
        o.Append(",\"file\":").Append(Q(file)).Append(",\"w\":").Append(w).Append(",\"h\":").Append(h);
        bool mark = j.Kind == "click";
        o.Append(",\"x\":").Append(mark ? j.Pt.X - j.Mon.L : -1).Append(",\"y\":").Append(mark ? j.Pt.Y - j.Mon.T : -1);
        if (win != null) o.Append(",\"win\":[").Append(win[0]).Append(',').Append(win[1]).Append(',').Append(win[2]).Append(',').Append(win[3]).Append(']');
        o.Append(",\"title\":").Append(Q(title)).Append(",\"app\":").Append(Q(app));
        o.Append(",\"el\":").Append(Q(el)).Append(",\"ct\":").Append(Q(ct)).Append(",\"at\":").Append(j.At).Append('}');
        Emit(o.ToString());
      } catch (Exception e) { Err(e); }
    }
  }

  static void ElementAt(POINT p, out string name, out string type) {
    name = ""; type = "";
    try {
      Task<string[]> t = Task.Run(delegate () {
        AutomationElement e = AutomationElement.FromPoint(new System.Windows.Point(p.X, p.Y));
        if (e == null) return new string[] { "", "" };
        string n = e.Current.Name ?? "";
        string c = e.Current.ControlType != null ? e.Current.ControlType.ProgrammaticName : "";
        if (n.Length == 0) {
          try {
            AutomationElement parent = TreeWalker.ControlViewWalker.GetParent(e);
            if (parent != null && (parent.Current.Name ?? "").Length > 0) {
              n = parent.Current.Name;
              if (parent.Current.ControlType != null) c = parent.Current.ControlType.ProgrammaticName;
            }
          } catch { }
        }
        return new string[] { n, c };
      });
      if (t.Wait(900)) { name = t.Result[0]; type = t.Result[1]; }
    } catch { }
    if (name.Length > 120) name = name.Substring(0, 120);
  }

  static string AppName(uint pid) {
    lock (appNames) {
      string n;
      if (appNames.TryGetValue(pid, out n)) return n;
      n = "";
      try {
        Process p = Process.GetProcessById((int)pid);
        n = p.ProcessName;
        try {
          string d = p.MainModule.FileVersionInfo.FileDescription;
          if (!string.IsNullOrEmpty(d)) n = d.Trim();
        } catch { }
      } catch { }
      appNames[pid] = n;
      return n;
    }
  }

  static string Q(string s) {
    if (s == null) return "\"\"";
    StringBuilder b = new StringBuilder("\"");
    foreach (char c in s) {
      if (c == '"') b.Append("\\\"");
      else if (c == '\\') b.Append("\\\\");
      else if (c < 0x20) b.Append("\\u").Append(((int)c).ToString("x4"));
      else b.Append(c);
    }
    return b.Append('"').ToString();
  }

  static void Emit(string line) {
    lock (outLock) { Console.Out.WriteLine(line); Console.Out.Flush(); }
  }

  static void Err(Exception e) {
    Emit("{\"t\":\"warn\",\"msg\":" + Q(e.GetType().Name + ": " + e.Message) + "}");
  }
}
