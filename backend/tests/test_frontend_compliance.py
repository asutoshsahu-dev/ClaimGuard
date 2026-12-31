import re
from pathlib import Path

FRONTEND_SRC = Path(__file__).resolve().parents[2] / "frontend" / "src"


def test_frontend_strict_design_restrictions() -> None:
    if not FRONTEND_SRC.exists():
        return
    files = [
        p
        for p in FRONTEND_SRC.rglob("*")
        if p.suffix in {".ts", ".tsx", ".css"} and "test" not in p.parts
    ]
    assert len(files) > 10
    for fp in files:
        text = fp.read_text(encoding="utf-8")
        assert not re.search(r"from\s+['\"]lucide-react['\"]", text), str(fp)
        assert not re.search(r"\bSparkles\b", text), str(fp)
        assert "\u2014" not in text, str(fp)
        assert not re.search(r"\bcg-skeleton\b", text), str(fp)
        assert not re.search(r"\bbg-white\b", text), str(fp)
        assert not re.search(r"#ffffff\b", text, flags=re.IGNORECASE), str(fp)
        assert not re.search(r"\brounded-(?:full|xl|2xl|lg|md)\b", text), str(fp)
        assert not re.search(r"\bshadow-(?:sm|md|lg|xl|2xl)\b", text), str(fp)
        assert "backdrop-blur" not in text, str(fp)
        assert not re.search(r"\btext-\[\d+(?:\.\d+)?px\]", text), str(fp)
