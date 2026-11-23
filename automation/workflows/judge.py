"""Decide whether an apply page is a confirmation screen."""
from __future__ import annotations

CONFIRMATION_PHRASES = (
    # generic
    "thank you for applying",
    "thanks for your interest",
    "thanks for applying",
    "application received",
    "we've received your application",
    "we have received your application",
    # workday
    "application submitted",
    "successfully been submitted",
    "successfully submitted your application",
    "you have no more tasks",
    "no more tasks",
)


def is_confirmation(url: str, title: str = "", body: str = "") -> bool:
    if "confirmation" in (url or "").lower():
        return True
    haystack = f"{title or ''} {body or ''}".lower()
    return any(phrase in haystack for phrase in CONFIRMATION_PHRASES)
