$ErrorActionPreference = 'Stop'

# HubGet keeps itself up to date and every version has its own product code,
# so remove the version that is installed now, not the one this package installed.
# Only machine-wide entries count: anyone can write a fake one to HKCU without admin rights.
Get-UninstallRegistryKey -SoftwareName 'HubGet' | Where-Object {
  $_.WindowsInstaller -eq 1 -and $_.PSPath -like '*HKEY_LOCAL_MACHINE*' -and $_.PSChildName -match '^\{[0-9A-F-]{36}\}$'
} | ForEach-Object {
  $packageArgs = @{
    packageName    = $env:ChocolateyPackageName
    fileType       = 'msi'
    silentArgs     = "$($_.PSChildName) /qn /norestart"
    file           = ''
    validExitCodes = @(0, 1605, 1614, 1641, 3010)
  }
  Uninstall-ChocolateyPackage @packageArgs
}
