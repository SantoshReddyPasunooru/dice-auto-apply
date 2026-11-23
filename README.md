# Dice Auto Apply

A job-application dashboard for recruiters/agencies who apply on behalf of candidates. Save a candidate's profile and resume once, point it at a job posting, and a real headed Chrome browser — driven by Playwright — fills out the employer's application form for you across whatever ATS the company happens to use (Greenhouse, Lever, Ashby, Workday, Dayforce, Oracle HCM/Taleo, SmartRecruiters, SuccessFactors, and more). You watch it happen, step in when it needs you, and it never submits without your say-so.

It started as a CLI script for Dice.com Easy Apply and LinkedIn recruiter outreach. Those still work — see [Legacy CLI tools](#legacy-cli-tools) — but the current product is the **Company Apply** dashboard: a React frontend, a Node/Express API, and a fleet of browser-automation workers underneath.

![Home](docs/screenshots/home.jpg)

## Screenshots

| Profiles | Company apply |
|---|---|
| ![Customer profile](docs/screenshots/profile-detail.jpg) | ![Company apply](docs/screenshots/company-apply.jpg) |

**Profiles** — one Core Profile per candidate (personal info, work eligibility, experience, education, resumes) that every application reuses.

**Company apply** — paste a job link, or pull live listings from a company's career site by title and location.

![Dashboard](docs/screenshots/dashboard.jpg)

**Dashboard** — one tab per candidate, one row per job. Expand a row to watch its live screenshot, trigger the bot to pick up where it stopped, hand it a resume to upload, or mark it submitted yourself. The bot pauses on sign-in walls, unanswered required questions, or anything it isn't confident about, instead of guessing.

## Quick start

```bash
npm install --prefix backend
npm install --prefix frontend
npx playwright install chromium --with-deps   # from backend/

npm run dev --prefix backend    # http://localhost:4000
npm run dev --prefix frontend   # http://localhost:5173 (or the next free port)
```

Open the frontend URL, register an account, add a customer under **Profiles**, finish their Core Profile, then paste a job link under **Company apply**.

## How it works

1. **Profiles** — add a customer and fill in their Core Profile (contact info, work authorization, experience, resume). This is the data every application pulls from.
2. **Company apply** — save a job URL (or discover several at once from a company's career site), then pick which customers it applies to.
3. The backend launches a real Chrome window per customer, scoped to its own browser profile, and starts filling the form using an ARIA-accessibility-tree read of the page plus an LLM for free-text questions it can't map directly.
4. **Dashboard** — watch it live. A run pauses and asks for input when it hits a login wall, a question it can't confidently answer, or a file upload it can't resolve on its own. You can trigger it to resume, upload a resume by hand, or capture/confirm a screenshot once it's actually submitted.
5. A second, independent check (text-based, backed up by a vision model) looks at the final page before marking anything "submitted" — the bot doesn't just trust that clicking Submit worked.

## Project layout

```
frontend/            React dashboard (Vite)
  src/api/            REST client
  src/components/     ui/, layout/, features/
  src/pages/           one page per feature (Home, Dashboard, Profiles, Company apply, ...)
backend/              Node API (Express) + SQLite
  src/controllers/     HTTP handlers
  src/services/        business logic; drives Chrome via playwright-cli
  src/models/          SQLite access
  src/db/              schema and migrations
  test/                node --test suites
automation/            Python browser workers (legacy CLI tools, run as modules from the project root)
  dice/                Dice Easy Apply              python -m automation.dice.main
  company/              company career sites          python -m automation.company
                        (greenhouse, workday, lever, ashby, microsoft, apple, oracle_hcm)
  linkedin/             apply.py, outreach.py         python -m automation.linkedin.outreach
  handshake/            Handshake apply                python -m automation.handshake.apply
  gmail/                sender.py, monitor.py          python -m automation.gmail.monitor
  resume/               tailor.py, skills.py
  shared/               paths.py, apply_logger.py, recruiter_db.py, job_eligibility.py
config/                reference data kept in git (company DB, custom answers, filters)
data/                  machine-local and gitignored: profiles, credentials, job history,
                        user-data/<uid>/, resumes/, logs/, browser_profiles/, backups/
tests/                 Python tests                   python -m pytest tests
scripts/               maintenance scripts
legacy/                retired Flask/Textual dashboards and the old single-file company_apply.py
```

SQLite lives at `backend/data/app.db`. Every Python path is defined once in `automation/shared/paths.py`.

## Testing

```bash
# Backend (Node)
cd backend && npm test

# Python
python -m pytest tests

# Frontend lint
npm run lint --prefix frontend
```

## Prerequisites

- Node 20+
- Python 3.10+
- Google Chrome installed
- [Ollama](https://ollama.com) running locally, or an `OPENROUTER_API_KEY` — used for free-text question answers and vision-based submission checks

---

## Legacy CLI tools

Two standalone Python scripts that predate the dashboard. They work independently of the backend/frontend above.

- **Dice Apply** — automatically applies to Easy Apply jobs on Dice.com
- **LinkedIn Outreach** — searches LinkedIn for hiring posts, extracts recruiter emails, and sends cold outreach emails with your resume attached

### Installation

```bash
pip install -r requirements.txt
playwright install chromium
```

Pull the Ollama model used for free-text answers:

```bash
ollama pull gemma2:2b
```

### Configuration files

| File | Purpose | Gitignored |
|------|---------|-----------|
| `.env` | Dice credentials, search settings | ✓ |
| `data/profiles.json` | Sender profiles (name, email, skills, work auth) | ✓ |
| `data/resumes.json` | Maps email → resume folder + default resume | ✓ |
| `data/gmail_credentials.json` | Gmail OAuth app credentials from Google Cloud | ✓ |
| `data/linkedin_config.json` | LinkedIn search keywords per profile | ✓ |

### Dice Auto Apply

**1. Create `.env`:**

```bash
cp .env.example .env
```

```env
DICE_EMAIL=your@email.com
DICE_PASSWORD=yourpassword
SEARCH_QUERY=gen ai
POSTED_DATE=ONE
EASY_APPLY=true
SENDER_NAME=Your Full Name
```

`POSTED_DATE` options: `ONE` (today) · `THREE` · `SEVEN` · `THIRTY` · `` (any time)

**2. Set up sender profiles** (`data/profiles.json`):

```json
{
  "your@gmail.com": {
    "name": "Your Name",
    "email": "your@gmail.com",
    "phone": "512-000-0000",
    "location": "Austin, TX",
    "work_auth": "OPT",
    "years_experience": 4,
    "skills": "Python, Gen AI, LangChain, AWS"
  }
}
```

**3. Set up resumes** (`data/resumes.json`):

```json
{
  "your@gmail.com": {
    "resume_folder": "/path/to/your/resumes",
    "default_resume": "/path/to/your/resumes/YourResume.pdf"
  }
}
```

**4. Gmail OAuth** — place `gmail_credentials.json` (downloaded from Google Cloud Console) in `data/`. Auth runs automatically on first email send.

**Run:**

```bash
python -m automation.dice.main
```

The browser opens visibly. The script logs in, searches Dice, and applies to each job. Results are saved to `~/.dice-playwright-profile-{email}/applied_jobs.csv`.

```
Applying to: Senior Gen AI Engineer @ Acme Corp...
  [1/15] ✅ Applied: Senior Gen AI Engineer
  [2/15] ⏭️  Skipped: AI Prompt Engineer — already applied
  [3/15] ⏭️  Skipped: ML Engineer — external - skipped
```

To run a different profile, set `DICE_EMAIL` / `DICE_PASSWORD` in `.env` and run again.

### LinkedIn Recruiter Outreach

Searches LinkedIn posts for recruiter job postings matching your keywords (OPT, W2, C2C, etc.), extracts email addresses from posts, and sends personalised cold outreach emails with your resume.

**Step 1 — Configure search keywords:**

```bash
# Configure all profiles at once (recommended)
python -m automation.linkedin.outreach --setup-all

# Or configure one profile
python -m automation.linkedin.outreach --setup --profile your@gmail.com
```

You'll be asked for search keywords, job types to filter, date range, and max posts/emails per run.

**Step 2 — Log in to LinkedIn:**

```bash
python -m automation.linkedin.outreach --login --profile your@gmail.com
```

A browser window opens — log in, then press Enter in the terminal. Your session is saved so you don't need to log in again until it expires. Repeat per profile.

**Run:**

```bash
python -m automation.linkedin.outreach --profile your@gmail.com   # one profile
python -m automation.linkedin.outreach --all                       # all profiles, sequentially
python -m automation.linkedin.outreach --parallel                  # all profiles, simultaneously
```

```
[yagneshred] ✓ LinkedIn session ready
[santoshpas] ✓ LinkedIn session ready
[yagneshred] [post 1] Gen AI Engineer @ Acme — recruiter@acme.com
[yagneshred] ✓ Email sent → recruiter@acme.com  (resume: YagneshResume.docx)
[yagneshred] Done.  Posts scanned: 60  |  Emails sent: 18
```

**Status / all commands:**

| Command | What it does |
|---------|-------------|
| `--setup-all` | Configure keywords for all profiles (interactive wizard) |
| `--setup --profile email` | Configure one profile |
| `--login --profile email` | Save LinkedIn session for a profile |
| `--profile email` | Run outreach for one profile |
| `--all` | Run all profiles sequentially |
| `--parallel` | Run all profiles at the same time |
| `--list` | Show status of all configured profiles |

### Data files

| File | What's tracked |
|------|---------------|
| `~/.dice-playwright-profile-{email}/applied_jobs.csv` | Every Dice application attempt with status |
| `~/.dice-playwright-profile-{email}/sent_emails.csv` | Every LinkedIn email sent per profile |

Both files prevent duplicates — jobs and recruiters already contacted are automatically skipped on subsequent runs.

### Troubleshooting

| Issue | Fix |
|-------|-----|
| Dice login fails | Check `.env` credentials; solve any CAPTCHA manually in the browser |
| LinkedIn session expired | Re-run `--login --profile email` |
| Gmail sends from wrong account | Delete `~/.dice-playwright-profile-{email}/gmail_token.json` and re-run; select the correct Google account in the OAuth popup |
| No LinkedIn posts found | The search returned no results — try broader keywords in `--setup` |
| Ollama errors | Make sure `ollama serve` is running and `gemma2:2b` is pulled |
| Script hangs | Press Ctrl+C — all results saved so far are in the CSV |
