import json
import unittest
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import Mock, patch

import fetch_and_generate as pipeline


class GeminiApiError(Exception):
    def __init__(self, code: int, message: str):
        self.code = code
        super().__init__(message)


def sample_draft() -> pipeline.LessonDraft:
    return pipeline.LessonDraft(
        title="Daily English Practice",
        paragraph_index=[
            ["Daily practice helps learners build confidence."],
            ["Short lessons make new words easier to remember."],
            ["Regular review can support steady progress."],
        ],
        paragraph_translation_zh=[
            ["每日練習能幫助學習者建立信心。"],
            ["短課能讓新單字更容易記住。"],
            ["規律複習有助於穩定進步。"],
        ],
        glossary={
            f"term{index}": {
                "word": f"term{index}",
                "pos": "noun",
                "ipa": "/tɜːm/",
                "meaning_zh": "詞語",
                "example": "A useful term in this sentence.",
                "usage_zh": "用於表示一個概念。",
                "collocations": ["common term"],
            }
            for index in range(15)
        },
        vocabulary=[
            {
                "word": f"word{index}",
                "pos": "noun",
                "ipa": "/wɜːd/",
                "meaning_zh": "單字",
                "example": "A useful example sentence.",
            }
            for index in range(5)
        ],
        key_pattern={
            "pattern": "This helps learners.",
            "explanation_zh": "說明",
            "example": "Practice helps learners.",
        },
        quiz=[
            {
                "question": "What supports learning?",
                "options": ["Practice", "Noise", "Delay", "None"],
                "answer_index": 0,
            },
            {
                "question": "What can review help with?",
                "options": ["Memory", "Weather", "Traffic", "None"],
                "answer_index": 0,
            },
        ],
        discussion_prompts=[
            {"question": "How do you study?", "sample_answer": "I read daily.", "checklist": ["clear"]},
            {"question": "What helps memory?", "sample_answer": "Regular review.", "checklist": ["relevant"]},
        ],
    )


