# Windows PowerShell 5.1 only. No permission changes to an existing workspace.
Set-StrictMode -Version Latest
function Get-ReviewWorkspacePath {
    param([Parameter(Mandatory=$true)][string]$Name)
    if ($Name -notmatch '^NAXX-Patch-Manager-(Review|Test-[a-f0-9]{32})$') { throw 'Unsupported review workspace name.' }
    $local = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    if ([string]::IsNullOrWhiteSpace($local) -or $local -notmatch '^[A-Za-z]:\\') { throw 'Local AppData must be on a local drive.' }
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($local))
    if ($drive.DriveType -ne [IO.DriveType]::Fixed -or $drive.DriveFormat -ne 'NTFS') { throw 'Review workspace requires a fixed local NTFS drive.' }
    $item = Get-Item -LiteralPath $local -Force -ErrorAction Stop
    while ($null -ne $item) {
        if (-not ($item.Attributes -band [IO.FileAttributes]::Directory) -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Redirected workspace path refused.' }
        if (Test-Path -LiteralPath (Join-Path $item.FullName '.git')) { throw 'Workspace must be outside Git.' }
        $item = ([IO.DirectoryInfo]$item).Parent
    }
    return (Join-Path $local $Name)
}
function Assert-StandardReviewIdentity {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or $identity.Owner.Value -ne $identity.User.Value) {
        throw 'Start the review launcher as your normal Windows user, not as administrator.'
    }
}
function Assert-PrivateReviewTree {
    param([Parameter(Mandatory=$true)][string]$Root,[switch]$SyntheticRunner)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $owner = $identity.User
    $allowSyntheticDefaultOwner = $false
    if ($SyntheticRunner) {
        $name = [IO.Path]::GetFileName($Root)
        if ($name -notmatch '^NAXX-Patch-Manager-Test-[a-f0-9]{32}$' -or $Root -ne (Get-ReviewWorkspacePath -Name $name)) { throw 'Synthetic owner exception restricted to unique test workspace.' }
        $principal = [Security.Principal.WindowsPrincipal]::new($identity)
        $allowSyntheticDefaultOwner = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -and $identity.Owner.Value -eq 'S-1-5-32-544'
    }
    $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    $full = [Security.AccessControl.FileSystemRights]::FullControl
    $pending = [Collections.Generic.Stack[string]]::new()
    $pending.Push($Root)
    while ($pending.Count -gt 0) {
        $current = $pending.Pop()
        $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point in workspace refused.' }
        if ($current -eq $Root -and -not ($item.Attributes -band [IO.FileAttributes]::Directory)) { throw 'Workspace must be a directory.' }
        $acl = Get-Acl -LiteralPath $current -ErrorAction Stop
        $actualOwner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
        # The root must always belong to the exact user. Only the isolated,
        # elevated synthetic fixture may contain files owned by its token's
        # default Administrators owner. The real launcher never uses this flag.
        if ($actualOwner -ne $owner.Value -and -not ($current -ne $Root -and $allowSyntheticDefaultOwner -and $actualOwner -eq $identity.Owner.Value)) {
            throw 'Workspace owner does not match the permitted identity.'
        }
        if ($current -eq $Root -and -not $acl.AreAccessRulesProtected) { throw 'Workspace root must have protected access rules.' }
        $userFull = $false
        foreach ($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
            $sid = $rule.IdentityReference.Value
            if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or ($sid -ne $owner.Value -and $sid -ne $system.Value)) { throw 'Unexpected workspace access rule.' }
            if ($sid -eq $owner.Value -and (($rule.FileSystemRights -band $full) -eq $full) -and -not ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)) { $userFull = $true }
        }
        if (-not $userFull) { throw 'Workspace user full control not verified.' }
        if ($item.Attributes -band [IO.FileAttributes]::Directory) {
            foreach ($child in (Get-ChildItem -LiteralPath $current -Force -ErrorAction Stop)) {
                if ($child.Name -eq '.git') { throw 'Git data in workspace refused.' }
                $pending.Push($child.FullName)
            }
        }
    }
}
function Initialize-PrivateReviewWorkspace {
    param([Parameter(Mandatory=$true)][string]$Name)
    $root = Get-ReviewWorkspacePath -Name $Name
    if (-not (Test-Path -LiteralPath $root)) {
        $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetOwner($owner)
        $acl.SetAccessRuleProtection($true,$false)
        $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
        foreach ($sid in @($owner,$system)) {
            $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid,[Security.AccessControl.FileSystemRights]::FullControl,$inherit,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)
            $acl.AddAccessRule($rule)
        }
        # Apply restrictive ACL at creation, before writing any content.
        [IO.Directory]::CreateDirectory($root,$acl) | Out-Null
    }
    Assert-PrivateReviewTree -Root $root
    return $root
}
