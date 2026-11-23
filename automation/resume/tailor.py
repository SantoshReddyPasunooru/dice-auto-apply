#!/usr/bin/env python3
"""
Resume Tailor — generates a JD-tailored resume (.docx + .pdf) from the master
resume template, using a local Ollama model to write the summary, skills,
current-role title, a competitor "current employer" persona, and bullets.

Two-step flow (mirrors the pause-before-submit pattern used elsewhere in this
project): `preview()` only calls the LLM and returns editable fields; nothing
is written to disk until `finalize()` is called with the (possibly edited)
fields.
"""

import json
import os
import re
import subprocess
import urllib.request
from pathlib import Path
from automation.shared.paths import DATA_DIR

import docx

try:
    from automation.shared.apply_logger import log as _log
except ImportError:
    class _NullLog:
        def __getattr__(self, _):
            return lambda *a, **k: None
    _log = _NullLog()

# ── Config ───────────────────────────────────────────────────────────────────

DESKTOP_ROOT = Path(
    os.environ.get(
        "RESUME_TAILOR_ROOT",
        "/Users/santoshreddypasunooru/Desktop/Santosh Fulltimes Folder",
    )
)
MASTER_RESUME_PATH = Path(
    os.environ.get(
        "RESUME_TAILOR_MASTER",
        str(DESKTOP_ROOT / "T-Mobile" / "SantoshReddyP_Resume.docx"),
    )
)
HISTORY_JSON = DATA_DIR / "resume_tailor_history.json"

OLLAMA_URL   = "http://localhost:11434/api/generate"
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5-coder:7b")

RESUME_FILENAME = "SantoshReddyP_Resume.docx"


# ── Employer-name history (seeds the "client name" filter/autocomplete) ────

def _scan_existing_employers() -> dict:
    """One-time scan of already-tailored resumes to seed the employer history."""
    found = {}
    pat = re.compile(r"^(.+?)\s*\|\s*(.+?)\t")
    if not DESKTOP_ROOT.exists():
        return found
    for docx_path in DESKTOP_ROOT.glob("**/" + RESUME_FILENAME):
        if docx_path.name.startswith("~$"):
            continue
        try:
            d = docx.Document(str(docx_path))
            paras = [p.text for p in d.paragraphs if p.text.strip()]
            for i, line in enumerate(paras):
                if line.strip().upper().startswith("PROFESSIONAL EXPERIENCE"):
                    if i + 1 < len(paras):
                        m = pat.match(paras[i + 1])
                        if m:
                            company_folder = docx_path.parent.relative_to(DESKTOP_ROOT).parts[0]
                            found[company_folder] = m.group(2).strip()
                    break
        except Exception:
            continue
    return found


def load_history() -> dict:
    if HISTORY_JSON.exists():
        try:
            return json.loads(HISTORY_JSON.read_text())
        except Exception:
            pass
    # First run: seed from existing folder scan so the filter isn't empty.
    seeded = _scan_existing_employers()
    save_history(seeded)
    return seeded


def save_history(history: dict) -> None:
    HISTORY_JSON.write_text(json.dumps(history, indent=2, sort_keys=True))


def known_employer_names() -> list:
    history = load_history()
    names = sorted(set(history.values()))
    return names


# ── Ollama structured generation ────────────────────────────────────────────

def _ollama_json(prompt: str, num_predict: int = 700, temperature: float = 0.4,
                  max_retries: int = 3) -> dict:
    payload = json.dumps({
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
        "format": "json",
        "options": {"temperature": temperature, "num_predict": num_predict},
    }).encode()

    for attempt in range(1, max_retries + 1):
        try:
            req = urllib.request.Request(
                OLLAMA_URL, data=payload,
                headers={"Content-Type": "application/json"}, method="POST",
            )
            with urllib.request.urlopen(req, timeout=90) as r:
                resp = json.loads(r.read())
            raw = resp.get("response", "").strip()
            raw = re.sub(r"^```(json)?|```$", "", raw.strip(), flags=re.MULTILINE).strip()
            m = re.search(r"\{.*\}", raw, re.DOTALL)
            if m:
                return json.loads(m.group(0))
        except Exception as e:
            _log.warn(f"[resume_tailor] Ollama attempt {attempt} failed: {e}")
    return {}


