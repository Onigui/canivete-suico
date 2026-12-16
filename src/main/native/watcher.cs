// Vigia de janelas do Canivete Suíço: lista as janelas visíveis (programa, título, posição, endereço da aba
// do navegador ou pasta do Explorador) e a janela em primeiro plano.
// Compilado no instalador como canivete-vigia.exe (scripts/build-native.ps1); sem ele, o app compila este
// arquivo pelo PowerShell (Add-Type). C# 5 (.NET Framework): sem "$" de interpolação, sem "?.".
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
    string title = t.ToString().Replace("\r", " ").Replace("\n", " ");
    string name = Name(pid);
    string loc = Location(h, name, c.ToString(), title).Replace("|", "%7C").Replace("\r", "").Replace("\n", "");
    return h.ToInt64() + "|" + pid + "|" + name + "|" + c + "|" + (IsIconic(h) ? 1 : 0) + "|" + GetWindowLong(h, -20) + "|" +
      r.L + "|" + r.T + "|" + r.R + "|" + r.B + "|" + loc + "|" + title;
  }

  public static string Snapshot() {
    StringBuilder sb = new StringBuilder();
    sb.Append("F|").Append(Line(GetForegroundWindow())).Append('\n');
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true; // janela de ferramenta
      int cloaked;
      if (DwmGetInt(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // oculta (outra área de trabalho, app suspenso)
      sb.Append("W|").Append(Line(h)).Append('\n');
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }

  // ---------- programa: "canivete-vigia.exe" (já compilado no instalador) ou PowerShell como reserva ----------
  // Escreve uma "foto" das janelas (BEGIN ... END) sempre que algo muda; sai quando o app fecha (stdin acaba).
  public static void Main(string[] args) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    System.IO.Stream raw = Console.OpenStandardOutput();
    System.IO.StreamWriter outw = new System.IO.StreamWriter(raw, new UTF8Encoding(false));
    outw.NewLine = "\n";
    System.Threading.Thread guard = new System.Threading.Thread(delegate () {
      try {
        System.IO.Stream input = Console.OpenStandardInput();
        byte[] buf = new byte[64];
        while (input.Read(buf, 0, buf.Length) > 0) { }
      } catch { }
      Environment.Exit(0); // o app fechou (ou caiu): o vigia não fica órfão
    });
    guard.IsBackground = true;
    guard.Start();
    string last = "";
    while (true) {
      string s;
      try { s = Snapshot(); } catch { s = last; }
      if (s != last) {
        try {
          outw.Write("BEGIN\n" + s + "END\n");
          outw.Flush();
        } catch { Environment.Exit(0); }
        last = s;
      }
      System.Threading.Thread.Sleep(150);
    }
  }
}

