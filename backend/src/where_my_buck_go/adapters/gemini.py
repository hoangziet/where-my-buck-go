"""Gemini adapter backed by the official google-genai SDK. A function call is data, never an executable command."""

import re
import time
from collections.abc import Callable
from typing import cast

import httpx
from google import genai
from google.genai import errors, types

DEFAULT_MODEL = "gemini-3.1-flash-lite"
DEFAULT_FALLBACK_MODELS = ("gemini-3.5-flash-lite", "gemini-2.5-flash")
# Overload, rate-limit and server errors are worth retrying on a different model.
_FALLBACK_STATUS_CODES = {429, 500, 502, 503, 504}
# An overloaded model is skipped for this long so later calls go straight to a healthy fallback.
_COOLDOWN_SECONDS = 60.0
_MODEL_NAME = re.compile(r"[a-zA-Z0-9_.-]+\Z")
_MAX_IMAGE_BYTES = 4_000_000
_TIMEOUT_MS = 20_000


class GeminiError(Exception):
    """A safe-to-display status without API keys, prompts, or provider response bodies."""


class GeminiClient:
    def __init__(self, api_key: str, model: str = DEFAULT_MODEL, fallback_models: tuple[str, ...] = (),
                 *, clock: Callable[[], float] = time.monotonic) -> None:
        if not api_key:
            raise ValueError("GEMINI_API_KEY is required")
        if not all(_MODEL_NAME.fullmatch(name) for name in (model, *fallback_models)):
            raise ValueError("Invalid Gemini model name")
        self.model = model
        self.fallback_models = tuple(name for name in fallback_models if name != model)
        self._clock = clock
        self._cooling_until: dict[str, float] = {}
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                timeout=_TIMEOUT_MS,
                retry_options=types.HttpRetryOptions(
                    attempts=3,
                    initial_delay=0.5,
                    max_delay=2.0,
                    http_status_codes=[408, 429, 500, 502, 503, 504],
                ),
            ),
        )

    def call_function(
        self, prompt: str, name: str, parameters: dict[str, object],
        *, image: bytes | None = None, mime_type: str | None = None,
    ) -> dict[str, object]:
        """Request exactly one function call; never execute it or trust its arguments."""
        if not prompt or len(prompt) > 10_000 or not _MODEL_NAME.fullmatch(name):
            raise ValueError("Invalid prompt or function name")
        if (image is None) != (mime_type is None):
            raise ValueError("Image and MIME type must be provided together")
        if image is not None and (not image or len(image) > _MAX_IMAGE_BYTES or
                                  mime_type not in ("image/png", "image/jpeg")):
            raise ValueError("Only PNG and JPEG images up to 4 MB are supported")
        parts = [types.Part.from_text(text=prompt)]
        if image is not None and mime_type is not None:
            parts.append(types.Part.from_bytes(data=image, mime_type=mime_type))
        declaration = types.FunctionDeclaration(
            name=name, description="Return structured information for validation, without taking any action.",
            parameters=cast(types.Schema, parameters),
        )
        config = types.GenerateContentConfig(
            tools=[types.Tool(function_declarations=[declaration])],
            tool_config=types.ToolConfig(function_calling_config=types.FunctionCallingConfig(
                mode=types.FunctionCallingConfigMode.ANY, allowed_function_names=[name],
            )),
            temperature=0,
        )
        models = self._models_in_order()
        for index, model in enumerate(models):
            last = index == len(models) - 1
            try:
                response = self._client.models.generate_content(model=model, contents=parts, config=config)
            except errors.APIError as error:
                if error.code not in _FALLBACK_STATUS_CODES:
                    raise GeminiError(f"Gemini returned HTTP {error.code}") from None
                self._cool_down(model)
                if not last:
                    continue
                raise GeminiError(
                    f"Gemini returned HTTP {error.code} after retrying temporary failures"
                ) from None
            except httpx.TransportError:
                self._cool_down(model)
                if not last:
                    continue
                raise GeminiError("Gemini is unreachable after retrying temporary failures") from None
            self._cooling_until.pop(model, None)
            return self._function_args(response, name)
        raise AssertionError("unreachable")

    def _models_in_order(self) -> list[str]:
        """Healthy models first in configured order; cooling models stay as a last resort."""
        now = self._clock()
        models = [self.model, *self.fallback_models]
        healthy = [model for model in models if self._cooling_until.get(model, 0.0) <= now]
        return healthy + [model for model in models if model not in healthy]

    def _cool_down(self, model: str) -> None:
        self._cooling_until[model] = self._clock() + _COOLDOWN_SECONDS

    @staticmethod
    def _function_args(response: types.GenerateContentResponse, name: str) -> dict[str, object]:
        calls = response.function_calls
        if not calls:
            raise GeminiError("Gemini returned a different or missing function call")
        matching = [c for c in calls if c.name == name]
        if not matching:
            raise GeminiError("Gemini returned a different or missing function call")
        if name == "parse_transactions" and len(matching) > 1:
            all_items: list[object] = []
            for call in matching:
                args = call.args
                if isinstance(args, dict) and isinstance(args.get("items"), list):
                    all_items.extend(args["items"])
            return {"items": all_items}
        args = matching[0].args
        if not isinstance(args, dict) or not all(isinstance(key, str) for key in args):
            raise GeminiError("Gemini returned invalid function arguments")
        return args


def fallback_models_from_environment(value: str | None) -> tuple[str, ...]:
    """Parse GEMINI_FALLBACK_MODELS; unset means the defaults and an empty value disables fallback."""
    if value is None:
        return DEFAULT_FALLBACK_MODELS
    return tuple(name.strip() for name in value.split(",") if name.strip())
