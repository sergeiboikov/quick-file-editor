# quick-file-editor

Quick file editor panel for OpenCode Desktop: tabs, Git gutter with inline diffs, revert, and opening files from chat

Инструкции для разработчиков и AI-агентов. Проект создан из шаблона develop-bootstrap, общие настройки обновляются командой `just update-template`.

## Команды

| Команда | Что делает |
|---|---|
| `just setup` | ставит зависимости и git-хуки |
| `just lint` | запускает все проверки pre-commit по всем файлам |
| `just fmt` | форматирует код и исправляет то, что можно исправить автоматически |
| `just test` | запускает тесты |
| `just typecheck` | проверяет типы |
| `just scan` | ищет уязвимости и ошибки конфигурации (Trivy) |

Перед завершением задачи запусти `just lint` и `just test`.

## Правила

- Не коммить в `main`: работа ведется в ветках.
- Сообщения коммитов в формате conventional commits (`feat:`, `fix:`, `chore:` ...), их генерирует opencommit (`oco`).
- Не обходи хуки (`--no-verify`, `SKIP=...`): если хук падает, исправь причину.
- Секреты не попадают в репозиторий: `.env` в `.gitignore`, gitleaks проверяет каждый коммит.
- Конфиги проверок (`pyproject.toml`, `.pre-commit-config.yaml`, `.sqlfluff`, `.yamllint`, `trivy.yaml`) приходят из шаблона. Не ослабляй правила без явной причины, исключения оформляй точечно (`per-file-ignores`, `.trivyignore`).

## TypeScript

- Node.js 22, менеджер пакетов pnpm (версия зафиксирована в `package.json`).
- `tsconfig` в strict-режиме, линтер и форматтер Biome, тесты vitest (`*.test.ts` рядом с кодом).

## Спецификации

- Изменения начинаются со спецификации в OpenSpec (`openspec/`): сначала предложение изменения, потом код.

## Большой проект

- Для поиска по коду используй ast-index (`ast-index search <query>`, `ast-index usages <symbol>`). Индекс обновляется командой `ast-index update`.
