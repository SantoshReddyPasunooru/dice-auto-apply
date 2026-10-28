"""
Oracle Cloud HCM "Candidate Experience" automation (American Express and any
other company on the same platform — this is Oracle's own product, not
company-specific).

No account needed: email + one-time code, then a 4-page form (Personal Info
-> Education/Experience -> Application Questions -> EEO/E-Signature). Listing
uses Oracle's real REST API (recruitingCEJobRequisitions) — no browser needed
for that part.
"""

import asyncio
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.async_api import Page

try:
    from apply_logger import log as _log
except ImportError:
    import sys as _sys
    _sys.path.insert(0, str(Path(__file__).parent.parent))
    from apply_logger import log as _log

BASE_URL = "https://egug.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1"
API_URL = "https://egug.fa.us2.oraclecloud.com/hcmRestApi/resources/latest/recruitingCEJobRequisitions"


def oracle_list_jobs(keywords: list[str]) -> list[dict]:
    """Fetch open US jobs from Amex's Oracle HCM board across several keyword searches."""
    all_reqs: dict[str, dict] = {}
    for kw in keywords:
        offset = 0
        while True:
            finder = (
                f"findReqs;siteNumber=CX_1,facetsList=LOCATIONS,limit=100,offset={offset},"
                f"keyword=%22{urllib.parse.quote(kw)}%22,sortBy=RELEVANCY"
            )
            url = f"{API_URL}?onlyData=true&expand=requisitionList.workLocation&finder={finder}"
            req = urllib.request.Request(
                url, headers={"User-Agent": "Mozilla/5.0 (compatible; JobBot/1.0)",
                              "Accept": "application/json"},
            )
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    data = json.loads(r.read().decode("utf-8"))
            except Exception as e:
                _log.err(f"oracle_list_jobs kw={kw!r} offset={offset} failed", exc=e)
                break
            item = (data.get("items") or [{}])[0]
            reqs = item.get("requisitionList", [])
            for rr in reqs:
                all_reqs[rr["Id"]] = rr
            total = item.get("TotalJobsCount", 0)
            offset += len(reqs)
            if offset >= total or not reqs:
                break
    jobs = []
    for rid, r in all_reqs.items():
        jobs.append({
            "title":     r.get("Title", ""),
            "location":  r.get("PrimaryLocation", ""),
            "country":   r.get("PrimaryLocationCountry", ""),
            "url":       f"{BASE_URL}/jobs/preview/{rid}",
            "id":        rid,
            "ats":       "oracle_hcm",
            "posted_at": r.get("PostedDate", ""),
        })
    _log.ok(f"oracle_list_jobs: {len(jobs)} unique jobs")
    return jobs


def filter_oracle_jobs(
    jobs: list[dict],
    applied_urls: set[str],
    exclude_terms: tuple[str, ...] = ("manager", "director", "campus", "intern",
                                       "undergraduate", "vice president"),
) -> list[dict]:
    out = []
    for j in jobs:
        if j["url"] in applied_urls:
            continue
        if j.get("country") != "US":
            continue
        t = j["title"].lower()
        if "engineer" not in t:
            continue
        if any(term in t for term in exclude_terms):
            continue
        out.append(j)
    return out


# ── Application-question answer bank ─────────────────────────────────────────
# (pattern, answer) — checked in order, first match wins. These are Amex's
# standard EEO/compliance questions (same set across US reqs on this board).
_QA_BANK: list[tuple[str, str]] = [
    (r"18 years old or over", "Yes"),
    (r"negotiation of a government contract", "No"),
    (r"Federal, State or Local Government Agency", "No"),
    (r"require employment sponsorship", "Yes"),
    (r"legally authorized to work", "Yes"),
    (r"furnish proof of age", "Yes"),
    (r"obvious competitors of American Express", "No"),
    (r"been a partner, principal, shareholder or employee of PricewaterhouseCoopers", "No"),
    (r"aware of any other information.*PricewaterhouseCoopers", "No"),
    (r"works at American Express\??\s*$", "No"),
    (r"subsidiary Accertify", "No"),
    (r"prominent government position", "No"),
    (r"hired at any time in the past for a position with American Express", "No"),
    (r"Prominent Government Official in\s*(the)?\s*last 5 years", "No"),
    (r"ever been offered a position at American Express", "No"),
    (r"additional paid or unpaid work", "No"),
    (r"Do you have a relationship with PricewaterhouseCoopers", "No"),
    (r"close family member.*PricewaterhouseCoopers", "No"),
    (r"worked for American Express, whether as a permanent or contract employee", "No"),
    (r"restrictive covenants", "No"),
]


