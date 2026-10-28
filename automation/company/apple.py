"""
Apple careers automation — jobs.apple.com
==========================================
Apple has no public ATS (not Greenhouse/Lever/Workday) — it runs its own
account-based careers portal. All applicant data (resume, work history,
skills, EEO/work-auth answers) lives on the Apple ID account itself, so once
signed in, applying to a new role is just: submit resume -> confirm profile
-> confirm questions -> submit. No per-job form-filling is needed.

Listing uses Apple's real search API (reverse-engineered from the site's own
network calls). Applying requires a real signed-in browser session — the
first run will pause on Apple's sign-in page for the user to log in
(including 2FA) interactively; the session then persists in the browser
profile for all subsequent runs.
"""

import asyncio
import json
import time
import urllib.request
from pathlib import Path
from typing import Optional

from playwright.async_api import Page, BrowserContext

try:
    from apply_logger import log as _log
except ImportError:
    import sys as _sys
    _sys.path.insert(0, str(Path(__file__).parent.parent))
    from apply_logger import log as _log

SEARCH_URL = "https://jobs.apple.com/api/v1/search"

# "Software and Services" sub-teams (excludes Design, Sales, Retail, etc.)
_SOFTWARE_SUBTEAMS = [
    "AF", "CP", "CLD", "DSR", "GPUG", "ISTECH", "MCHLN", "COS",
    "PD", "SEC", "SQAT", "SC", "TS", "UEE", "VMAT", "WSFT",
]


