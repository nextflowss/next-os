$ErrorActionPreference = "Stop"
$failures = @()

function Invoke-Check([string]$Label, [string]$Command, [string[]]$Arguments) {
  Write-Host "`n== $Label =="
  try {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Label falhou com código $LASTEXITCODE" }
  } catch {
    $script:failures += $_.Exception.Message
    Write-Warning $_.Exception.Message
  }
}

Invoke-Check "Typecheck principal" "npm.cmd" @("run", "typecheck")
Invoke-Check "Lint principal" "npm.cmd" @("run", "lint")
Invoke-Check "Build principal" "npm.cmd" @("run", "build")
Invoke-Check "Typecheck MCP" "npm.cmd" @("--prefix", "mcp/next-os-mcp", "run", "typecheck")
Invoke-Check "Lint MCP" "npm.cmd" @("--prefix", "mcp/next-os-mcp", "run", "lint")
Invoke-Check "Testes MCP" "npm.cmd" @("--prefix", "mcp/next-os-mcp", "test")
Invoke-Check "Typecheck agente" "npm.cmd" @("--prefix", "mcp/next-os-agent", "run", "typecheck")
Invoke-Check "Lint agente" "npm.cmd" @("--prefix", "mcp/next-os-agent", "run", "lint")
Invoke-Check "Testes agente" "npm.cmd" @("--prefix", "mcp/next-os-agent", "test")
Invoke-Check "Git diff check" "git" @("diff", "--check")

Write-Host "`n== Segredos versionados =="
$patterns = "sk-[A-Za-z0-9]{20,}|BEGIN (RSA|OPENSSH|EC) PRIVATE KEY"
$secretMatches = & rg -n --hidden --glob "!.git/**" --glob "!node_modules/**" --glob "!dist/**" $patterns . 2>$null
if ($LASTEXITCODE -eq 0) { throw "Possíveis segredos encontrados:`n$($secretMatches -join "`n")" }
Write-Host "Nenhum padrão de segredo encontrado nos arquivos do projeto."

if ($failures.Count -gt 0) {
  Write-Host "`n== Resumo de falhas =="
  $failures | ForEach-Object { Write-Host "- $_" }
  exit 1
}

Write-Host "`nValidação concluída com sucesso."
