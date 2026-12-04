[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$targetDir = "E:\Cloud streaming Player\rclone"
if (-not (Test-Path $targetDir)) {
    New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
}

$zipPath = "E:\Cloud streaming Player\rclone.zip"
$tmpDir = "E:\Cloud streaming Player\rclone_tmp"

Write-Host "Downloading Rclone from downloads.rclone.org..."
Invoke-WebRequest -Uri "https://downloads.rclone.org/rclone-current-windows-amd64.zip" -OutFile $zipPath

Write-Host "Extracting Rclone..."
Expand-Archive -Path $zipPath -DestinationPath $tmpDir -Force

$exe = Get-ChildItem -Path $tmpDir -Recurse -Filter "rclone.exe" | Select-Object -First 1
if ($exe) {
    Copy-Item -Path $exe.FullName -Destination $targetDir -Force
    Write-Host "Rclone installed to $targetDir\rclone.exe"
}

Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -Path $zipPath -Force -ErrorAction SilentlyContinue

& "$targetDir\rclone.exe" version
