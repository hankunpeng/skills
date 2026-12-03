#!/usr/bin/env python3
"""Deterministic session state for the tutor skill.

All commands print one JSON object to stdout (unless render --raw is passed).
State is stored under ~/.tutor/<slug>.json by default (overridable via
TUTOR_STATE_DIR or --file, with writable fallback to <cwd>/.tutor/).

Promotion rule: a level rises only after >=2 pass checks recorded since the
last promotion or placement, at least one of which is unprompted, adversarial,
or a spaced review, with no later failure. Level 5 additionally requires an
in-level adversarial/review pass and a passing --teach-check. Failures lower
the level by one.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path

VERSION = 2
REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30]
DEFAULT_MAX_QUESTIONS = 12
IN_SESSION_REVIEW_EVERY = 4
KINDS = {"prompted", "unprompted", "review", "adversarial"}
RESULTS = {"pass", "fail"}


def now():
    return datetime.now(timezone.utc)


def iso(dt):
    return dt.isoformat(timespec="microseconds")


def parse(value):
    return datetime.fromisoformat(value)


def fail(message, **extra):
    payload = {"ok": False, "error": message}
    payload.update(extra)
    print(json.dumps(payload, ensure_ascii=False))
    raise SystemExit(1)


def parse_json_arg(raw, label):
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        fail(f"invalid JSON for {label}: {exc.msg}")


def slug_filename(topic):
    stem = re.sub(r"[^A-Za-z0-9\u4e00-\u9fff]+", "-", topic or "topic").strip("-")[:40] or "topic"
    digest = hashlib.sha1((topic or "topic").encode("utf-8")).hexdigest()[:6]
    return f"{stem}-{digest}.json"


def _dir_writable(directory):
    try:
        directory.mkdir(parents=True, exist_ok=True)
    except OSError:
        return False
    return os.access(directory, os.W_OK | os.X_OK)


def resolve_path(args, for_write=False):
    file_arg = getattr(args, "file", None)
    if file_arg:
        return Path(file_arg).expanduser()
    topic = getattr(args, "topic", None)
    if not topic:
        fail("either --topic or --file is required")
    filename = slug_filename(topic)
    env_dir = (os.environ.get("TUTOR_STATE_DIR") or os.environ.get("SOCRATIC_TUTOR_DIR") or "").strip()
    if env_dir:
        return Path(env_dir).expanduser() / filename

    home_candidate = Path.home() / ".tutor" / filename
    cwd_candidate = Path.cwd() / ".tutor" / filename

    if args.command == "init":
        if _dir_writable(home_candidate.parent):
            return home_candidate
        return cwd_candidate

    if home_candidate.exists():
        return home_candidate
    if cwd_candidate.exists():
        return cwd_candidate
    if for_write and not _dir_writable(home_candidate.parent):
        return cwd_candidate
    return home_candidate


def migrate_state(state):
    if not isinstance(state, dict) or state.get("version") not in (1, VERSION) or not isinstance(state.get("subskills"), list):
        fail("invalid state payload")
    orig_version = state.get("version")
    state["version"] = VERSION
    state.setdefault("target_level", 4)
    state.setdefault("max_questions", DEFAULT_MAX_QUESTIONS)
    total = state.get("total_questions_asked", state.get("questions_asked", 0))
    state["total_questions_asked"] = total
    state["questions_asked"] = total
    state.setdefault("session_count", 1)
    state.setdefault("session_questions_asked", total)
    state.setdefault("questions_since_review", 0)
    state.setdefault("completed_at", None)
    state.setdefault("session_notes", [])
    state.setdefault("integrative_evidence", [])
    for idx, sub in enumerate(state["subskills"]):
        sub.setdefault("id", f"s{idx + 1}")
        sub.setdefault("criteria", [])
        sub.setdefault("level", 0)
        sub.setdefault("provisional", False)
        sub.setdefault("blocked", False)
        sub.setdefault("retest_due", False)
        sub.setdefault("consecutive_failures", 0)
        sub.setdefault("evidence", [])
        sub.setdefault("last_reviewed_at", None)
        sub.setdefault("review_streak", 0)
        sub.setdefault("misconceptions", [])
        if orig_version == 1 and not sub["evidence"] and sub["level"] == 0:
            sub["review_due_at"] = None
            sub["provisional"] = False
        else:
            sub.setdefault("review_due_at", None)
    return state


def load_state(path):
    if not path.exists():
        fail(f"state file not found: {path}")
    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
    except (OSError, json.JSONDecodeError) as exc:
        fail(f"failed to load state file {path}: {exc}")
    return migrate_state(data)


def save_state(path, state):
    state["updated_at"] = iso(now())
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.parent.name == ".tutor":
            gi = path.parent / ".gitignore"
            if not gi.exists():
                gi.write_text("*\n", encoding="utf-8")
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(path)
    except OSError as exc:
        fail(f"failed to save state file {path}: {exc}")


def find_sub(state, name):
    target = (name or "").strip().lower()
    if not target:
        fail("subskill name cannot be empty")
    matches = [s for s in state["subskills"] if s["name"].strip().lower() == target]
    if len(matches) == 1:
        return matches[0]
    ids = [s for s in state["subskills"] if s["id"].lower() == target]
    if len(ids) == 1:
        return ids[0]
    fail(f"unknown subskill: {name}")


def char_width(ch):
    if unicodedata.combining(ch):
        return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def display_width(text):
    return sum(char_width(ch) for ch in text)


def pad_display(text, width=24):
    out = []
    used = 0
    for ch in text:
        w = char_width(ch)
        if used + w > width:
            break
        out.append(ch)
        used += w
    return "".join(out) + " " * (width - used)


def render_map(state):
    lines = []
    levels = [s["level"] for s in state["subskills"]]
    pct = round(100 * sum(levels) / (5 * len(levels))) if levels else 0
    overall_filled = int(pct / 10)
    overall_bar = "\u2588" * overall_filled + "\u2591" * (10 - overall_filled)
    lines.append(
        f"Topic: {state['topic']}    target: {state['target_level']}/5    "
        f"overall: [{overall_bar}] {pct}%"
    )
    lines.append("-" * 68)
    for s in state["subskills"]:
        filled = int(s["level"] / 5 * 10)
        bar = "\u2588" * filled + "\u2591" * (10 - filled)
        flags = []
        if s.get("provisional"):
            flags.append("provisional")
        if s.get("blocked"):
            flags.append("blocked")
        if s.get("retest_due"):
            flags.append("retest due")
        if s["name"] == state.get("current_focus"):
            flags.append("current focus")
        suffix = f"  ({', '.join(flags)})" if flags else ""
        lines.append(f"{pad_display(s['name'], 24)} [{bar}] {s['level']}/5{suffix}")
    lines.append("-" * 68)
    return "\n".join(lines)


def result(state, action, path, extra=None):
    payload = {"ok": True, "action": action, "file": str(path), "map": render_map(state)}
    if extra:
        payload.update(extra)
    print(json.dumps(payload, ensure_ascii=False))


def sorted_in_session_candidates(state):
    candidates = [
        s for s in state["subskills"]
        if not s["blocked"] and (s["level"] > 0 or any(e.get("result") == "pass" for e in s["evidence"]))
    ]
    candidates.sort(key=lambda s: (
        s["name"] == state.get("current_focus"),
        s.get("last_reviewed_at") or "",
        s["level"],
        s["id"],
    ))
    return candidates


def due_payload(state, stamp):
    calendar = [
        s["name"] for s in state["subskills"]
        if not s["blocked"] and s.get("review_due_at") and parse(s["review_due_at"]) <= stamp
    ]
    retest = [
        s["name"] for s in state["subskills"]
        if not s["blocked"] and s.get("retest_due")
    ]
    candidates = sorted_in_session_candidates(state)
    blocked = [s["name"] for s in state["subskills"] if s["blocked"]]
    in_session = state["questions_since_review"] >= IN_SESSION_REVIEW_EVERY and len(candidates) > 0
    return {
        "calendar_due": calendar,
        "retest_due": retest,
        "in_session_review_due": in_session,
        "in_session_candidates": [s["name"] for s in candidates],
        "review_every_n_questions": IN_SESSION_REVIEW_EVERY,
        "questions_since_review": state["questions_since_review"],
        "blocked": blocked,
        "budget": {
            "asked": state["session_questions_asked"],
            "max": state["max_questions"],
            "remaining": max(0, state["max_questions"] - state["session_questions_asked"]),
            "total_asked": state["total_questions_asked"],
            "session": state["session_count"],
        },
    }


def eligible_for_promotion(sub):
    if sub["level"] >= 5:
        return False
    last_prom = parse(sub["last_promoted_at"])
    passes = [
        e for e in sub["evidence"]
        if e.get("result") == "pass" and parse(e["at"]) > last_prom
    ]
    if len(passes) < 2:
        return False
    if not any(e.get("kind") in {"unprompted", "review", "adversarial"} for e in passes):
        return False
    if sub["level"] == 4:
        if not any(e.get("teach_check") and e.get("result") == "pass" for e in passes):
            return False
        if not any(e.get("kind") in {"review", "adversarial"} for e in passes):
            return False
    latest_pass = max(parse(e["at"]) for e in passes)
    if any(e.get("result") == "fail" and parse(e["at"]) > latest_pass for e in sub["evidence"]):
        return False
    return True


def validate_placement_level(level):
    if not isinstance(level, int) or isinstance(level, bool) or not 0 <= level <= 4:
        fail("diagnostic placement level must be an integer between 0 and 4; level 5 requires adversarial/review and --teach-check")


def apply_placement(sub, level, stamp, note=""):
    sub["level"] = level
    sub["provisional"] = True
    sub["blocked"] = False
    sub["retest_due"] = False
    sub["consecutive_failures"] = 0
    sub["last_promoted_at"] = iso(stamp)
    sub["review_streak"] = 0
    sub["review_due_at"] = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[0])) if level > 0 else None
    sub["evidence"].append({
        "at": iso(stamp),
        "result": "placed",
        "kind": "diagnostic",
        "level": level,
        "note": note,
        "teach_check": False,
    })


def cmd_init(args):
    if not 1 <= args.target <= 5:
        fail("--target must be between 1 and 5")
    if args.max_questions < 1:
        fail("--max-questions must be >= 1")
    path = resolve_path(args, for_write=True)
    if path.exists() and not args.force:
        fail("state file exists; use --force to replace")
    spec = parse_json_arg(args.spec_json, "--spec-json")
    if not isinstance(spec, list) or not 1 <= len(spec) <= 12:
        fail("spec-json must be a list of 1-12 objects")

    seen_names = set()
    parsed_items = []
    reserved_ids = {f"s{i + 1}" for i in range(len(spec))}
    for idx, item in enumerate(spec):
        if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not item["name"].strip():
            fail(f"spec-json item at index {idx} must be an object with a non-empty string 'name'")
        name = item["name"].strip()
        key = name.lower()
        if key in seen_names:
            fail(f"duplicate subskill name in spec-json: {name}")
        if key in reserved_ids and key != f"s{idx + 1}":
            fail(f"subskill name '{name}' conflicts with generated subskill IDs")
        seen_names.add(key)

        criteria = item.get("criteria", [])
        if not isinstance(criteria, list) or not all(isinstance(c, str) for c in criteria):
            fail(f"criteria for subskill '{name}' must be a list of strings")

        level = item.get("level", 0)
        validate_placement_level(level)
        parsed_items.append({"name": name, "criteria": criteria, "level": level})

    stamp = now()
    state = {
        "version": VERSION,
        "topic": args.topic.strip() or args.topic,
        "target_level": args.target,
        "max_questions": args.max_questions,
        "created_at": iso(stamp),
        "updated_at": iso(stamp),
        "started_at": iso(stamp),
        "session_count": 1,
        "session_questions_asked": 0,
        "total_questions_asked": 0,
        "questions_asked": 0,
        "questions_since_review": 0,
        "current_focus": parsed_items[0]["name"],
        "completed_at": None,
        "subskills": [],
        "session_notes": [],
        "integrative_evidence": [],
    }
    for i, item in enumerate(parsed_items):
        lvl = item["level"]
        is_prov = lvl > 0
        due_at = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[0])) if lvl > 0 else None
        state["subskills"].append({
            "id": f"s{i + 1}",
            "name": item["name"],
            "criteria": item["criteria"],
            "level": lvl,
            "provisional": is_prov,
            "blocked": False,
            "retest_due": False,
            "consecutive_failures": 0,
            "evidence": [],
            "last_promoted_at": iso(stamp - timedelta(seconds=1)),
            "last_reviewed_at": None,
            "review_due_at": due_at,
            "review_streak": 0,
            "misconceptions": [],
        })
    save_state(path, state)
    result(state, "init", path)


def cmd_load(args):
    path = resolve_path(args)
    state = load_state(path)
    result(state, "load", path, {"state": state})


def cmd_place(args):
    has_single = bool(args.subskill) or args.level is not None
    has_batch = args.levels_json is not None
    if has_single and has_batch:
        fail("pass either --subskill/--level or --levels-json, not both")
    if not has_single and not has_batch:
        fail("pass --subskill with --level, or --levels-json")

    path = resolve_path(args, for_write=True)
    state = load_state(path)
    stamp = now()
    placements = []

    if has_batch:
        mapping = parse_json_arg(args.levels_json, "--levels-json")
        if not isinstance(mapping, dict) or not mapping:
            fail("levels-json must be a non-empty JSON object mapping subskill to level 0-4")
        seen_sub_ids = set()
        for raw_name, lvl in mapping.items():
            sub = find_sub(state, str(raw_name))
            if sub["id"] in seen_sub_ids:
                fail(f"duplicate subskill in levels-json: {sub['name']}")
            seen_sub_ids.add(sub["id"])
            validate_placement_level(lvl)
            placements.append((sub, lvl))
    else:
        if not args.subskill or args.level is None:
            fail("both --subskill and --level are required")
        sub = find_sub(state, args.subskill)
        validate_placement_level(args.level)
        placements.append((sub, args.level))

    for sub, lvl in placements:
        apply_placement(sub, lvl, stamp, note=args.note or "")

    save_state(path, state)
    result(state, "place", path, {
        "placed": [{"subskill": sub["name"], "level": lvl, "provisional": sub["provisional"]} for sub, lvl in placements],
        **due_payload(state, stamp),
    })


def cmd_resume(args):
    if args.max_questions is not None and args.max_questions < 1:
        fail("--max-questions must be >= 1")
    path = resolve_path(args, for_write=True)
    state = load_state(path)
    stamp = now()
    state["session_count"] += 1
    state["session_questions_asked"] = 0
    state["questions_since_review"] = 0
    state["started_at"] = iso(stamp)
    if args.max_questions is not None:
        state["max_questions"] = args.max_questions
    save_state(path, state)
    result(state, "resume", path, due_payload(state, stamp))


def cmd_record(args):
    path = resolve_path(args, for_write=True)
    state = load_state(path)
    stamp = now()

    if args.integrative:
        entry = {
            "at": iso(stamp),
            "result": args.result,
            "kind": args.kind,
            "note": args.note or "",
        }
        state["integrative_evidence"].append(entry)
        state["total_questions_asked"] += 1
        state["questions_asked"] = state["total_questions_asked"]
        save_state(path, state)
        result(state, "record", path, {
            "integrative": True,
            "result": args.result,
            **due_payload(state, stamp),
        })
        return

    if args.subskill:
        sub = find_sub(state, args.subskill)
    elif args.kind == "review":
        due = [
            s for s in state["subskills"]
            if not s["blocked"] and s.get("review_due_at") and parse(s["review_due_at"]) <= stamp
        ]
        if due:
            due.sort(key=lambda s: (s["level"], s["review_due_at"], s["id"]))
            sub = due[0]
        else:
            candidates = sorted_in_session_candidates(state)
            if not candidates:
                fail("no review due or eligible candidate; pass --subskill")
            sub = candidates[0]
    else:
        fail("--subskill is required unless --kind review or --integrative is set")

    entry = {
        "at": iso(stamp),
        "result": args.result,
        "kind": args.kind,
        "note": args.note or "",
        "teach_check": bool(args.teach_check and args.result == "pass"),
    }
    sub["evidence"].append(entry)

    state["total_questions_asked"] += 1
    state["questions_asked"] = state["total_questions_asked"]
    if not args.exam:
        state["session_questions_asked"] += 1
        if args.kind == "review":
            state["questions_since_review"] = 0
        else:
            state["questions_since_review"] += 1
    if args.kind == "review":
        sub["last_reviewed_at"] = iso(stamp)

    promoted = False
    if args.result == "fail":
        sub["level"] = max(0, sub["level"] - 1)
        sub["consecutive_failures"] += 1
        sub["review_streak"] = 0
        sub["retest_due"] = True
        if sub["level"] > 0 or args.kind == "review":
            sub["review_due_at"] = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[0]))
        else:
            sub["review_due_at"] = None
        if sub["consecutive_failures"] >= 3:
            sub["blocked"] = True
    else:
        sub["consecutive_failures"] = 0
        sub["retest_due"] = False
        if eligible_for_promotion(sub) and not sub["blocked"]:
            sub["level"] += 1
            sub["last_promoted_at"] = iso(stamp)
            promoted = True
        if args.kind == "review":
            idx = min(sub["review_streak"], len(REVIEW_INTERVALS_DAYS) - 1)
            sub["review_due_at"] = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[idx]))
            sub["review_streak"] = min(sub["review_streak"] + 1, len(REVIEW_INTERVALS_DAYS))
        elif promoted:
            sub["review_streak"] = max(1, sub["review_streak"])
            idx = min(sub["review_streak"] - 1, len(REVIEW_INTERVALS_DAYS) - 1)
            sub["review_due_at"] = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[idx]))
        else:
            due_dt = parse(sub["review_due_at"]) if sub.get("review_due_at") else None
            if due_dt is None or due_dt <= stamp:
                sub["review_due_at"] = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[0]))

    sub["provisional"] = False
    if args.note and args.result == "fail":
        sub["misconceptions"].append(args.note)

    save_state(path, state)
    result(state, "record", path, {
        "subskill": sub["name"],
        "result": args.result,
        "promoted": promoted,
        "level": sub["level"],
        "blocked": sub["blocked"],
        "retest_due": sub["retest_due"],
        "exam": bool(args.exam),
        "budget": {
            "asked": state["session_questions_asked"],
            "max": state["max_questions"],
            "remaining": max(0, state["max_questions"] - state["session_questions_asked"]),
            "total_asked": state["total_questions_asked"],
            "session": state["session_count"],
        },
    })


def cmd_due(args):
    path = resolve_path(args)
    state = load_state(path)
    stamp = now()
    result(state, "due", path, due_payload(state, stamp))


def cmd_note(args):
    path = resolve_path(args, for_write=True)
    state = load_state(path)
    if args.subskill:
        find_sub(state, args.subskill)["misconceptions"].append(args.text)
    else:
        state["session_notes"].append(args.text)
    save_state(path, state)
    result(state, "note", path)


def cmd_render(args):
    path = resolve_path(args)
    state = load_state(path)
    if args.raw:
        print(render_map(state))
    else:
        result(state, "render", path)


def cmd_export(args):
    path = resolve_path(args)
    state = load_state(path)
    print(json.dumps(state, ensure_ascii=False, separators=(",", ":")))


def cmd_import(args):
    path = resolve_path(args, for_write=True)
    raw = parse_json_arg(args.state_json, "--state-json")
    state = migrate_state(raw)
    stamp = now()
    if not args.keep_budget and state["session_questions_asked"] >= state["max_questions"]:
        state["session_questions_asked"] = 0
        state["questions_since_review"] = 0
        state["session_count"] += 1
        state["started_at"] = iso(stamp)
    save_state(path, state)
    result(state, "import", path, due_payload(state, stamp))


def cmd_focus(args):
    path = resolve_path(args, for_write=True)
    state = load_state(path)
    sub = find_sub(state, args.subskill)
    state["current_focus"] = sub["name"]
    save_state(path, state)
    result(state, "focus", path, {"current_focus": sub["name"]})


def cmd_unblock(args):
    if not 0 <= args.level <= 4:
        fail("--level for unblock must be between 0 and 4")
    path = resolve_path(args, for_write=True)
    state = load_state(path)
    sub = find_sub(state, args.subskill)
    stamp = now()
    sub["blocked"] = False
    sub["retest_due"] = False
    sub["consecutive_failures"] = 0
    sub["level"] = args.level
    sub["last_promoted_at"] = iso(stamp)
    sub["review_streak"] = 0
    sub["review_due_at"] = iso(stamp + timedelta(days=REVIEW_INTERVALS_DAYS[0])) if args.level > 0 else None
    save_state(path, state)
    result(state, "unblock", path, {"subskill": sub["name"], "level": sub["level"]})


def cmd_finish(args):
    path = resolve_path(args, for_write=True)
    state = load_state(path)
    if not args.final_pass:
        fail("final assessment not passed")
    below = [s["name"] for s in state["subskills"] if s["level"] < state["target_level"]]
    blocked = [s["name"] for s in state["subskills"] if s["blocked"]]
    retest = [s["name"] for s in state["subskills"] if s.get("retest_due")]
    if below or blocked or retest:
        fail("not eligible", below_target=below, blocked=blocked, retest_due=retest)
    if len(state["subskills"]) > 1 and not args.skip_integrative:
        integ = state.get("integrative_evidence", [])
        if not integ or integ[-1].get("result") != "pass":
            fail("integrative problem pass required; record with --integrative --result pass (or pass --skip-integrative)")
    state["completed_at"] = iso(now())
    save_state(path, state)
    result(state, "finish", path)


def build_parser():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)

    q = sub.add_parser("init")
    q.add_argument("--topic", required=True)
    q.add_argument("--spec-json", required=True, help='[{"name":"A","criteria":["..."],"level":0}, ...]')
    q.add_argument("--target", type=int, default=4)
    q.add_argument("--max-questions", type=int, default=DEFAULT_MAX_QUESTIONS)
    q.add_argument("--file")
    q.add_argument("--force", action="store_true")
    q.set_defaults(func=cmd_init)

    q = sub.add_parser("load")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_load)

    q = sub.add_parser("place")
    q.add_argument("--subskill")
    q.add_argument("--level", type=int)
    q.add_argument("--levels-json", help='{"Subskill A": 3, "s2": 1}')
    q.add_argument("--note")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_place)

    q = sub.add_parser("resume")
    q.add_argument("--max-questions", type=int)
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_resume)

    q = sub.add_parser("record")
    q.add_argument("--subskill")
    q.add_argument("--result", choices=sorted(RESULTS), required=True)
    q.add_argument("--kind", choices=sorted(KINDS), default="prompted")
    q.add_argument("--note")
    q.add_argument("--teach-check", action="store_true", help="user explained it well enough to teach it")
    q.add_argument("--exam", action="store_true", help="final mixed-assessment question (bypasses session budget)")
    q.add_argument("--integrative", action="store_true", help="cross-subskill integrative problem in final assessment")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_record)

    q = sub.add_parser("due")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_due)

    q = sub.add_parser("note")
    q.add_argument("--text", required=True)
    q.add_argument("--subskill")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_note)

    q = sub.add_parser("render")
    q.add_argument("--raw", action="store_true", help="print plain ASCII text instead of JSON")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_render)

    q = sub.add_parser("export")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_export)

    q = sub.add_parser("import")
    q.add_argument("--state-json", required=True)
    q.add_argument("--file", required=True)
    q.add_argument("--keep-budget", action="store_true")
    q.set_defaults(func=cmd_import)

    q = sub.add_parser("focus")
    q.add_argument("--subskill", required=True)
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_focus)

    q = sub.add_parser("unblock")
    q.add_argument("--subskill", required=True)
    q.add_argument("--level", type=int, default=1)
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_unblock)

    q = sub.add_parser("finish")
    q.add_argument("--final-pass", action="store_true")
    q.add_argument("--skip-integrative", action="store_true")
    q.add_argument("--topic")
    q.add_argument("--file")
    q.set_defaults(func=cmd_finish)
    return p


def main():
    args = build_parser().parse_args()
    try:
        args.func(args)
    except (KeyError, ValueError, TypeError, OSError) as exc:
        fail(f"unexpected state error: {exc}")


if __name__ == "__main__":
    main()
