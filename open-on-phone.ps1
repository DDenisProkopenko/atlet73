$ErrorActionPreference = "Stop"
$port = 8073
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Знайти локальну Wi-Fi IP-адресу
$ip = (Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object -First 1 -ExpandProperty IPAddress)

if (-not $ip) { $ip = "localhost" }

Write-Host ""
Write-Host "=================================================" -ForegroundColor DarkYellow
Write-Host "   АТЛЕТ 73 — Сервер трекера запущено!" -ForegroundColor Green
Write-Host "=================================================" -ForegroundColor DarkYellow
Write-Host "На цьому ПК:    http://localhost:$port" -ForegroundColor Cyan
Write-Host "На телефоні:    http://${ip}:$port" -ForegroundColor Yellow
Write-Host "(Телефон має бути в тому ж Wi-Fi)" -ForegroundColor Gray
Write-Host "Натисни Ctrl+C щоб зупинити." -ForegroundColor Gray
Write-Host ""

if (Get-Command python -ErrorAction SilentlyContinue) {
  Set-Location $root
  python -m http.server $port --bind 0.0.0.0
} elseif (Get-Command npx -ErrorAction SilentlyContinue) {
  Set-Location $root
  npx --yes serve -l $port .
} else {
  # Чистий вбудований PowerShell HTTP-сервер (працює на будь-якій Windows без Python/Node)
  $listener = New-Object System.Net.HttpListener
  $listener.Prefixes.Add("http://+:$port/")
  try {
    $listener.Start()
  } catch {
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$port/")
    $listener.Start()
    Write-Host "Примітка: для доступу по Wi-Fi без Python запусти PowerShell від імені адміністратора або виклади папку на app.netlify.com/drop" -ForegroundColor DarkYellow
  }
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $rel = $ctx.Request.Url.LocalPath.TrimStart('/')
    if ([string]::IsNullOrEmpty($rel)) { $rel = "index.html" }
    $file = Join-Path $root $rel
    if (Test-Path $file -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $ext = [System.IO.Path]::GetExtension($file)
      $ctx.Response.ContentType = switch ($ext) {
        ".html" { "text/html; charset=utf-8" }
        ".json" { "application/json; charset=utf-8" }
        ".js"   { "application/javascript; charset=utf-8" }
        default { "application/octet-stream" }
      }
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $ctx.Response.StatusCode = 404
    }
    $ctx.Response.OutputStream.Close()
  }
}
