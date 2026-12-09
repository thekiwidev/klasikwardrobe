---
doc: ENGINEERING
purpose: "Code-writing standards that actually apply in this repository: language, types, naming, boundaries, validation, errors, security, data, dependencies, testing, review"
authority: canonical
hosts_rules: []
mirrors_rules: [RULE-GIT-001]
last_reviewed: "2026-09-25"
---

# ENGINEERING — kllasikWardrobe-1

> Only standards that are real project requirements. Where this document is silent, the global rules in `~/.agents/rules/` apply (coding-style, testing, security, patterns, performance, git-workflow); where it speaks, it wins. Competing conventions found in the code are resolved here (canonical pattern) and recorded in `NOTES.md` (legacy pattern, status: `legacy, do not extend` / `migration in progress` / `tolerated`).

## 0. Global rules in force

The owner's global rules live in `~/.agents/rules/` and are **pointed to, never copied**. Adopted rules update themselves when the global file changes; overrides stay until amended here. To change a row, say "amend rule: …" in this project.

| Global rule | Status | Project statement / reason |
| --- | --- | --- |
| `~/.agents/rules/coding-style.md` | adopted \| overridden \| n/a | <!-- override text or reason, else "—" --> |
| `~/.agents/rules/testing.md` | | |
| `~/.agents/rules/security.md` | | |
| `~/.agents/rules/git-workflow.md` | adopted | RULE-GIT-001 is canonical in AGENT-CORE.md § 5 |
| `~/.agents/rules/performance.md` | | |
| `~/.agents/rules/patterns.md` | | |
| `~/.agents/rules/agents.md` | | |
| `~/.agents/rules/hooks.md` | | |

<!-- One row per global rule that exists at the time of writing (agent list). Project-only rules go in the sections below and are registered in RULES.md with origin owner. -->

## 1. Language and type posture

## 2. Naming

## 3. Module boundaries

## 4. Validation and errors

## 5. Security and data handling

- **No credential testing against live production**: Never forge admin cookies, session tokens, or credentials, and never execute test requests with credentials against the live production site. Test locally or with a throwaway preview deployment instead.
- **Zero secret disclosure**: Never print secret values, API tokens, or passphrases in chat, summaries, logs, or commit diffs. Mask all secrets before sharing.
- **Strict startup enforcement**: `ADMIN_SESSION_SECRET` and `ADMIN_PASSPHRASE` have zero hardcoded defaults in code. The application strictly refuses to start at runtime (`instrumentation.js` and `src/lib/auth.js`) without `ADMIN_SESSION_SECRET` configured in the environment; `next build` does not require runtime secrets so CI and Netlify builds can keep secrets scoped to runtime.

## 6. Dependencies

## 7. Testing expectations

## 8. Review expectations

## 9. Git conventions

Owner-controlled (RULE-GIT-001, `AGENT-CORE.md` § 5). Commit message format and PR conventions for when the owner authorises: see the global `git-workflow` rule unless overridden here.
