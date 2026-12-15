# Verificação do gravador de passo a passo numa máquina Windows de verdade (GitHub Actions):
# compila native/recorder.cs igual ao app, liga os ganchos, simula clique, atalho e Enter e confere os passos.
$ErrorActionPreference = 'Stop'
$cs = (Resolve-Path (Join-Path $PSScriptRoot '..\src\main\native\recorder.cs')).Path
$dir = Join-Path ([IO.Path]::GetTempPath()) ('canivete-rec-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))

# 1) compila exatamente como o app
Add-Type -Path $cs -ReferencedAssemblies System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase
Write-Host 'OK: compilou'

# 2) roda como o app (outro processo, comandos pelo stdin, eventos pelo stdout)
$script = @"
`$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -Path '$($cs.Replace("'", "''"))' -ReferencedAssemblies System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase
[CvRec]::Run('$($dir.Replace("'", "''"))', 1)
"@
$enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
$psi = New-Object Diagnostics.ProcessStartInfo 'powershell.exe', "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $enc"
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
$psi.StandardOutputEncoding = [Text.Encoding]::UTF8
$p = [Diagnostics.Process]::Start($psi)
$lines = New-Object Collections.Generic.List[string]
$script:pending = $null
function ReadUntil([string]$pattern, [int]$ms) {
  $deadline = [DateTime]::Now.AddMilliseconds($ms)
  while ([DateTime]::Now -lt $deadline) {
    if ($script:pending -eq $null) { $script:pending = $p.StandardOutput.ReadLineAsync() }
    $left = [Math]::Max(1, ($deadline - [DateTime]::Now).TotalMilliseconds)
    if (-not $script:pending.Wait([int]$left)) { return $null } # a leitura continua pendente para a próxima chamada
    $line = $script:pending.Result
    $script:pending = $null
    if ($line -eq $null) { return $null }
    $lines.Add($line); Write-Host "  <- $line"
    if ($line -match $pattern) { return $line }
  }
  return $null
}
if (-not (ReadUntil '"t":"ready"' 30000)) { Write-Host $p.StandardError.ReadToEnd(); throw 'gravador não ficou pronto' }
Write-Host 'OK: ganchos instalados'

# janela de teste para clicar (Bloco de Notas)
$np = Start-Process notepad -PassThru
Start-Sleep -Seconds 2
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class SimIn {
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; public int pad1, pad2; }
  [StructLayout(LayoutKind.Explicit)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public MI mi; [FieldOffset(8)] public KI ki; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  static void Send(INPUT x) { SendInput(1, new INPUT[] { x }, Marshal.SizeOf(typeof(INPUT))); }
  public static void Click(int x, int y) {
    SetCursorPos(x, y); System.Threading.Thread.Sleep(80);
    INPUT d = new INPUT(); d.type = 0; d.mi.flags = 0x0002; Send(d);
    System.Threading.Thread.Sleep(60);
    INPUT u = new INPUT(); u.type = 0; u.mi.flags = 0x0004; Send(u);
  }
  public static void Key(ushort vk, bool up) { INPUT k = new INPUT(); k.type = 1; k.ki.vk = vk; k.ki.flags = up ? 2u : 0u; Send(k); }
  public static void Front(IntPtr h) { SetForegroundWindow(h); }
}
"@
$h = $np.MainWindowHandle
[SimIn]::Front($h)
$r = New-Object SimIn+RECT
[SimIn]::GetWindowRect($h, [ref]$r) | Out-Null
$cx = [int](($r.L + $r.R) / 2); $cy = [int](($r.T + $r.B) / 2)
Write-Host "Bloco de Notas em $($r.L),$($r.T)-$($r.R),$($r.B); clicando em $cx,$cy"

[SimIn]::Click($cx, $cy)
$click = ReadUntil '"kind":"click"' 15000
if (-not $click) { throw 'clique não virou passo' }
Start-Sleep -Milliseconds 700
# digitar (só deve avisar "type", sem o texto)
[SimIn]::Key(0x41, $false); [SimIn]::Key(0x41, $true)
$type = ReadUntil '"t":"type"' 5000
# Ctrl+S
[SimIn]::Key(0x11, $false); [SimIn]::Key(0x53, $false); [SimIn]::Key(0x53, $true); [SimIn]::Key(0x11, $true)
$key = ReadUntil '"key":"Ctrl\+S"' 10000
Start-Sleep -Milliseconds 800
[SimIn]::Key(0x1B, $false); [SimIn]::Key(0x1B, $true) # fecha a janela "Salvar como" se abriu
ReadUntil '"key":"Esc"' 8000 | Out-Null
# pausa: clique não entra
$p.StandardInput.WriteLine('pause'); Start-Sleep -Milliseconds 300
[SimIn]::Front($h); [SimIn]::Click($cx, $cy + 20)
$paused = ReadUntil '"kind":"click"' 2500
$p.StandardInput.WriteLine('resume'); Start-Sleep -Milliseconds 300
# captura manual
$p.StandardInput.WriteLine('snap')
$snap = ReadUntil '"kind":"snap"' 8000
# encerra
$p.StandardInput.WriteLine('quit')
$bye = ReadUntil '"t":"bye"' 10000
Stop-Process -Id $np.Id -Force -ErrorAction SilentlyContinue

$c = $click | ConvertFrom-Json
$fails = @()
if (-not (Test-Path $c.file)) { $fails += 'print do clique não existe' } else { Write-Host "OK: print $($c.w)x$($c.h) em $($c.file) ($((Get-Item $c.file).Length) bytes)" }
if ($c.x -lt 0 -or $c.x -gt $c.w) { $fails += 'posição do clique fora da imagem' }
Write-Host "OK: clique em '$($c.el)' ($($c.ct)) no programa '$($c.app)' / janela '$($c.title)'"
if (-not $type) { $fails += 'digitação não foi avisada' }
if ($type -and $type -match '"key"') { $fails += 'digitação não pode trazer a tecla' }
if (-not $key) { $fails += 'Ctrl+S não virou passo' }
if ($paused) { $fails += 'clique pausado entrou' }
if (-not $snap) { $fails += 'captura manual (snap) falhou' }
if (-not $bye) { $fails += 'não encerrou com quit' }
$warn = $lines | Where-Object { $_ -match '"t":"(warn|error)"' }
if ($warn) { Write-Host "Avisos: $warn" }
if ($fails.Count) { throw ('FALHOU: ' + ($fails -join '; ')) }
Write-Host 'TUDO OK no Windows'
