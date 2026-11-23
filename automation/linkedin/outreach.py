"""
LinkedIn Recruiter Outreach
===========================
Searches LinkedIn posts for job opportunities (OPT / W2 / C2C / etc.),
extracts recruiter email addresses, and sends cold outreach emails via Gmail.

Commands:
  python -m automation.linkedin.outreach            — run with saved config
  python -m automation.linkedin.outreach --setup    — (re)configure search settings
  python -m automation.linkedin.outreach --login    — open browser to log in to LinkedIn once
"""

import asyncio
import json
import os
import random
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from automation.shared.paths import DATA_DIR, LOG_DIR

from dotenv import load_dotenv
from playwright.async_api import async_playwright, Page, BrowserContext

from automation.gmail import sender as gmail_sender
from automation.shared.recruiter_db import recruiter_db
from automation.resume.skills import get_resume_keywords, resume_match_score

load_dotenv()

# ── Paths ─────────────────────────────────────────────────────────────────────

LI_CONFIG_FILE = DATA_DIR / "linkedin_config.json"
PROFILES_JSON  = DATA_DIR / "profiles.json"
RESUMES_JSON   = DATA_DIR / "resumes.json"

OLLAMA_MODEL   = "gemma2:2b"


def _profile_session_dir(sender_email: str) -> Path:
    """Each profile gets its own dir for gmail_token, sent_emails, and li_state."""
    safe = re.sub(r"[^a-z0-9]", "_", sender_email.lower())
    d = Path.home() / f".dice-playwright-profile-{safe}"
    d.mkdir(parents=True, exist_ok=True)
    return d

# ── Config setup ──────────────────────────────────────────────────────────────

_JOB_TYPE_OPTIONS = ["OPT", "STEM OPT", "W2", "C2C", "1099", "Corp-to-Corp", "Contract", "Full-time", "Part-time", "Internship"]
_DATE_OPTIONS     = {
    "1": ("past-week",  "Past week"),
    "2": ("past-month", "Past month"),
    "3": ("",           "Any time"),
}
_EXPERIENCE_OPTIONS = {
    "1": ("junior",  "Junior / Entry Level  (0-2 yrs)"),
    "2": ("mid",     "Mid Level             (2-5 yrs)"),
    "3": ("senior",  "Senior                (5+ yrs)"),
    "4": ("lead",    "Lead / Principal / Staff"),
    "5": ("any",     "Any experience level  (no filter)"),
}
# Keywords used to (a) add to the LinkedIn search query and (b) filter post text
_EXPERIENCE_SEARCH_TERMS: dict[str, list[str]] = {
    "intern":  ["internship", "intern", "co-op"],
    "junior":  ["junior", "entry level", "entry-level", "new grad"],
    "mid":     ["mid level", "mid-level", "associate"],
    "senior":  ["senior", "sr."],
    "lead":    ["lead", "principal", "staff engineer"],
}
_EXPERIENCE_POST_KEYWORDS: dict[str, list[str]] = {
    "intern":  ["internship", "intern", "co-op", "co op"],
    "junior":  ["junior", "entry level", "entry-level", "new grad",
                "0-2 year", "1-2 year", "1-3 year", "fresher"],
    "mid":     ["mid level", "mid-level", "associate", "2-4 year",
                "2-5 year", "3-5 year", "3+ year"],
    "senior":  ["senior", "sr.", " sr ", "4+ year", "4-6 year", "5+ year", "6+ year",
                "7+ year", "5-8 year", "5 year", "experienced"],
    "lead":    ["lead", "principal", "staff", "staff engineer", "tech lead",
                "architect", "10+ year", "8+ year"],
}


def _ask(prompt: str, default: str = "") -> str:
    suffix = f" [{default}]" if default else ""
    val = input(f"  {prompt}{suffix}: ").strip()
    return val if val else default


def prompt_li_config(preset_email: str | None = None) -> dict:
    """Interactive terminal config — saved per-profile in linkedin_config.json."""

    all_cfg = _load_all_configs()

    # Load available sender profiles
    profiles: dict = {}
    if PROFILES_JSON.exists():
        try:
            profiles = json.loads(PROFILES_JSON.read_text())
        except Exception:
            pass

    print(f"\n{'═'*60}")
    print("  LinkedIn Outreach — Profile Setup")
    print("  Answers saved to linkedin_config.json for future runs.")
    print(f"{'═'*60}\n")

    # ── Sender profile ────────────────────────────────────────────────────────
    if preset_email:
        sender_email = preset_email
        print(f"  Configuring profile: {sender_email}")
    elif profiles:
        print("  Available sender profiles:")
        emails = list(profiles.keys())
        for i, e in enumerate(emails, 1):
            name = profiles[e].get("name", "")
            already = " ✓ configured" if e in all_cfg else ""
            print(f"    {i}. {e}  ({name}){already}")
        choice = _ask("Select sender profile (number)", "1")
        try:
            sender_email = emails[int(choice) - 1]
        except Exception:
            sender_email = emails[0]
    else:
        sender_email = _ask("Sender email (Gmail)", "")

    existing = all_cfg.get(sender_email, {})

    # ── Search keywords ───────────────────────────────────────────────────────
    print("\n  Search keywords are combined into a LinkedIn post search.")
    print("  Example: python gen ai llm aws")
    kw_default = " ".join(existing.get("search_keywords", ["python", "gen ai"]))
    kw_raw = _ask("Search keywords (space-separated)", kw_default)
    search_keywords = [k.strip() for k in kw_raw.split() if k.strip()]

    # ── Job type filters ──────────────────────────────────────────────────────
    print("\n  Job type filters (adds to search query so only matching posts appear).")
    print("  Options:", ", ".join(_JOB_TYPE_OPTIONS))
    jt_default = " ".join(existing.get("job_types", ["OPT", "W2", "C2C"]))
    jt_raw = _ask("Job types to include (space-separated)", jt_default)
    job_types = [j.strip().upper() for j in jt_raw.split() if j.strip()]

    # ── Target roles ──────────────────────────────────────────────────────────
    roles_default = ", ".join(existing.get("target_roles", ["Software Engineer", "Gen AI Engineer"]))
    roles_raw = _ask("Target roles (comma-separated)", roles_default)
    target_roles = [r.strip() for r in roles_raw.split(",") if r.strip()]

    # ── Date filter ───────────────────────────────────────────────────────────
    print("\n  Date filter:")
    for k, (_, label) in _DATE_OPTIONS.items():
        print(f"    {k}. {label}")
    existing_date = existing.get("date_filter", "past-week")
    default_date_key = next(
        (k for k, (v, _) in _DATE_OPTIONS.items() if v == existing_date), "1"
    )
    date_choice = _ask("Select date filter (number)", default_date_key)
    date_filter = _DATE_OPTIONS.get(date_choice, _DATE_OPTIONS["1"])[0]

    # ── Experience level filter ───────────────────────────────────────────────
    print("\n  Experience level filter:")
    for k, (_, label) in _EXPERIENCE_OPTIONS.items():
        print(f"    {k}. {label}")
    print("  Enter one or more numbers separated by spaces  (e.g. '2 3' = Mid + Senior)")
    existing_levels = existing.get("experience_levels", ["any"])
    default_exp_keys = " ".join(
        k for k, (v, _) in _EXPERIENCE_OPTIONS.items() if v in existing_levels
    ) or "5"
    exp_raw    = _ask("Experience levels", default_exp_keys)
    exp_chosen = [_EXPERIENCE_OPTIONS[k.strip()][0]
                  for k in exp_raw.split() if k.strip() in _EXPERIENCE_OPTIONS]
    # "any" overrides everything else; default to ["any"] if nothing valid chosen
    if not exp_chosen or "any" in exp_chosen:
        experience_levels = ["any"]
    else:
        experience_levels = exp_chosen
    print(f"  → Selected: {', '.join(experience_levels)}")

    # ── Volume limits ─────────────────────────────────────────────────────────
    max_posts  = int(_ask("Max posts to scan per run",    str(existing.get("max_posts", 60))))
    max_emails = int(_ask("Max emails to send per run",   str(existing.get("max_emails", 25))))
    delay_min  = float(_ask("Min delay between posts (sec)", str(existing.get("delay_min", 6))))
    delay_max  = float(_ask("Max delay between posts (sec)", str(existing.get("delay_max", 14))))

    config = {
        "sender_email":    sender_email,
        "search_keywords": search_keywords,
        "job_types":       job_types,
        "target_roles":    target_roles,
        "date_filter":     date_filter,
        "experience_levels": experience_levels,
        "max_posts":       max_posts,
        "max_emails":      max_emails,
        "delay_min":       delay_min,
        "delay_max":       delay_max,
        "updated_at":      datetime.now().isoformat(timespec="seconds"),
    }

    _save_config(sender_email, config)
    print(f"\n  ✓ Config saved for {sender_email}\n")
    return config


