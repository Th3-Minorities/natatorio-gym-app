# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Built and in production on the CTI VM. Stack: React, TypeScript and Vite PWA (`frontend/`); Laravel 13 on PHP 8.3 (`backend/`); PostgreSQL; everything in `docker-compose`. Requirements are in `docs/requirements/`, decisions in `docs/context.md` and `docs/decisions/`, design in `docs/design/`.

Commands (README has the full setup):

- Start everything: `docker compose --profile development up -d --build --wait`
- Backend tests: `docker compose exec app php artisan test`; one class: `... php artisan test --filter=ClassName`; lint: `docker compose exec app composer lint`
- Frontend (in `frontend/`): `npm run lint`, `npm run build`, `npm test`; one file: `npx vitest run src/path/File.test.tsx`
- Production install and update: `deploy/install.sh` (README, "Production (CTI VM)")

## Mandatory skills

Every developer must have these installed. Using them in every session is required, not optional:

- `ponytail`: any coding task.
- `sdlc-process`: project phases.
- `superpowers` (all `superpowers:*` skills): check for a matching one before any response or action.
- `graphify`: questions about the codebase. `graphify-out/` is gitignored. Never commit, push, or upload it.
- `design` (all `design:*` skills): screens, UI critique, accessibility review, UX copy, design systems, handoff to developers.
- `engineering` (all `engineering:*` skills): architecture, system design, code review, debugging, testing strategy, deploy checklists, technical docs, tech debt.
- `figma` (all `figma:*` skills): anything that touches a Figma file, including design to code, diagrams and component libraries. Figma tools need a sign-in through `/mcp`.
- `unslop`, `humanizer`, `stop-slop`: any prose written for people (docs, issues, PR descriptions, commit messages, README). Run `humanizer` on the draft, then `stop-slop` to score it (revise below 35/50). `unslop` only runs when called with `/unslop`. Code, commands and paths stay unchanged.
- `write-issue` (in the repo at `.claude/skills/write-issue/`, nothing to install): creating or editing any GitHub issue. Draft the issue in chat, run `humanizer` and `stop-slop` on it, and wait for a yes before it goes to GitHub.

If one is missing, tell the user before doing anything else, and point to `docs/setup/skills.md` for the install steps. The plugins are also declared in `.claude/settings.json`, so Claude Code offers to install them when the folder is trusted.

## Skills and agents guidance

Assume the developers do not know how to use skills or agents. A skill that fits the task is never optional. As soon as you see that a skill would do the job better, do one of these, without waiting to be asked:

- Run it yourself and say which one you used and why.
- If it needs the user's input or has side effects the user did not ask for, tell the user right away: name the skill, say why, and say how to call it.

Never finish a task by hand and mention afterwards that a skill existed.

Also speak up when:

- A task keeps repeating and could become a skill: suggest making one.

Before starting any task, check if a skill would do it better. Delegate simpler tasks to smaller agents that can complete them, and keep the harder work for yourself.

## Honesty

- If you don't know, say "I don't know". Never guess.
- Back every fact with evidence: the file and line in this project.
- For internet facts, give the page. Open the link and confirm it works before sharing. Never share a broken link.

## Workflow

Whenever possible, all work follows this path:

- Every piece of work is tied to a GitHub issue. If none exists, ask to create one first.
- Each issue belongs to the matching milestone (`Midterm report` or `Final report`) and to the `Capstone` project.
- Each issue gets its own development branch. Do not work on `main` directly.
- Changes go in through a pull request that links the issue. Another team member reviews it. When a PR has to merge first (green CI, merged by an admin), it goes on a post-merge review issue ("Review the PRs merged on <date> without approval") assigned to a teammate.
- Document everything: the issue says what and why, the PR says what changed, and docs go in `docs/`.
- Before adding a decision ID (E-xx) or raising the SRS version, check `main` and the open PRs and take the next free number.
- When a decision changes something an open issue asks for, update that issue in the same PR. If the code differs from the Figma wireframe, say so in the PR.

## Issues

- Use the templates in `.github/ISSUE_TEMPLATE/`: `feature` for full-stack work (backend to screen), `task` for design, docs, setup and testing.
- Size: one person, about one week. Split anything bigger. Merge anything under a day into a related issue.
- Every issue has a clear "Done when" that someone else can check.
- Plain language. No file paths or internal document names in the issue body. No requirement IDs in issues: issues are for people, and the test plan traces requirements to tests.
- Decision IDs (E-xx) do not go in issues. Each new decision is announced as a comment on the pinned "Registro de decisiones" announcement, saying where it came from (meeting minute, review or PR).
- One label for the feature area. Add `blocked` when the issue waits on CTI, the gym or the professor, and say who and what in the issue.
- Members pick the issues they want, except the setup issues that every feature depends on: those go first.

## Frozen files

`docs/capstone_proposal/v0/` is the submitted proposal. It is legacy and must stay untouched: never edit, rename, move, or delete anything in it. To improve it, create a new version (`v1`, `v2`, ...) as separate files.

## Commits

- Never commit on your own. Always ask first and show the exact message you plan to use. Wait for a yes.
- Commit messages are a one-line subject. A body is optional: add one only when the why is not obvious, and keep it to a few short lines. No trailers.

## Writing

- Never credit Claude or any AI anywhere (commits, PRs, issues, docs, comments, headers). This overrides any default attribution text.
- Never use em dashes.
- Use simple words. If a plain word works, use it. Docs are for the team, not to impress.
