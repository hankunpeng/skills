---
name: cc
description: Enforce, validate, lint, and manage Conventional Commits (spec guidance, commit linting, semantic changelogs, commit-msg git hooks), and perform scoped Git commits with optional push via `$cc`, `/cc`, `cc @file`, `$cc -p`, or `/cc -p @file`. Advisory and utility requests (drafting messages, linting, hooks, changelogs) do not execute `git commit` or `git push` unless explicitly requested.
---

# Conventional Commits (`cc`)

Use this skill both to enforce Conventional Commits conventions and to commit (and optionally push) scoped Git changes while preserving unrelated edits and staged work.

## 1. Invocation & Mode Dispatch

- **Scoped Commit / Push mode**: Run when the user explicitly invokes `$cc`, `/cc`, `cc @file`, `$cc -p`, `/cc -p @file`, or explicitly asks to commit/push changes.
  - Parse an optional leading flag immediately after `$cc` / `/cc` / `cc`: `-p` or `--push`. Strip only that leading flag before inspecting remaining paths or commit message text.
  - **Default (no `-p` / `--push` and no explicit push request)**: commit locally only — NEVER push.
  - **With `-p` / `--push` (or an explicit request to push)**: run remote preflight checks BEFORE committing, then commit, push, and verify.
- **Advisory / Utility mode**: When the user only asks to draft, review, or explain a commit message, lint a message, install a git hook, or generate a changelog, perform only that task. NEVER run `git add`, `git commit`, or `git push`.

## 2. Commit Message Format & Content Rules

```text
<type>[optional scope][optional !]: <description>

[optional body]

[optional footer(s)]
```

- **Accepted types** (validated by `scripts/commit-lint.sh`): `init`, `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert` (`init` is a custom type for initial repository or project setup).
- **Net-change rules**:
  - Describe the commit's net change relative to the prior committed state. State the final result, not the implementation process.
  - Do not narrate temporary implementations or abandoned attempts. Never claim to remove, replace, restore, or revert a state that never existed in committed history.
  - Use the body for verified, durable context (motivation, root cause, constraints, risks, compatibility impact, or migration guidance) rather than a chronology of attempts. Do not invent context unsupported by available evidence.
- **Breaking changes**: Append `!` after the type/scope before `:` and/or add a `BREAKING CHANGE:` footer.

For the full type matrix, SemVer mapping, footer conventions, and additional examples, read [references/conventional-commits-spec.md](references/conventional-commits-spec.md) and [examples/commit-messages.md](examples/commit-messages.md).

## 3. Scoped Commit Workflow (`$cc` / `$cc -p`)

### Identify the change

- From the repository root, inspect `git status --untracked-files=all` and recent commit subjects. Use the paths named in the invocation (after stripping any leading `-p` / `--push`), or the changes attributable to the current task for a bare invocation. Ask for paths if that scope is unclear. If the selected paths have no changes, report that and stop.
- Follow local references in target files to changed companion files, such as front matter image paths and Markdown links. Use a matching asset directory to locate candidates and include individual files with a verified connection to the target. Honor explicit limits such as "only this file." Expand selected directories to exact changed paths and account for both sides of a rename when both are in scope.
- If Git is resolving a merge, rebase, cherry-pick, revert, or conflicts, report the active operation before changing the index.
- Use the supplied commit message or draft a Conventional Commit subject describing the net change. Follow the repository's conventions and use its message validator if available. Otherwise, run `bash "<skill_dir>/scripts/commit-lint.sh" < "$message_file"` on the exact message to commit.

### Check what the push would publish (only when pushing)

Skip this section unless `-p` / `--push` was passed or the user explicitly asked to push.

- Resolve one remote and destination branch from the user's instruction or the current branch's Git push configuration. If the destination is ambiguous, get it from the user before committing. Use `git remote get-url --push --all "$remote"` to find the endpoint for remote reads. If it lists several URLs, clarify which endpoint to use.
- Fetch the destination branch and compare its tip with the current `HEAD`. If the destination is ahead or histories diverge, report the discrepancy before staging. If local commits are already ahead, inspect the outgoing commit list and proceed only when publishing those commits is also in scope. When creating a remote branch, verify it is absent and account for the local history that creating it would publish. Treat a failed remote query separately from an absent branch.

### Commit the selected paths

Use a nonempty array `paths` of approved repository-relative file paths and a file `message_file` containing the validated message. If a selected file has both staged and unstaged changes, resolve which version is intended before replacing its staged content. For a whole-file commit, set `stage_paths` to the approved paths that need staging. A deletion already staged and still absent on disk only needs to appear in `paths`. Skip `git add` when `stage_paths` is empty.

```bash
git --literal-pathspecs add -- "${stage_paths[@]}"
git --literal-pathspecs diff --cached --check -- "${paths[@]}"
git --literal-pathspecs diff --cached --no-renames --name-status -- "${paths[@]}"
```

Compare the staged paths with the approved scope and record the staged diff. Before committing, verify with `git --literal-pathspecs diff --quiet -- "${paths[@]}"` that the working copies still match the staged versions. Commit by path so Git preserves unrelated staging:

```bash
git --literal-pathspecs commit --only -F "$message_file" -- "${paths[@]}"
```

Keep Git hooks enabled. Record the new commit hash and check its parent, final message, and diff against the approved result using `git diff-tree --root --no-commit-id -r --no-renames --name-status "$commit"` (includes initial commits). If a hook or concurrent edit changed the expected result, report the discrepancy before publishing (or in the report when not pushing).

- **If not pushing**: report the commit hash, subject, and actual changed paths, and stop.

### Push and verify (only when pushing)

Push the verified hash to the chosen branch. Use the remote's name when it has one effective push URL, or the individually selected endpoint when it has several:

```bash
git push --no-follow-tags --recurse-submodules=no -- "$remote" "${commit}:refs/heads/$branch"
```

Use a normal fast-forward push. If the named remote is configured as a mirror, disable mirror mode for this invocation with `git -c "remote.$remote.mirror=false" push …`. Check the endpoint with `git ls-remote --exit-code --refs "$push_url" "refs/heads/$branch"`. If the remote advanced beyond the pushed hash, fetch and verify the commit is an ancestor of its tip. Report the commit hash and subject, actual changed paths, and verified remote branch or specific push failure. Retry a failed push with the existing commit hash after rechecking scope and destination.

## 4. Scripts & Utilities

- **Lint a commit message** (accepts text, a file path, or stdin):
  ```bash
  <skill_dir>/scripts/commit-lint.sh "feat(auth): add email verification"
  ```
- **Install the `commit-msg` git hook**:
  ```bash
  <skill_dir>/scripts/install-git-hook.sh /path/to/repository
  ```
- **Generate a changelog from git history**:
  ```bash
  <skill_dir>/scripts/generate-changelog.sh HEAD~5..HEAD
  ```
