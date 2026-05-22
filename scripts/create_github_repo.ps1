param(
    [string]$RepoName = $(Split-Path -Leaf (Get-Location)),
    [ValidateSet("public","private")][string]$Visibility = "public"
)

# Ensure git initialized
if (-not (Test-Path .git)) {
    git init
}

# Add all and commit (if no commits yet)
try {
    git add -A
    git commit -m "Initial commit" | Out-Null
} catch {
    # ignore if there's nothing to commit or commit fails
}

# Verify gh installed
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    Write-Error "GitHub CLI (gh) not found. Install from https://cli.github.com/ and authenticate (gh auth login)."
    exit 1
}

$visFlag = if ($Visibility -eq 'private') { '--private' } else { '--public' }

# Create repo and push
Write-Output "Creating GitHub repo '$RepoName' ($Visibility)..."
$cmd = "gh repo create $RepoName $visFlag --source=. --remote=origin --push"
Invoke-Expression $cmd

Write-Output "Done. Repository created and pushed."