def _answer_for_question(question: str) -> str | None:
    for pattern, answer in _QA_BANK:
        if re.search(pattern, question, re.IGNORECASE):
            return answer
    return None


_DEBUG_DIR = Path("/private/tmp/claude-501/-Users-santoshreddypasunooru/2256818f-6f03-479c-8d4a-38399ebf85ff/scratchpad/oracle_debug")


async def _dump_debug(page: Page, tag: str):
    try:
        _DEBUG_DIR.mkdir(parents=True, exist_ok=True)
        import time
        stamp = int(time.time())
        png = _DEBUG_DIR / f"{tag}_{stamp}.png"
        html = _DEBUG_DIR / f"{tag}_{stamp}.html"
        await page.screenshot(path=str(png), full_page=True)
        html.write_text(await page.content())
        print(f"    [debug] dumped {png} and {html}", flush=True)
    except Exception as e:
        print(f"    [debug] dump failed: {e}", flush=True)


def _clickable(page: Page, name: str, exact: bool = False):
    if exact:
        yield page.locator("a, button").get_by_text(name, exact=True)
    else:
        esc = name.replace('"', '\\"')
        yield page.locator(f'a:has-text("{esc}"), button:has-text("{esc}")').first
    for role in ("button", "link"):
        yield page.get_by_role(role, name=name, exact=exact)
    yield page.get_by_text(name, exact=exact)


async def _click_cta(page: Page, name: str, exact: bool = False, timeout: int = 5000) -> bool:
    for loc in _clickable(page, name, exact=exact):
        try:
            if await loc.count() > 0 and await loc.first.is_visible(timeout=timeout):
                await loc.first.click()
                return True
        except Exception:
            continue
    return False


_CODE_POLL_INTERVAL = 3
_CODE_WAIT_TIMEOUT = 90


async def _handle_email_and_otp(page: Page, email: str, gmail_fetch_code) -> str | None:
    """Fill the email/terms step, then wait for and enter the verification code.
    Returns None on success, or an error string."""
    if "apply/email" not in page.url:
        return None  # already authenticated for this session — nothing to do

    email_input = page.locator("#primary-email-0")
    if await email_input.count() > 0:
        current = await email_input.input_value()
        if not current:
            await email_input.fill(email)

    checkbox = page.locator("#legal-disclaimer-checkbox")
    if await checkbox.count() > 0 and not await checkbox.is_checked():
        label = page.locator('label[for="legal-disclaimer-checkbox"], #legal-disclaimer-checkbox-label')
        if await label.count() > 0:
            await label.first.click()
        else:
            await checkbox.evaluate("el => el.click()")
    await asyncio.sleep(0.5)

    await _click_cta(page, "Next", exact=True, timeout=5000)
    await asyncio.sleep(2.5)

    if "Confirm Your Identity" not in await page.inner_text("body"):
        return None  # some jobs may skip straight through if already verified

    code = None
    waited = 0
    while waited < _CODE_WAIT_TIMEOUT:
        code = gmail_fetch_code()
        if code:
            break
        await asyncio.sleep(_CODE_POLL_INTERVAL)
        waited += _CODE_POLL_INTERVAL

    if not code:
        return "error: verification code not received in time"

    boxes = page.locator("input").filter(has_not=page.locator("[type=checkbox]"))
    digit_inputs = await page.locator('input[maxlength="1"], input[type="tel"]').all()
    if len(digit_inputs) >= len(code):
        for i, ch in enumerate(code):
            await digit_inputs[i].fill(ch)
    else:
        first = page.locator('input[maxlength="1"], input[type="tel"]').first
        if await first.count() > 0:
            await first.click()
            await page.keyboard.type(code)
    await asyncio.sleep(0.5)

    if not await _click_cta(page, "VERIFY", exact=False, timeout=5000):
        await _click_cta(page, "Verify", exact=False, timeout=5000)
    await asyncio.sleep(3)

    if "apply/email" in page.url or "Confirm Your Identity" in await page.inner_text("body"):
        return "error: verification failed"
    return None


