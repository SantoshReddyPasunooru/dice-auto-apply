"""Small deterministic review labels; uncertain mail stays uncertain."""

import re

from .models import Classification


RULES = (
    ("offer", "Offer terms or acceptance", r"\b(offer letter|employment offer|offer of employment|accept the offer)\b"),
    ("interview", "Interview scheduling or follow-up", r"\b(interview|schedule a call|availability for a call|meet the hiring manager)\b"),
    ("rtr", "Right-to-represent request", r"\b(right to represent|right-to-represent|\brtr\b|representation consent)\b"),
    ("recruiter", "Human recruiter outreach", r"\b(recruiter|recruiting|talent acquisition|talent partner|staffing consultant|right to represent|representation consent)\b"),
    ("automated", "Automated mailbox notification", r"\b(no.?reply|automatic reply|out of office|delivery status|application received|thanks for applying|thank you for applying|application confirmation|confirmation of submission|submission confirmation|your application for|your .{0,30} application|application status|application update|application review|application:|recent .* application|rejected|not moving forward|move forward with other candidates)\b"),
    ("irrelevant", "Unrelated or promotional mail", r"\b(sale|discount|newsletter|unsubscribe|coupon|today's top news|new jobs posted|job alert|job alerts|jobs based on your profile|job recommendations|recommended jobs|matches your profile|submission deadline|deadline|jobs from)\b"),
)


def classify(message_id: str, subject: str, excerpt: str, sender: str) -> Classification:
    # Quoted replies can contain unrelated earlier requests; only the newest section is evidence.
    current = re.split(r"\n\s*(?:On .+ wrote:|From: .+|>.+)", excerpt, maxsplit=1, flags=re.I)[0]
    text = f"{subject} {current}".lower()
    if re.search(r"(job alert|job notification|jobs? (?:in|from|posted)|posted .* jobs|job board|job recommendation)", text, re.I):
        return Classification("irrelevant", "Job alert or promotional message", message_id)
    if re.search(r"(jobalert|job.?alert|job.?board|job.?recommend|newsletter|marketing)", sender, re.I):
        return Classification("irrelevant", "Job alert or promotional sender", message_id)
    hits = [(category, reason) for category, reason, pattern in RULES if re.search(pattern, text, re.I)]
    if "no-reply" in sender.lower() or "noreply" in sender.lower():
        hits.append(("automated", "Sent by an automated mailbox"))
    unique = {category: reason for category, reason in hits}
    if not unique:
        return Classification("uncertain", "No reliable category signal", message_id)
    if "automated" in unique and len(unique) > 1:
        return Classification("automated", "Sent by an automated mailbox or notification", message_id)
    if len(unique) > 1:
        return Classification("uncertain", "Conflicting category signals", message_id)
    category, reason = next(iter(unique.items()))
    return Classification(category, reason, message_id)
