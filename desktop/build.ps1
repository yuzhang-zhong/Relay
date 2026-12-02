param([string]$ElectronZip)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
if (!$ElectronZip) {
  $ElectronZip = Get-ChildItem -LiteralPath "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter 'electron-v43.5.0-win32-x64.zip' | Select-Object -First 1 -ExpandProperty FullName
}
if (!$ElectronZip) { throw '需要 Electron 43.5.0 win32-x64 官方发行包，请通过 -ElectronZip 指定路径。' }
$output = Join-Path $project '桌面版\DJ Board'
New-Item -ItemType Directory -Force -Path $output | Out-Null
Expand-Archive -LiteralPath $ElectronZip -DestinationPath $output -Force
Move-Item -LiteralPath (Join-Path $output 'electron.exe') -Destination (Join-Path $output 'DJ Board.exe') -Force
$appDir = Join-Path $output 'resources\app'
New-Item -ItemType Directory -Force -Path "$appDir\desktop" | Out-Null
@{ name='dj-board'; productName='Relay'; version='0.1.0'; main='desktop/main.cjs'; description='Relay desktop'; author='DJ Board'; private=$true } | ConvertTo-Json | Set-Content -LiteralPath "$appDir\package.json" -Encoding utf8
Get-ChildItem -LiteralPath $project -File | Where-Object { $_.Name -eq 'DJ Board - 桌宠原型.html' -or $_.Name -eq 'server.cjs' -or $_.Name -like 'workflow-*' -or $_.Name -like 'patrol-judge.*' } | Copy-Item -Destination $appDir -Force
Copy-Item -LiteralPath "$project\Agent 素材" -Destination $appDir -Recurse -Force
Get-ChildItem -LiteralPath $PSScriptRoot -Filter *.cjs | Copy-Item -Destination "$appDir\desktop" -Force
Copy-Item -LiteralPath "$PSScriptRoot\live-eda-test.js" -Destination "$appDir\desktop" -Force
Copy-Item -LiteralPath "$PSScriptRoot\demo-task.js" -Destination "$appDir\desktop" -Force
New-Item -ItemType Directory -Force -Path "$appDir\desktop\branding" | Out-Null
Copy-Item -LiteralPath "$PSScriptRoot\branding\app.ico","$PSScriptRoot\branding\relay-mark-v2.ico","$PSScriptRoot\branding\app.png","$PSScriptRoot\branding\app.svg" -Destination "$appDir\desktop\branding" -Force
& "$PSScriptRoot\branding\embed-icon.ps1" -ExePath (Join-Path $output 'DJ Board.exe')
Write-Output "$output\DJ Board.exe"
