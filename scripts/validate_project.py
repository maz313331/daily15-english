import json
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
TIER_CONFIG = {
    "basic": "A2-B1",
    "intermediate": "B1+-B2",
    "advanced": "B2+-C1",
}
PLACEMENT_LEVELS = ("A2", "B1", "B2", "C1")
PLACEMENT_TYPES = ("main_idea", "detail", "inference", "vocabulary")
PLACEMENT_QUESTION_COUNT = 40
PLACEMENT_QUESTIONS_PER_LEVEL = 10


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def validate_json_file(path: Path) -> object:
    require(path.exists(), f"missing file: {path.relative_to(ROOT)}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise AssertionError(f"invalid JSON in {path.relative_to(ROOT)}: {exc}") from exc


def main() -> int:
    placement_questions = validate_json_file(DATA_DIR / "placement_questions.json")
    require(
        isinstance(placement_questions, list)
        and len(placement_questions) == PLACEMENT_QUESTION_COUNT,
        f"placement question bank must contain exactly {PLACEMENT_QUESTION_COUNT} questions",
    )
    require(
        all(isinstance(item, dict) for item in placement_questions),
        "placement questions must be objects",
    )
    question_ids = set()
    for band in PLACEMENT_LEVELS:
        band_questions = [item for item in placement_questions if item.get("level") == band]
        require(
            len(band_questions) == PLACEMENT_QUESTIONS_PER_LEVEL,
            f"{band} question bank must contain {PLACEMENT_QUESTIONS_PER_LEVEL} questions",
        )
        for question_type in PLACEMENT_TYPES:
            require(
                sum(item.get("type") == question_type for item in band_questions) >= 2,
                f"{band} question bank must contain at least 2 {question_type} questions",
            )
    type_counts = {question_type: 0 for question_type in PLACEMENT_TYPES}
    for question in placement_questions:
        question_id = question.get("id")
        require(isinstance(question_id, str) and question_id, "placement question IDs are required")
        require(question_id not in question_ids, "placement question IDs must be unique")
        question_ids.add(question_id)
        require(
            question.get("level") in PLACEMENT_LEVELS,
            f"{question_id} has an invalid reading level",
        )
        require(
            question.get("type") in PLACEMENT_TYPES,
            f"{question_id} has an invalid reading question type",
        )
        type_counts[question["type"]] += 1
        passage = question.get("passage")
        require(
            isinstance(passage, str) and len(passage.split()) >= 15,
            f"{question_id} must have a reading passage of at least 15 words",
        )
        require(
            isinstance(question.get("question"), str) and question["question"].strip(),
            f"{question_id} must have a question",
        )
        options = question.get("options")
        require(
            isinstance(options, list)
            and len(options) == 4
            and all(isinstance(option, str) and option.strip() for option in options),
            f"{question['id']} must contain four answer options",
        )
        require(
            len({option.strip().casefold() for option in options}) == 4,
            f"{question_id} must contain four distinct answer options",
        )
        answer_index = question.get("answer_index")
        require(
            isinstance(answer_index, int) and 0 <= answer_index < 4,
            f"{question_id} has an invalid answer_index",
        )
    require(
        all(count >= 8 for count in type_counts.values()),
        "placement question bank must include at least 8 items of each reading type",
    )

    index = validate_json_file(DATA_DIR / "index.json")
    require(isinstance(index, dict), "data/index.json must contain a JSON object")
    require(isinstance(index.get("lessons"), list), "data/index.json lessons must be a list")
    require(index["lessons"], "data/index.json has no lessons")

    latest_date = index.get("latest_date")
    latest = next(
        (lesson for lesson in index["lessons"] if lesson.get("date") == latest_date),
        None,
    )
    require(latest is not None, f"latest_date {latest_date} is missing from lessons")
    require(
        set(latest.get("tiers", {})) == set(TIER_CONFIG),
        "latest lesson must define basic, intermediate, and advanced tiers",
    )

    validated = []
    for tier, relpath in latest["tiers"].items():
        lesson = validate_json_file(ROOT / relpath)
        require(isinstance(lesson, dict), f"{relpath} must contain a JSON object")
        require(lesson.get("lesson_id"), f"{relpath} has no lesson_id")
        require(lesson.get("date") == latest_date, f"{relpath} has an invalid date")
        require(lesson.get("tier") == tier, f"{relpath} has an invalid tier")
        require(
            lesson.get("target_cefr") == TIER_CONFIG[tier],
            f"{relpath} has an invalid target_cefr",
        )
        require(isinstance(lesson.get("word_count"), int) and lesson["word_count"] > 0,
                f"{relpath} has an invalid word_count")
        require(isinstance(lesson.get("sentences"), list) and lesson["sentences"],
                f"{relpath} has no sentences")
        require(
            all(
                isinstance(sentence.get("translation_zh"), str)
                and sentence["translation_zh"].strip()
                for sentence in lesson["sentences"]
            ),
            f"{relpath} sentences must include Traditional Chinese translations",
        )
        glossary = lesson.get("glossary")
        require(isinstance(glossary, dict) and 15 <= len(glossary) <= 25,
                f"{relpath} glossary must contain 15-25 entries")
        require(isinstance(lesson.get("vocabulary"), list) and len(lesson["vocabulary"]) == 5,
                f"{relpath} vocabulary must contain 5 entries")
        require(isinstance(lesson.get("quiz"), list) and len(lesson["quiz"]) == 2,
                f"{relpath} quiz must contain 2 items")
        require(
            isinstance(lesson.get("discussion_prompts"), list)
            and len(lesson["discussion_prompts"]) == 2,
            f"{relpath} discussion_prompts must contain 2 items",
        )
        validated.append(relpath)

    print("PASS: 40 reading placement questions validated (10 per level)")
    print(f"PASS: latest lesson {latest_date} validated")
    for relpath in validated:
        print(f"PASS: {relpath}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)
