import json

from app.config import Settings

DEFAULT_FLAGS: dict[str, bool] = {
    "two_factor_auth": True,
    "email_verification_banner": True,
    "ai_assistant": True,
    "document_rescan": True,
}


def get_feature_flags(settings: Settings) -> dict[str, bool]:
    flags = dict(DEFAULT_FLAGS)
    raw = (settings.feature_flags_json or "").strip()
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                for k, v in parsed.items():
                    if isinstance(k, str):
                        flags[k] = bool(v)
        except json.JSONDecodeError:
            pass
    return flags
