"""Removes window titles that should never be stored (password managers, private browsing)."""
from . import config


def clean_title(app, title):
    if not title:
        return None
    if app in config.TITLE_BLOCKLIST_APPS:
        return None
    low = title.lower()
    if any(w.lower() in low for w in config.TITLE_BLOCKLIST_WORDS):
        return None
    return title
