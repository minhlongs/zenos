#!/usr/bin/env bash
# scripts/ci/check-frontmatter.sh
# Validates frontmatter on any custom .claude/agents/*.md or .claude/skills/*/SKILL.md files.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
REPO_AK="$REPO_ROOT/.claude"
violations=0

check_file() {
  local f="$1"
  if ! head -n 1 "$f" | grep -q '^---$'; then
    echo "Missing YAML frontmatter: $f"
    violations=$((violations + 1))
  fi
}

if [ -d "$REPO_AK/agents" ]; then
  while IFS= read -r f; do check_file "$f"; done < <(find "$REPO_AK/agents" -maxdepth 1 -name '*.md' -type f)
fi
if [ -d "$REPO_AK/skills" ]; then
  while IFS= read -r f; do check_file "$f"; done < <(find "$REPO_AK/skills" -maxdepth 2 -name 'SKILL.md' -type f)
fi

if [ "$violations" -gt 0 ]; then
  exit 1
fi
echo "OK: Frontmatter check passed"