def _load_all_configs() -> dict:
    """Return {email: config_dict} from linkedin_config.json. Migrates old flat format."""
    if not LI_CONFIG_FILE.exists():
        return {}
    try:
        data = json.loads(LI_CONFIG_FILE.read_text())
        # Migrate old single-profile flat format (had 'sender_email' at top level)
        if "sender_email" in data:
            email = data["sender_email"]
            migrated = {email: data}
            LI_CONFIG_FILE.write_text(json.dumps(migrated, indent=2))
            print(f"  [config] Migrated old config → keyed by {email}")
            return migrated
        return data
    except Exception:
        return {}


def _save_config(email: str, config: dict):
    all_cfg = _load_all_configs()
    all_cfg[email] = config
    LI_CONFIG_FILE.write_text(json.dumps(all_cfg, indent=2))


def load_li_config(sender_email: str | None = None) -> dict:
    """Return config for one profile. If email is None, picks the only/first one."""
    all_cfg = _load_all_configs()
    if not all_cfg:
        print("  No profiles configured — running setup first.\n")
        return prompt_li_config()
    if sender_email:
        if sender_email not in all_cfg:
            print(f"  Profile '{sender_email}' not found — running setup.\n")
            return prompt_li_config(sender_email)
        return all_cfg[sender_email]
    if len(all_cfg) == 1:
        return next(iter(all_cfg.values()))
    # Multiple profiles — ask the user to pick
    emails = list(all_cfg.keys())
    print("\n  Multiple LinkedIn profiles configured:")
    for i, e in enumerate(emails, 1):
        print(f"    {i}. {e}")
    choice = input("  Select profile (number): ").strip()
    try:
        return all_cfg[emails[int(choice) - 1]]
    except Exception:
        return all_cfg[emails[0]]


# ── LinkedIn browser session ──────────────────────────────────────────────────

async def launch_li_session(pw, session_dir: Path) -> tuple[BrowserContext, Page]:
    """
    Launch Playwright browser using the session saved by --login.
    No manual login needed after the first time.
    """
    state_file = session_dir / "li_state.json"
    if not state_file.exists():
        # Derive email from dir name for a helpful message
        dir_stem = session_dir.name.replace(".dice-playwright-profile-", "").replace("_gmail_com", "@gmail.com").replace("_", ".")
        print(f"  ✗ No LinkedIn session found for {dir_stem}")
        print(f"  Run:  python -m automation.linkedin.outreach --login --profile {dir_stem}\n")
        raise RuntimeError(f"No LinkedIn session for {dir_stem}")

    # launch_persistent_context lets us set user_data_dir per profile
    # so two parallel Chrome instances don't fight over the same profile dir.
    chrome_profile_dir = session_dir / "chrome_profile"
    chrome_profile_dir.mkdir(parents=True, exist_ok=True)

    context = await pw.chromium.launch_persistent_context(
        str(chrome_profile_dir),
        headless=False,
        channel="chrome",
        slow_mo=60,
        args=["--disable-blink-features=AutomationControlled", "--disable-infobars"],
        ignore_default_args=["--enable-automation"],
        viewport={"width": 1280, "height": 800},
    )
    await context.add_init_script(
        "Object.defineProperty(navigator,'webdriver',{get:()=>undefined})"
    )

    # Inject saved LinkedIn cookies (storage_state isn't supported by launch_persistent_context)
    try:
        state   = json.loads(state_file.read_text())
        cookies = state.get("cookies", [])
        if cookies:
            await context.add_cookies(cookies)
    except Exception as e:
        print(f"  [warn] Could not load session cookies: {e}")

    page = context.pages[0] if context.pages else await context.new_page()
    await page.goto("https://www.linkedin.com/feed/", wait_until="domcontentloaded")
    await asyncio.sleep(2)

    if any(k in page.url for k in ("authwall", "login", "signup", "uas/login")):
        print("  ✗ LinkedIn session expired — run:  python -m automation.linkedin.outreach --login --profile <email>")
        await context.close()
        raise RuntimeError("LinkedIn session expired")

    print("  ✓ LinkedIn session ready\n")
    return context, page


# ── LinkedIn search navigation ────────────────────────────────────────────────

def _or_group(terms: list[str]) -> str:
    """
    Build a LinkedIn boolean OR group: "(A OR B OR C)". Multi-word or
    punctuated terms ("Next.js", "entry level") are phrase-quoted so LinkedIn
    treats them as one token instead of splitting on the space/dot. Returns ""
    for an empty list, or the bare (quoted if needed) term with no parens/OR
    for a single-item list — parens around one term add nothing.
    """
    deduped = list(dict.fromkeys(t.strip() for t in terms if t and t.strip()))
    if not deduped:
        return ""
    quoted = [f'"{t}"' if (" " in t or "." in t or "-" in t) else t for t in deduped]
    if len(quoted) == 1:
        return quoted[0]
    return "(" + " OR ".join(quoted) + ")"


LI_SEARCH_MAX_TERMS = 6
# Empirically verified against the live search (2026-10-13): a query with
# <=6 total OR'd terms across the WHOLE query (summed across every AND'd
# group, parenthesized or not) returns results; 7+ silently returns "No
# results found" — not an error, just an empty page. Confirmed both as one
# flat OR group (6 ok, 7 broken) and split across groups ((4) AND (2) = 6 ok;
# (5) AND (2) = 7 broken; (6) AND (2) = 8 broken). This is a hard LinkedIn
# limit, not a tuning knob — stay at or under it.


def _experience_term(experience_levels: list[str] | None) -> str:
    """One distinctive term for the first configured level — budget is tight
    (see LI_SEARCH_MAX_TERMS), so this deliberately isn't a whole OR group of
    its own; is_experience_match/max_years_experience do the real filtering
    post-search, this just biases which posts surface at all."""
    if not experience_levels or "any" in experience_levels:
        return ""
    terms = _EXPERIENCE_SEARCH_TERMS.get(experience_levels[0], [])
    return terms[0] if terms else ""


def chunk_search_keywords(keywords: list[str], job_types: list[str],
                          experience_levels: list[str] | None = None,
                          max_total: int = LI_SEARCH_MAX_TERMS) -> list[list[str]]:
    """
    Split a (possibly long, e.g. resume-derived) keyword list into batches
    that each fit LI_SEARCH_MAX_TERMS once job_types and the experience term
    are accounted for, so every keyword still gets searched for — just across
    multiple sequential searches instead of one query that would silently
    return zero results. E.g. 8 resume keywords with 2 job_types and 1
    experience term -> 3 slots per batch -> 3 search passes.
    """
    reserved = len(set(t.strip() for t in job_types if t.strip()))
    reserved += 1 if _experience_term(experience_levels) else 0
    per_batch = max(1, max_total - reserved)

    deduped = list(dict.fromkeys(k.strip() for k in keywords if k and k.strip()))
    if not deduped:
        return [[]]
    return [deduped[i:i + per_batch] for i in range(0, len(deduped), per_batch)]


def _build_li_search_url(keywords: list[str], job_types: list[str],
                         date_filter: str,
                         experience_levels: list[str] | None = None) -> str:
    """
    Builds a proper boolean query instead of space-joining every term (which
    LinkedIn's search treats as "must contain ALL of these" — essentially
    unsatisfiable once you have several distinct tech keywords plus job types
    plus an experience term in one flat string). Groups are OR'd internally
    (need ANY one keyword, ANY one job type) and the groups are AND'd
    together (need at least one keyword AND at least one job type), e.g.:
      (React OR TypeScript) AND (OPT OR W2) AND junior
    Caller must keep total OR'd terms <= LI_SEARCH_MAX_TERMS — see
    chunk_search_keywords() for splitting a longer keyword list across
    multiple searches rather than exceeding that cap in one query.
    """
    from urllib.parse import quote_plus

    clauses = []
    kw_clause = _or_group(keywords)
    if kw_clause:
        clauses.append(kw_clause)

    jt_clause = _or_group(job_types)
    if jt_clause:
        clauses.append(jt_clause)

    exp_term = _experience_term(experience_levels)
    if exp_term:
        clauses.append(_or_group([exp_term]))

    query = " AND ".join(clauses)
    url   = (
        "https://www.linkedin.com/search/results/content/"
        f"?keywords={quote_plus(query)}&sortBy=date_posted"
    )
    if date_filter:
        url += f"&datePosted={quote_plus(date_filter)}"
    return url


async def navigate_to_search(page: Page, keywords: list[str], config: dict):
    # No experience term in the query itself — most genuinely junior-friendly
    # posts never use the literal word "junior" (they say "2+ years", nothing
    # at all, etc.), so requiring it in the search just loses real matches for
    # no precision gain. is_experience_match()/max_years_experience already
    # does the real, authoritative experience filtering post-search — that's
    # the only place it needs to happen.
    url = _build_li_search_url(
        keywords,
        config["job_types"],
        config.get("date_filter", "past-week"),
    )
    print(f"  → Searching: {url}\n")
    await page.goto(url, wait_until="domcontentloaded")
    await asyncio.sleep(6)  # give LinkedIn time to render results

    # LinkedIn sometimes defaults to "All" tab — click "Posts" if visible
    for tab_text in ["Posts", "Content"]:
        try:
            tab = page.get_by_role("tab", name=tab_text).first
            if await tab.is_visible(timeout=2000):
                await tab.click()
                await asyncio.sleep(4)
                print(f"  → Clicked '{tab_text}' tab")
                break
        except Exception:
            pass

    # Wait for at least one result container to appear
    for sel in ["[data-urn]", "[class*='search-result']", "[class*='entity-result']", "main li"]:
        try:
            await page.wait_for_selector(sel, timeout=5000)
            print(f"  → Results loaded (matched: {sel})")
            break
        except Exception:
            pass
    else:
        print("  [warn] Could not confirm results loaded — proceeding anyway")


