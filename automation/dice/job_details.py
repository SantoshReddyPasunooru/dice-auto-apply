"""Job-page details (company, location, work type) and the per-application log
the dashboard's Dice session view reads."""
import json
from datetime import datetime
from pathlib import Path

DETAILS_FILE = "dice_applications.jsonl"

_WORK_TYPE_WORDS = (
    ("hybrid", "Hybrid"),
    ("remote", "Remote"),
    ("on-site", "Onsite"),
    ("onsite", "Onsite"),
    ("on site", "Onsite"),
    ("in office", "Onsite"),
    ("in-office", "Onsite"),
)

# Dice job pages expose a JSON-LD JobPosting plus a location-type badge in the header.
JOB_DETAILS_JS = """
() => {
    const q = (id) => document.querySelector(`[data-testid="${id}"], [data-cy="${id}"]`);
    let data = {};
    try { data = JSON.parse(q('jobDetailStructuredData')?.textContent || '{}'); } catch (e) {}
    const place = Array.isArray(data.jobLocation) ? data.jobLocation[0] : data.jobLocation;
    const address = (place && place.address) || {};
    const header = q('job-detail-header-card');
    const headerLocation = header
        ? ([...header.querySelectorAll('span')].map((s) => s.textContent.split('•')[0].trim())
            .find((t) => /, [A-Z]{2}\\b/.test(t) && t.length < 80) || '')
        : '';
    return {
        company: (data.hiringOrganization && data.hiringOrganization.name) || '',
        address: [address.addressLocality, address.addressRegion, address.addressCountry].filter(Boolean).join(', '),
        header_location: headerLocation,
        badge: (q('locationTypeBadge')?.textContent || '').trim(),
        location_type: data.jobLocationType || '',
    };
}
"""


def _match_work_type(text: str) -> str | None:
    lowered = (text or "").lower()
    for word, label in _WORK_TYPE_WORDS:
        if word in lowered:
            return label
    return None


def work_type_from(badge: str, location_type: str = "", location: str = "") -> str:
    """Badge text is authoritative; descriptions often say "remote" for on-site roles."""
    return (
        _match_work_type(badge)
        or ("Remote" if (location_type or "").upper() == "TELECOMMUTE" else None)
        or _match_work_type(location)
        or "Unknown"
    )


def details_from_page_data(data: dict | None) -> dict:
    data = data or {}
    location = data.get("address") or data.get("header_location") or ""
    work_type = work_type_from(data.get("badge", ""), data.get("location_type", ""), location)
    if not location and work_type == "Remote":
        location = "Remote"
    return {"company": data.get("company", ""), "location": location, "work_type": work_type}


async def read_job_details(page) -> dict:
    try:
        data = await page.evaluate(JOB_DETAILS_JS)
    except Exception:
        data = None
    return details_from_page_data(data)


def append_application(session_dir: Path, record: dict) -> None:
    entry = {"applied_at": datetime.now().astimezone().isoformat(timespec="seconds"), **record}
    with open(Path(session_dir) / DETAILS_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry) + "\n")
