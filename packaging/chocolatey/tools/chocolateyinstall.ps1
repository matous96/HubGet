$ErrorActionPreference = 'Stop'

# HubGet keeps itself up to date, so the installed version may be newer than this package.
# The per-user edition (EXE installer) also updates itself; a second copy is not needed.
$installed = Get-UninstallRegistryKey -SoftwareName 'HubGet' |
  Where-Object { $_.WindowsInstaller -ne 1 -or [version]$_.DisplayVersion -ge [version]'0.3.9' } |
  Select-Object -First 1
if ($installed -and -not $env:ChocolateyForce) {
  Write-Host "HubGet $($installed.DisplayVersion) is already installed and updates itself. Use --force to install anyway."
  return
}

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'msi'
  url64bit       = 'https://github.com/matous96/HubGet/releases/download/v0.3.9/HubGet_0.3.9_x64_en-US.msi'
  checksum64     = '74517e8b1db5fdaca8bb41cdc39c47283afd6b3a47e24ba4a0f82912294b08a6'
  checksumType64 = 'sha256'
  softwareName   = 'HubGet'
  silentArgs     = '/qn /norestart'
  validExitCodes = @(0, 1641, 3010)
}

Install-ChocolateyPackage @packageArgs
