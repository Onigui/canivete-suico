# Verificação do vigia de janelas num Windows de verdade: o .exe compilado e a reserva pelo PowerShell.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$exe = Join-Path $root 'build\native\canivete-vigia.exe'
if (-not (Test-Path $exe)) { & (Join-Path $PSScriptRoot 'build-native.ps1') }
$np = Start-Process notepad -PassThru
Start-Sleep -Seconds 2

function Run-Helper([string]$file, [string]$argsLine, [string]$label) {
  $psi = New-Object Diagnostics.ProcessStartInfo $file, $argsLine
  $psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = New-Object Text.UTF8Encoding $false
  $psi.CreateNoWindow = $true
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = [Diagnostics.Process]::Start($psi)
  $lines = New-Object Collections.Generic.List[string]
  $deadline = [DateTime]::Now.AddSeconds(40)
  $gotEnd = $false
  $pending = $null
  while ([DateTime]::Now -lt $deadline -and -not $gotEnd) {
    if ($pending -eq $null) { $pending = $p.StandardOutput.ReadLineAsync() }
    if (-not $pending.Wait(500)) { continue }
    $l = $pending.Result; $pending = $null
    if ($l -eq $null) { break }
    $lines.Add($l)
    if ($l -eq 'END') { $gotEnd = $true }
  }
  $firstMs = $sw.ElapsedMilliseconds
  $p.Refresh()
  $mem = [Math]::Round($p.WorkingSet64 / 1MB)
  # fechar o stdin = o app fechou: o vigia tem que sair sozinho
  $p.StandardInput.Close()
  $exited = $p.WaitForExit(5000)
  if (-not $exited) { $p.Kill() }
  $fg = $lines | Where-Object { $_ -like 'F|*' } | Select-Object -First 1
  $wins = ($lines | Where-Object { $_ -like 'W|*' }).Count
  $hasNote = [bool]($lines | Where-Object { $_ -match '\|notepad\|' })
  Write-Host ("{0}: primeira foto em {1} ms, {2} MB, {3} janelas, Bloco de Notas visto: {4}, saiu ao fechar o app: {5}" -f $label, $firstMs, $mem, $wins, $hasNote, $exited)
  if (-not $gotEnd -or -not $fg) { throw "$label não mandou a foto das janelas: $($p.StandardError.ReadToEnd())" }
  if (-not $hasNote) { throw "$label não viu o Bloco de Notas" }
  if (-not $exited) { throw "$label ficou órfão depois que o app fechou" }
  return $firstMs
}

$a = Run-Helper $exe '' 'canivete-vigia.exe'
$cs = Join-Path $root 'src\main\native\watcher.cs'
$script = "`$ErrorActionPreference = 'Stop'`nAdd-Type -Path '$($cs.Replace("'", "''"))' -ReferencedAssemblies UIAutomationClient, UIAutomationTypes`n[CvW]::Main(@())"
$enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
$b = Run-Helper 'powershell.exe' "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $enc" 'reserva PowerShell'
Stop-Process -Id $np.Id -Force -ErrorAction SilentlyContinue
Write-Host "TUDO OK no Windows (exe $a ms x PowerShell $b ms)"