# ── Post collection ───────────────────────────────────────────────────────────

async def _expand_see_more(post_el) -> None:
    """Click 'see more' to get the full post text."""
    try:
        btn = post_el.locator(
            "button[aria-label*='see more' i], "
            "button[class*='see-more-less-toggle'], "
            "span.see-more, button:has-text('...more')"
        ).first
        if await btn.is_visible(timeout=400):
            await btn.click()
            await asyncio.sleep(0.4)
    except Exception:
        pass


async def collect_visible_posts(page: Page, seen_urns: set) -> list[dict]:
    """
    Extract post data from currently visible search result items.
    Uses multiple JS strategies to handle LinkedIn DOM changes.
    """
    # Click "see more" on all visible posts before extracting text
    try:
        await page.evaluate("""
            () => {
                const btns = document.querySelectorAll(
                    'button[aria-label*="see more" i], button[class*="see-more"], ' +
                    'span[class*="see-more"], button:has-text("more")'
                );
                for (const b of btns) { try { b.click(); } catch(e) {} }
            }
        """)
        await asyncio.sleep(0.5)
    except Exception:
        pass

    raw_posts = await page.evaluate("""
        () => {
            const results = [];
            const seen = new Set();

            function addPost(text, urn, author, url) {
                text = (text || '').trim();
                if (text.length < 80) return;
                const key = text.substring(0, 80);
                if (seen.has(key)) return;
                seen.add(key);
                results.push({ urn: urn || key, text, author: author || '', url: url || '' });
            }

            function getAuthor(el) {
                const a = el.querySelector(
                    '[class*="actor__name"] span[aria-hidden="true"],' +
                    '[class*="actor__name"],' +
                    '[class*="update-components-actor__name"] span,' +
                    '[class*="app-aware-link"][href*="/in/"]'
                );
                return a ? a.innerText.trim().split('\\n')[0] : '';
            }

            function getUrl(el) {
                const a = el.querySelector('a[href*="/feed/update/"],a[href*="/posts/"]');
                return a ? a.href.split('?')[0] : '';
            }

            // Strategy 1: data-urn (feed items and search results both use this)
            for (const el of document.querySelectorAll('[data-urn]')) {
                const urn = el.getAttribute('data-urn');
                addPost(el.innerText, urn, getAuthor(el), getUrl(el));
            }

            // Strategy 2: entity-result containers (search results page)
            if (results.length === 0) {
                const selectors = [
                    '[class*="search-result"]',
                    '[class*="entity-result"]',
                    '[class*="reusable-search"]',
                    '[class*="occludable-update"]',
                    '[class*="feed-shared-update"]',
                    'article',
                ];
                for (const sel of selectors) {
                    for (const el of document.querySelectorAll(sel)) {
                        const urn = el.getAttribute('data-urn') || el.getAttribute('data-id') || '';
                        addPost(el.innerText, urn, getAuthor(el), getUrl(el));
                    }
                    if (results.length > 0) break;
                }
            }

            // Strategy 3: scan the whole page for significant text blocks
            if (results.length === 0) {
                const root = document.querySelector('main,[role="main"]') || document.body;
                // Collect all elements, sorted richest-first, skip wrappers
                const blocks = [];
                for (const el of root.querySelectorAll('div,li,section,article')) {
                    const text = (el.innerText || '').trim();
                    if (text.length < 100 || text.length > 8000) continue;
                    blocks.push({ el, text });
                }
                // Add only "leaf-ish" blocks: no large-text child that covers most of its text
                for (const b of blocks) {
                    const childTexts = [...b.el.querySelectorAll('div,li')].map(
                        c => (c.innerText || '').length
                    );
                    const maxChild = childTexts.length ? Math.max(...childTexts) : 0;
                    if (maxChild < b.text.length * 0.75) {
                        addPost(b.text, '', getAuthor(b.el), getUrl(b.el));
                    }
                }
            }

            return results;
        }
    """)

    if not raw_posts:
        try:
            shot = LOG_DIR / "debug_linkedin_search.png"
            await page.screenshot(path=str(shot), full_page=False)
            print(f"  [debug] No posts found — screenshot: {shot.name}")
            print(f"  [debug] URL: {page.url}")
            # Dump a DOM snippet to help diagnose
            snippet = await page.evaluate("""
                () => {
                    const main = document.querySelector('main,[role="main"]') || document.body;
                    return main.innerHTML.substring(0, 2000);
                }
            """)
            print(f"  [debug] DOM snippet: {snippet[:500]}")
        except Exception:
            pass
        return []

    posts = []
    for p in raw_posts:
        urn = str(p.get("urn", ""))
        if urn in seen_urns:
            continue
        seen_urns.add(urn)
        text = p.get("text", "").strip()
        if len(text) < 80:
            continue
        posts.append({
            "urn":    urn,
            "text":   text,
            "author": p.get("author", ""),
            "url":    p.get("url", ""),
        })

    print(f"  [posts] Found {len(posts)} new posts on page")
    return posts


async def scroll_for_more(page: Page) -> bool:
    """Scroll to trigger LinkedIn infinite scroll. Returns False only if truly at end."""
    try:
        prev_height = await page.evaluate("document.body.scrollHeight")

        # Scroll every scrollable container (LinkedIn puts results in an inner div)
        await page.evaluate("""
            () => {
                // Scroll the window and every candidate container
                window.scrollTo(0, document.body.scrollHeight);
                window.scrollBy(0, 5000);
                const sels = [
                    '.search-results-container',
                    '[class*="scaffold-finite-scroll"]',
                    '[class*="search-results__list"]',
                    'main',
                ];
                for (const s of sels) {
                    const el = document.querySelector(s);
                    if (el) { el.scrollTop = el.scrollHeight; }
                }
            }
        """)
        # Give LinkedIn time to fetch and render the next batch
        await asyncio.sleep(random.uniform(5.0, 7.0))
        new_height = await page.evaluate("document.body.scrollHeight")

        # Keyboard End key as a secondary trigger
        if new_height <= prev_height:
            await page.keyboard.press("End")
            await asyncio.sleep(3)
            new_height = await page.evaluate("document.body.scrollHeight")

        # "Show more results" button (LinkedIn shows this at intervals)
        for btn_text in ["Show more results", "See more results", "Load more"]:
            try:
                btn = page.locator(f"button:has-text('{btn_text}')").first
                if await btn.is_visible(timeout=600):
                    await btn.click()
                    await asyncio.sleep(4)
                    return True
            except Exception:
                pass

        return new_height > prev_height
    except Exception:
        return False


# ── Post analysis ─────────────────────────────────────────────────────────────

_GENERIC_NAMES = {
    "hiring", "manager", "team", "hr", "recruiter", "talent", "acquisition",
    "staffing", "noreply", "no-reply", "hello", "info", "jobs", "careers",
    "support", "admin", "contact", "dear", "there",
}


def _extract_first_name(raw: str) -> str:
    """
    Extract and return the recruiter's first name from a full name string,
    a 'Full Name <email>' header, or a LinkedIn author field.
    Returns "" if no clean first name can be found.
    """
    # Strip email address part
    name = re.sub(r"<[^>]+>", "", raw).strip().strip('"').strip("'")
    # Take only the first token
    first = name.split()[0] if name else ""
    # Discard generic / role-based words and non-alpha strings
    if not first or first.lower() in _GENERIC_NAMES or not re.match(r"^[A-Za-z\-']{2,}$", first):
        return ""
    return first.capitalize()


def _extract_name_from_post(text: str) -> str:
    """
    Try to pull the recruiter's first name from common LinkedIn post patterns.
    e.g. "Hi, I'm Sarah from Acme…" or "— John | Recruiter at…"
    """
    patterns = [
        r"(?:I'm|I am|this is|hi[,!]?\s+i'm)\s+([A-Z][a-z]{1,20})",
        r"^([A-Z][a-z]{1,20})\s+\|",
        r"\|\s*([A-Z][a-z]{1,20})\s*\|",
        r"—\s*([A-Z][a-z]{1,20})\b",
        r"regards[,\s]+([A-Z][a-z]{1,20})\b",
        r"thanks[,\s]+([A-Z][a-z]{1,20})\b",
    ]
    for pat in patterns:
        m = re.search(pat, text, re.IGNORECASE | re.MULTILINE)
        if m:
            name = m.group(1).capitalize()
            if name.lower() not in _GENERIC_NAMES:
                return name
    return ""


