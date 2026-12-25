---
name: svr
description: Recommend a release version using bare 3-segment Semantic Versioning (MAJOR.MINOR.PATCH) by default, with optional second-precision build-metadata timestamps (MAJOR.MINOR.PATCH+YYYYMMDDHHmmss, UTC by default) via -t/--timestamp, --tz (such as Asia/Singapore, America/Los_Angeles, or UTC+8), or EXTEND.md preferences. Use when invoking $svr or /svr, or when asked which version to release or whether changes warrant a major, minor, or patch bump.
---

# Semantic Version Recommender

## Establish the release comparison

- Identify the artifact, release line, and requested scope. For a release, compare the candidate to the last applicable published version of that artifact. For a PR or working-tree review, use the requested base and describe the result as applying to that scope.
- Prefer a baseline the user supplies or that release records support. Match monorepo tags and manifests to the artifact. Check the manifest at the baseline revision when the working copy may already contain a planned version. If the tag, manifest, or release records disagree on core or prerelease version (ignoring build metadata per SemVer 2.0.0), explain what each represents and treat any version number as conditional until the baseline is known. For a first release, use the project's policy or discuss whether its public contract is ready for `1.0.0`.
- Inspect the net diff and relevant tests, callers, and public documentation. Review the parts of the contract consumers rely on, including public imports, CLI and config, observable behavior and defaults, data formats, and runtime support. Use commit labels and changed export lines as leads to investigate. Account for edits with unchanged interfaces, re-exports, and changes that were reverted within the range.

## Version format and timezone

