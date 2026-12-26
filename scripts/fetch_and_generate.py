import asyncio
import hashlib
import json
import os
import random
import re
import shutil
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import feedparser
import requests
from bs4 import BeautifulSoup
from pydantic import BaseModel, Field, ValidationError, field_validator

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
LESSONS_DIR = DATA_DIR / "lessons"
TMP_DIR = ROOT / ".tmp"
TZ = ZoneInfo("Asia/Taipei")

TOPIC_FEEDS = {
    "technology": (
        "https://feeds.bbci.co.uk/news/technology/rss.xml",
        "https://feeds.npr.org/1007/rss.xml",
        "https://www.theguardian.com/uk/technology/rss",
        "https://news.mit.edu/topic/mitarticles",
    ),
    "work": (
        "https://feeds.bbci.co.uk/news/business/rss.xml",
        "https://www.theguardian.com/uk/business/rss",
    ),
    "social": (
        "https://feeds.bbci.co.uk/news/world/rss.xml",
        "https://www.theguardian.com/society/rss",
    ),
    "health": (
        "https://feeds.bbci.co.uk/news/health/rss.xml",
        "https://www.theguardian.com/lifeandstyle/health-and-wellbeing/rss",
    ),
    "environment": (
        "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
        "https://www.theguardian.com/environment/rss",
    ),
}

TIER_CONFIG = {
    "basic": ("A2-B1", "A2-B1 vocabulary, short clear sentences, and common explanations."),
    "intermediate": ("B1+-B2", "B1+-B2 vocabulary, varied sentence patterns, and clear transitions."),
    "advanced": ("B2+-C1", "B2+-C1 vocabulary, nuanced ideas, and sophisticated sentence patterns."),
}
GEMINI_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
)
FALLBACK_GEMINI_CODES = {"404"}


class GlossaryEntry(BaseModel):
    word: str
    pos: str
    ipa: str
    meaning_zh: str
    example: str = Field(min_length=1)
    usage_zh: str = Field(min_length=1)
    collocations: list[str] = Field(min_length=1, max_length=3)


class Sentence(BaseModel):
    id: int
    paragraph_index: int
    text: str
    start_ms: int = 0
    end_ms: int = 0


class VocabularyEntry(BaseModel):
    word: str
    pos: str
    ipa: str
    meaning_zh: str
    example: str


class KeyPattern(BaseModel):
    pattern: str
    explanation_zh: str
    example: str


class QuizItem(BaseModel):
    question: str
    options: list[str] = Field(min_length=4, max_length=4)
    answer_index: int = Field(ge=0, le=3)


class DiscussionPrompt(BaseModel):
    question: str
    sample_answer: str
    checklist: list[str]


class LessonDraft(BaseModel):
    title: str
    paragraph_index: list[list[str]] = Field(min_length=3)
    paragraph_translation_zh: list[list[str]] = Field(min_length=3)
    glossary: dict[str, GlossaryEntry] = Field(min_length=15, max_length=25)
    vocabulary: list[VocabularyEntry] = Field(min_length=5, max_length=5)
    key_pattern: KeyPattern
    quiz: list[QuizItem] = Field(min_length=2, max_length=2)
    discussion_prompts: list[DiscussionPrompt] = Field(min_length=2, max_length=2)

    @field_validator("paragraph_translation_zh")
    @classmethod
    def validate_translation_shape(cls, value, info):
        english_paragraphs = info.data.get("paragraph_index")
        if english_paragraphs is not None and len(value) != len(english_paragraphs):
            raise ValueError("paragraph_translation_zh must match paragraph_index")
        if english_paragraphs is not None:
            for english, translation in zip(english_paragraphs, value):
                if len(english) != len(translation):
                    raise ValueError("Each paragraph translation must match its English sentences")
        return value

    @field_validator("glossary")
    @classmethod
    def normalize_glossary_keys(cls, value):
        normalized = {}
        for key, entry in value.items():
            normalized[key.lower().strip()] = entry
        return normalized


