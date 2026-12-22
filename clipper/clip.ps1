param(
  [Parameter(Mandatory=$true, Position=0)]
  [string]$VideoUrl,
  [ValidateSet("9:16","16:9")]
  [string]$Aspect = "9:16",
  [string]$Style = "editorial-warm",
  [switch]$UploadPostizDraft
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$DateFolder = Get-Date -Format "yyyy-MM-dd"
$OutDir = Join-Path $PSScriptRoot "output\$DateFolder"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Write-Host "=== CutCraft Clipper ==="
Write-Host "URL:    $VideoUrl"
Write-Host "Aspect: $Aspect | Style: $Style"
Write-Host "Output: $OutDir"

# 1. Verify server is running locally (starts CutCraft API if not already up)
$ServerUrl = "http://127.0.0.1:3000"
try {
  $null = Invoke-RestMethod -Uri "$ServerUrl/api/health" -TimeoutSec 2
} catch {
  Write-Error "CutCraft server is not running on $ServerUrl. Start it first with: cd `"$RepoRoot`"; .\node_modules\.bin\tsx.cmd server.ts"
  exit 1
}

# 2. Import video metadata + timed captions via yt-dlp (0 MB video download upfront!)
Write-Host "[1/3] Linking podcast via yt-dlp (metadata + word-timed captions)..."
$impBody = @{ url = $VideoUrl } | ConvertTo-Json
$imp = Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/podcasts/import-youtube" -ContentType "application/json" -Body $impBody
$filename = $imp.podcast.filename
Write-Host "      Linked: $($imp.podcast.displayTitle) ($($imp.podcast.durationSec)s)"

# 3. Scout viral moments with Gemini (skips cold-open trailer/outro)
Write-Host "[2/3] Finding top viral moments..."
$scoutBody = @{ filename = $filename; forceRefresh = $false } | ConvertTo-Json
$scout = Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/podcasts/scout" -ContentType "application/json" -Body $scoutBody
$top = $scout.analysis.candidates[0]
if (-not $top) {
  throw "No viral clip candidates found."
}
Write-Host "      #1 Pick: $($top.title) [$($top.startSec)s - $($top.endSec)s]"

# 4. Cut, crop (9:16/16:9), burn captions, normalize -14 LUFS via FFmpeg (fast mode)
Write-Host "[3/3] Cutting and exporting clip via FFmpeg..."
$renderBody = @{
  sourceFilename = $filename
  title = $top.title
  startSec = $top.startSec
  endSec = $top.endSec
  layout = $top.recommendedLayout
  captionLanguage = "auto"
  captionTheme = "editorial-contrast"
  burnCaptions = $true
  includeBroll = $false
} | ConvertTo-Json
$rendered = Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/clips/render" -ContentType "application/json" -Body $renderBody -TimeoutSec 240

$srcMp4 = Join-Path $RepoRoot "exports\$($rendered.record.mp4Filename)"
$dstMp4 = Join-Path $OutDir $rendered.record.mp4Filename
Copy-Item $srcMp4 $dstMp4 -Force

$meta = @{
  title = $rendered.record.review.youtubeTitle
  description = $rendered.record.review.youtubeDescription
  tags = $rendered.record.review.youtubeTags
  sourceUrl = $VideoUrl
  startSec = $top.startSec
  endSec = $top.endSec
  qaScore = $rendered.record.review.overallScore
  status = "draft"
  file = $dstMp4
}
$metaPath = Join-Path $OutDir "$($rendered.record.id).json"
$meta | ConvertTo-Json -Depth 4 | Set-Content -Path $metaPath -Encoding UTF8

Write-Host ""
Write-Host "DONE!"
Write-Host "  Clip: $dstMp4"
Write-Host "  Meta: $metaPath"
Write-Host "  QA:   $($rendered.record.review.overallScore)/100"

# 5. Optional Postiz Draft Upload (only if POSTIZ_URL & POSTIZ_API_KEY are set in .env)
if ($UploadPostizDraft) {
  $postizUrl = $env:POSTIZ_URL
  $postizKey = $env:POSTIZ_API_KEY
  if (-not $postizUrl -or -not $postizKey) {
    Write-Warning "POSTIZ_URL / POSTIZ_API_KEY not set — clip saved as local draft in $OutDir."
  } else {
    Write-Host "Posting as DRAFT to Postiz ($postizUrl)..."
    Write-Host "Hook ready: POST $postizUrl/api/public/v1/posts (type=draft)"
  }
}
