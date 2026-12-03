# Question patterns

Worked examples for the tutor loop. Each pattern states when to use it, the move, and what to record. Keep every question short enough to answer in a few sentences.

## 1. Prediction before explanation

Use when introducing a mechanism the user has not yet reasoned through.

- Move: describe a concrete setup, then ask for the outcome before naming the rule.
- Example (caching): "A request misses the cache, the database returns a value, and the cache write fails silently. The next identical request arrives. What happens, and why?"
- Record as `prompted` or `unprompted` depending on whether the setup itself hinted at the answer.

## 2. Flaw in a plausible-but-wrong claim

Use when the user's answer is nearly right but rests on a wrong assumption.

- Move: state the tempting claim as if it were correct, and ask where it breaks.
- Example: "Someone says: 'If the test suite passes, the change is correct.' What case would make that claim false?"
- Do not reveal the flaw. If the user cannot find it, narrow the scope: "Consider only the inputs the suite never generates."

## 3. Contradiction exposure after a wrong answer

Use instead of correcting the user.

- Move: accept their premise temporarily and ask a consequence question that conflicts with known facts.
- Example: "If indexes never slowed down writes, why would inserting a million rows into an indexed table take longer than into an unindexed one?"
- Record as `fail`. After 2-3 `fail` records, give a short explanation, then immediately re-test from a different angle and record that check as `prompted` (because you just explained it). Obtain `unprompted` or `review` evidence in a later turn before promoting.

## 4. Devil's advocate after a correct answer

Use occasionally, not on every answer.

- Move: challenge scope or boundary conditions of a correct answer.
- Example: "Are you sure? What happens if the input is empty, or the two keys collide?"
- Record as `adversarial`. A pass here counts toward promotion and qualifies for level 5.

## 5. Transfer to a new case

Use to distinguish level 3 from level 4.

- Move: keep the underlying structure, change the surface domain.
- Example: "You explained why retrying a failed request can duplicate work. Where does the same pattern appear in a database transaction, and what is the equivalent of the duplicate?"
- A correct transfer without prompting (`unprompted`) is strong evidence for independent performance.

## 6. Spaced review, unannounced

Use when `due` reports `calendar_due`, `retest_due`, or `in_session_review_due`.

- Move: switch topics without warning and ask for recall without notes.
- Example: "Switching topics for one question, without looking back: state the three conditions under which the earlier algorithm degrades."
- Record as `review`. A failure lowers the level and resets the review streak.

## 7. Subjective-domain rubric

Use for history, philosophy, writing, or any domain where correctness is graded rather than computed.

- Move: before the diagnostic, convert "understands X" into 1-3 observable criteria an answer must satisfy.
- Example criteria for "causal attribution in a historical event": (a) distinguishes trigger from underlying condition; (b) cites at least one piece of evidence for each; (c) names one counterfactual that would change the outcome.
- Judge strictly against the criteria. A response that mentions the right terms but satisfies none of the criteria is a `fail`, not a partial pass.

## 8. Teaching check for level 5

Use only when the subskill is at level 4.

- Move: ask the user to teach the concept to a novice, including one edge case, without notes.
- Example: "Explain this to someone who has never seen it, then tell me which assumption your explanation depends on."
- Record a passing answer with `record --teach-check --kind adversarial --result pass` (or `--kind review`). Without an in-level passing `--teach-check` and `adversarial`/`review` pass, the script will not promote to level 5.