def apple_list_jobs(location: str = "postLocation-USA") -> list[dict]:
    """Fetch all open Apple Software-and-Services jobs for the given location."""
    teams = [{"team": "teamsAndSubTeams-SFTWR", "subTeam": f"subTeam-{t}"}
             for t in _SOFTWARE_SUBTEAMS]
    all_jobs: list[dict] = []
    page = 1
    total = None
    while total is None or len(all_jobs) < total:
        body = json.dumps({
            "query": "",
            "filters": {"locations": [location], "teams": teams},
            "page": page,
            "locale": "en-us",
            "sort": "newest",
            "format": {"longDate": "MMMM D, YYYY", "mediumDate": "MMM D, YYYY"},
        }).encode("utf-8")
        req = urllib.request.Request(
            SEARCH_URL, data=body, method="POST",
            headers={"Content-Type": "application/json",
                     "User-Agent": "Mozilla/5.0 (compatible; JobBot/1.0)"},
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                data = json.loads(r.read().decode("utf-8"))["res"]
        except Exception as e:
            _log.err(f"apple_list_jobs page={page} failed", exc=e)
            break
        total = data.get("totalRecords", 0)
        results = data.get("searchResults", [])
        if not results:
            break
        for j in results:
            locs = j.get("locations") or [{}]
            loc0 = locs[0]
            all_jobs.append({
                "title":       j.get("postingTitle", ""),
                "location":    loc0.get("city") or loc0.get("name", ""),
                "url":         f"https://jobs.apple.com/en-us/details/{j.get('positionId')}/{j.get('transformedPostingTitle','')}",
                "id":          j.get("positionId", ""),
                "ats":         "apple",
                "posted_at":   j.get("postingDate", ""),
                "team":        (j.get("team") or {}).get("teamName", ""),
                "req_type":    j.get("type", ""),   # "REQ" (real opening) vs "PIPE" (talent pool)
                "description": "",  # Apple search results don't include full descriptions
            })
        page += 1
        if page > 100:
            break
    _log.ok(f"apple_list_jobs: {len(all_jobs)} jobs")
    return all_jobs


def filter_apple_jobs(
    jobs: list[dict],
    applied_urls: set[str],
    exclude_levels: tuple[str, ...] = ("senior", "staff", "principal"),
    exclude_terms: tuple[str, ...] = ("manager", "sales", "director", "intern"),
    real_reqs_only: bool = True,
) -> list[dict]:
    out = []
    seen_urls = set()
    for j in jobs:
        if j["url"] in applied_urls or j["url"] in seen_urls:
            continue
        if real_reqs_only and j.get("req_type") != "REQ":
            continue
        t = j["title"].lower()
        if "engineer" not in t:
            continue
        if any(term in t for term in exclude_terms):
            continue
        if any(f" {lvl} " in f" {t} " or t.startswith(lvl + " ") for lvl in exclude_levels):
            continue
        seen_urls.add(j["url"])
        out.append(j)
    return out


_SIGNIN_POLL_INTERVAL = 3
_SIGNIN_TIMEOUT = 600  # 10 minutes to complete Apple ID sign-in (incl. 2FA)


async def _wait_for_signin_if_needed(page: Page) -> bool:
    """If redirected to Apple's sign-in page, pause and poll until the user
    completes sign-in (including 2FA) in the visible browser window."""
    if "idmsa.apple.com" not in page.url:
        return True
    print("\n  [Apple Sign-In] Not signed in — please sign in (with 2FA if prompted) "
          "in the browser window now.", flush=True)
    waited = 0
    while "idmsa.apple.com" in page.url and waited < _SIGNIN_TIMEOUT:
        await asyncio.sleep(_SIGNIN_POLL_INTERVAL)
        waited += _SIGNIN_POLL_INTERVAL
        if waited % 30 == 0:
            print(f"  [Apple Sign-In] Still waiting... ({waited}s)", flush=True)
    if "idmsa.apple.com" in page.url:
        print("  [Apple Sign-In] Timed out waiting for sign-in.", flush=True)
        return False
    print("  [Apple Sign-In] Signed in — continuing.", flush=True)
    await asyncio.sleep(1.5)
    return True


async def _click_if_visible(page: Page, selector_or_text: str, by_text: bool = False,
                             timeout: int = 3000) -> bool:
    try:
        loc = page.get_by_text(selector_or_text, exact=False) if by_text else page.locator(selector_or_text)
        if await loc.count() > 0 and await loc.first.is_visible(timeout=timeout):
            await loc.first.click()
            return True
    except Exception:
        pass
    return False


def _clickable(page: Page, name: str, exact: bool = False):
    """Apple's CTAs are a mix of real <button> and <a role="link"> styled as
    buttons, and role-based queries are unreliable once signed in — a plain
    CSS text match on <a>/<button> is what actually works consistently."""
    if exact:
        yield page.locator("a, button").get_by_text(name, exact=True)
    else:
        esc = name.replace('"', '\\"')
        yield page.locator(f'a:has-text("{esc}"), button:has-text("{esc}")').first
    for role in ("button", "link"):
        yield page.get_by_role(role, name=name, exact=exact)
    yield page.get_by_text(name, exact=exact)


async def _click_cta(page: Page, name: str, exact: bool = False, timeout: int = 3000) -> bool:
    for loc in _clickable(page, name, exact=exact):
        try:
            if await loc.count() > 0 and await loc.first.is_visible(timeout=timeout):
                await loc.first.click()
                return True
        except Exception:
            continue
    return False


async def _open_to_profile_step(page: Page, job_url: str, job_title: str) -> str:
    """
    Semi-automation: navigate to the job, click Submit Resume, handle sign-in
    if needed, and advance through the one step confirmed to work reliably
    (Add Resume -> Continue). Stops on the Profile Information step for the
    human to take over — the step-2 "Continue" click is unreliable when
    scripted for reasons not yet diagnosed.
    """
    _log.fn("_open_to_profile_step", job_title=job_title)
    try:
        await page.goto(job_url, wait_until="domcontentloaded", timeout=30000)
        await asyncio.sleep(1.5)

        if not await _click_cta(page, "Submit Resume", exact=True, timeout=8000):
            return "error: Submit Resume control not found (role may be closed/removed)"
        await asyncio.sleep(2)

        if not await _wait_for_signin_if_needed(page):
            return "error: sign-in timed out"

        for _ in range(20):
            if "stepName=resume" in page.url or await page.get_by_text("Add Resume", exact=False).count() > 0:
                break
            await asyncio.sleep(0.5)
        await _click_cta(page, "Continue", exact=True, timeout=5000)
        await asyncio.sleep(2)

        if "resumeParsedinfo" in page.url or await page.get_by_text("Profile Information", exact=False).count() > 0:
            return "ready-for-manual"
        return f"error: unexpected state at {page.url}"
    except Exception as e:
        _log.err(f"_open_to_profile_step({job_title}) failed", exc=e)
        return f"error: {e}"


async def _fill_apple(page: Page, job_url: str, job_title: str) -> str:
    """
    Apply to one Apple job. All applicant data lives on the signed-in Apple ID
    account already, so this just walks the 4-step wizard, verifying nothing
    is unexpectedly blank, and submits.
    """
    _log.fn("_fill_apple", job_title=job_title)
    try:
        await page.goto(job_url, wait_until="domcontentloaded", timeout=30000)
        await asyncio.sleep(1.5)

        if not await _click_cta(page, "Submit Resume", exact=True, timeout=8000):
            return "error: Submit Resume control not found (role may be closed/removed)"
        await asyncio.sleep(2)

        if not await _wait_for_signin_if_needed(page):
            return "error: sign-in timed out"

        # ── Step 1: Add Resume ──────────────────────────────────────────────
        for _ in range(20):
            if "stepName=resume" in page.url or await page.get_by_text("Add Resume", exact=False).count() > 0:
                break
            await asyncio.sleep(0.5)
        await _click_cta(page, "Continue", exact=True, timeout=5000)
        await asyncio.sleep(2)

        # ── Step 2: Profile Information (choose to reuse existing profile) ──
        # Radio group name="profile-fill-option": #resumeOption ("Use my resume
        # to fill out my profile", default) vs #manualOption ("Skip, use my
        # existing profile details"). Clicking by visible text is unreliable —
        # the radio input itself intercepts pointer events — so check() it directly.
        manual_radio = page.locator("#manualOption")
        if await manual_radio.count() > 0:
            try:
                await manual_radio.check(timeout=3000)
            except Exception:
                await manual_radio.click(force=True, timeout=3000)
            await asyncio.sleep(0.5)
        await _click_cta(page, "Continue", exact=True, timeout=5000)
        await asyncio.sleep(2)

        # ── Step 3: Questions — verify nothing required is left blank ───────
        # (Account-level answers carry over; this is a safety check only.)
        unanswered = await page.evaluate("""
            () => {
                const groups = {};
                document.querySelectorAll('input[type="radio"]').forEach(r => {
                    groups[r.name] = groups[r.name] || false;
                    if (r.checked) groups[r.name] = true;
                });
                return Object.values(groups).filter(v => !v).length;
            }
        """)
        if unanswered:
            return f"error: {unanswered} unanswered required question(s) — needs manual review"
        await _click_cta(page, "Continue", exact=True, timeout=5000)
        await asyncio.sleep(2)

        # ── Step 4: Review & Submit ──────────────────────────────────────────
        submitted = False
        for _ in range(10):
            if await _click_cta(page, "Submit", exact=True, timeout=1000):
                submitted = True
                break
            await asyncio.sleep(0.5)
        if not submitted:
            return "error: final Submit control not found"
        await asyncio.sleep(2.5)

        thanks = page.get_by_text("Thanks,", exact=False)
        if await thanks.count() > 0:
            return "applied"
        return "error: no confirmation text after submit"

    except Exception as e:
        _log.err(f"_fill_apple({job_title}) failed", exc=e)
        return f"error: {e}"
