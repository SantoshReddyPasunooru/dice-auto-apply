"""Render a humanajob-style playbook from job + applicant."""
from __future__ import annotations


def render_playbook(job: dict, applicant: dict) -> str:
    url = job.get("job_url") or ""
    title = job.get("job_title") or ""
    company = job.get("company") or ""
    first = applicant.get("first_name") or ""
    last = applicant.get("last_name") or ""
    email = applicant.get("email") or ""
    phone = applicant.get("phone") or ""
    linkedin = applicant.get("linkedin_url") or ""
    resume = applicant.get("resume_path") or ""
    return (
        f"# Apply: {title} at {company}\n\n"
        f"1. Open the URL - {url}\n"
        f"2. Scroll to the application form\n"
        f"3. Fill these details\n"
        f"First Name* - {first}\n"
        f"Last Name* - {last}\n"
        f"Email* - {email}\n"
        f"Phone - {phone}\n"
        f"Resume - attach - {resume}\n"
        f"LinkedIn Profile* - {linkedin}\n"
        f"4. Submit the application and save the screenshot\n"
    )
