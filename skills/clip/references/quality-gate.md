# Quality Gate & Recovery

Headless Chrome can silently return low-quality content — layout shells, login walls, or framework payloads — without the CLI failing by default. `clip` includes a programmatic quality gate on every run, plus manual recovery modes when needed.

## Programmatic Quality Report

Every saved capture prints a `quality` object in its stdout summary JSON (and logs warnings to stderr):

```json
"quality": {
  "status": "pass | warn | fail",
  "score": 0..100,
  "issues": [{ "code": "...", "severity": "warn | error", "message": "..." }],
  "needsReview": true | false
}
```

Detected issue codes: `empty_content`, `error_page_shell`, `login_or_paywall_shell`, `framework_payload`, `very_short_content`, `html_extraction_ratio_low`, `generic_or_missing_title`.

- Pass `--strict` to make the CLI exit with **code `2`** when `quality.status === "fail"` (the output file is still written first so you can inspect it).
- When `quality.needsReview` is `false` and `stats.wordCount` looks reasonable for the page, you do **not** need to read the entire saved Markdown into context.

## Manual Checks When `quality.needsReview` Is `true` (or Suspicious)

1. Confirm the markdown title matches the target page, not a generic site shell
2. Confirm the body contains the expected article/page content, not just navigation, footer, or a generic error
3. Watch for subtle failure signs not caught by heuristics:
   - Truncated paywall teasers
   - Lazy-loaded sections that only render after scrolling or clicking
   - Missing embedded code/tables from dynamic SPAs
4. Do NOT accept a run as successful just because the CLI exited `0`

**Tip**: run with `--format json` to get structured signals including `status`, `login.state`, `interaction`, `stats`, and `quality`. `"status": "needs_interaction"` means the page requires manual interaction.

## Recovery Workflow

1. Start headless (default) unless there is already a clear reason to use interaction mode
2. Review markdown quality immediately after the run
3. If the content is low quality or indicates login/CAPTCHA:
   - `--wait-for interaction` for auto-detected gates (login, CAPTCHA, Cloudflare)
   - `--wait-for force` when the page needs manual browsing, scroll loading, or complex interaction
4. If `--wait-for` is used, tell the user exactly what to do:
   - Login required → sign in in the browser
   - CAPTCHA visible → solve it
   - Slow loading → wait until content is visible
   - `--wait-for force` → press Enter when ready
5. If JSON output shows `"status": "needs_interaction"`, switch to `--wait-for interaction` automatically

## Capture Modes

| Mode | Behavior | Use When |
|------|----------|----------|
| Default | Headless Chrome (`--headless=new`), auto-extract on network idle | Public pages, static content |
| `--headless` | Explicit headless (same as default) | Clarify intent |
| `--no-headless` | Regular Chrome with `--no-startup-window` (non-headless engine) | Sites that block headless fingerprints without requiring interaction |
| `--wait-for interaction` | Opens visible Chrome, auto-detects login/CAPTCHA gates, waits for them to clear, then continues | Login-required, CAPTCHA-protected |
| `--wait-for force` | Opens visible Chrome, auto-detects OR accepts Enter keypress to continue | Complex flows, lazy loading, paywalls |

**Interaction gate auto-detection**: Cloudflare Turnstile / "just a moment" pages, Google reCAPTCHA, hCaptcha, custom challenge / verification screens.