async def _fill_personal_info(page: Page, profile: dict, resume_path: str) -> str | None:
    for _ in range(20):
        if "Legal First Name" in await page.inner_text("body"):
            break
        await asyncio.sleep(0.5)

    async def fill_if_empty(selector_text: str, value: str):
        loc = page.get_by_label(selector_text, exact=False)
        if await loc.count() == 0:
            return
        try:
            current = await loc.first.input_value()
        except Exception:
            current = ""
        if not current and value:
            await loc.first.fill(value)

    name_parts = profile.get("name", "").split()
    first = name_parts[0] if name_parts else ""
    last = " ".join(name_parts[1:]) if len(name_parts) > 1 else ""

    first_input = page.locator('input:below(:text("Legal First Name"))').first
    try:
        await page.get_by_text("Legal First Name", exact=False).first.locator(
            "xpath=following::input[1]").fill(first)
        await page.get_by_text("Legal Last Name", exact=False).first.locator(
            "xpath=following::input[1]").fill(last)
        await page.get_by_text("Preferred Full Name", exact=False).first.locator(
            "xpath=following::input[1]").fill(profile.get("name", ""))
    except Exception as e:
        _log.warn(f"name fields fill issue: {e}")

    phone_input = page.locator('input[type="tel"]').last
    if await phone_input.count() > 0:
        try:
            cur = await phone_input.input_value()
        except Exception:
            cur = ""
        if not cur:
            await phone_input.fill(profile.get("phone", "").replace("-", "").replace(" ", ""))

    resume_file_input = page.locator('input[type="file"]').first
    if await resume_file_input.count() > 0 and resume_path:
        try:
            await resume_file_input.set_input_files(resume_path)
            await asyncio.sleep(1.5)
        except Exception as e:
            _log.warn(f"resume upload issue: {e}")

    addr1 = page.get_by_text("Address Line 1", exact=False).first
    if await addr1.count() > 0:
        try:
            addr_input = addr1.locator("xpath=following::input[1]")
            cur = await addr_input.input_value()
            if not cur:
                street = profile.get("street_address", "")
                if street:
                    await addr_input.fill(street)
                    await asyncio.sleep(1.2)
                    suggestion = page.locator("li, [role=option]").filter(
                        has_text=re.split(r"[,\n]", street)[0].strip())
                    if await suggestion.count() > 0:
                        await suggestion.first.click()
                        await asyncio.sleep(0.8)
        except Exception as e:
            _log.warn(f"address fill issue: {e}")

    await asyncio.sleep(0.5)
    if not await _click_cta(page, "Next", exact=True, timeout=5000):
        await _dump_debug(page, "personal_info")
        return "error: Next button not found on personal info page"
    await asyncio.sleep(2)
    return None


