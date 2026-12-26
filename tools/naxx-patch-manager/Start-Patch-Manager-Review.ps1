# Development review only; use synthetic draft content.
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Use Windows PowerShell 5.1.' }
. (Join-Path $PSScriptRoot 'windows-private-workspace.ps1')
Assert-StandardReviewIdentity
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
$git = (Get-Command git.exe -CommandType Application -ErrorAction Stop).Source
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
& $git -C $repo cat-file -e 'c898f0f9a057f492608ad6d2d0b24cb2e8c6497b^{commit}'
if ($LASTEXITCODE -ne 0) { throw 'The verified historical Git baseline must be available locally.' }
$root = Initialize-PrivateReviewWorkspace -Name 'NAXX-Patch-Manager-Review'
$mode = if ($CheckOnly) { '--check-only' } else { '--review' }
& $node (Join-Path $PSScriptRoot 'launch-review.cjs') $mode $root
if ($LASTEXITCODE -ne 0) { throw 'Local review launcher did not complete successfully.' }
Assert-PrivateReviewTree -Root $root
