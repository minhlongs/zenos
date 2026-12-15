#!/usr/bin/env bash
# scripts/ci/check-no-duplicate-agentkit.sh
#
# CI guard adapted from mekong-cli: fails if any stock AgentKit primitive
# (subagent, skill bundle, or hook whose canonical lives in ~/.claude/) is
# duplicated inside this repo's .claude/ without a deliberate Why-override header.
#
# Usage:
#   bash scripts/ci/check-no-duplicate-agentkit.sh        # exit 1 on violation
#   bash scripts/ci/check-no-duplicate-agentkit.sh --fix  # auto-remove violations

set -euo pipefail

GLOBAL_AK="${GLOBAL_AGENTKIT:-$HOME/.claude}"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
REPO_AK="${REPO_AGENTKIT:-$REPO_ROOT/.claude}"
FIX_MODE="${1:-}"

violations=0

# In CI runners without ~/.claude, still enforce thin-layer ceiling (no stock skills/agents/hooks folders)
if [ ! -d "$GLOBAL_AK" ]; then
  for dir in skills agents hooks; do
    if [ -d "$REPO_AK/$dir" ] && [ -n "$(find "$REPO_AK/$dir" -mindepth 1 -maxdepth 1 2>/dev/null)" ]; then
      echo "Duplicate/stock AgentKit directory present in repo: .claude/$dir"
      violations=$((violations + 1))
    fi
  done
  if [ "$violations" -gt 0 ]; then
    echo "Keep .claude/ thin; inherit stock skills/agents/hooks from global ~/.claude/."
    exit 1
  fi
  echo "OK: Thin .claude/ verified (CI mode)"
  exit 0
fi

# Check stock subagents
if [ -d "$GLOBAL_AK/agents" ] && [ -d "$REPO_AK/agents" ]; then
  while IFS= read -r global_file; do
    name=$(basename "$global_file")
    repo_file="$REPO_AK/agents/$name"
    [ -f "$repo_file" ] || continue
    if ! grep -q "Why-override:" "$repo_file" 2>/dev/null; then
      echo "Duplicate stock agent without Why-override: .claude/agents/$name"
      if [ "$FIX_MODE" = "--fix" ]; then rm -- "$repo_file"; fi
      violations=$((violations + 1))
    fi
  done < <(find "$GLOBAL_AK/agents" -maxdepth 1 -name '*.md' -type f)
fi

# Check stock skills
if [ -d "$GLOBAL_AK/skills" ] && [ -d "$REPO_AK/skills" ]; then
  while IFS= read -r -d '' repo_dir; do
    name=$(basename "$repo_dir")
    skill_md="$repo_dir/SKILL.md"
    if [ -d "$GLOBAL_AK/skills/$name" ] || [ -d "$GLOBAL_AK/skills/ak-$name" ]; then
      if [ ! -f "$skill_md" ] || ! grep -q "Why-override:" "$skill_md" 2>/dev/null; then
        echo "Duplicate stock skill without Why-override: .claude/skills/$name"
        if [ "$FIX_MODE" = "--fix" ]; then rm -rf -- "$repo_dir"; fi
        violations=$((violations + 1))
      fi
    fi
  done < <(find "$REPO_AK/skills" -mindepth 1 -maxdepth 1 -type d -print0)
fi

# Check stock hooks
if [ -d "$GLOBAL_AK/hooks" ] && [ -d "$REPO_AK/hooks" ]; then
  while IFS= read -r repo_hook; do
    name=$(basename "$repo_hook")
    if [ -f "$GLOBAL_AK/hooks/$name" ]; then
      if ! grep -q "Why-override:" "$repo_hook" 2>/dev/null; then
        echo "Duplicate stock hook without Why-override: .claude/hooks/$name"
        if [ "$FIX_MODE" = "--fix" ]; then rm -- "$repo_hook"; fi
        violations=$((violations + 1))
      fi
    fi
  done < <(find "$REPO_AK/hooks" -maxdepth 1 -type f)
fi

if [ "$violations" -gt 0 ] && [ "$FIX_MODE" != "--fix" ]; then
  echo "Found $violations AgentKit duplicate(s). Re-run with --fix or remove stock copies."
  exit 1
fi

echo "OK: No duplicate AgentKit primitives in .claude/"
exit 0