async def _fill_education_experience(page: Page, profile: dict) -> str | None:
    for _ in range(20):
        if "Education" in await page.inner_text("body"):
            break
        await asyncio.sleep(0.5)

    if await page.get_by_text("Add Education", exact=True).count() > 0:
        await page.get_by_text("Add Education", exact=True).first.click()
        await asyncio.sleep(1)

        degree_input = page.get_by_text("Degree", exact=False).first.locator(
            "xpath=following::input[1]")
        try:
            await degree_input.click()
            await degree_input.type(profile.get("degree_oracle", "Master of Science"), delay=30)
            await asyncio.sleep(1)
            opt = page.locator("li, [role=option]").filter(has_text="Master of Science")
            if await opt.count() > 0:
                await opt.first.click()
        except Exception as e:
            _log.warn(f"degree fill issue: {e}")

        try:
            major_input = page.get_by_text("Major", exact=True).first.locator(
                "xpath=following::input[1]")
            await major_input.fill(profile.get("field_of_study", "Computer Science"))
        except Exception:
            pass

        try:
            school_input = page.get_by_text("School", exact=True).first.locator(
                "xpath=following::input[1]")
            await school_input.click()
            await school_input.type(profile.get("school", ""), delay=20)
            await asyncio.sleep(1.2)
            await page.locator("body").click(position={"x": 5, "y": 5})
        except Exception as e:
            _log.warn(f"school fill issue: {e}")

        await asyncio.sleep(0.5)
        await _click_cta(page, "Add Education", exact=True, timeout=4000)
        await asyncio.sleep(1)

    if await page.get_by_text("Add Experience", exact=True).count() > 0:
        await page.get_by_text("Add Experience", exact=True).first.click()
        await asyncio.sleep(1)
        try:
            emp_input = page.get_by_text("Employer Name", exact=False).first.locator(
                "xpath=following::input[1]")
            await emp_input.fill(profile.get("current_company", ""))
            title_input = page.get_by_text("Job Title", exact=True).first.locator(
                "xpath=following::input[1]")
            await title_input.fill(profile.get("current_title", ""))
        except Exception as e:
            _log.warn(f"experience fill issue: {e}")
        await asyncio.sleep(0.5)
        await _click_cta(page, "Add Experience", exact=True, timeout=4000)
        await asyncio.sleep(1)

    if not await _click_cta(page, "Next", exact=True, timeout=5000):
        return "error: Next button not found on education/experience page"
    await asyncio.sleep(2)
    return None


async def _fill_application_questions(page: Page) -> str | None:
    for _ in range(20):
        if "Application Questions" in await page.inner_text("body"):
            break
        await asyncio.sleep(0.5)

    unanswered: list[str] = []
    questions = await page.evaluate("""
        () => {
            const out = [];
            document.querySelectorAll('input[type="radio"]').forEach(r => {
                if (!out.find(o => o.name === r.name)) {
                    const wrapper = r.closest('div')?.parentElement;
                    const qEl = wrapper ? wrapper.previousElementSibling : null;
                    out.push({name: r.name, question: qEl ? qEl.innerText.trim() : ''});
                }
            });
            return out;
        }
    """)

    for q in questions:
        question_text = q.get("question", "")
        name = q.get("name", "")
        if not question_text or not name:
            continue
        answer = _answer_for_question(question_text)
        if answer is None:
            unanswered.append(question_text[:80])
            continue
        radio = page.locator(f'input[name="{name}"]')
        count = await radio.count()
        for i in range(count):
            r = radio.nth(i)
            label_text = ""
            rid = await r.get_attribute("id")
            if rid:
                lbl = page.locator(f'label[for="{rid}"]')
                if await lbl.count() > 0:
                    label_text = (await lbl.first.inner_text()).strip()
            if label_text.lower() == answer.lower():
                box = await r.bounding_box()
                if box:
                    await page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                else:
                    await r.click(force=True)
                break
        await asyncio.sleep(0.2)

    if unanswered:
        return f"error: {len(unanswered)} unrecognized question(s): {unanswered[:2]}"

    await asyncio.sleep(0.3)
    if not await _click_cta(page, "Next", exact=True, timeout=5000):
        return "error: Next button not found on application questions page"
    await asyncio.sleep(2)
    return None


