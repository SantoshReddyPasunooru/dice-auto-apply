"""Phase 1 — Open a job page, extract plain text, then use Ollama to isolate the JD."""
from __future__ import annotations

import json
import os
import re
import urllib.request


# ── Plain-text extraction from ARIA snapshot ─────────────────────────────────

# ARIA role keywords that appear at the start of a line (playwright-cli format)
_ROLE_STRIP_RE = re.compile(
    r'^(?:document|navigation|main|banner|contentinfo|complementary|region|'
    r'article|section|aside|header|footer|form|list|listitem|group|'
    r'button|link|img|figure|separator|status|alert|dialog|'
    r'textbox|combobox|checkbox|radio|searchbox|spinbutton|slider|'
    r'tablist|tab|tabpanel|tree|treeitem|grid|row|cell|'
    r'heading|paragraph|text|generic)\s*',
    re.IGNORECASE,
)


def _aria_to_plain_text(snapshot: str) -> str:
    """Strip ARIA markup from a playwright-cli snapshot, return readable text.

    The playwright-cli ARIA format mixes two styles:
      • ``- role "label" [ref=eN]:``   — form controls (text in quotes)
      • ``- role [ref=eN]:``           — structural nodes
      •   plain text indented below a structural node

    We strip all the markup and keep only lines that contain real words.
    """
    out: list[str] = []
    seen: set[str] = set()

    for raw in snapshot.splitlines():
        line = raw.strip()
        if not line:
            continue

        # Remove leading "- " list marker
        line = re.sub(r'^-\s*', '', line)

        # Remove attribute blocks: [ref=...], [level=N], [cursor=...], etc.
        line = re.sub(r'\s*\[[^\]]*\]', '', line)

        # Remove /url: href values
        line = re.sub(r'/url:\s*\S+', '', line)

        # Strip ARIA role keyword at the very start of the remaining text
        line = _ROLE_STRIP_RE.sub('', line)

        # Remove trailing colon left by "role:" patterns
        line = line.rstrip(':').strip()

        # Remove surrounding quotes
        line = line.strip('"').strip()

        # Keep only lines that have real words, are not too short, not duplicates
        if len(line) < 3 or not re.search(r'[a-zA-Z]', line):
            continue
        if line in seen:
            continue
        seen.add(line)
        out.append(line)

    return '\n'.join(out)


# ── LLM extraction via local Ollama ──────────────────────────────────────────

_OLLAMA_URL = "http://localhost:11434/api/generate"
_OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "gemma2:2b")


def _llm_extract_jd(plain_text: str) -> str:
    """Ask local Ollama to extract a structured job summary for customer filtering.

    Returns the extracted text, or empty string if Ollama is unavailable.
    """
    # Truncate to avoid token overflow (~8 000 chars ≈ 2 000 tokens)
    trimmed = plain_text[:8000]

    prompt = (
        "You are a job-posting analyst. From the page text below, extract and "
        "organise ALL of the following sections that exist in the posting. "
        "Use these exact section headers and omit any section that has no content.\n\n"
        "## Role Overview\n"
        "A 2-4 sentence summary of what the role is and what team/product it supports.\n\n"
        "## Responsibilities\n"
        "Bullet-point list of what the person will do day-to-day.\n\n"
        "## Required Skills & Experience\n"
        "Bullet-point list of must-have skills, technologies, years of experience, "
        "and any hard requirements (e.g. security clearance, specific certifications).\n\n"
        "## Preferred / Nice-to-Have\n"
        "Bullet-point list of preferred but not mandatory skills or experience.\n\n"
        "## Education\n"
        "Required or preferred degree / field of study.\n\n"
        "## Location & Work Mode\n"
        "Office location, remote/hybrid/onsite policy, relocation requirement.\n\n"
        "## Work Authorization\n"
        "Whether sponsorship is offered, citizenship/visa restrictions if any.\n\n"
        "## Compensation\n"
        "Salary range or 'Not specified' if absent.\n\n"
        "Rules:\n"
        "- Do NOT include navigation links, cookie banners, footer text, "
        "company awards, or equal-opportunity boilerplate.\n"
        "- Keep bullet points concise (one line each).\n"
        "- Do not add any preamble before the first section header.\n\n"
        f"PAGE TEXT:\n{trimmed}"
    )

    payload = json.dumps({
        "model":  _OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
        "options": {"temperature": 0.1, "num_predict": 1500},
    }).encode()

    req = urllib.request.Request(
        _OLLAMA_URL,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read())
            return data.get("response", "").strip()
    except Exception:
        return ""