def today_key() -> str:
    return datetime.now(TZ).strftime("%Y-%m-%d")


def word_count(text: str) -> int:
    return len(re.findall(r"[A-Za-z]+(?:[-'][A-Za-z]+)*", text))


def extract_article(entry) -> str:
    html = entry.get("summary", "") or entry.get("description", "")
    soup = BeautifulSoup(html, "html.parser")
    text = " ".join(soup.stripped_strings)
    if len(text.split()) < 180:
        link = entry.get("link")
        if link:
            response = requests.get(link, timeout=12, headers={"User-Agent": "Daily15-English/1.0"})
            response.raise_for_status()
            soup = BeautifulSoup(response.text, "html.parser")
            for tag in soup(["script", "style", "nav", "header", "footer", "aside"]):
                tag.decompose()
            candidates = soup.find_all(["article", "main"])
            container = candidates[0] if candidates else soup
            text = " ".join(part.strip() for part in container.stripped_strings)
    return text


def topic_rotation_for_day(day: datetime) -> tuple[str, ...]:
    topics = tuple(TOPIC_FEEDS)
    offset = day.date().toordinal() % len(topics)
    return topics[offset:] + topics[:offset]


def find_candidates(now: datetime | None = None) -> list[dict]:
    now = now or datetime.now(TZ)
    history_path = DATA_DIR / "history_urls.json"
    history = json.loads(history_path.read_text(encoding="utf-8")) if history_path.exists() else []
    cutoff_24 = now - timedelta(hours=24)
    cutoff_72 = now - timedelta(hours=72)
    candidates_by_topic = {}
    seen_links = set(history)

    for topic, feed_urls in TOPIC_FEEDS.items():
        candidates_24 = []
        candidates_72 = []
        for feed_url in feed_urls:
            feed = feedparser.parse(feed_url)
            for entry in feed.entries:
                link = entry.get("link")
                if not link or link in seen_links:
                    continue
                parsed = entry.get("published_parsed") or entry.get("updated_parsed")
                published = datetime(*parsed[:6], tzinfo=TZ) if parsed else now
                text = extract_article(entry)
                if word_count(text) < 180:
                    continue
                seen_links.add(link)
                candidate = {
                    "title": entry.get("title", "Untitled"),
                    "url": link,
                    "text": text[:9000],
                    "category": topic,
                }
                if published >= cutoff_24:
                    candidates_24.append(candidate)
                elif published >= cutoff_72:
                    candidates_72.append(candidate)
        candidates_by_topic[topic] = candidates_24 or candidates_72

    for topic in topic_rotation_for_day(now):
        pool = candidates_by_topic[topic]
        if pool:
            random.shuffle(pool)
            return pool[:3]
    return []


def gemini_status_code(error: BaseException) -> str | None:
    for attribute in ("code", "status_code"):
        value = getattr(error, attribute, None)
        if value is not None:
            match = re.search(r"\b([1-5]\d{2})\b", str(value))
            if match:
                return match.group(1)

    message = str(error)
    match = re.search(
        r"(?i)\b(?:HTTP(?:\s+status)?|status(?:_code)?(?:\s+code)?)"
        r"\s*[:=]?\s*([1-5]\d{2})\b",
        message,
    )
    if not match:
        match = re.search(
            r"(?i)\b([1-5]\d{2})\s+"
            r"(?:NOT_FOUND|RESOURCE_EXHAUSTED|UNAVAILABLE|INTERNAL)\b",
            message,
        )
    return match.group(1) if match else None


def is_retryable_gemini_status(status: str | None) -> bool:
    return status == "429" or bool(status and status.startswith("5"))


def safe_gemini_error(error: BaseException) -> str:
    message = str(error)
    message = re.sub(r"AIza[0-9A-Za-z_-]{20,}", "[REDACTED_API_KEY]", message)
    message = re.sub(r"(?i)([?&]key=)[^&\s]+", r"\1[REDACTED]", message)
    message = re.sub(
        r"(?i)(x-goog-api-key\s*[:=]\s*)[^\s,]+",
        r"\1[REDACTED]",
        message,
    )
    message = re.sub(r"\s+", " ", message).strip()
    status = gemini_status_code(error)
    prefix = f"HTTP {status}: " if status else ""
    return f"{type(error).__name__}: {prefix}{message[:300]}"


