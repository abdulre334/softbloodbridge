# Installs the finished installer on this Windows computer, starts the program, updates and removes it.
# For the release workflow. On your own computer it would touch your installed copy, so it refuses to run there.
$ErrorActionPreference = "Stop"
if (-not $env:CI) { throw "This test is only for the build server." }
$setup = Resolve-Path "release\SoftBloodBridge-Setup-x64.exe"
$program = "$env:LOCALAPPDATA\Programs\SoftBloodBridge\SoftBloodBridge.exe"
$data = "$env:LOCALAPPDATA\org.softbloodbridge.desktop"

function Install { $p = Start-Process $setup "/S" -Wait -PassThru; if ($p.ExitCode -ne 0) { throw "The installer ended with $($p.ExitCode)." } }
function Start-And-Check([string]$step) {
  $p = Start-Process $program -PassThru
  Start-Sleep 20
  if ($p.HasExited) { Get-Content "$data\logs\*.log" -ErrorAction SilentlyContinue; throw "${step}: the program closed by itself with $($p.ExitCode)." }
  $p.Refresh()
  if ($p.MainWindowTitle -notlike "SoftBloodBridge*") { throw "${step}: no window. Title: '$($p.MainWindowTitle)'" }
  if (Get-NetTCPConnection -OwningProcess $p.Id -State Listen -ErrorAction SilentlyContinue) { throw "${step}: the program opened a port." }
  $null = $p.CloseMainWindow()
  if (-not $p.WaitForExit(15000)) { throw "${step}: the program did not close." }
  Write-Host "${step}: ok"
}

Install
if ((Get-Item $program).VersionInfo.ProductVersion -notlike "$((Get-Content package.json | ConvertFrom-Json).version.Split('-')[0])*") { throw "Wrong version in the program file." }
if (-not (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\SoftBloodBridge.lnk")) { throw "No Start menu entry." }
Start-And-Check "First start"
if (-not (Test-Path "$data\softbloodbridge.db")) { throw "No database was created." }
Set-Content "$data\keep.txt" "records"
Install
Start-And-Check "After an update"
$p = Start-Process "$env:LOCALAPPDATA\Programs\SoftBloodBridge\Uninstall.exe" "/S _?=$env:LOCALAPPDATA\Programs\SoftBloodBridge" -Wait -PassThru
if (Test-Path $program) { throw "The program is still there after removing it." }
if (-not (Test-Path "$data\keep.txt") -or -not (Test-Path "$data\softbloodbridge.db")) { throw "Removing the program deleted the records." }
Write-Host "Remove: ok, the records are still there"
