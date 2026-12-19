"""
Run the app:

  python -m cliffhanger            menu bar + logger + dashboard (normal use)
  python -m cliffhanger logger     logger only, printing each sample (for testing)
  python -m cliffhanger dashboard  dashboard only, on http://127.0.0.1:8765
"""
import sys


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "app"
    if mode == "logger":
        from .logger import run_headless
        run_headless()
    elif mode == "dashboard":
        from . import config
        from .dashboard.server import serve
        print(f"Dashboard on http://{config.DASHBOARD_HOST}:{config.DASHBOARD_PORT}/")
        serve()
    else:
        from .menubar import run
        run()


if __name__ == "__main__":
    main()