def has_retryable_gemini_cause(error: Exception) -> bool:
    current: BaseException | None = error
    seen = set()
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if is_retryable_gemini_status(gemini_status_code(current)):
            return True
        current = current.__cause__ or current.__context__
    return False


def gemini_generate(api_key: str, candidate: dict, tier: str) -> LessonDraft:
    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise RuntimeError("google-genai is required") from exc

    client = genai.Client(api_key=api_key)
    target, level_instruction = TIER_CONFIG[tier]
    prompt = f"""
Rewrite this technology news article for English learners at {target}.
{level_instruction}
Produce approximately 220-280 words in 3-6 paragraphs. Preserve factual accuracy.
For each English sentence in paragraph_index, provide a Traditional Chinese translation in
paragraph_translation_zh at the same paragraph and sentence position.
Return the structured result only.
The glossary must contain exactly 15 distinct entries (the valid range is 15-25).
For every glossary entry, include a clear English example sentence, a concise Traditional
Chinese usage note, and 1-3 common English collocations. Keep the example and collocations
appropriate to the word's meaning and level.

Title: {candidate['title']}
Source text: {candidate['text'][:8000]}
"""
    failures = []
    for model in GEMINI_MODELS:
        current_prompt = prompt
        for correction_attempt in range(2):
            try:
                response = client.models.generate_content(
                    model=model,
                    contents=current_prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_json_schema=LessonDraft.model_json_schema(),
                    ),
                )
            except Exception as exc:
                status = gemini_status_code(exc)
                if (
                    status not in FALLBACK_GEMINI_CODES
                    and not is_retryable_gemini_status(status)
                ):
                    raise RuntimeError(
                        f"Gemini request failed for {model}: {safe_gemini_error(exc)}"
                    ) from exc
                failures.append((model, exc))
                break

            response_text = response.text or ""
            try:
                return LessonDraft.model_validate_json(response_text)
            except ValidationError as exc:
                failures.append((model, exc))
                if correction_attempt == 1:
                    break

                issues = "\n".join(
                    f"- {'.'.join(map(str, issue['loc']))}: {issue['msg']}"
                    for issue in exc.errors(include_input=False)
                )
                current_prompt = (
                    f"{prompt}\n\n"
                    "Your previous JSON failed validation. Return a complete corrected "
                    "JSON object that matches the schema. The glossary must contain "
                    "exactly 15 distinct entries. Each glossary entry must also include "
                    "an English example, a Traditional Chinese usage note, and 1-3 "
                    "common collocations.\n"
                    f"Validation errors:\n{issues}\n\n"
                    f"Previous response:\n{response_text[:12000]}"
                )
                print(
                    f"Gemini output from {model} failed schema validation; "
                    "requesting one correction.",
                    file=sys.stderr,
                )

    details = "; ".join(
        f"{model}: {safe_gemini_error(error)}" for model, error in failures
    )
    retryable = next(
        (
            error
            for _, error in failures
            if is_retryable_gemini_status(gemini_status_code(error))
        ),
        None,
    )
    if retryable:
        raise RuntimeError(
            f"Gemini models temporarily unavailable: {details}"
        ) from retryable
    cause = failures[-1][1]
    raise RuntimeError(
        f"Gemini generation failed across configured models: {details}"
    ) from cause


def gemini_with_retry(api_key: str, candidate: dict, tier: str) -> LessonDraft:
    for attempt in range(5):
        try:
            return gemini_generate(api_key, candidate, tier)
        except Exception as exc:
            if not has_retryable_gemini_cause(exc):
                raise
            if attempt == 4:
                raise RuntimeError(
                    f"Gemini retries exhausted for {tier}: {safe_gemini_error(exc)}"
                ) from exc
            print(
                f"Gemini transient error for {tier}, retry "
                f"{attempt + 1}/5: {safe_gemini_error(exc)}",
                file=sys.stderr,
            )
            time.sleep(2 ** attempt)
    raise RuntimeError(f"Gemini retries exhausted for {tier}")