_JOB_KEYWORDS = [
    "hiring", "we're hiring", "we are hiring", "looking for", "now hiring",
    "open role", "open position", "job opportunity", "job opening",
    "seeking a", "seeking an", "join our team", "send resume", "send cv",
    "dm me", "dm your resume", "apply now", "email your resume",
    "position available", "actively hiring", "immediately hiring",
    "w2", "opt", "c2c", "corp-to-corp", "1099",
]

_ROLE_KEYWORDS = [
    "computer science", "information systems", "management information systems", "mis",
    "software", "developer", "programmer", "full stack", "backend", "frontend", "web",
    "java", "spring", "python", "cloud", "devops", "data", "analytics", "business analyst",
    "systems analyst", "systems engineer", "information technology", "it analyst", "cyber",
    "security analyst", "network engineer", "qa", "quality assurance", "test engineer",
    "database", "machine learning", "artificial intelligence", "automation", "technology",
    "technical support", "implementation analyst", "product analyst",
]

_SKIP_KEYWORDS = [
    "congratulations", "congrats", "happy to share", "excited to announce",
    "i got a new job", "i joined", "i started", "i'm thrilled",
    "promoted to", "new chapter", "new role at",
]


def is_job_post(text: str) -> bool:
    """
    Fast keyword check: True if this looks like a recruiter job posting.
    Skips self-promotion / celebration posts.
    """
    lower = text.lower()
    if any(kw in lower for kw in _SKIP_KEYWORDS):
        return False
    return any(kw in lower for kw in _JOB_KEYWORDS)


def is_relevant_role(text: str, keywords: list[str] | None = None) -> bool:
    """
    Tight guardrail: a post is only relevant if it actually contains one of the
    user's own configured keywords (anywhere in the post — title or JD body),
    not some generic hardcoded CS/MIS wordlist. "frontend engineer" with no
    literal "react" in the title still matches if the JD body mentions react;
    "Sr. iOS Developer" or "Business Development Manager" never match "react".
    Falls back to the old broad wordlist only if no keywords are configured at all.
    """
    lower = text.lower()
    keywords = [k.strip().lower() for k in (keywords or []) if k.strip()]
    if keywords:
        return any(
            re.search(r"(?<!\w)" + re.escape(kw) + r"(?!\w)", lower)
            for kw in keywords
        )
    return any(keyword in lower for keyword in _ROLE_KEYWORDS)


# Skills treated as an automatic high-match override in resume mode — a post
# asking for React or Node.js shouldn't get dropped by resume_match_score just
# because it ALSO lists several unrelated requirements that drag the overall
# percentage down. These are deliberately specific, not the full keyword list;
# add to this tuple if more "always worth applying" skills come up.
PRIORITY_MATCH_SKILLS: tuple[str, ...] = ("react", "node.js")


def priority_skill_match(text: str, job_skills: list[str] | None = None) -> str | None:
    """
    Returns the matched skill's display name ("React"/"Node.js") if either
    the raw post text OR the LLM-extracted job_skills list mentions one of
    PRIORITY_MATCH_SKILLS, else None.

    Checking only raw text missed real cases: job_skills can legitimately say
    "Node.js" or "React" when the post phrases it differently than the regex
    expects (or reasonably normalizes/infers it), so the override silently
    never fired even though the SAME extracted list was being shown to the
    user in the "[skip] Resume match ... (JD wants: ...)" message right next
    to it — i.e. the user could see "Node.js" in the skip reason and have no
    way to know why the override didn't also see it. Checking job_skills too
    keeps this consistent with what's actually displayed/decided elsewhere.
    Checking raw text as well (not job_skills alone) still matters for the
    inverse case — a skill mentioned in the post but left out of a sparse
    extraction.
    """
    lower = text.lower()
    skills_lower = [s.lower() for s in (job_skills or [])]
    for skill in PRIORITY_MATCH_SKILLS:
        display = "Node.js" if skill == "node.js" else skill.capitalize()
        variants = ["node.js", "nodejs", "node"] if skill == "node.js" else [skill]
        if any(re.search(r"(?<!\w)" + re.escape(v) + r"(?!\w)", lower)
               for v in variants if v != "node"):
            return display
        # Bare "node" is too ambiguous in free text ("network node") but
        # it's unambiguous as an extracted SKILL NAME — an LLM job-skills
        # list isn't going to list "node" to mean anything but Node.js.
        if any(v in s for v in (["node.js", "nodejs", "node"] if skill == "node.js" else [skill])
               for s in skills_lower):
            return display
    return None


_YEARS_RE = re.compile(
    r"(\d{1,2})\s*(?:\+|-|–|to)?\s*(\d{1,2})?\s*\+?\s*(?:years?|yrs?)\b", re.I
)

# Title/seniority words that imply a years-of-experience floor even when no
# number is stated in the post (e.g. "Sr. iOS Developer" with zero digits
# anywhere). Values are the implied minimum years for that word.
_SENIORITY_IMPLIED_YEARS = {
    "senior": 6, "sr.": 6, " sr ": 6, "staff": 8, "principal": 9,
    "architect": 9, "director": 10, " vp ": 12, "head of": 10,
}


def _max_years_mentioned(text: str) -> int | None:
    """
    Highest years-of-experience figure implied anywhere in the post: explicit
    numbers ("5+ years", "3-5 years", "minimum 7 yrs") and/or seniority title
    words ("Senior", "Staff", "Principal", ...). None if nothing is mentioned.
    """
    lower = text.lower()
    found: list[int] = []
    for m in _YEARS_RE.finditer(lower):
        a = int(m.group(1))
        b = int(m.group(2)) if m.group(2) else a
        found.append(max(a, b))
    for word, implied in _SENIORITY_IMPLIED_YEARS.items():
        if word in lower:
            found.append(implied)
    return max(found) if found else None


def is_experience_match(text: str, experience_levels: list[str],
                        max_years: int | None = None) -> bool:
    """
    Returns True if the post text matches at least one of the configured
    experience levels, or if the filter is set to 'any' / not configured.
    Posts with NO experience mention at all are always allowed through.

    When max_years is set, this is a hard ceiling: any post whose text implies
    a requirement above max_years (explicit "7+ years", or a bare seniority
    title like "Senior"/"Staff"/"Principal" with no digits at all) is rejected,
    regardless of experience_levels. This is the tight "N years or less"
    guardrail — word-list category matching alone was letting senior-titled
    posts slip through when they didn't use one of the exact hardcoded phrases.
    """
    if max_years is not None:
        required = _max_years_mentioned(text)
        if required is not None and required > max_years:
            return False
        return True

    if not experience_levels or "any" in experience_levels:
        return True

    lower = text.lower()

    # Collect every known experience keyword across ALL levels
    all_exp_kws = [kw for kws in _EXPERIENCE_POST_KEYWORDS.values() for kw in kws]

    # If the post doesn't mention any experience level at all, let it through
    if not any(kw in lower for kw in all_exp_kws):
        return True

    # Post DOES mention experience — check if it matches a requested level
    return any(
        any(kw in lower for kw in _EXPERIENCE_POST_KEYWORDS.get(level, []))
        for level in experience_levels
    )


_US_STATE_NAMES = {
    "AL":"alabama","AK":"alaska","AZ":"arizona","AR":"arkansas","CA":"california",
    "CO":"colorado","CT":"connecticut","DE":"delaware","FL":"florida","GA":"georgia",
    "HI":"hawaii","ID":"idaho","IL":"illinois","IN":"indiana","IA":"iowa","KS":"kansas",
    "KY":"kentucky","LA":"louisiana","ME":"maine","MD":"maryland","MA":"massachusetts",
    "MI":"michigan","MN":"minnesota","MS":"mississippi","MO":"missouri","MT":"montana",
    "NE":"nebraska","NV":"nevada","NH":"new hampshire","NJ":"new jersey","NM":"new mexico",
    "NY":"new york","NC":"north carolina","ND":"north dakota","OH":"ohio","OK":"oklahoma",
    "OR":"oregon","PA":"pennsylvania","RI":"rhode island","SC":"south carolina",
    "SD":"south dakota","TN":"tennessee","TX":"texas","UT":"utah","VT":"vermont",
    "VA":"virginia","WA":"washington","WV":"west virginia","WI":"wisconsin","WY":"wyoming",
}


def is_location_match(text: str, locations: list[str]) -> bool:
    if not locations or "ALL" in locations:
        return True
    lower = text.lower()
    mentioned = {code for code, name in _US_STATE_NAMES.items()
                 if name in lower or re.search(rf"\b{code.lower()}\b", lower)}
    return not mentioned or bool(mentioned.intersection({location.upper() for location in locations}))