class GeminiGenerationTests(unittest.TestCase):
    def test_topic_rotation_advances_daily_through_all_categories(self):
        first_day = datetime(2026, 12, 26, tzinfo=pipeline.TZ)
        first_rotation = pipeline.topic_rotation_for_day(first_day)
        next_rotation = pipeline.topic_rotation_for_day(
            datetime(2026, 12, 27, tzinfo=pipeline.TZ)
        )

        self.assertEqual(set(first_rotation), set(pipeline.TOPIC_FEEDS))
        self.assertEqual(next_rotation, first_rotation[1:] + first_rotation[:1])

    def test_find_candidates_falls_back_to_next_topic_and_tags_candidate(self):
        now = datetime(2026, 12, 26, 12, tzinfo=pipeline.TZ)
        rotation = pipeline.topic_rotation_for_day(now)
        next_topic = rotation[1]
        article = {
            "title": "A recent article",
            "link": "https://example.com/article",
        }

        def parse_feed(url):
            topic = next(
                topic
                for topic, urls in pipeline.TOPIC_FEEDS.items()
                if url in urls
            )
            return SimpleNamespace(entries=[article] if topic == next_topic else [])

        with (
            patch.object(pipeline.feedparser, "parse", side_effect=parse_feed),
            patch.object(pipeline, "extract_article", return_value="word " * 200),
        ):
            candidates = pipeline.find_candidates(now)

        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["category"], next_topic)

    def test_configured_models_include_current_flash_fallback(self):
        self.assertEqual(
            pipeline.GEMINI_MODELS,
            ("gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"),
        )

    def test_build_lesson_keeps_multi_sentence_traditional_chinese_translations(self):
        draft = sample_draft()
        draft.paragraph_index[0] = ["First sentence.", "Second sentence."]
        draft.paragraph_translation_zh[0] = ["第一句。", "第二句！"]

        lesson = pipeline.build_lesson(
            "2026-12-21",
            "basic",
            {"url": "https://example.com/article", "category": "technology"},
            draft,
        )

        self.assertEqual(
            [sentence["translation_zh"] for sentence in lesson["sentences"][:2]],
            ["第一句。", "第二句！"],
        )
        pipeline.validate_lesson(lesson)

    def test_build_lesson_keeps_translations_aligned_when_english_has_abbreviations(self):
        draft = sample_draft()
        draft.paragraph_index[0] = [
            "Dr. Smith works at the U.S. space agency.",
            "The agency studies climate change.",
        ]
        draft.paragraph_translation_zh[0] = [
            "史密斯博士在美國太空總署工作。",
            "該機構研究氣候變遷。",
        ]

        lesson = pipeline.build_lesson(
            "2026-12-21",
            "basic",
            {"url": "https://example.com/article", "category": "technology"},
            draft,
        )

        self.assertEqual(
            [
                (sentence["text"], sentence["translation_zh"])
                for sentence in lesson["sentences"][:2]
            ],
            [
                ("Dr. Smith works at the U.S. space agency.", "史密斯博士在美國太空總署工作。"),
                ("The agency studies climate change.", "該機構研究氣候變遷。"),
            ],
        )
        pipeline.validate_lesson(lesson)

    def test_build_lesson_preserves_glossary_usage_metadata(self):
        draft = sample_draft()
        draft.glossary["term0"].example = "The term appears in this example."
        draft.glossary["term0"].usage_zh = "用於說明一個概念。"
        draft.glossary["term0"].collocations = ["common term", "technical term"]

        lesson = pipeline.build_lesson(
            "2026-12-21",
            "basic",
            {"url": "https://example.com/article", "category": "technology"},
            draft,
        )

        self.assertEqual(
            lesson["glossary"]["term0"],
            {
                "word": "term0",
                "pos": "noun",
                "ipa": "/tɜːm/",
                "meaning_zh": "詞語",
                "example": "The term appears in this example.",
                "usage_zh": "用於說明一個概念。",
                "collocations": ["common term", "technical term"],
            },
        )
        self.assertEqual(
            lesson["glossary"]["term1"]["example"],
            "A useful term in this sentence.",
        )
        pipeline.validate_lesson(lesson)

    def test_invalid_glossary_gets_one_correction_before_model_fallback(self):
        draft = sample_draft()
        invalid_data = json.loads(draft.model_dump_json())
        invalid_data["glossary"] = dict(list(invalid_data["glossary"].items())[:4])
        invalid_response = json.dumps(invalid_data)
        client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(
                    side_effect=[
                        SimpleNamespace(text=invalid_response),
                        SimpleNamespace(text=invalid_response),
                        SimpleNamespace(text=draft.model_dump_json()),
                    ]
                )
            )
        )

        with patch("google.genai.Client", return_value=client):
            result = pipeline.gemini_generate(
                "test-key",
                {"title": "Test article", "text": "Test source"},
                "basic",
            )

        calls = client.models.generate_content.call_args_list
        self.assertEqual(
            [item.kwargs["model"] for item in calls],
            [
                pipeline.GEMINI_MODELS[0],
                pipeline.GEMINI_MODELS[0],
                pipeline.GEMINI_MODELS[1],
            ],
        )
        self.assertIn("exactly 15 distinct entries", calls[1].kwargs["contents"])
        self.assertEqual(result.title, draft.title)

    def test_404_uses_the_current_fallback_model(self):
        draft = sample_draft()
        client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(
                    side_effect=[
                        GeminiApiError(404, "HTTP 404 model unavailable"),
                        GeminiApiError(404, "HTTP 404 model unavailable"),
                        SimpleNamespace(text=draft.model_dump_json()),
                    ]
                )
            )
        )
        with patch("google.genai.Client", return_value=client):
            result = pipeline.gemini_generate(
                "test-key",
                {"title": "Test article", "text": "Test source"},
                "basic",
            )

        model_names = [
            item.kwargs["model"]
            for item in client.models.generate_content.call_args_list
        ]
        self.assertEqual(
            model_names,
            list(pipeline.GEMINI_MODELS),
        )
        self.assertEqual(result.title, draft.title)

    def test_exhausted_model_fallback_reports_models_and_status(self):
        client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(
                    side_effect=[
                        GeminiApiError(404, "HTTP 404 model unavailable"),
                        GeminiApiError(404, "HTTP 404 model unavailable"),
                        GeminiApiError(404, "HTTP 404 model unavailable"),
                    ]
                )
            )
        )
        with patch("google.genai.Client", return_value=client):
            with self.assertRaisesRegex(RuntimeError, "HTTP 404") as error:
                pipeline.gemini_generate(
                    "test-key",
                    {"title": "Test article", "text": "Test source"},
                    "basic",
                )

        for model in pipeline.GEMINI_MODELS:
            self.assertIn(model, str(error.exception))

    def test_transient_api_error_is_retried(self):
        draft = sample_draft()
        with (
            patch.object(
                pipeline,
                "gemini_generate",
                side_effect=[GeminiApiError(429, "HTTP 429 quota"), draft],
            ) as generate,
            patch.object(pipeline.time, "sleep") as sleep,
        ):
            result = pipeline.gemini_with_retry(
                "test-key",
                {"title": "Test article", "text": "Test source"},
                "basic",
            )

        self.assertEqual(result.title, draft.title)
        self.assertEqual(generate.call_count, 2)
        sleep.assert_called_once_with(1)

    def test_safe_error_summary_redacts_api_keys(self):
        api_key = "AIza" + "A" * 35
        message = pipeline.safe_gemini_error(
            GeminiApiError(403, f"Request rejected for key={api_key}")
        )

        self.assertNotIn(api_key, message)
        self.assertIn("[REDACTED", message)

    def test_status_parser_ignores_unrelated_numbers(self):
        self.assertIsNone(
            pipeline.gemini_status_code(RuntimeError("Invalid response at column 404"))
        )
        self.assertEqual(
            pipeline.gemini_status_code(RuntimeError("429 RESOURCE_EXHAUSTED")),
            "429",
        )


if __name__ == "__main__":
    unittest.main()
