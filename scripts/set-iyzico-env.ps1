# iyzico anahtarlarını gizli (ekranda görünmeden) girip .env.local'a yazar.
# İstenirse aynı değerleri Vercel'e de ekler (Vercel CLI kuruluysa).
# Kullanım:  powershell -ExecutionPolicy Bypass -File scripts\set-iyzico-env.ps1

$ErrorActionPreference = "Stop"
$envFile = Join-Path $PSScriptRoot "..\.env.local"

function Read-Secret([string]$prompt) {
  $s = Read-Host -Prompt $prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

$apiKey = Read-Secret "IYZICO_API_KEY"
$secretKey = Read-Secret "IYZICO_SECRET_KEY"
if (-not $apiKey -or -not $secretKey) { throw "API key ve secret key boş olamaz." }

$live = (Read-Host "Canlı ortam mı? (e/H)") -eq "e"
$baseUrl = if ($live) { "https://api.iyzipay.com" } else { "https://sandbox-api.iyzipay.com" }
$appUrl = Read-Host "APP_URL (boş bırakırsan https://stokpanel.net)"
if (-not $appUrl) { $appUrl = "https://stokpanel.net" }

$values = [ordered]@{
  IYZICO_API_KEY    = $apiKey
  IYZICO_SECRET_KEY = $secretKey
  IYZICO_BASE_URL   = $baseUrl
  APP_URL           = $appUrl
}

# .env.local: mevcut satırları koru, bu dört anahtarı güncelle/ekle
$lines = if (Test-Path $envFile) { @(Get-Content $envFile -Encoding UTF8) } else { @() }
foreach ($k in $values.Keys) {
  $line = "$k=$($values[$k])"
  $idx = -1
  for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match "^$k=") { $idx = $i; break } }
  if ($idx -ge 0) { $lines[$idx] = $line } else { $lines += $line }
}
# Windows PowerShell 5.1'in Set-Content -Encoding UTF8'i BOM ekler ve ilk anahtarı bozar; BOM'suz yaz.
[IO.File]::WriteAllLines((Resolve-Path -LiteralPath (Split-Path $envFile)).Path + "\.env.local", [string[]]$lines, (New-Object Text.UTF8Encoding $false))
Write-Host ".env.local güncellendi." -ForegroundColor Green

if ((Read-Host "Vercel production ortamına da eklensin mi? (e/H)") -eq "e") {
  if (-not (Get-Command vercel -ErrorAction SilentlyContinue)) {
    Write-Host "Vercel CLI kurulu değil (npm i -g vercel; vercel login; vercel link). Atlandı." -ForegroundColor Yellow
  } else {
    foreach ($k in $values.Keys) {
      vercel env rm $k production --yes 2>$null | Out-Null
      $values[$k] | vercel env add $k production | Out-Null
      Write-Host "Vercel: $k eklendi."
    }
  }
}
