# Project commands: `just --list`
# https://just.systems

set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-Command"]

# Show available commands
default:
    @just --list

# Install dependencies and git hooks, create requirements*.txt (they must exist before the first commit)
setup:
    uv sync
    pnpm install
    uv run pre-commit install
    uv run pre-commit run uv-export --all-files
    uv run pre-commit run uv-export-dev --all-files

# Run all checks (pre-commit hooks on every file)
lint:
    uv run pre-commit run --all-files

# Format and autofix code
fmt:
    pnpm exec biome check --write .

# Run tests
test:
    pnpm test

# Type checking
typecheck:
    pnpm exec tsc --noEmit

# Scan dependencies and configs for vulnerabilities (settings in trivy.yaml)
scan:
    trivy fs .

# Pull changes from the project template (develop-bootstrap)
update-template:
    copier update