def _build_prompt(target_company: str, job_title_hint: str, jd_text: str,
                   client_name_override: str | None, known_employers: list) -> str:
    known_str = ", ".join(known_employers[:40]) if known_employers else "(none yet)"
    client_instruction = (
        f'Use exactly this current employer: "{client_name_override}".'
        if client_name_override else
        "Pick a real, well-known DIRECT COMPETITOR of the target company as the "
        '"current employer" persona (e.g. if target is Airbnb, pick Vrbo; if '
        "target is Bank of America, pick Citi; if target is Uber, pick Lyft). "
        "If there is no obvious direct competitor, fall back to a strong, "
        'generic, prestigious tech company (e.g. "Google"). '
        'NEVER pick "Amazon" or "TCS iON" — those are the candidate\'s own real '
        "past employers already listed elsewhere on this resume, so reusing them "
        "as the current-employer persona would create a contradiction. "
        f"Companies already used for other applications (avoid repeating unless "
        f"it is genuinely the best fit): {known_str}."
    )

    return f"""You are tailoring a software/AI engineer's resume for a specific job posting.

REAL BACKGROUND (do not contradict — the candidate genuinely has this experience):
- AI Engineer, Amazon (Aug 2023 - Nov 2025): Python data pipelines, scikit-learn
  classification/regression models, feature engineering, Docker/Git/CI/CD, AWS.
- Machine Learning Engineer, TCS iON (Aug 2020 - Apr 2022): Python/pandas/NumPy/SQL
  data prep, scikit-learn models, Git, Jenkins, Linux.
- M.S. Computer Science, UNC Charlotte.
- Core skills: Python, Java, SQL, AWS, Docker, Kubernetes, REST APIs, microservices,
  CI/CD, machine learning, NLP, agentic AI / RAG, FastAPI, Git.

TARGET COMPANY (the job being applied to): {target_company}
JOB TITLE HINT (may be blank): {job_title_hint or "(not given, infer from JD)"}

JOB DESCRIPTION:
{jd_text[:6000]}

TASK: Reframe the candidate's real background above using this JD's language,
keywords, and priorities. Do not invent unrelated experience (e.g. don't claim
mobile/iOS work for a backend JD) — adapt emphasis and terminology, don't fabricate
a different history. {client_instruction}

STRICT RULES:
- The candidate is an individual contributor. Never claim people-management,
  "led a team", "managed engineers", or direct-report responsibilities.
- Do NOT copy sentences or distinctive phrases from the job description
  verbatim. Rewrite in your own words, grounded in the REAL BACKGROUND above,
  using the JD's keywords/terminology where genuinely applicable.
- Every skill listed across skills_ai, skills_cloud, and skills_engineering
  must be DISTINCT — no item may appear more than once across all three lists.
- Every bullet must describe something plausible given the REAL BACKGROUND
  (data pipelines, ML models, APIs/microservices, MLOps, testing, cloud
  deployment) — do not invent a different job function entirely.

Reply with ONLY a JSON object, no other text, with exactly these fields:
{{
  "client_name": "the current-employer company name",
  "role_title": "1-4 word job title for the current role, matching the JD's title/level",
  "summary": "1 paragraph, 35-55 words, third-person-omitted professional summary",
  "skills_ai": "comma-separated skills list for a 'Languages and AI' line, 8-14 items",
  "skills_cloud": "comma-separated skills list for a 'Cloud and Delivery' line, 6-10 items",
  "skills_engineering": "comma-separated skills list for an 'Engineering' line, 6-10 items",
  "bullets": ["bullet 1", "bullet 2", "bullet 3", "bullet 4", "bullet 5"]
}}
Each bullet must be one sentence, 20-35 words, starting with an action verb,
describing current-role work tailored to the JD. Exactly 5 bullets."""


def preview(target_company: str, jd_text: str, job_title_hint: str = "",
            client_name_override: str | None = None) -> dict:
    """Call the LLM only; returns editable fields, writes nothing to disk."""
    known = known_employer_names()
    prompt = _build_prompt(target_company, job_title_hint, jd_text,
                            client_name_override, known)
    result = _ollama_json(prompt)

    client_name = result.get("client_name") or client_name_override or "Google"
    if client_name.strip().lower() in ("amazon", "tcs ion", "tcs-ion", "tcsion"):
        client_name = client_name_override or "Google"  # never collide with real past employers

    fields = {
        "target_company": target_company,
        "client_name": client_name,
        "role_title": result.get("role_title") or job_title_hint or "Software Engineer",
        "summary": result.get("summary", ""),
        "skills_ai": result.get("skills_ai", ""),
        "skills_cloud": result.get("skills_cloud", ""),
        "skills_engineering": result.get("skills_engineering", ""),
        "bullets": (result.get("bullets") or [])[:5],
        "ok": bool(result),
    }
    while len(fields["bullets"]) < 5:
        fields["bullets"].append("")
    return fields