def extract_email(text: str) -> str | None:
    """
    Extract a recruiter email from post text.
    Handles direct emails and common obfuscation patterns.
    Returns None if no email found (caller skips the post).
    """
    _SKIP = [
        "noreply", "no-reply", "donotreply", "support@", "info@", "hello@",
        "contact@", "careers@dice", "linkedin.com", "example.com", "sentry.io",
        "privacy@", "legal@", "abuse@",
    ]

    # 1. Direct email
    m = re.search(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}", text)
    if m:
        email = m.group().lower().rstrip(".")
        if not any(s in email for s in _SKIP):
            return email

    # 2. Obfuscated: "john at company dot com"
    m = re.search(
        r"([a-zA-Z0-9._%+\-]+)\s+(?:at|@)\s+([a-zA-Z0-9.\-]+)\s+(?:dot|\.)\s+([a-zA-Z]{2,})",
        text, re.I,
    )
    if m:
        email = f"{m.group(1)}@{m.group(2)}.{m.group(3)}".lower()
        if not any(s in email for s in _SKIP):
            return email

    # 3. Bracket obfuscation: "john[@]company.com" or "john[at]company.com"
    m = re.search(
        r"([a-zA-Z0-9._%+\-]+)\s*[\[\(](?:at|@)[\]\)]\s*([a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})",
        text, re.I,
    )
    if m:
        email = f"{m.group(1)}@{m.group(2)}".lower()
        if not any(s in email for s in _SKIP):
            return email

    # 4. Ask Ollama to de-obfuscate if none found above
    try:
        import ollama
        snippet = text[:600]
        resp = ollama.chat(model=OLLAMA_MODEL, messages=[{
            "role": "user",
            "content": (
                f"Does this LinkedIn post contain an email address (direct or obfuscated)?\n\n"
                f"POST:\n{snippet}\n\n"
                f"If yes, reply with ONLY the email address (e.g. john@company.com).\n"
                f"If no email found, reply: NONE"
            ),
        }])
        result = resp.message.content.strip()
        if result.upper() != "NONE" and "@" in result:
            m2 = re.search(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}", result)
            if m2:
                email = m2.group().lower()
                if not any(s in email for s in _SKIP):
                    return email
    except Exception:
        pass

    return None


def _title_matches_keywords(title: str, keywords: list[str]) -> bool:
    """Deterministic, code-level check — never trust the LLM's own self-grading
    (see note below), only the literal title string it (or the fallback) produced."""
    lower = title.lower()
    return any(
        re.search(r"(?<!\w)" + re.escape(kw.strip().lower()) + r"(?!\w)", lower)
        for kw in keywords if kw.strip()
    )


def _extract_job_details_sync(text: str, keywords: list[str] | None = None) -> dict:
    """
    Extract job details. When a bulk/multi-role post lists several different
    roles ("Hiring: 1) React Dev 2) .NET Dev 3) Data Engineer..."), ask the LLM
    to pick the title that specifically matches one of `keywords` rather than
    just the first/most prominent role in the post — then VERIFY that choice
    ourselves with a deterministic regex check on the returned title string.

    Important: we do NOT ask the LLM to self-report a relevant:true/false flag
    and trust it. Testing showed gemma2:2b will extract "Data Engineer II" as
    the title and still claim relevant=true just because "React" appeared
    somewhere else in the same post — i.e. it reflexively agrees rather than
    actually re-checking its own extraction. The only trustworthy signal is
    running our own keyword regex against whatever title string comes back.
    """
    keywords = [k.strip() for k in (keywords or []) if k.strip()]
    kw_line = ""
    if keywords:
        kw_line = (
            f"\nThis post may list MULTIPLE different roles. If so, extract the "
            f"title of the ONE role that specifically relates to: {', '.join(keywords)}. "
            f'The title must be a short conventional job title (2-5 words, e.g. '
            f'"React Developer" or "Frontend Engineer") — never a sentence or a '
            f'quote from the post. If none of the roles relate to '
            f'{", ".join(keywords)}, reply with "title":"NONE".'
        )
    try:
        import ollama
        resp = ollama.chat(model=OLLAMA_MODEL, messages=[{
            "role": "user",
            "content": (
                f"Extract job details from this LinkedIn post. Reply with ONLY valid JSON, no markdown."
                f"{kw_line}\n\n"
                f"POST:\n{text[:500]}\n\n"
                f'Reply: {{"title":"job title","company":"company or empty","location":"city/remote/empty","type":"OPT/W2/C2C/contract/fulltime"}}'
            ),
        }], options={"temperature": 0})
        raw = resp.message.content.strip()
        raw = re.sub(r"^```[a-z]*\s*", "", raw, flags=re.MULTILINE)
        raw = re.sub(r"```$", "", raw, flags=re.MULTILINE).strip()
        data  = json.loads(raw)
        title = data.get("title", "Software Engineer")
        if isinstance(title, list):
            title = title[0] if title else "Software Engineer"
        title = str(title) or "Software Engineer"
        # A real job title is short. Anything longer is the model quoting a
        # sentence back instead of extracting a title — untrustworthy, reject
        # rather than send an email with a garbled subject line.
        title_is_sane = len(title.split()) <= 6
        relevant = True if not keywords else (
            title_is_sane
            and title.strip().upper() != "NONE"
            and _title_matches_keywords(title, keywords)
        )
        return {
            "title":    title,
            "company":  str(data.get("company", "") or ""),
            "location": str(data.get("location", "") or ""),
            "type":     str(data.get("type", "") or ""),
            "relevant": relevant,
        }
    except Exception:
        lower = text.lower()
        title = "Software Engineer"
        for role in ["engineer", "developer", "data scientist", "analyst",
                     "architect", "manager", "consultant", "specialist"]:
            if role in lower:
                title = role.title()
                break
        # Ollama unavailable — the title guess above is always a generic word
        # ("Developer"/"Engineer"), never keyword-specific, so checking the
        # keyword against THAT title would reject everything. Degrade to the
        # same raw-text keyword check is_relevant_role already did (less
        # precise about multi-role posts, but not a guaranteed reject).
        relevant = True if not keywords else any(
            re.search(r"(?<!\w)" + re.escape(kw.lower()) + r"(?!\w)", lower)
            for kw in keywords
        )
        return {"title": title, "company": "", "location": "", "type": "", "relevant": relevant}


async def extract_job_details(text: str, keywords: list[str] | None = None) -> dict:
    """Run Ollama synchronously in a thread so it doesn't block the event loop."""
    return await asyncio.to_thread(_extract_job_details_sync, text, keywords)


def _extract_job_skills_sync(text: str, keywords: list[str] | None = None) -> list[str]:
    """
    Pull the specific technologies/skills THIS post is asking for — independent
    of the candidate's resume — so resume_match_score() can compare "what they
    want" against "what the resume has". A focused extraction task the small
    local model handles reliably (unlike self-grading relevance, see the note
    on _extract_job_details_sync).

    When keywords are given and the post lists MULTIPLE roles, it's told to
    list skills for the specific role matching those keywords, not the whole
    post — otherwise a bulk post ("React Dev / .NET Dev / Data Engineer...")
    would return every role's skills combined, diluting a genuinely good
    match's score with irrelevant requirements from the other listed roles.
    """
    keywords = [k.strip() for k in (keywords or []) if k.strip()]
    kw_line = (
        f"\nIf this post lists MULTIPLE different roles, list skills ONLY for "
        f"the one role that relates to: {', '.join(keywords)} — ignore the "
        f"other roles' requirements entirely."
        if keywords else ""
    )
    try:
        import ollama
        resp = ollama.chat(model=OLLAMA_MODEL, messages=[{
            "role": "user",
            "content": (
                "List the specific technical skills, technologies, frameworks, "
                "or tools this job posting explicitly requires or mentions."
                f"{kw_line}\n"
                'Reply with ONLY a valid JSON array of short strings, e.g. '
                '["React","AWS","Python"]. If none are mentioned, reply with [].\n\n'
                f"POST:\n{text[:500]}"
            ),
        }], options={"temperature": 0})
        raw = resp.message.content.strip()
        raw = re.sub(r"^```[a-z]*\s*", "", raw, flags=re.MULTILINE)
        raw = re.sub(r"```$", "", raw, flags=re.MULTILINE).strip()
        data = json.loads(raw)
        if not isinstance(data, list):
            return []
        return [str(s).strip() for s in data if str(s).strip()]
    except Exception:
        return []


async def extract_job_skills(text: str, keywords: list[str] | None = None) -> list[str]:
    return await asyncio.to_thread(_extract_job_skills_sync, text, keywords)


# ── Email composition ─────────────────────────────────────────────────────────

LINKEDIN_EMAIL_DISPLAYED_YEARS = 4


