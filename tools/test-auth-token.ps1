param(
  [string]$Cxx = "",
  [string]$ZigPython = ""
)

$ErrorActionPreference = "Stop"

$src = Join-Path $PSScriptRoot "host-tests\auth_token_test.cpp"
$out = Join-Path $env:TEMP "auth_token_test.exe"

function Build-With([string]$exe, [string[]]$adaptor) {
  $argv = @()
  $argv += $adaptor
  $argv += @("-std=c++17", "-O2", $src, "-o", $out)
  & $exe @argv
}

if (-not (Test-Path -LiteralPath $src)) {
  Write-Error "File test tidak ditemukan: $src"
  exit 1
}

$buildOk = $false
if ($Cxx -ne "") {
  Build-With $Cxx @()
  $buildOk = ($LASTEXITCODE -eq 0)
} else {
  foreach ($name in @("g++", "clang++")) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) {
      Build-With $cmd.Source @()
      $buildOk = ($LASTEXITCODE -eq 0)
      break
    }
  }
}

if (-not $buildOk -and $ZigPython -ne "") {
  Build-With $ZigPython @("-m", "ziglang", "c++")
  $buildOk = ($LASTEXITCODE -eq 0)
}

if (-not $buildOk) {
  $py = Get-Command python -ErrorAction SilentlyContinue
  if ($py) {
    & $py.Source -m ziglang version *> $null
    if ($LASTEXITCODE -eq 0) {
      Build-With $py.Source @("-m", "ziglang", "c++")
      $buildOk = ($LASTEXITCODE -eq 0)
    }
  }
}

if (-not $buildOk) {
  Write-Error "Compiler host tidak ditemukan. Pasang g++/clang++, atau jalankan dengan -ZigPython <python-yang-punya-ziglang>."
  exit 1
}

& $out
exit $LASTEXITCODE