# ── docx generation ─────────────────────────────────────────────────────────

def _replace_para_text(para, new_text: str) -> None:
    """Set a paragraph's visible text to new_text, keeping the first run's
    formatting (bold/italic/etc.) and clearing any extra runs."""
    if not para.runs:
        para.add_run(new_text)
        return
    para.runs[0].text = new_text
    for r in para.runs[1:]:
        r.text = ""


def _find_heading_index(paragraphs, heading_text: str) -> int:
    for i, p in enumerate(paragraphs):
        if p.style.name.startswith("Heading") and p.text.strip().upper() == heading_text.upper():
            return i
    raise ValueError(f"Could not find heading {heading_text!r} in master resume")


def _sanitize_folder_name(name: str) -> str:
    return re.sub(r"[\/:]", "-", name).strip()


def finalize(fields: dict, output_subfolder: str | None = None,
             master_resume_path: str | None = None) -> dict:
    """Write the (possibly user-edited) fields into a fresh copy of the master
    resume, save as .docx, convert to .pdf, log the employer choice."""
    master_path = Path(master_resume_path) if master_resume_path else MASTER_RESUME_PATH
    if not master_path.exists():
        raise FileNotFoundError(f"Master resume not found: {master_path}")

    d = docx.Document(str(master_path))
    paragraphs = d.paragraphs

    # PROFESSIONAL SUMMARY
    idx = _find_heading_index(paragraphs, "PROFESSIONAL SUMMARY")
    _replace_para_text(paragraphs[idx + 1], fields["summary"])

    # TECHNICAL SKILLS — 3 lines, each "<bold label>: <tailored list>"
    idx = _find_heading_index(paragraphs, "TECHNICAL SKILLS")
    skill_lines = [fields["skills_ai"], fields["skills_cloud"], fields["skills_engineering"]]
    for offset, skills_text in enumerate(skill_lines, start=1):
        p = paragraphs[idx + offset]
        if len(p.runs) >= 2:
            p.runs[1].text = skills_text
            for r in p.runs[2:]:
                r.text = ""
        else:
            _replace_para_text(p, skills_text)

    # PROFESSIONAL EXPERIENCE — current role title/employer + 5 bullets
    idx = _find_heading_index(paragraphs, "PROFESSIONAL EXPERIENCE")
    role_para = paragraphs[idx + 1]
    if role_para.runs:
        role_para.runs[0].text = f"{fields['role_title']} | {fields['client_name']}"
    bullets = [b for b in fields["bullets"] if b.strip()][:5]
    bullet_start = idx + 2
    for offset in range(5):
        p = paragraphs[bullet_start + offset]
        text = bullets[offset] if offset < len(bullets) else ""
        _replace_para_text(p, text)

    # ── Save ──
    company_folder = _sanitize_folder_name(fields["target_company"])
    out_dir = DESKTOP_ROOT / company_folder
    if output_subfolder:
        out_dir = out_dir / _sanitize_folder_name(output_subfolder)
    out_dir.mkdir(parents=True, exist_ok=True)

    docx_path = out_dir / RESUME_FILENAME
    d.save(str(docx_path))

    pdf_path = out_dir / RESUME_FILENAME.replace(".docx", ".pdf")
    try:
        subprocess.run(
            ["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(out_dir), str(docx_path)],
            check=True, capture_output=True, timeout=60,
        )
    except Exception as e:
        _log.warn(f"[resume_tailor] PDF conversion failed: {e}")
        pdf_path = None

    history = load_history()
    history[company_folder if not output_subfolder else f"{company_folder}/{output_subfolder}"] = fields["client_name"]
    save_history(history)

    return {
        "docx_path": str(docx_path),
        "pdf_path": str(pdf_path) if pdf_path and Path(pdf_path).exists() else None,
        "client_name": fields["client_name"],
        "role_title": fields["role_title"],
    }
