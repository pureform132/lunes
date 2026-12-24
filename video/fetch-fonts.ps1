$ErrorActionPreference = 'Stop'
$outDir = Join-Path $PSScriptRoot 'fonts'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
$families = @(
  @{ css = 'VT323';                 prefix = 'vt323' },
  @{ css = 'Press+Start+2P';        prefix = 'press-start-2p' },
  @{ css = 'Inter+Tight:wght@700;900'; prefix = 'inter-tight' },
  @{ css = 'JetBrains+Mono:wght@400;700'; prefix = 'jetbrains-mono' },
  @{ css = 'Instrument+Serif:ital@0;1'; prefix = 'instrument-serif' }
)
foreach ($fam in $families) {
  $url = "https://fonts.googleapis.com/css2?family=$($fam.css)&display=swap"
  $css = (& curl.exe -s -A $ua $url) -join "`n"
  if (-not $css) { Write-Output "FAIL css $($fam.prefix)"; continue }
  $blocks = $css -split '(?m)^/\* '
  $picked = @{}
  foreach ($block in $blocks) {
    if ($block -notmatch 'url\((https://[^)]+\.woff2)\)') { continue }
    $fontUrl = $Matches[1]
    $subset = ''
    if ($block -match '^([a-z-]+) \*/') { $subset = $Matches[1] }
    $weight = if ($block -match 'font-weight:\s*(\d+)') { $Matches[1] } else { '400' }
    $style = if ($block -match 'font-style:\s*italic') { 'italic' } else { 'normal' }
    $key = "$weight-$style"
    $cand = @{ subset = $subset; url = $fontUrl }
    if (-not $picked.ContainsKey($key)) { $picked[$key] = $cand }
    elseif ($subset -eq 'latin') { $picked[$key] = $cand }
  }
  foreach ($key in $picked.Keys) {
    $cand = $picked[$key]
    $name = "$($fam.prefix)-latin-$key.woff2"
    $dest = Join-Path $outDir $name
    & curl.exe -sL -o $dest $cand.url
    Write-Output "OK $name ($((Get-Item $dest).Length) bytes) via $($cand.subset)"
  }
}
Write-Output 'DONE'
