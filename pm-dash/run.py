#!/usr/bin/env python3
"""
run.py
======
Convenience launcher for the Project Control Tower Flask server.
Usage:
    python run.py
"""

from app import app, DATA_PATH

if __name__ == "__main__":
    print("=" * 60)
    print("  PROJECT CONTROL TOWER — Vehicle Development PMO")
    print("=" * 60)
    print(f"  Excel Source : {DATA_PATH}")
    print("  Local URL    : http://localhost:5000")
    print("  Press Ctrl+C to stop")
    print("=" * 60)
    app.run(host="0.0.0.0", port=5000, debug=True, use_reloader=True)
