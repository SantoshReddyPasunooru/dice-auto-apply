import re


_TITLE_LEVEL_PATTERNS = (
    ("staff", re.compile(r"\bstaff\b", re.IGNORECASE)),
    ("lead", re.compile(r"\blead\b", re.IGNORECASE)),
    ("principal", re.compile(r"\bprincipal\b", re.IGNORECASE)),
    ("architect", re.compile(r"\barchitect\b", re.IGNORECASE)),
    ("manager", re.compile(r"\bmanager\b", re.IGNORECASE)),
    ("senior", re.compile(r"\b(?:senior|sr\.?)\b", re.IGNORECASE)),
    ("intern", re.compile(r"\b(?:intern|internship|co-?op)\b", re.IGNORECASE)),
    ("new_grad", re.compile(r"\b(?:new grad(?:uate)?|recent grad(?:uate)?)\b", re.IGNORECASE)),
    ("early_career", re.compile(r"\bearly career\b", re.IGNORECASE)),
    ("entry", re.compile(r"\b(?:entry(?: level)?|junior|jr\.?|associate)\b", re.IGNORECASE)),
    ("mid", re.compile(r"\b(?:mid(?:-?level)?|intermediate)\b", re.IGNORECASE)),
)
# Only these title words are gated by checkboxes. Junior/mid/senior use years of experience.
_FILTERED_TITLE_LEVELS = frozenset(("staff", "lead", "architect"))
_YEARS_RE = re.compile(
    r"\b(\d{1,2})\s*(?:\+|plus)?\s*"
    r"(?:(?:-|–|—|to)\s*(\d{1,2})\s*)?"
    r"(?:years?|yrs?)\b",
    re.IGNORECASE,
)
_EXPERIENCE_CONTEXT_RE = re.compile(
    r"experience|experienced|required|requirement|minimum|at least|professional|industry",
    re.IGNORECASE,
)


_CLEARANCE_RE = re.compile(
    r"\b(?:ts\s*/\s*sci|top\s+secret|secret\s+clearance|public\s+trust|"
    r"(?:active|current|security|government|dod)\s+(?:security\s+)?clearance)\b",
    re.IGNORECASE,
)
_NO_CLEARANCE_RE = re.compile(
    r"\b(?:no|without)\s+(?:security\s+)?clearance\b|"
    r"\bclearance\s+(?:is\s+)?not\s+(?:required|needed)\b",
    re.IGNORECASE,
)


def excluded_word_reason(text: str, words: list[str] | tuple[str, ...] | None = None) -> str | None:
    haystack = text or ""
    for raw in words or []:
        word = str(raw).strip()
        if word and re.search(rf"\b{re.escape(word)}\b", haystack, re.IGNORECASE):
            return f"excluded: {word}"
    return None


def title_phrase_match(title: str, phrases: list[str] | tuple[str, ...] | None = None) -> str | None:
    haystack = title or ""
    for raw in phrases or []:
        phrase = str(raw).strip()
        if phrase and re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", haystack, re.IGNORECASE):
            return phrase
    return None


def excluded_title_reason(
    title: str, exclude_titles: list[str] | tuple[str, ...] | None = None
) -> str | None:
    match = title_phrase_match(title, exclude_titles)
    return f"excluded title: {match}" if match else None


def included_title_match(
    title: str, include_titles: list[str] | tuple[str, ...] | None = None
) -> str | None:
    return title_phrase_match(title, include_titles)


def allowed_required_years(resume_years: int | float | None, extra: int = 2) -> int:
    """Jobs may ask for this many years: resume experience plus a small buffer."""
    try:
        years = int(resume_years or 0)
    except (TypeError, ValueError):
        years = 0
    return max(0, years + extra)


def dice_rejection_reason(
    title: str,
    description: str = "",
    exclude_words: list[str] | tuple[str, ...] | None = None,
    max_required_years: int = 4,
    allowed_levels: list[str] | tuple[str, ...] | set[str] | None = None,
) -> str | None:
    text = f"{title or ''}\n{description or ''}"
    return (
        excluded_word_reason(text, exclude_words)
        or clearance_rejection_reason(text)
        or early_career_rejection_reason(title, description, max_required_years, allowed_levels)
    )


def clearance_rejection_reason(text: str) -> str | None:
    if not text or _NO_CLEARANCE_RE.search(text):
        return None
    return "requires security clearance" if _CLEARANCE_RE.search(text) else None


def early_career_rejection_reason(
    title: str,
    description: str = "",
    max_required_years: int = 4,
    allowed_levels: list[str] | tuple[str, ...] | set[str] | None = None,
) -> str | None:
    if not title:
        return None

    # When no level filter is requested (allowed_levels is None), skip level-based rejection
    # and only apply the years-experience check.
    if allowed_levels is not None:
        selected_levels = set(allowed_levels)
        for level, pattern in _TITLE_LEVEL_PATTERNS:
            if level not in _FILTERED_TITLE_LEVELS:
                continue
            if pattern.search(title) and level not in selected_levels:
                return f"{level.replace('_', ' ')} level not selected"

    searchable_text = f"{title}\n{description}"
    for match in _YEARS_RE.finditer(searchable_text):
        context_start = max(0, match.start() - 80)
        context_end = min(len(searchable_text), match.end() + 80)
        context = searchable_text[context_start:context_end]
        if not _EXPERIENCE_CONTEXT_RE.search(context):
            continue
        required_years = max(int(value) for value in match.groups() if value)
        if required_years > max_required_years:
            return f"requires {required_years} years (maximum {max_required_years})"

    return None