def _strip_hashtags(text: str) -> str:
    """Remove every #hashtag token — recruiter posts commonly end with a long
    block of them ("#Hiring #Python #AWS #OPT ...") and some interleave them
    mid-post too — then collapse the blank lines/runs of spaces left behind."""
    text = re.sub(r"#\w+", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"[ \t]*\n[ \t]*", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _compose_cold_email_sync(
    recruiter_name: str,
    job_details: dict,
    post_snippet: str,
    profile: dict,
    job_url: str = "",
) -> tuple[str, str]:
    """
    Build a structured cold outreach email with bullet-point candidate details.
    Returns (subject, body).
    """
    title            = job_details.get("title", "the role")
    company          = job_details.get("company", "") or ""
    name             = profile.get("name", "Applicant")
    work_auth        = profile.get("work_auth", "OPT")
    visa_expiry      = profile.get("visa_expiry", "")
    w2_c2c           = profile.get("w2_c2c", "W2")
    open_to_f2f      = profile.get("open_to_f2f", "Yes")
    # Shown as a flat "4 yrs" (not "5+") specifically in this LinkedIn cold
    # email, per explicit request — overridden here only, not in profiles.json
    # (which still holds the real 5 for resume tailoring / Dice outreach / any
    # other consumer that shouldn't be affected by this one template's choice).
    years            = LINKEDIN_EMAIL_DISPLAYED_YEARS
    skills           = (profile.get("skills", "") or "")[:200]
    location         = profile.get("location", "")
    available        = profile.get("available_to_start", "immediately")
    linkedin         = profile.get("linkedin_url", "")
    phone            = profile.get("phone", "")
    previous_clients = profile.get("previous_clients", "")

    # Resolve the recruiter's first name
    first_name = _extract_first_name(recruiter_name or "")
    if not first_name:
        first_name = _extract_name_from_post(post_snippet)
    greeting = f"Hi {first_name}," if first_name else "Hi,"

    company_label = f" at {company}" if company else ""
    subject = f"Interested in {title}{company_label} — {work_auth} | {years} yrs exp"

    # Opening line references their post
    opener = (
        f"I came across your post about the {title}{company_label} opportunity "
        f"and wanted to reach out directly with my profile."
    )

    bullets = [
        f"• Location: {location}",
        f"• Work Authorization: {work_auth}",
    ]
    if visa_expiry:
        bullets.append(f"• Visa / EAD Expiry: {visa_expiry}")
    bullets.append(f"• W2 / C2C: {w2_c2c}")
    bullets.append(f"• Open to F2F Interview: {open_to_f2f}")
    if previous_clients:
        bullets.append(f"• Previous Clients: {previous_clients}")
    if linkedin:
        bullets.append(f"• LinkedIn: {linkedin}")
    if phone:
        bullets.append(f"• Phone: {phone}")
    bullets.append(f"• Experience: {years} years ({skills})")
    bullets.append(f"• Availability: {available}")

    body = (
        f"{greeting}\n\n"
        f"{opener}\n\n"
        f"Candidate Details:\n"
        + "\n".join(bullets)
        + "\n\nPlease find my updated resume attached. "
        "Would you be interested in moving forward with my profile?\n\n"
        f"Best regards,\n{name}"
    )

    # Quote the WHOLE post underneath the signature, hashtags stripped — this
    # is what puts the JD where it's actually visible: in the sent email
    # itself in Gmail, not just a CSV log file nobody but the sender sees.
    # job_url is appended too whenever the scraper managed to find one
    # (LinkedIn's current post-search page rarely exposes a direct permalink
    # in the DOM, so this is often blank).
    quote = _strip_hashtags(post_snippet or "")
    if quote:
        body += f"\n\n---\nRegarding your post:\n\"{quote}\""
        if job_url:
            body += f"\n{job_url}"

    return subject, body


async def compose_cold_email(recruiter_name, job_details, post_snippet, profile,
                             job_url: str = "") -> tuple[str, str]:
    """Run Ollama in a thread so it doesn't block the event loop."""
    return await asyncio.to_thread(
        _compose_cold_email_sync, recruiter_name, job_details, post_snippet, profile, job_url
    )


# ── Main outreach loop ────────────────────────────────────────────────────────

async def _run_search_pass(page: Page, keywords: list[str], config: dict, gs,
                           match_keywords: list[str], resume_keywords: list[str],
                           resume_match_threshold: float, profile_data: dict,
                           seen_urns: set, posts_seen: int, emails_sent: int,
                           max_posts_limit: int, deadline: float,
                           p) -> tuple[int, int]:
    """
    One LinkedIn search (for this keyword batch — see chunk_search_keywords)
    plus scroll-and-process pass. posts_seen/emails_sent come in as the
    cumulative totals across all batches so far and are returned updated, so
    the overall max_emails budget is respected across the whole run, not
    reset per batch. seen_urns is also cumulative/shared across batches so a
    post surfaced by two different searches is only processed once.

    max_posts_limit is THIS batch's post ceiling (config["max_posts"] split
    across batches, see run_outreach) — without a per-batch cap, one early
    batch can exhaust the whole global budget and starve every batch after
    it, which is exactly what happened before this was added (8 keywords,
    batch 1 alone used all 60 posts, batch 2 never ran). deadline is a
    time.monotonic() wall-clock cutoff for this batch, enforcing
    max_runtime_minutes even if the post/email counts haven't been hit yet.
    """
    await navigate_to_search(page, keywords, config)

    empty_rounds     = 0
    scroll_no_change = 0
    while (posts_seen < max_posts_limit and emails_sent < config["max_emails"]
           and time.monotonic() < deadline):
        posts = await collect_visible_posts(page, seen_urns)

        if not posts:
            empty_rounds += 1
            if empty_rounds >= 8:
                p("No new posts after 8 scroll attempts — stopping this batch.")
                break
            p(f"No new posts visible — scrolling... ({empty_rounds}/8)")
            grew = await scroll_for_more(page)
            scroll_no_change = 0 if grew else scroll_no_change + 1
            if scroll_no_change >= 4:
                p("Page height unchanged after 4 scrolls — end of results for this batch.")
                break
            continue
        empty_rounds     = 0
        scroll_no_change = 0

        for post in posts:
            if (posts_seen >= max_posts_limit or emails_sent >= config["max_emails"]
                    or time.monotonic() >= deadline):
                break

            text = post["text"]
            posts_seen += 1

            if not is_job_post(text):
                continue

            if not is_relevant_role(text, match_keywords):
                p(f"[skip] Doesn't match keyword(s)/resume skills — post {posts_seen}")
                continue

            if not is_experience_match(text, config.get("experience_levels", ["any"]),
                                       config.get("max_years_experience")):
                p(f"[skip] Experience level mismatch — post {posts_seen}")
                continue

            if not is_location_match(text, config.get("locations", [])):
                p(f"[skip] Location mismatch — post {posts_seen}")
                continue

            email = extract_email(text)
            if not email:
                continue

            if email in gs.sent_emails or recruiter_db.was_contacted(email):
                p(f"[skip] Already emailed {email}")
                # Still update last_seen in the DB for this recruiter
                recruiter_db.upsert(email=email, source="linkedin", status="contacted")
                continue

            details = await extract_job_details(text, match_keywords)

            # Hard reject on the literal "NONE" sentinel regardless of mode —
            # this means the multi-role picker explicitly found NO role in
            # the post relating to match_keywords at all (as opposed to just
            # not literally containing the keyword, the old brittle check
            # that wrongly rejected "Frontend Engineer"). In production this
            # caught two real false positives the score gate alone missed: a
            # training/bootcamp ad and a "profile marketing services" ad —
            # neither a job posting — both scored 100% because the skills
            # extractor echoed the hinted keywords back as "requirements"
            # with nothing real to measure them against.
            if details.get("title", "").strip().upper() == "NONE":
                p(f"[skip] No role in this post relates to your keywords — "
                  f"post {posts_seen} (likely not a real job posting)")
                continue

            if resume_keywords:
                # Resume mode: the percentage match below is the sole,
                # authoritative gate. The literal title-keyword check isn't
                # trustworthy enough on its own here — it would correctly
                # reject "Data Engineer" (good) but ALSO wrongly reject
                # "Frontend Engineer" when React only appears in the JD,
                # not the title. match_keywords is deliberately your TOP
                # resume skills (not the full resume) so a tangential match
                # on unrelated background skills can't inflate the score.
                job_skills = await extract_job_skills(text, match_keywords)
                raw_score  = resume_match_score(match_keywords, job_skills)
                priority_hit = priority_skill_match(text, job_skills)

                if priority_hit:
                    # Separate case, per explicit request: a JD mentioning
                    # React or Node.js is an automatic high match regardless
                    # of the overall percentage — these are the core stack
                    # worth pursuing even when a post also lists several
                    # unrelated requirements that would otherwise drag
                    # raw_score below threshold.
                    match_score = 1.0
                    p(f"[priority match] JD mentions {priority_hit} — treating as "
                      f"high match (raw resume score was {raw_score:.0%}) — post {posts_seen}")
                elif raw_score < resume_match_threshold:
                    p(f"[skip] Resume match {raw_score:.0%} < "
                      f"{resume_match_threshold:.0%} required — post {posts_seen} "
                      f"(JD wants: {', '.join(job_skills) or 'nothing identifiable'})")
                    continue
                else:
                    match_score = raw_score
            else:
                # No resume available — fall back to the old literal
                # title-keyword gate as the only relevance signal we have.
                match_score = None
                if not details.get("relevant", True):
                    p(f"[skip] Extracted role \"{details['title']}\" not relevant to "
                      f"keyword(s) — post {posts_seen} (likely a multi-role post)")
                    continue

            recruiter = post.get("author", "")

            company_tag = f" @ {details['company']}" if details['company'] else ""
            match_tag = f" [resume match {match_score:.0%}]" if resume_keywords else ""
            p(f"[post {posts_seen}] {details['title']}{company_tag}{match_tag} — {email}")

            subject, body = await compose_cold_email(
                recruiter_name=recruiter,
                job_details=details,
                post_snippet=text,
                profile=profile_data,
                job_url=post.get("url", ""),
            )

            jd_context = f"{details.get('title','')} {details.get('company','')} {text[:600]}"
            resume = gs.pick_and_tailor_resume(details["title"], jd_context)

            sent = gs.send_cold_email(
                to=email,
                subject=subject,
                body=body,
                resume=resume,
                source="linkedin",
                company=details.get("company", ""),
                job_url=post.get("url", ""),
                jd_snippet=text[:500],
            )

            if sent:
                emails_sent += 1
                p(f"✓ Email sent → {email}  (resume: {resume.name if resume else 'none'})")
                recruiter_db.upsert(
                    email=email,
                    name=recruiter,
                    company=details.get("company", ""),
                    title=details.get("title", ""),
                    location=details.get("location", ""),
                    source="linkedin",
                    status="contacted",
                )
            else:
                p(f"✗ Failed to send → {email}")

            delay = random.uniform(config.get("delay_min", 6), config.get("delay_max", 14))
            await asyncio.sleep(delay)

        has_more = await scroll_for_more(page)
        if not has_more and posts_seen >= max_posts_limit:
            break
        if time.monotonic() >= deadline:
            p("Batch time budget reached — moving to next batch.")
            break

    return posts_seen, emails_sent


async def run_outreach(config: dict, tag: str = ""):
    """
    tag: short label prepended to every print line (e.g. "yagnesh", "santosh").
    Used when multiple profiles run in parallel so output is distinguishable.
    """
    pfx = f"[{tag}] " if tag else "  "
    p = lambda msg: print(f"{pfx}{msg}", flush=True)

    profile_data: dict = {}
    if PROFILES_JSON.exists():
        try:
            all_profiles = json.loads(PROFILES_JSON.read_text())
            profile_data = all_profiles.get(config["sender_email"], {})
        except Exception:
            pass

    sender_email = config["sender_email"]
    sender_name  = profile_data.get("name", config.get("sender_name", "Applicant"))
    session_dir  = _profile_session_dir(sender_email)

    # Init Gmail for the sender
    resume_path = ""
    if RESUMES_JSON.exists():
        try:
            rd = json.loads(RESUMES_JSON.read_text())
            resume_path = rd.get(sender_email, {}).get("default_resume", "")
        except Exception:
            pass

    # Each profile gets its own isolated GmailSender — no shared globals
    gs = gmail_sender.GmailSender()
    gs.init(
        profile_dir=session_dir,
        sender_name=sender_name,
        sender_email=sender_email,
        resume_path=resume_path,
    )

    # Resume-based matching: analyze the actual resume instead of requiring a
    # manually typed keyword. Falls back to a manually-set search_keywords if
    # the resume can't be found/parsed, so profiles without a usable resume
    # still work the old way rather than silently matching nothing.
    resolved_resume = resume_path or gs.pick_resume("")
    resume_keywords: list[str] = get_resume_keywords(resolved_resume) if resolved_resume else []
    resume_match_threshold = config.get("resume_match_threshold", 0.6)

    if not config.get("search_keywords") and resume_keywords:
        config["search_keywords"] = resume_keywords[:8]
        p(f"No keywords configured — derived from resume: {', '.join(resume_keywords[:8])}")

    # Title-anchor keywords = the TOP resume skills (same list that seeded the
    # search), not the full resume. A resume covering many domains (e.g. prior
    # data-engineering work alongside current frontend work) can score well on
    # raw skill overlap for roles you're not actually targeting anymore — a
    # "Data Engineer" post scored 75% purely on Python/AWS Glue/Redshift
    # overlap in testing, despite the account being set up for React roles.
    # Anchoring the title gate to the top skills keeps resume_match_score (the
    # full list) focused on "how much of THIS targeted role do I satisfy"
    # rather than "do I have ANY skill this post happens to mention".
    match_keywords = config.get("search_keywords") or resume_keywords

    exp_display = ", ".join(config.get("experience_levels", ["any"]))
    p(f"Sender    : {sender_name} <{sender_email}>")
    p(f"Keywords  : {' '.join(config['search_keywords'])}")
    if resume_keywords:
        p(f"Resume    : {len(resume_keywords)} skills extracted — "
          f"requiring >= {resume_match_threshold:.0%} JD match")
    p(f"Types     : {' '.join(config['job_types'])}")
    p(f"Experience: {exp_display}")
    p(f"Locations : {', '.join(config.get('locations', ['ALL']))}")
    p(f"Limit     : {config['max_posts']} posts / {config['max_emails']} emails")

    # LinkedIn's content search silently returns ZERO results past 6 total
    # OR'd terms in one query (verified empirically — not length, an exact
    # term-count cliff). A resume can easily produce 8+ top keywords, so
    # those get split into multiple batches and searched sequentially —
    # effectively "multiple searches to get all the posts" rather than one
    # query that would return nothing. posts_seen/emails_sent/seen_urns
    # carry over across batches so overall limits and dedup still apply.
    keyword_batches = chunk_search_keywords(
        config.get("search_keywords", []), config["job_types"],
    )
    if len(keyword_batches) > 1:
        p(f"{len(keyword_batches)} search passes needed to cover all keywords "
          f"(LinkedIn allows max {LI_SEARCH_MAX_TERMS} OR'd terms per query)")

    # Split max_posts and max_runtime_minutes evenly across batches so one
    # batch can't exhaust the whole budget and starve the rest (observed:
    # with a single shared 60-post cap, batch 1 alone used all 60 and batch
    # 2 never ran at all). Each batch still respects the GLOBAL max_emails
    # cap (not split) since outbound email volume is the sensitive one.
    max_runtime_minutes = config.get("max_runtime_minutes", 30)
    per_batch_posts     = max(1, config["max_posts"] // len(keyword_batches))
    per_batch_seconds   = max(60, (max_runtime_minutes * 60) // len(keyword_batches))
    run_deadline        = time.monotonic() + max_runtime_minutes * 60
    p(f"Runtime cap: {max_runtime_minutes} min total "
      f"(~{per_batch_seconds // 60} min / batch)  |  "
      f"Posts/batch: ~{per_batch_posts}")

    async with async_playwright() as pw:
        context, page = await launch_li_session(pw, session_dir)

        seen_urns: set   = set()
        posts_seen: int  = 0
        emails_sent: int = 0

        for batch_idx, kw_batch in enumerate(keyword_batches, 1):
            if (posts_seen >= config["max_posts"] or emails_sent >= config["max_emails"]
                    or time.monotonic() >= run_deadline):
                break
            if len(keyword_batches) > 1:
                p(f"--- Search {batch_idx}/{len(keyword_batches)}: {', '.join(kw_batch)} ---")
            batch_max_posts = min(config["max_posts"], posts_seen + per_batch_posts)
            batch_deadline  = min(run_deadline, time.monotonic() + per_batch_seconds)
            posts_seen, emails_sent = await _run_search_pass(
                page, kw_batch, config, gs, match_keywords, resume_keywords,
                resume_match_threshold, profile_data, seen_urns,
                posts_seen, emails_sent, batch_max_posts, batch_deadline, p,
            )

        p(f"Done.  Posts scanned: {posts_seen}  |  Emails sent: {emails_sent}")
        await context.close()


# ── Login-only mode ───────────────────────────────────────────────────────────

async def login_only(sender_email: str):
    """
    Open a browser window so the user can log in to LinkedIn manually.
    Saves the full session state into the profile's session directory.
    """
    session_dir = _profile_session_dir(sender_email)
    state_file  = session_dir / "li_state.json"

    print(f"\n  Opening browser for profile: {sender_email}")
    print("  Log in to LinkedIn (email/password or Google — both work).")
    print("  Once you see your LinkedIn feed, come back here and press Enter.\n")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            headless=False,
            channel="chrome",
            args=[
                "--disable-blink-features=AutomationControlled",
                "--disable-infobars",
                "--no-first-run",
            ],
            ignore_default_args=["--enable-automation"],
        )
        context = await browser.new_context(viewport={"width": 1280, "height": 800})
        await context.add_init_script(
            "Object.defineProperty(navigator,'webdriver',{get:()=>undefined})"
        )

        page = await context.new_page()
        await page.goto("https://www.linkedin.com/login")

        input("  → Press Enter once you can see your LinkedIn feed: ")

        await context.storage_state(path=str(state_file))
        await browser.close()

    print(f"\n  ✓ Session saved → {state_file}")
    print(f"  ✓ Run:  python -m automation.linkedin.outreach --profile {sender_email}\n")


# ── Entry point ───────────────────────────────────────────────────────────────

def _get_profile_arg() -> str | None:
    """Return value of --profile <email> if provided, else None."""
    if "--profile" in sys.argv:
        idx = sys.argv.index("--profile")
        if idx + 1 < len(sys.argv):
            return sys.argv[idx + 1]
    return None


if __name__ == "__main__":
    profile_arg = _get_profile_arg()

    if "--setup" in sys.argv:
        # python -m automation.linkedin.outreach --setup [--profile email]
        prompt_li_config(preset_email=profile_arg)

    elif "--login" in sys.argv:
        # python -m automation.linkedin.outreach --login --profile email@gmail.com
        if not profile_arg:
            # Pick from profiles.json if available
            _profiles: dict = {}
            if PROFILES_JSON.exists():
                try:
                    _profiles = json.loads(PROFILES_JSON.read_text())
                except Exception:
                    pass
            if _profiles:
                _emails = list(_profiles.keys())
                print("\n  Which profile to log in to LinkedIn with?")
                for i, e in enumerate(_emails, 1):
                    print(f"    {i}. {e}  ({_profiles[e].get('name','')})")
                _choice = input("  Select (number): ").strip()
                try:
                    profile_arg = _emails[int(_choice) - 1]
                except Exception:
                    profile_arg = _emails[0]
            else:
                profile_arg = input("  Enter your Gmail address: ").strip()
        asyncio.run(login_only(profile_arg))

    elif "--parallel" in sys.argv:
        # python -m automation.linkedin.outreach --parallel  → all profiles simultaneously
        all_cfg = _load_all_configs()
        if not all_cfg:
            print("  No profiles configured — run:  python -m automation.linkedin.outreach --setup")
            sys.exit(1)
        print(f"  Running {len(all_cfg)} profile(s) IN PARALLEL...\n")

        import traceback as _tb

        async def _run_one(email: str, cfg: dict):
            tag = email.split("@")[0][:10]
            try:
                await run_outreach(cfg, tag=tag)
            except Exception as exc:
                print(f"\n{'═'*60}")
                print(f"  [ERROR] Profile {email} crashed:")
                _tb.print_exc()
                print(f"{'═'*60}\n")

        async def _run_all_parallel():
            await asyncio.gather(*[
                _run_one(email, cfg) for email, cfg in all_cfg.items()
            ])

        asyncio.run(_run_all_parallel())

    elif "--all" in sys.argv:
        # python -m automation.linkedin.outreach --all  → run every configured profile sequentially
        all_cfg = _load_all_configs()
        if not all_cfg:
            print("  No profiles configured — run:  python -m automation.linkedin.outreach --setup")
            sys.exit(1)
        print(f"  Running {len(all_cfg)} profile(s) sequentially...\n")
        for email, cfg in all_cfg.items():
            print(f"\n{'═'*60}")
            print(f"  Profile: {email}")
            print(f"{'═'*60}")
            asyncio.run(run_outreach(cfg))

    elif "--setup-all" in sys.argv:
        # python -m automation.linkedin.outreach --setup-all
        # ── Full wizard: show status for every profile, configure each one ────
        _profiles: dict = {}
        if PROFILES_JSON.exists():
            try:
                _profiles = json.loads(PROFILES_JSON.read_text())
            except Exception:
                pass

        if not _profiles:
            print("  No profiles.json found — add profiles first.")
            sys.exit(1)

        all_cfg = _load_all_configs()

        W = 62
        print(f"\n{'═'*W}")
        print("  LinkedIn Outreach — Setup Wizard")
        print(f"{'═'*W}\n")
        print(f"  Found {len(_profiles)} profile(s) in profiles.json:\n")

        # ── Status table ──────────────────────────────────────────────────────
        for i, (email, pdata) in enumerate(_profiles.items(), 1):
            sd     = _profile_session_dir(email)
            li_ok  = (sd / "li_state.json").exists()
            gm_ok  = (sd / "gmail_token.json").exists()
            kw_ok  = email in all_cfg
            name   = pdata.get("name", "")
            cfg    = all_cfg.get(email, {})
            kw_str = " ".join(cfg.get("search_keywords", [])) if kw_ok else "—"
            jt_str = " ".join(cfg.get("job_types", []))       if kw_ok else "—"

            print(f"  {i}. {email}  ({name})")
            print(f"     LinkedIn session : {'✓ ready' if li_ok else '✗ missing — run --login'}")
            print(f"     Gmail token      : {'✓ ready' if gm_ok else '✗ missing — will prompt on first send'}")
            print(f"     Keywords config  : {'✓  ' + kw_str if kw_ok else '✗ not configured'}")
            print(f"     Job types        : {jt_str}")
            print()

        # ── Per-profile keyword config ────────────────────────────────────────
        print(f"{'─'*W}")
        ans = input("  Configure / update keywords for each profile? [Y/n]: ").strip().lower()
        if ans not in ("n", "no"):
            for email in _profiles:
                print(f"\n{'─'*W}")
                print(f"  Configuring: {email}")
                print(f"{'─'*W}")
                prompt_li_config(preset_email=email)

        # ── Missing LinkedIn sessions ─────────────────────────────────────────
        missing_li = [e for e in _profiles if not (_profile_session_dir(e) / "li_state.json").exists()]
        if missing_li:
            print(f"\n{'─'*W}")
            print("  The following profiles still need a LinkedIn login:\n")
            for e in missing_li:
                print(f"    python -m automation.linkedin.outreach --login --profile {e}")
            print()

        # ── Final status ──────────────────────────────────────────────────────
        all_cfg = _load_all_configs()
        ready = [e for e in _profiles
                 if (_profile_session_dir(e) / "li_state.json").exists()
                 and e in all_cfg]
        print(f"{'═'*W}")
        print(f"  Setup complete.  {len(ready)}/{len(_profiles)} profile(s) ready to run.\n")
        if len(ready) == len(_profiles):
            print("  Start outreach:")
            print("    python -m automation.linkedin.outreach --parallel   ← both at once")
            print("    python -m automation.linkedin.outreach --all        ← one after another")
        print(f"{'═'*W}\n")

    elif "--list" in sys.argv:
        # python -m automation.linkedin.outreach --list  → show configured profiles
        all_cfg = _load_all_configs()
        _profiles: dict = {}
        if PROFILES_JSON.exists():
            try:
                _profiles = json.loads(PROFILES_JSON.read_text())
            except Exception:
                pass
        source = _profiles or {e: {} for e in all_cfg}
        if not source:
            print("  No profiles configured yet.")
        else:
            print(f"\n  LinkedIn Outreach — Profile Status\n")
            for email in source:
                sd    = _profile_session_dir(email)
                li_ok = "✓" if (sd / "li_state.json").exists()   else "✗"
                gm_ok = "✓" if (sd / "gmail_token.json").exists() else "✗"
                kw_ok = email in all_cfg
                cfg   = all_cfg.get(email, {})
                kw  = " ".join(cfg.get("search_keywords", [])) if kw_ok else "not configured"
                exp = ", ".join(cfg.get("experience_levels", ["any"])) if kw_ok else "—"
                print(f"  {email}")
                print(f"    LinkedIn: {li_ok}  Gmail: {gm_ok}  Keywords: {kw}  Experience: {exp}")

    else:
        # python -m automation.linkedin.outreach [--profile email] [--keywords kw1 kw2] [--date past-week]
        config = load_li_config(profile_arg)
        # CLI overrides (from dashboard)
        if "--keywords" in sys.argv:
            idx = sys.argv.index("--keywords")
            kws = []
            for a in sys.argv[idx + 1:]:
                if a.startswith("--"): break
                kws.append(a)
            if kws:
                config["search_keywords"] = kws
        if "--date" in sys.argv:
            idx = sys.argv.index("--date")
            if idx + 1 < len(sys.argv):
                config["date_filter"] = sys.argv[idx + 1]
        if "--max-years" in sys.argv:
            idx = sys.argv.index("--max-years")
            if idx + 1 < len(sys.argv):
                config["max_years_experience"] = int(sys.argv[idx + 1])
        if "--resume-match" in sys.argv:
            idx = sys.argv.index("--resume-match")
            if idx + 1 < len(sys.argv):
                config["resume_match_threshold"] = int(sys.argv[idx + 1]) / 100
        if "--max-runtime" in sys.argv:
            idx = sys.argv.index("--max-runtime")
            if idx + 1 < len(sys.argv):
                config["max_runtime_minutes"] = int(sys.argv[idx + 1])
        if "--job-types" in sys.argv:
            idx = sys.argv.index("--job-types")
            jts = []
            for a in sys.argv[idx + 1:]:
                if a.startswith("--"): break
                jts.append(a.upper())
            if jts:
                config["job_types"] = jts
        if "--target-roles" in sys.argv:
            idx = sys.argv.index("--target-roles")
            values = []
            for arg in sys.argv[idx + 1:]:
                if arg.startswith("--"): break
                values.append(arg)
            if values:
                # target_roles is NOT merged into search_keywords — doing so used to
                # silently widen the keyword match (and therefore which posts get
                # emailed) to every generic CS/MIS term, defeating the point of a
                # specific --keywords filter like "React".
                config["target_roles"] = values
        if "--experience-levels" in sys.argv:
            idx = sys.argv.index("--experience-levels")
            values = []
            for arg in sys.argv[idx + 1:]:
                if arg.startswith("--"): break
                values.append(arg)
            if values:
                config["experience_levels"] = values
        if "--locations" in sys.argv:
            idx = sys.argv.index("--locations")
            values = []
            for arg in sys.argv[idx + 1:]:
                if arg.startswith("--"): break
                values.append(arg)
            if values:
                config["locations"] = values
        asyncio.run(run_outreach(config))