async def _fill_eeo_and_submit(page: Page, profile: dict) -> str:
    for _ in range(20):
        if "E-Signature" in await page.inner_text("body") or "Full Name" in await page.inner_text("body"):
            break
        await asyncio.sleep(0.5)

    try:
        gender_lbl = page.get_by_text("Gender (International)", exact=False).first
        if await gender_lbl.count() > 0:
            gender_dd = gender_lbl.locator("xpath=following::input[1] | xpath=following::*[contains(@class,'select')][1]")
            await gender_lbl.locator("xpath=following::div[1]").click()
            await asyncio.sleep(0.6)
            male_opt = page.get_by_text("Male", exact=True)
            if await male_opt.count() > 0:
                await male_opt.first.click()
    except Exception as e:
        _log.warn(f"gender fill skipped: {e}")

    try:
        race_lbl = page.get_by_text("Race/Ethnic Group", exact=False).first
        if await race_lbl.count() > 0:
            await race_lbl.locator("xpath=following::div[1]").click()
            await asyncio.sleep(0.6)
            asian_opt = page.get_by_text("Asian (Not Hispanic or Latino)", exact=True)
            if await asian_opt.count() > 0:
                await asian_opt.first.click()
    except Exception as e:
        _log.warn(f"race fill skipped: {e}")

    try:
        vet_lbl = page.get_by_text("Veteran Status", exact=True).first
        if await vet_lbl.count() > 0:
            await vet_lbl.locator("xpath=following::div[1]").click()
            await asyncio.sleep(0.6)
            not_vet = page.get_by_text("Not a Protected Veteran", exact=False)
            if await not_vet.count() > 0:
                await not_vet.first.click()
    except Exception as e:
        _log.warn(f"veteran status fill skipped: {e}")

    try:
        full_name_input = page.get_by_text("Full Name", exact=False).first.locator(
            "xpath=following::input[1]")
        await full_name_input.fill(profile.get("name", ""))
    except Exception as e:
        return f"error: could not fill e-signature name: {e}"

    await asyncio.sleep(0.5)
    if not await _click_cta(page, "Submit", exact=True, timeout=5000):
        return "error: Submit button not found"
    await asyncio.sleep(3)

    body_text = await page.inner_text("body")
    if "all set" in body_text.lower() or "thank you" in body_text.lower() or "application submitted" in body_text.lower():
        return "applied"
    return "error: no confirmation after submit"


async def _fill_oracle_hcm(page: Page, job_url: str, job_title: str, profile: dict,
                            resume_path: str, gmail_fetch_code) -> str:
    _log.fn("_fill_oracle_hcm", job_title=job_title)
    def p(msg): print(f"    ... {msg}", flush=True)
    try:
        p(f"navigating to {job_url}")
        await page.goto(job_url, wait_until="domcontentloaded", timeout=30000)
        await asyncio.sleep(2)

        p("clicking Apply Now")
        if not await _click_cta(page, "Apply Now", exact=True, timeout=8000):
            if not await _click_cta(page, "Apply", exact=True, timeout=5000):
                return "error: Apply control not found (role may be closed/removed)"
        await asyncio.sleep(2.5)
        p(f"post-apply url: {page.url}")

        p("email/OTP step")
        err = await _handle_email_and_otp(page, profile["email"], gmail_fetch_code)
        if err:
            return err
        p(f"past email/OTP, url: {page.url}")

        p("personal info page")
        err = await _fill_personal_info(page, profile, resume_path)
        if err:
            return err
        p(f"past personal info, url: {page.url}")

        p("education/experience page")
        err = await _fill_education_experience(page, profile)
        if err:
            return err
        p(f"past education/experience, url: {page.url}")

        p("application questions page")
        err = await _fill_application_questions(page)
        if err:
            return err
        p(f"past application questions, url: {page.url}")

        p("eeo + submit page")
        result = await _fill_eeo_and_submit(page, profile)
        p(f"final result: {result}")
        return result

    except Exception as e:
        _log.err(f"_fill_oracle_hcm({job_title}) failed", exc=e)
        return f"error: {e}"