# ── Regex fallback: find JD section by heading keywords ──────────────────────

_JD_START_RE = re.compile(
    r'^\s*(?:job\s+description|about\s+the\s+(?:role|job|position)|'
    r'the\s+role|role\s+overview|position\s+overview|job\s+overview|'
    r'about\s+this\s+(?:role|job|opportunity)|what\s+you.ll\s+do|'
    r'what\s+we.re\s+looking\s+for|overview)\s*$',
    re.IGNORECASE,
)

_JD_STOP_RE = re.compile(
    r'^\s*(?:qualifications?|requirements?|what\s+you.(?:ll\s+need|re\s+bringing)|'
    r'(?:minimum\s+)?(?:required\s+)?(?:skills|experience|education)|'
    r'basic\s+qualifications?|preferred\s+qualifications?|'
    r'benefits?|compensation|equal\s+opportunity|how\s+to\s+apply|'
    r'about\s+(?:us|the\s+company|fico)|who\s+we\s+are)\s*$',
    re.IGNORECASE,
)


def _regex_extract_jd(plain_text: str) -> str:
    """Fallback: pull out the JD section between known heading markers."""
    lines = plain_text.splitlines()
    jd: list[str] = []
    in_jd = False
    for line in lines:
        if not in_jd:
            if _JD_START_RE.match(line):
                in_jd = True
            continue
        if _JD_STOP_RE.match(line) and len(line) < 80:
            break
        jd.append(line)
    return '\n'.join(jd)


# ── Public API ────────────────────────────────────────────────────────────────

def fetch_page(actor, url: str) -> dict:
    """Open *url* headlessly and return cleaned plain text only (no LLM).

    Returns::

        {
            "status":    "ok" | "error",
            "url":       str,
            "title":     str,
            "full_text": str,
            "error":     str,
        }
    """
    try:
        page = actor.open(url, headed=False)
    except Exception as exc:
        return {"status": "error", "url": url, "title": "", "full_text": "", "error": str(exc)}

    snapshot  = page.get("body") or ""
    full_text = _aria_to_plain_text(snapshot)

    return {
        "status":    "ok",
        "url":       page.get("url") or url,
        "title":     page.get("title") or "",
        "full_text": full_text,
        "error":     "",
    }


def fetch_jd(actor, url: str) -> dict:
    """Open *url* headlessly, scrape text, use Ollama to extract the JD section.

    Returns::

        {
            "status":    "ok" | "error",
            "url":       str,       # final URL after redirects
            "title":     str,       # page <title>
            "full_text": str,       # all readable text (ARIA noise stripped)
            "jd_text":   str,       # LLM-extracted job-description section
            "error":     str,       # non-empty on failure
        }
    """
    try:
        page = actor.open(url, headed=False)
    except Exception as exc:
        return {"status": "error", "url": url, "title": "", "full_text": "",
                "jd_text": "", "error": str(exc)}

    snapshot  = page.get("body") or ""
    full_text = _aria_to_plain_text(snapshot)

    # Try LLM first; fall back to regex section detector; then all text
    jd_text = (
        _llm_extract_jd(full_text)
        or _regex_extract_jd(full_text)
        or full_text
    )

    return {
        "status":    "ok",
        "url":       page.get("url") or url,
        "title":     page.get("title") or "",
        "full_text": full_text,
        "jd_text":   jd_text,
        "error":     "",
    }
