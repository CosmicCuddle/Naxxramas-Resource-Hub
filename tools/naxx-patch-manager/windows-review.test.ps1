# Hosted synthetic preflight only. Never inspect or change the owner's review folder.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-private-workspace.ps1')
$name = 'NAXX-Patch-Manager-Test-' + [Guid]::NewGuid().ToString('N')
$root = Get-ReviewWorkspacePath -Name $name
if (Test-Path -LiteralPath $root) { throw 'Synthetic test directory collision.' }
try {
    $actual = Initialize-PrivateReviewWorkspace -Name $name
    if ($actual -ne $root) { throw 'Unexpected workspace path.' }
    Assert-PrivateReviewTree -Root $root
    & node (Join-Path $PSScriptRoot 'launch-review.cjs') '--check-only' $root
    if ($LASTEXITCODE -ne 0) { throw 'Review launcher preflight failed.' }

    & node (Join-Path $PSScriptRoot 'windows-launcher-lifecycle.cjs') $root
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic review lifecycle failed.' }
    # Report only owner categories, not identity values or private paths.
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    $elevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    Write-Output ('Synthetic runner elevated: ' + $elevated + '; default owner is user: ' + ($identity.Owner.Value -eq $identity.User.Value))
    if ($elevated) {
        $refused = $false
        try { Assert-StandardReviewIdentity } catch { $refused = $true }
        if (-not $refused) { throw 'Elevated identity was accepted by real launcher guard.' }
    } else { Assert-StandardReviewIdentity }
    $foreign = @(Get-ChildItem -LiteralPath $root -File -Force | Where-Object { (Get-Acl -LiteralPath $_.FullName).GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $identity.User.Value })
    if ($foreign.Count -gt 0) {
        $refused = $false
        try { Assert-PrivateReviewTree -Root $root } catch { $refused = $true }
        if (-not $refused) { throw 'Strict real-workspace owner validation was bypassed.' }
    }
    Assert-PrivateReviewTree -Root $root -SyntheticRunner

    # Exercise a file created with inherited permissions inside this new fixture.
    $fixture = Join-Path $root 'synthetic.txt'
    [IO.File]::WriteAllText($fixture,'Synthetic ACL fixture')
    Assert-PrivateReviewTree -Root $root -SyntheticRunner
    $acl = Get-Acl -LiteralPath $fixture
    $everyone = [Security.Principal.SecurityIdentifier]::new('S-1-1-0')
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($everyone,[Security.AccessControl.FileSystemRights]::Read,[Security.AccessControl.AccessControlType]::Allow)
    $acl.AddAccessRule($rule)
    Set-Acl -LiteralPath $fixture -AclObject $acl
    $refused = $false
    try { Assert-PrivateReviewTree -Root $root -SyntheticRunner } catch { $refused = $true }
    if (-not $refused) { throw 'Non-private synthetic file was accepted.' }
    $after = Get-Acl -LiteralPath $fixture
    if (-not ($after.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | Where-Object { $_.IdentityReference.Value -eq 'S-1-1-0' })) { throw 'Verification unexpectedly changed permissions.' }
    Write-Output 'Windows synthetic ACL creation, inherited file checks, unsafe rule refusal and no-secret launcher preflight passed.'
} finally {
    # Only the unique synthetic fixture created by this test is eligible for cleanup.
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