- Default output format is bare 3-segment [SemVer 2.0.0](https://semver.org/) (**`MAJOR.MINOR.PATCH`**, for example, `1.3.0`).
- **Opt-in build-metadata timestamp**: Format **`MAJOR.MINOR.PATCH+YYYYMMDDHHmmss`** — a 14-digit, 24-hour, second-precision timestamp (for example, `1.3.0+20261225012458` in `UTC`, or `1.3.0+20261225092458` in `Asia/Singapore`):
  - `-t` / `--timestamp` enables timestamps using `EXTEND.md` `default_timezone` or `UTC`.
  - `--tz <ZONE>` / `--timezone <ZONE>` (for example, `$svr --tz Asia/Singapore`, `$svr --tz UTC+8`, or `/svr --tz +08:00`) as well as natural-language timezone requests (map Singapore time / 新加坡时间 to `Asia/Singapore` or `UTC+8`, California / Pacific time / 加州时间 to `America/Los_Angeles`, Tokyo time to `Asia/Tokyo`, New York time to `America/New_York`, etc.) implicitly enable timestamps in that timezone. For regions that observe DST, map to the IANA timezone rather than a fixed offset.
  - `--no-timestamp` forces bare SemVer without build metadata (overrides `EXTEND.md`).
- If a target release channel strips or disallows `+` (for example, npm registry metadata stripping or Docker image tags), mention that constraint and offer bare SemVer or a channel-safe convention if needed.

### Preferences (`EXTEND.md`)

Check `EXTEND.md` in priority order — the first existing file wins (never block if none exists):

| Priority | Path | Scope |
| --- | --- | --- |
| 1 | `.config/skills/svr/EXTEND.md` (current directory, then Git repo root) | Project |
| 2 | `${XDG_CONFIG_HOME:-$HOME/.config}/skills/svr/EXTEND.md` | User home |

| Key | Default | Values | Description |
| --- | --- | --- | --- |
| `default_timestamp` | `0` | `0` / `1` (`false` / `true`) | Set to `1` to enable `+YYYYMMDDHHmmss` timestamps by default |
| `default_timezone` | `UTC` | Any valid `--tz` value | Default timezone when timestamps are enabled |

**Precedence**: explicit CLI flags > `EXTEND.md` > defaults (bare SemVer, `UTC` when timestamp enabled).

Common chat invocations:

```text
$svr                             # Bare SemVer by default (e.g., v1.3.0), or timestamped via EXTEND.md
$svr -t                          # SemVer + UTC timestamp (e.g., v1.3.0+20261225012458)
$svr --tz Asia/Singapore         # SemVer + Singapore time via IANA zone (e.g., v1.3.0+20261225092458)
$svr --tz America/Los_Angeles    # SemVer + US California / Pacific time (auto-handles DST, e.g., v1.3.0+20261224172458)
$svr --tz UTC+8                  # SemVer + fixed UTC+08:00 offset
/svr --tz +08:00                 # Slash-command form with numeric offset
$svr 用新加坡时间推荐版本          # Natural-language timezone request (enables timestamp)
$svr --no-timestamp              # Force bare SemVer even when EXTEND.md enables timestamps
```

## Decide the increment

For a stable release at `1.0.0` or later, apply [SemVer 2.0.0](https://semver.org/) to the net change:

| Increment | Evidence |
| --- | --- |
| `MAJOR` | An existing supported consumer has to change because the public contract changed incompatibly. Reset minor and patch to zero. |
| `MINOR` | The public API gains backward-compatible functionality or marks existing functionality deprecated. Reset patch to zero. SemVer also permits a minor increment for substantial internal improvements. |
| `PATCH` | The release corrects behavior within the existing public contract. For internal, documentation, or packaging changes, apply the project's release policy if it ships those changes. |

- Build metadata has no effect on precedence. Ignore any existing `+...` metadata on the baseline when determining the increment; when timestamps are enabled, replace it with the fresh timestamp (never append a second `+`).
- If the selected scope has no net releasable change, say so and do not recommend a version bump or new timestamp. If compatibility depends on missing evidence, state the uncertainty and the specific check that would resolve it.
- For `0.x`, follow the project's release policy and report compatibility impact independently. SemVer leaves the increment convention open during initial development. For a prerelease, establish the intended stable target and channel before suggesting a prerelease increment or stable promotion; when timestamps are enabled, append `+YYYYMMDDHHmmss` after the prerelease identifier (for example, `1.0.0-rc.1+20261225012458`).

## Gather local evidence

Run the bundled helper with Node.js from the target Git worktree. Use its absolute path inside the installed skill.

```bash
# Staged changes, bare SemVer by default (or timestamped via EXTEND.md)
node "<skill_dir>/scripts/semver-analyzer.js" --staged --json

# Unstaged changes against HTML title version
node "<skill_dir>/scripts/semver-analyzer.js" --working --file app.html --json

# Commit range, bare SemVer by default (e.g., v1.3.0)
node "<skill_dir>/scripts/semver-analyzer.js" --commits v1.2.3..HEAD --json

# Commit range with UTC timestamp (e.g., v1.3.0+20261225012458)
node "<skill_dir>/scripts/semver-analyzer.js" --commits v1.2.3..HEAD -t --json

# Commit range, Singapore time / UTC+8 (e.g., v1.3.0+20261225092458)
node "<skill_dir>/scripts/semver-analyzer.js" --commits v1.2.3..HEAD --tz Asia/Singapore --json
node "<skill_dir>/scripts/semver-analyzer.js" --commits v1.2.3..HEAD --tz UTC+8 --json

# Commit range, US California / Pacific time (auto-handles DST, e.g., v1.3.0+20261224172458)
node "<skill_dir>/scripts/semver-analyzer.js" --commits v1.2.3..HEAD --tz America/Los_Angeles --json

# Force bare SemVer even when EXTEND.md enables timestamps (e.g., v1.3.0)
node "<skill_dir>/scripts/semver-analyzer.js" --commits v1.2.3..HEAD --no-timestamp --json

# Timestamp only without a Git repo (default UTC or EXTEND.md default_timezone)
node "<skill_dir>/scripts/semver-analyzer.js" --timestamp-only --json
node "<skill_dir>/scripts/semver-analyzer.js" --timestamp-only --tz Asia/Singapore --json
```

- Omit the helper when using bare SemVer and the user has already supplied enough change evidence. When timestamps are enabled (by `-t`/`--timestamp`, `--tz`, a natural-language timezone request, or `EXTEND.md`) and no Git inspection is needed, run `node "<skill_dir>/scripts/semver-analyzer.js" --timestamp-only [--tz <ZONE>] --json` to obtain an exact second-precision timestamp rather than converting timezones mentally or using POSIX shell `TZ=UTC+8` (whose offset sign is inverted).
- The default compares the worktree to `HEAD` and lists untracked paths. `--staged` inspects the index. `--working` inspects unstaged changes and lists untracked paths. Inspect relevant untracked files separately.
- `--commits A..B` compares the trees at `A` and `B` and reads commits introduced on `B`. `A...B` uses the merge base of `A` and `B` for both. Limit the review to the relevant artifact in repositories with multiple release lines.
- `-t` / `--timestamp` enables `+YYYYMMDDHHmmss` metadata (using `EXTEND.md` `default_timezone` or `UTC`). `--tz <ZONE>` / `--timezone <ZONE>` implicitly enables timestamps and accepts `UTC`, `GMT`, `Z`, IANA timezones (such as `Asia/Singapore` or `America/Los_Angeles`, which automatically handle DST transitions), or fixed offsets (such as `UTC+8`, `+08:00`, `-08:00`, which do not adjust for DST). `--at <ISO8601>` accepts an explicit timestamp instant with timezone for deterministic checks (requires timestamp mode). `--no-timestamp` forces bare SemVer and overrides `EXTEND.md` (cannot be combined with `-t`, `--timestamp`, `--tz`, `--at`, or `--timestamp-only`). `--timestamp-only` prints only `timestamp` and `timezone` without requiring a Git repository.
- Supply `--current VERSION` or `--file PATH` when useful. The file can be a JSON manifest with a `version` field or HTML with a version in its title, such as `App v1.2.3` or `App v1.2.3+20261224000000`. Automatic detection uses a SemVer tag or `package.json` at the base commit (`HEAD` for uncommitted changes). Check that it corresponds to the relevant release. `recommendedType` and `recommendedVersion` are nullable preliminary hints in JSON (with `configSource`, `rawNextCoreVersion`, `timestamp`, and `timezone` provided alongside). Use the contract evidence for the final recommendation.

Give the baseline and scope, the proposed increment and version (explicitly stating the timestamp timezone, such as `UTC` or `Asia/Singapore` / `UTC+08:00`, whenever a timestamp is included, or why it is pending), and the decisive compatibility evidence. If asked for a release command, verify the project's documented CLI and show the command with the proposed version. Changing versions, tags, builds, and publishing require a request for those actions.
