# Build a tagged snapshot outside the working directory without changing HEAD.
param([Parameter(Mandatory)][ValidatePattern('^v[0-9]+\.[0-9]+\.[0-9]+(?:-(?:dev|alpha|beta|[a-z]+\.[0-9]+))?$')][string]$Version)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$commit=git -C $repo rev-parse --verify "refs/tags/$Version^{commit}"
if ($LASTEXITCODE) { throw 'Unknown version' }
$base=Join-Path $repo '演示版本'
$stage=Join-Path $base $Version
if(Test-Path -LiteralPath $stage){throw "Already exists: $stage"}
$work=Join-Path $repo ('.git/tiangong-demos/build-'+$Version)
if(Test-Path -LiteralPath $work){ $work+='-'+[Guid]::NewGuid().ToString('N').Substring(0,8) }
New-Item -ItemType Directory -Path $work | Out-Null
$archive=Join-Path $work 'web.tar'
git -C $repo -c core.autocrlf=false archive --format=tar --output=$archive $commit web
if($LASTEXITCODE){throw 'Archive failed'}
tar.exe -xf $archive -C $work
if($LASTEXITCODE){throw 'Extract failed'}
Push-Location -LiteralPath (Join-Path $work 'web')
try {
  npm.cmd ci --no-fund --no-audit --prefer-offline
  if($LASTEXITCODE){throw 'Install failed'}
  npm.cmd run build
  if($LASTEXITCODE){throw 'Build failed'}
  New-Item -ItemType Directory -Path $stage | Out-Null
  Copy-Item -Recurse -LiteralPath dist -Destination $stage
  Set-Content -Encoding utf8 -LiteralPath (Join-Path $stage 'commit.txt') -Value $commit
} finally {Pop-Location}
Write-Output $stage
