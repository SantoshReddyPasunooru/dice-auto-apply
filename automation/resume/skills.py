"""
Resume Skills Extraction
========================
Reads a resume file (.docx or .pdf) and asks the local LLM to extract the
core technologies/skills/keywords actually on it — so outreach can match job
posts against what the candidate genuinely has instead of a manually typed
keyword like "React".

Usage:
    from automation.resume.skills import get_resume_keywords, resume_match_score
    keywords = get_resume_keywords(Path("/path/to/resume.docx"))
    score    = resume_match_score(keywords, job_required_skills)
"""

import json
import re
from pathlib import Path

OLLAMA_MODEL = "gemma2:2b"

# path -> (mtime, keywords) — re-extracting on every post would be slow and
# pointless since the resume doesn't change mid-run.
_CACHE: dict[str, tuple[float, list[str]]] = {}


def _read_docx_text(path: Path) -> str:
    import docx
    d = docx.Document(str(path))
    parts = [p.text for p in d.paragraphs if p.text.strip()]
    for table in d.tables:
        for row in table.rows:
            for cell in row.cells:
                if cell.text.strip():
                    parts.append(cell.text)
    return "\n".join(parts)


def _read_pdf_text(path: Path) -> str:
    import pdfplumber
    parts = []
    with pdfplumber.open(str(path)) as pdf:
        for page in pdf.pages:
            text = page.extract_text() or ""
            if text.strip():
                parts.append(text)
    return "\n".join(parts)


def _read_resume_text(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".docx":
        return _read_docx_text(path)
    if suffix == ".pdf":
        return _read_pdf_text(path)
    raise ValueError(f"Unsupported resume format: {suffix}")


def _extract_keywords_sync(resume_text: str) -> list[str]:
    import ollama
    resp = ollama.chat(model=OLLAMA_MODEL, messages=[{
        "role": "user",
        "content": (
            "Extract the core technical skills, technologies, frameworks, "
            "programming languages, and tools explicitly mentioned in this "
            "resume. Reply with ONLY a valid JSON array of short strings, no "
            'markdown, e.g. ["React","Python","AWS","Kubernetes"]. '
            "Max 40 items. Do not include soft skills, job titles, or company "
            "names — only concrete technical skills/technologies.\n\n"
            f"RESUME:\n{resume_text[:4000]}"
        ),
    }], options={"temperature": 0})
    raw = resp.message.content.strip()
    raw = re.sub(r"^```[a-z]*\s*", "", raw, flags=re.MULTILINE)
    raw = re.sub(r"```$", "", raw, flags=re.MULTILINE).strip()
    data = json.loads(raw)
    if not isinstance(data, list):
        return []
    seen_lower: set[str] = set()
    deduped: list[str] = []
    for k in data:
        k = str(k).strip()
        if k and k.lower() not in seen_lower:
            seen_lower.add(k.lower())
            deduped.append(k)
    return deduped


def get_resume_keywords(resume_path: Path | str | None,
                        force_refresh: bool = False) -> list[str]:
    """
    Returns the resume's core skill/technology list, cached per (path, mtime)
    so repeated calls during one outreach run don't re-hit the LLM. Returns
    [] (never raises) if the resume is missing or can't be parsed — callers
    should treat an empty list as "no resume-based filtering available".
    """
    if not resume_path:
        return []
    resume_path = Path(resume_path)
    if not resume_path.exists():
        return []

    mtime = resume_path.stat().st_mtime
    cache_key = str(resume_path)
    cached = _CACHE.get(cache_key)
    if cached and cached[0] == mtime and not force_refresh:
        return cached[1]

    try:
        text = _read_resume_text(resume_path)
        keywords = _extract_keywords_sync(text)
    except Exception as e:
        print(f"  [ResumeSkills] Error extracting from {resume_path.name}: {e}")
        keywords = []

    if keywords:
        _CACHE[cache_key] = (mtime, keywords)
    return keywords


TECH_SKILLS = tuple(sorted((
    "ibm filenet", "filenet apis", "filenet sweep", "filenet", "appdynamics",
    "github actions", "generative ai", "machine learning", "langchain",
    "spring boot", "next.js", "node.js", "postgresql", "mongodb",
    "kubernetes", "prometheus", "grafana", "servicenow", "confluence",
    "typescript", "javascript", "fastapi", "splunk", "python", "java",
    "react", "docker", "aws", "sql", "etl", "mcp", "llm", "rag",
    "jira", "appd",
), key=len, reverse=True))


def mentioned_skills(text: str, lexicon: tuple[str, ...] | list[str] = TECH_SKILLS) -> list[str]:
    haystack = text or ""
    found: list[str] = []
    for phrase in lexicon:
        if phrase and re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", haystack, re.IGNORECASE):
            if phrase.lower() not in {item.lower() for item in found}:
                found.append(phrase)
    return found


def ats_score(resume_text: str, title: str, description: str = "") -> float | None:
    resume_skills = mentioned_skills(resume_text)
    job_skills = mentioned_skills(f"{title or ''}\n{description or ''}")
    if not resume_skills or not job_skills:
        return None
    return resume_match_score(resume_skills, job_skills)


def ats_rejection_reason(
    resume_text: str,
    title: str,
    description: str = "",
    min_ats: float = 0.70,
) -> str | None:
    score = ats_score(resume_text, title, description)
    if score is None:
        return None
    if score <= min_ats:
        return f"low ATS ({score:.2f} vs {min_ats:.2f})"
    return None


def resume_match_score(resume_keywords: list[str], job_skills: list[str]) -> float:
    """
    Fraction of the JOB's required skills that the resume actually covers —
    "you meet N% of what this role is asking for". Not the reverse (fraction
    of the resume's broad skillset mentioned in one short job post), which
    would almost never clear a 60% bar since posts are short and resumes broad.

    Returns 0.0 if job_skills is empty (can't score a fit against nothing).
    """
    if not job_skills:
        return 0.0
    resume_lower = {k.strip().lower() for k in resume_keywords if k.strip()}
    if not resume_lower:
        return 0.0
    job_lower = [k.strip().lower() for k in job_skills if k.strip()]
    if not job_lower:
        return 0.0
    matched = sum(1 for jk in job_lower if jk in resume_lower)
    return matched / len(job_lower)