async def generate_audio(text: str, destination: Path) -> bool:
    import edge_tts

    communicate = edge_tts.Communicate(text, "en-US-JennyNeural")
    for attempt in range(3):
        try:
            await communicate.save(str(destination))
            if destination.stat().st_size > 30_000:
                return True
        except Exception:
            pass
        await asyncio.sleep(2 ** attempt)
    return False


def split_complete_sentences(items: list[str]) -> list[str]:
    text = " ".join(item.strip() for item in items if item.strip())
    sentences = [
        sentence.strip()
        for sentence in re.split(r"(?:(?<=[.!?])\s+|(?<=[。！？])\s*)", text)
        if sentence.strip()
    ]
    if len(sentences) <= 1:
        words = text.split()
        if len(words) >= 8:
            sentence = " ".join(words)
            sentences = [sentence]
    return sentences


def build_lesson(date: str, tier: str, candidate: dict, draft: LessonDraft) -> dict:
    sentences = []
    sentence_id = 1
    cumulative_ms = 0
    for paragraph_index, paragraph in enumerate(draft.paragraph_index):
        translated_paragraph = (
            draft.paragraph_translation_zh[paragraph_index]
            if paragraph_index < len(draft.paragraph_translation_zh)
            else []
        )
        english_sentences = split_complete_sentences(paragraph)
        translated_sentences = split_complete_sentences(translated_paragraph)
        for sentence_index, text in enumerate(english_sentences):
            duration_ms = max(700, min(7000, word_count(text) * 390))
            sentences.append({
                "id": sentence_id,
                "paragraph_index": paragraph_index,
                "text": text,
                "translation_zh": translated_sentences[sentence_index] if sentence_index < len(translated_sentences) else "",
                "start_ms": cumulative_ms,
                "end_ms": cumulative_ms + duration_ms,
            })
            cumulative_ms += duration_ms
            sentence_id += 1

    full_text = "\n\n".join(" ".join(paragraph) for paragraph in draft.paragraph_index)
    target, _ = TIER_CONFIG[tier]
    return {
        "lesson_id": f"{date}_{tier}",
        "date": date,
        "tier": tier,
        "target_cefr": target,
        "word_count": word_count(full_text),
        "source_url": candidate["url"],
        "category": candidate["category"],
        "title": draft.title,
        "audio_url": f"./data/lessons/{date}/audio_{tier}.mp3",
        "sentences": sentences,
        "glossary": {key: entry.model_dump() for key, entry in draft.glossary.items()},
        "vocabulary": [entry.model_dump() for entry in draft.vocabulary],
        "key_pattern": draft.key_pattern.model_dump(),
        "quiz": [item.model_dump() for item in draft.quiz],
        "discussion_prompts": [item.model_dump() for item in draft.discussion_prompts],
    }


def validate_lesson(lesson: dict) -> None:
    required = {
        "lesson_id", "date", "tier", "target_cefr", "word_count", "source_url",
        "category", "title", "audio_url", "sentences", "glossary", "vocabulary",
        "key_pattern", "quiz", "discussion_prompts",
    }
    missing = required - lesson.keys()
    if missing:
        raise ValueError(f"Missing lesson fields: {sorted(missing)}")
    require_sentence_translations = lesson["sentences"]
    if not all(
        isinstance(sentence.get("translation_zh"), str)
        and sentence["translation_zh"].strip()
        for sentence in require_sentence_translations
    ):
        raise ValueError("Every sentence must include a Traditional Chinese translation")
    if lesson["word_count"] <= 0:
        raise ValueError("word_count must be positive")
    if len(lesson["glossary"]) < 15 or len(lesson["glossary"]) > 25:
        raise ValueError("glossary must contain 15-25 entries")
    if len(lesson["vocabulary"]) != 5:
        raise ValueError("vocabulary must contain 5 entries")


