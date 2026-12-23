# Windows Task Scheduler helper for ReelEditorAI ("CutCraft") — Phase 4
# Creates today's alternating draft ONLY up to `needs_review` (never auto-publishes!).
#
# Usage (run once to inspect):
#   powershell -ExecutionPolicy Bypass -File scripts/schedule-daily-draft.ps1 -ServerUrl http://127.0.0.1:3000
#
# To register daily at 09:00 AM with Windows Task Scheduler:
#   $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -File D:\Editingtoolagent\reeleditorai\scripts\schedule-daily-draft.ps1"
#   $trigger = New-ScheduledTaskTrigger -Daily -At 9am
#   Register-ScheduledTask -TaskName "CutCraftDailyDraft" -Action $action -Trigger $trigger -Description "Creates daily alternating CutCraft draft up to needs_review"

param(
  [string]$ServerUrl = "http://127.0.0.1:3000",
  [string]$Topic = "One small habit that compounds over 30 days"
)

$ErrorActionPreference = "Stop"

# Alternate days: even day = clip, odd day = ai_video
$dayOfYear = (Get-Date).DayOfYear
$mode = if ($dayOfYear % 2 -eq 0) { "clip" } else { "ai_video" }
Write-Host "[CutCraft Daily Draft] Day $dayOfYear -> default mode: $mode"

$body = @{
  mode = $mode
  title = "Daily Draft ($(Get-Date -Format 'yyyy-MM-dd')) - $mode"
  containsSyntheticMedia = ($mode -eq "ai_video")
} | ConvertTo-Json

$resp = Invoke-RestMethod -Uri "$ServerUrl/api/jobs" -Method Post -ContentType "application/json" -Body $body
Write-Host "[CutCraft Daily Draft] Created job $($resp.job.id) in state '$($resp.job.state)'."

if ($mode -eq "ai_video") {
  $storyBody = @{
    prompt = $Topic
    language = "en"
    aspect = "9:16"
  } | ConvertTo-Json
  $story = Invoke-RestMethod -Uri "$ServerUrl/api/story/create" -Method Post -ContentType "application/json" -Body $storyBody
  Write-Host "[CutCraft Daily Draft] Story draft ready for review: $($story.title)"
} else {
  Write-Host "[CutCraft Daily Draft] Clip mode queued. Open $ServerUrl to paste a podcast URL and answer the rights check."
}
