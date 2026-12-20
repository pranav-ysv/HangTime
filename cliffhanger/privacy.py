"""Removes window titles and sites that should never be stored (password managers, private browsing)."""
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


def clean_site(app, raw_title, site):
    """Drop the site whenever the title was dropped for privacy, or the site is blocklisted."""
    if not site:
        return None
    if raw_title and clean_title(app, raw_title) is None:
        return None
    if app in config.TITLE_BLOCKLIST_APPS:
        return None
    if site in config.SITE_BLOCKLIST:
        return None
    return site
