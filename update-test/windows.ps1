param([string]$Setup, [string]$Expect, [string]$Out)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -Namespace U -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);'
$A = [System.Windows.Automation.AutomationElement]; $S = [System.Windows.Automation.TreeScope]
$True_ = [System.Windows.Automation.Condition]::TrueCondition
$script:failed = @(); $script:n = 0
function Check([string]$what, [bool]$ok, [string]$detail = '') {
  Write-Host ("{0} {1} {2}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $what, $detail)
  if (-not $ok) { $script:failed += $what }
}
function Shot([string]$name) {
  $script:n++; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  try {
    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $bmp.Save("$Out\$('{0:00}' -f $script:n)-$name.png"); $g.Dispose(); $bmp.Dispose()
  } catch { Write-Host "(screenshot $name failed: $($_.Exception.Message))" }
}
# All UIA elements of the top-level windows of the processes named.
function Elements([string[]]$names) {
  $ids = @(Get-Process -Name $names -ErrorAction SilentlyContinue | ForEach-Object Id); $all = @()
  foreach ($w in $A::RootElement.FindAll($S::Children, $True_)) {
    try { if ($ids -contains $w.Current.ProcessId) { $all += $w; $all += @($w.FindAll($S::Descendants, $True_)) } } catch { }
  }
  return $all
}
function Dump([string]$name, [string[]]$procs) {
  Elements $procs | ForEach-Object { try { "$($_.Current.ControlType.ProgrammaticName) | $($_.Current.ClassName) | $($_.Current.AutomationId) | $($_.Current.Name)" } catch { } } | Out-File -Encoding utf8 "$Out\$name.txt"
}
function WaitFor([string]$what, [int]$seconds, [scriptblock]$probe) {
  $end = [DateTime]::UtcNow.AddSeconds($seconds)
  while ([DateTime]::UtcNow -lt $end) { $r = & $probe; if ($r) { return $r }; Start-Sleep -Milliseconds 400 }
  Write-Host "(waited $seconds s for: $what)"; return $null
}
function Named([string[]]$procs, [string[]]$names) {
  Elements $procs | Where-Object { try { $names -contains ($_.Current.Name -replace '&', '').Trim() } catch { $false } } | Select-Object -First 1
}
function Click($el) {
  $b = $el.Current.BoundingRectangle; [void][U.W]::SetCursorPos([int]($b.X + $b.Width / 2), [int]($b.Y + $b.Height / 2)); Start-Sleep -Milliseconds 150
  [U.W]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 60; [U.W]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 300
}
function Press($el) {
  $p = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); return }
  if ($el.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$p)) { $p.Expand(); return }
  if ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select(); return }
  $h = [int]$el.Current.NativeWindowHandle
  if ($h -ne 0) { $h = [IntPtr]$h; [void][U.W]::PostMessage($h, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero); return }
  Click $el
}
function StopApp { Get-Process qSpider -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3 }
function Uninstall-Entries { @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*spider*' }) }

try {
  # 1. Install v1 as a player does: with the installer's language question, not silently.
  $setupName = [IO.Path]::GetFileNameWithoutExtension($Setup)
  $inst = Start-Process $Setup -ArgumentList '/P' -PassThru
  $ok = WaitFor 'the language question' 30 { Named @($setupName) @('OK') }
  Shot 'v1-language'; if ($ok) { Press $ok }
  Check 'v1 installer finishes' ($inst.WaitForExit(90000))
  $e = @(Uninstall-Entries); $e | Format-List DisplayName, DisplayVersion, InstallLocation, UninstallString | Out-String | Write-Host
  Check 'v1.3.1 is installed' ($e.Count -eq 1 -and $e[0].DisplayVersion -eq '1.3.1')
  $dir = $e[0].InstallLocation.Trim('"'); $exe = Join-Path $dir 'qSpider.exe'; Get-ChildItem $dir | Out-String | Write-Host
  Write-Host "installer language saved: $((Get-ItemProperty 'HKCU:\Software\QSPFoundation\qSpider' -ErrorAction SilentlyContinue).'Installer Language')"

  # 2. A library with one game and one v1 save, as v1.3.1 stores them.
  $data = "$env:APPDATA\org.qsp.qspider"; $game = "$env:USERPROFILE\games\saves"
  New-Item -ItemType Directory -Force $game, "$data\saves\saves" | Out-Null
  Copy-Item apps\player-e2e\fixtures\saves\* $game; Copy-Item apps\player-e2e\fixtures\old-saves\qsp-5.9.0.sav "$data\saves\saves\__1"
  $id = 'fa1d2e85-948b-49ca-b112-2bf45e53e1c4'
  $db = @{ games = @{ saves = @{ id = 'saves'; title = 'Saves game'; loadConfig = @{ url = "qsp://$id/"; entrypoint = 'saves.qsps'; local_path = $game; local_id = $id } } }
    saves = @{ saves = @{ __1 = @{ timestamp = 1798460490304; game_id = 'saves'; key = ''; slot = 1 } } } } | ConvertTo-Json -Depth 9 -Compress
  [IO.File]::WriteAllText("$data\qspider_1.db", $db); $hash = (Get-FileHash "$data\saves\saves\__1").Hash

  # 3. First start: read the prompt, choose No, set Russian.
  Start-Process $exe
  $no = WaitFor 'the update prompt' 60 { Named @('qSpider') @('No') }; Shot 'v1-prompt'; Dump 'v1-prompt' @('qSpider')
  $text = (Elements @('qSpider') | ForEach-Object { try { $_.Current.Name } catch { } }) -join "`n"
  Check 'the prompt shows the warning in English' ($text -match 'finish your current games')
  Check 'the prompt shows the warning in Russian' ($text -match 'пройдите начатые игры')
  if ($no) { Press $no }
  $g = WaitFor 'the shelf with the game' 30 { Named @('qSpider', 'msedgewebview2') @('Saves game') }; Shot 'v1-shelf'; Dump 'v1-shelf' @('qSpider', 'msedgewebview2')
  Check 'v1 goes on after No, with the game on the shelf' ($null -ne $g)
  $lang = Elements @('qSpider') | Where-Object { try { $_.Current.ControlType.ProgrammaticName -match 'ComboBox' } catch { $false } } | Select-Object -First 1
  if ($lang) { Click $lang; $ru = WaitFor 'Russian in the list' 5 { Named @('qSpider') @('Русский') }; Shot 'v1-languages'; if ($ru) { Click $ru } }
  Check 'v1 is in Russian' ($null -ne (WaitFor 'the Russian shelf' 8 { Named @('qSpider') @('Полка игр') })); Shot 'v1-russian'; Start-Sleep 3
  StopApp

  # 4. Second start: choose Yes. The app closes, the installer runs by itself and starts the new version.
  Start-Process $exe
  $yes = WaitFor 'the prompt again' 60 { Named @('qSpider') @('Yes') }; Check 'v1 asks again on the next start' ($null -ne $yes)
  $old = @(Get-Process qSpider | ForEach-Object Id); $t0 = Get-Date; Press $yes
  $asked = $false; $state = ''
  $new = WaitFor 'the new version to start' 120 {
    $now = (Get-Process | Where-Object { $_.ProcessName -match 'spider|setup' } | ForEach-Object { "$($_.ProcessName):$($_.Id):$($_.MainWindowTitle)" }) -join ' '
    if ($now -ne $state) { Set-Variable state $now -Scope 1; Write-Host "$([int]((Get-Date) - $t0).TotalSeconds)s $now"; Shot 'updating' }
    if (Get-Process | Where-Object { $_.MainWindowTitle -match 'Installer Language' }) { Set-Variable asked $true -Scope 1 }
    $v = (Uninstall-Entries | Select-Object -First 1).DisplayVersion
    if ($v -eq $Expect) { Get-Process qspider -ErrorAction SilentlyContinue | Where-Object { $old -notcontains $_.Id } }
  }
  Check 'the installer asks no question' (-not $asked)
  Check 'the new version starts by itself' ($null -ne $new)
  Start-Sleep 6; Shot 'v2-started'
  $e = @(Uninstall-Entries); $e | Format-List DisplayName, DisplayVersion, InstallLocation | Out-String | Write-Host
  Check "one entry in installed apps, version $Expect" ($e.Count -eq 1 -and $e[0].DisplayVersion -eq $Expect)
  Check 'same install folder' ($e[0].InstallLocation.Trim('"') -eq $dir)
  $f = (Get-Item $exe).VersionInfo; Check 'the program file is new' ($f.ProductVersion -like '2.0.0*') $f.ProductVersion
  Get-ChildItem $dir | Out-String | Write-Host

  # 5. What the player finds in the new version.
  if (-not $new) { Start-Process $exe; Start-Sleep 8 }
  $g = WaitFor 'the shelf' 30 { Named @('qspider') @('Saves game') }; Shot 'v2-shelf'; Dump 'v2-shelf' @('qspider')
  Check 'the game is still on the shelf' ($null -ne $g)
  Check 'the language is still Russian' ($null -ne (Named @('qspider') @('Полка игр')))
  $run = Named @('qspider') @('Запустить', 'Run'); if ($run) { Press $run }
  $room = WaitFor 'the game' 20 { Named @('qspider') @('Go to room') }; Shot 'v2-game'; Dump 'v2-game' @('qspider'); Check 'the game starts' ($null -ne $room)
  if ($room) {
    Press $room; $l = WaitFor 'Load' 8 { Named @('qspider') @('Load') }; if ($l) { Press $l }
    $b = WaitFor 'the saves' 8 { Named @('qspider') @('Загрузить') }; Shot 'v2-saves'; Dump 'v2-saves' @('qspider'); Check 'the v1 save is listed' ($null -ne $b)
    if ($b) { Press $b }
    $m = WaitFor 'the message' 10 { Named @('qspider') @('Не удалось загрузить это сохранение') }; Shot 'v2-message'; Dump 'v2-message' @('qspider'); Check 'the old save shows the new message' ($null -ne $m)
  }
  Check 'the save file is unchanged' ((Get-FileHash "$data\saves\saves\__1").Hash -eq $hash)
} catch { Shot 'error'; Write-Host $_.ScriptStackTrace; Check "the script ran to its end" $false $_.Exception.Message }
Write-Host "failed: $($script:failed.Count) $($script:failed -join '; ')"
if ($script:failed.Count) { exit 1 }
