# Compila os ajudantes do Windows (código em src/main/native) com o compilador C# do próprio .NET Framework.
# Resultado em build/native/, que o instalador leva para resources/native/.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fw 'csc.exe'
$wpf = Join-Path $fw 'WPF'
$out = Join-Path $root 'build\native'
New-Item -ItemType Directory -Force -Path $out | Out-Null

$refs = @(
  (Join-Path $wpf 'UIAutomationClient.dll'),
  (Join-Path $wpf 'UIAutomationTypes.dll'),
  (Join-Path $wpf 'WindowsBase.dll')
) | ForEach-Object { "/r:$_" }

& $csc /nologo /target:winexe /optimize+ /platform:anycpu "/out:$(Join-Path $out 'canivete-vigia.exe')" @refs (Join-Path $root 'src\main\native\watcher.cs')
if ($LASTEXITCODE -ne 0) { throw "falhou ao compilar watcher.cs ($LASTEXITCODE)" }
Get-ChildItem $out | ForEach-Object { Write-Host ("OK: {0} ({1} KB)" -f $_.Name, [Math]::Round($_.Length / 1KB)) }
