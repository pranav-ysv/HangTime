"""
Automatic work / distraction labels, from the setup questions Cliff asks.

The answers name what HangTime is for (schoolwork, coding, ...) and what pulls the person
away (YouTube, games, ...). Each answer maps to a list of well-known apps and websites.
Everything seen on this Mac that matches gets a label marked 'auto'. A label the person
sets by hand always wins and is never touched again. Apps that match nothing stay unlabelled.
"""
import json
import time

from . import store

# ---- What each answer means -------------------------------------------------------
# Each entry: (label, websites, apps). A website also matches its subdomains.
USES = {
    "school":   ("work", ["canvas.ncssm.edu", "instructure.com", "classroom.google.com", "docs.google.com",
                          "drive.google.com", "khanacademy.org", "quizlet.com", "desmos.com", "wolframalpha.com",
                          "gradescope.com", "collegeboard.org", "ncssm.edu", "brainly.com", "notion.so"],
                 ["Notes", "Pages", "Keynote", "Numbers", "Microsoft Word", "Microsoft Excel",
                  "Microsoft PowerPoint", "Notion", "GoodNotes", "Notability", "Anki"]),
    "coding":   ("work", ["github.com", "stackoverflow.com", "replit.com", "colab.research.google.com",
                          "leetcode.com", "kaggle.com", "developer.apple.com", "docs.python.org",
                          "developer.mozilla.org", "pypi.org", "claude.ai", "chatgpt.com"],
                 ["Visual Studio Code", "Code", "Cursor", "Terminal", "iTerm2", "Xcode", "PyCharm",
                  "IntelliJ IDEA", "Sublime Text", "Claude", "ChatGPT"]),
    "research": ("work", ["scholar.google.com", "arxiv.org", "jstor.org", "ncbi.nlm.nih.gov", "wikipedia.org",
                          "sciencedirect.com", "nature.com", "researchgate.net", "semanticscholar.org",
                          "biorxiv.org", "springer.com", "claude.ai", "chatgpt.com"],
                 ["Claude", "ChatGPT", "Zotero", "Preview", "Adobe Acrobat Reader", "Adobe Acrobat", "MATLAB", "RStudio"]),
    "reading":  ("work", ["gutenberg.org", "sparknotes.com", "litcharts.com"],
                 ["Books", "Kindle", "Preview"]),
    "writing":  ("work", ["docs.google.com", "grammarly.com", "overleaf.com"],
                 ["Pages", "Microsoft Word", "Notes", "Obsidian", "Ulysses"]),
    "creative": ("work", ["figma.com", "canva.com"],
                 ["Figma", "Adobe Photoshop", "Adobe Illustrator", "GarageBand", "Logic Pro", "Final Cut Pro",
                  "iMovie", "Blender", "Procreate"]),
}
PULLS = {
    "youtube":   ("distraction", ["youtube.com"], []),
    "social":    ("distraction", ["instagram.com", "tiktok.com", "snapchat.com", "x.com", "twitter.com",
                                  "facebook.com", "threads.net", "pinterest.com", "bereal.com", "tumblr.com"], []),
    "games":     ("distraction", ["roblox.com", "chess.com", "lichess.org", "poki.com", "coolmathgames.com",
                                  "crazygames.com", "minecraft.net"],
                  ["Steam", "Minecraft", "Roblox", "RobloxPlayer", "League of Legends", "Epic Games Launcher",
                   "Chess", "Battle.net"]),
    "messaging": ("distraction", ["discord.com", "web.whatsapp.com", "messenger.com", "web.telegram.org"],
                  ["Discord", "Messages", "WhatsApp", "Telegram", "Snapchat"]),
    "streaming": ("distraction", ["netflix.com", "twitch.tv", "hulu.com", "disneyplus.com", "primevideo.com",
                                  "max.com", "crunchyroll.com", "peacocktv.com"], ["TV", "Netflix"]),
    "news":      ("distraction", ["reddit.com", "news.ycombinator.com", "cnn.com", "nytimes.com", "espn.com",
                                  "buzzfeed.com", "foxnews.com", "theverge.com"], []),
    "shopping":  ("distraction", ["amazon.com", "ebay.com", "etsy.com", "shein.com", "temu.com", "stockx.com"], []),
}
HOPES = {"refocus", "cliffhangers", "distractions", "habits"}       # what they want to see (orders the tips)


def clean(answers):
    """Keep only known choices."""
    answers = answers or {}
    return {"uses": [u for u in answers.get("uses", []) if u in USES],
            "pulls": [p for p in answers.get("pulls", []) if p in PULLS],
            "hopes": [h for h in answers.get("hopes", []) if h in HOPES]}


def rules(answers):
    """[(label, kind, value)] from the chosen answers. Distractions are checked first, so if a
    site is in both (rare), the person's own 'this pulls me away' wins."""
    out = []
    for key in answers.get("pulls", []):
        lab, sites, apps = PULLS[key]
        out += [(lab, "site", s) for s in sites] + [(lab, "app", a) for a in apps]
    for key in answers.get("uses", []):
        lab, sites, apps = USES[key]
        out += [(lab, "site", s) for s in sites] + [(lab, "app", a) for a in apps]
    return out


def guess(kind, value, answers):
    if not value:
        return None
    for lab, k, v in rules(answers):
        if k != kind:
            continue
        if kind == "site" and (value == v or value.endswith("." + v)):
            return lab
        if kind == "app" and value.lower() == v.lower():
            return lab
    return None


def get_answers(con, uid):
    raw = store.get_pref(con, uid, "survey", "")
    try:
        return clean(json.loads(raw)) if raw else None
    except ValueError:
        return None


def save_answers(con, uid, answers):
    answers = clean(answers)
    store.set_pref(con, uid, "survey", json.dumps(answers))
    con.execute("DELETE FROM labels WHERE user_id = ? AND source = 'auto'", (uid,))   # re-guess from scratch
    con.commit()
    apply(con, uid, answers)
    return answers


def apply(con, uid, answers=None, days=30):
    """Label everything seen in the last `days` that matches an answer and isn't labelled yet."""
    answers = answers if answers is not None else get_answers(con, uid)
    if not answers:
        return 0
    since = time.time() - days * 86400
    have = store.labels(con, uid)
    seen = [("site", r[0]) for r in con.execute(
        "SELECT DISTINCT site FROM samples WHERE user_id = ? AND ts >= ? AND site IS NOT NULL", (uid, since))]
    seen += [("app", r[0]) for r in con.execute(
        "SELECT DISTINCT app FROM samples WHERE user_id = ? AND ts >= ? AND app IS NOT NULL", (uid, since))]
    n = 0
    for kind, value in seen:
        if (kind, value) in have:
            continue
        lab = guess(kind, value, answers)
        if lab:
            store.set_label(con, uid, kind, value, lab, source="auto")
            n += 1
    return n


def summary(con, uid, answers):
    """What the answers mean, for Cliff to read back: names he'll treat as work / distraction.
    Uses what's actually been seen on this Mac first, then well-known examples."""
    lab = store.labels(con, uid)
    out = {"work": [], "distraction": []}
    for (kind, value), l in lab.items():
        if l in out and guess(kind, value, answers) == l:
            out[l].append(value)
    for l, table, keys in (("work", USES, answers["uses"]), ("distraction", PULLS, answers["pulls"])):
        for key in keys:
            _, sites, apps = table[key]
            for name in (sites[:1] + apps[:1]):
                if name not in out[l]:
                    out[l].append(name)
    return {k: v[:8] for k, v in out.items()}
