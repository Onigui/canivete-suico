# Instala o pacote da Microsoft Store (MSIX/APPX) numa máquina Windows de teste e roda o autoteste dentro dele.
# A Store assina o pacote oficial; aqui usamos um certificado de teste temporário com o mesmo "editor".
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$pkg = Get-ChildItem (Join-Path $root 'dist') -Filter '*.appx' | Select-Object -First 1
if (-not $pkg) { throw 'pacote .appx não encontrado em dist' }
Write-Host "Pacote: $($pkg.Name) ($([Math]::Round($pkg.Length / 1MB)) MB)"
$publisher = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).build.appx.publisher

# 1) certificado de teste com o mesmo editor e assinatura de uma cópia do pacote
$cert = New-SelfSignedCertificate -Type Custom -Subject $publisher -KeyUsage DigitalSignature -FriendlyName 'Canivete teste' `
  -CertStoreLocation 'Cert:\CurrentUser\My' -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
$pfx = Join-Path $env:TEMP 'canivete-teste.pfx'
$pw = ConvertTo-SecureString -String 'teste' -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pw | Out-Null
Import-PfxCertificate -FilePath $pfx -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' -Password $pw | Out-Null
$signtool = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Recurse -Filter signtool.exe | Where-Object { $_.FullName -match '\\x64\\' } | Sort-Object FullName -Descending | Select-Object -First 1
$signed = Join-Path $env:TEMP 'canivete-teste.appx'
Copy-Item $pkg.FullName $signed -Force
& $signtool.FullName sign /fd SHA256 /a /f $pfx /p teste $signed
if ($LASTEXITCODE -ne 0) { throw 'falhou ao assinar o pacote de teste' }

# 2) instalar
Add-AppxPackage -Path $signed
$app = Get-AppxPackage -Name 'Onigui-Dev.CaniveteSuo'
if (-not $app) { throw 'o pacote não instalou' }
Write-Host "Instalado: $($app.PackageFullName)"
$manifest = [xml](Get-Content (Join-Path $app.InstallLocation 'AppxManifest.xml') -Raw)
Write-Host "Identidade: $($manifest.Package.Identity.Name) / $($manifest.Package.Identity.Publisher) / versão $($manifest.Package.Identity.Version)"
Write-Host "Nome: $($manifest.Package.Properties.DisplayName) / editor: $($manifest.Package.Properties.PublisherDisplayName)"
$startup = (Get-Content (Join-Path $app.InstallLocation 'AppxManifest.xml') -Raw) -match 'windows.startupTask'
Write-Host "Iniciar com o Windows (StartupTask): $startup"
if (-not $startup) { throw 'faltou o "iniciar com o Windows" no pacote' }

# 3) autoteste dentro do pacote (com a identidade do app, como na Store)
$exe = Get-ChildItem $app.InstallLocation -Recurse -Filter *.exe | Where-Object { $_.Name -notmatch 'elevate|Uninstall|canivete-vigia' } | Select-Object -First 1
$res = Join-Path $env:TEMP 'canivete-selftest.txt'
Remove-Item $res -ErrorAction SilentlyContinue
$appId = $manifest.Package.Applications.Application.Id
try {
  Invoke-CommandInDesktopPackage -PackageFamilyName $app.PackageFamilyName -AppId $appId -Command $exe.FullName -Args '--selftest'
} catch {
  Write-Host "Invoke-CommandInDesktopPackage indisponível ($($_.Exception.Message)); rodando direto"
  Start-Process -FilePath $exe.FullName -ArgumentList '--selftest' | Out-Null
}
for ($i = 0; $i -lt 90 -and -not (Test-Path $res); $i++) { Start-Sleep -Seconds 1 }
if (-not (Test-Path $res)) {
  $alt = Get-ChildItem "$env:LOCALAPPDATA\Packages\$($app.PackageFamilyName)" -Recurse -Filter 'canivete-selftest.txt' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($alt) { $res = $alt.FullName }
}
if (-not (Test-Path $res)) { throw 'o autoteste não respondeu' }
$out = Get-Content $res -Encoding UTF8
$out | ForEach-Object { Write-Host $_ }
Remove-AppxPackage -Package $app.PackageFullName
if ($out[0] -ne 'SELFTEST:OK') { throw 'autoteste do pacote da Store falhou' }
Write-Host 'TUDO OK: pacote da Store instala e funciona'