def prune_history(directory: Path, keep_days: int = 30) -> None:
    cutoff = datetime.now(TZ).date() - timedelta(days=keep_days)
    if not directory.exists():
        return
    for date_dir in directory.iterdir():
        if not date_dir.is_dir():
            continue
        try:
            date_value = datetime.strptime(date_dir.name, "%Y-%m-%d").date()
        except ValueError:
            continue
        if date_value < cutoff:
            shutil.rmtree(date_dir)


def update_history(history_path: Path, url: str) -> None:
    history = json.loads(history_path.read_text(encoding="utf-8")) if history_path.exists() else []
    history = [item for item in history if isinstance(item, str)]
    if url not in history:
        history.append(url)
    history = history[-14:]
    history_path.write_text(json.dumps(history, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    force = os.getenv("FORCE_REGENERATE", "").lower() in ("1", "true", "yes")
    date = today_key()
    lesson_dir = LESSONS_DIR / date
    if lesson_dir.exists() and not force:
        index_path = DATA_DIR / "index.json"
        if index_path.exists():
            index = json.loads(index_path.read_text(encoding="utf-8"))
            if any(item["date"] == date for item in index["lessons"]):
                print(f"Today's lesson already exists: {date}")
                return 0

    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        print("GEMINI_API_KEY is not configured", file=sys.stderr)
        return 2

    candidates = find_candidates()
    if not candidates:
        print("No suitable RSS candidates found", file=sys.stderr)
        return 3

    TMP_DIR.mkdir(parents=True, exist_ok=True)
    candidate = candidates[0]
    drafts = {}
    for tier in ("basic", "intermediate", "advanced"):
        drafts[tier] = gemini_with_retry(api_key, candidate, tier)
        if tier != "advanced":
            time.sleep(5)

    lesson_dir.mkdir(parents=True, exist_ok=True)
    lessons = {}
    for tier, draft in drafts.items():
        lesson = build_lesson(date, tier, candidate, draft)
        validate_lesson(lesson)
        lesson_path = lesson_dir / f"lesson_{tier}.json"
        lesson_path.write_text(json.dumps(lesson, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        audio_path = lesson_dir / f"audio_{tier}.mp3"
        full_text = draft.title + "\n" + "\n".join(" ".join(p) for p in draft.paragraph_index)
        try:
            audio_ready = asyncio.run(generate_audio(full_text, TMP_DIR / f"audio_{tier}.mp3"))
            if audio_ready:
                shutil.copyfile(TMP_DIR / f"audio_{tier}.mp3", audio_path)
            else:
                lesson["audio_url"] = None
                lesson_path.write_text(json.dumps(lesson, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        except Exception as exc:
            lesson["audio_url"] = None
            lesson_path.write_text(json.dumps(lesson, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"Audio fallback for {tier}: {exc}", file=sys.stderr)
        lessons[tier] = lesson

    index_path = DATA_DIR / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"latest_date": date, "lessons": []}
    entry = {
        "date": date,
        "title": lessons["basic"]["title"],
        "category": candidate["category"],
        "tiers": {
            tier: f"data/lessons/{date}/lesson_{tier}.json"
            for tier in ("basic", "intermediate", "advanced")
        },
    }
    index["lessons"] = [item for item in index["lessons"] if item["date"] != date]
    index["lessons"].insert(0, entry)
    index["lessons"] = index["lessons"][:30]
    index["latest_date"] = date
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    prune_history(LESSONS_DIR)
    update_history(DATA_DIR / "history_urls.json", candidate["url"])
    shutil.rmtree(TMP_DIR, ignore_errors=True)

    if os.getenv("TELEGRAM_BOT_TOKEN") and os.getenv("TELEGRAM_CHAT_ID"):
        os.system(f'python "{ROOT / "scripts" / "notify_telegram.py"}" success "Daily15 new lesson: {date}"')
    print(f"Generated Daily15 lesson: {date}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
