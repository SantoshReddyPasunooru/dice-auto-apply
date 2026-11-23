from __future__ import annotations

import re
from urllib.parse import urlparse

from .models import Evidence, FieldValue

RULE_VERSION = "1"
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
PHONE_RE = re.compile(r"(?<!\w)(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-])\d{3}[\s.-]\d{4}(?!\w)")
URL_RE = re.compile(r"https?://[^\s<>()]+", re.I)
NAME_RE = re.compile(r"(?:^|\b)(?:best|thanks|thank you|i am|i'm),?\s*\n?\s*([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){1,3}?)(?=\s+at\b|[.,\n]|$)", re.I)
COMPANY_RE = re.compile(r"\b(?:at|with|from)\s+([A-Z][A-Za-z0-9&'-]*(?:\s+[A-Z][A-Za-z0-9&'-]*){0,3}?)(?=[.,;!]|\s+(?:call|email|role|position|about|and)\b|$)", re.I)
ROLE_RE = re.compile(r"\b(?:role|position|opening|opportunity)\s*(?:is|:|-)?\s*([A-Z][A-Za-z0-9 /&,'()-]{2,80}?)(?=\s+https?://|[.!?]|$)", re.I)


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip(" \t\r\n.,;:")).strip()


def _phone(value: str) -> str:
    digits = re.sub(r"\D", "", value)
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    return f"({digits[:3]}) {digits[3:6]}-{digits[6:]}" if len(digits) == 10 else _clean(value)


def _evidence(profile_id: str, message: dict, location: str) -> Evidence:
    return Evidence(profile_id, message["message_id"], message["thread_id"], location, RULE_VERSION)


def _field(value: str, confidence: float, profile_id: str, message: dict, location: str) -> FieldValue:
    return FieldValue(_clean(value), confidence, "accepted", (_evidence(profile_id, message, location),))


def _urls(profile_id: str, message: dict, text: str) -> list[FieldValue]:
    values = []
    for raw in URL_RE.findall(text):
        url = raw.rstrip(".,;")
        parsed = urlparse(url)
        if parsed.scheme in {"http", "https"} and parsed.netloc:
            values.append(_field(url, 0.9, profile_id, message, "body link"))
    return values


def extract_message(profile_id: str, message: dict) -> dict[str, FieldValue | list[FieldValue]]:
    sender = str(message.get("sender", "")).lower()
    text = f'{message.get("subject", "")}\n{message.get("excerpt", "")}'
    fields: dict[str, FieldValue | list[FieldValue]] = {}
    header_email = sender if EMAIL_RE.fullmatch(sender) else ""
    if header_email:
        fields["email"] = _field(header_email.lower(), 0.98, profile_id, message, "from header")
    body_emails = [email.lower() for email in EMAIL_RE.findall(text) if email.lower() != header_email]
    if "email" not in fields and body_emails:
        fields["email"] = _field(body_emails[0], 0.8, profile_id, message, "message text")
    phones = [_phone(item) for item in PHONE_RE.findall(text)]
    if phones:
        fields["phone"] = _field(phones[0], 0.82, profile_id, message, "message text")
    name_match = NAME_RE.search(message.get("excerpt", ""))
    if name_match:
        fields["name"] = _field(name_match.group(1), 0.78, profile_id, message, "signature text")
    company_match = COMPANY_RE.search(text)
    if company_match:
        fields["company"] = _field(company_match.group(1), 0.72, profile_id, message, "message text")
    role_match = ROLE_RE.search(text)
    if role_match:
        fields["role"] = _field(role_match.group(1), 0.7, profile_id, message, "message text")
    links = _urls(profile_id, message, text)
    if links:
        fields["links"] = links
    return fields
