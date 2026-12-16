# Converte .docx em PDF usando o Microsoft Word instalado (fica idêntico ao que o Word imprime).
# Uso: powershell -File word-pdf.ps1 -List <arquivo.json com [{ "docx": "...", "pdf": "..." }]>
# Saída: "OK <pdf>" ou "ERR <docx>|<motivo>" por arquivo; "NOWORD" (código 3) se o Word não estiver instalado.
param([Parameter(Mandatory = $true)][string]$List)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$jobs = @(Get-Content -Raw -Encoding UTF8 -LiteralPath $List | ConvertFrom-Json)
try {
  $word = New-Object -ComObject Word.Application
} catch {
  Write-Output 'NOWORD'
  exit 3
}
try {
  $word.Visible = $false
  $word.DisplayAlerts = 0
  foreach ($j in $jobs) {
    $doc = $null
    try {
      # Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles)
      $doc = $word.Documents.Open([string]$j.docx, $false, $true, $false)
      # 17 = wdExportFormatPDF
      $doc.ExportAsFixedFormat([string]$j.pdf, 17)
      Write-Output ('OK ' + $j.pdf)
    } catch {
      Write-Output ('ERR ' + $j.docx + '|' + $_.Exception.Message)
    } finally {
      if ($doc -ne $null) { try { $doc.Close(0) } catch { } }
    }
  }
} finally {
  try { $word.Quit(0) } catch { }
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($word)
}
