# Project Control Tower — Vehicle Development PMO Dashboard

A clean, modular, zero-CDN-dependency **Flask** web application built on top of your `PMO_Stagewise_Master_Corrected 1.xlsx` workbook.

## Quick Start

```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Launch the server
python run.py
```

Open **http://localhost:5000** in your browser.

### Pointing to a Different Excel File
By default, the app reads `data/PMO_Stagewise_Master_Corrected 1.xlsx`. To point it to another location on your machine without editing code, set the `PMO_EXCEL_PATH` environment variable:

```bash
# Windows (PowerShell)
$env:PMO_EXCEL_PATH = "D:\My Storage\PM Dashboard\PMO_Stagewise_Master_Corrected 1.xlsx"
python run.py

# macOS / Linux
export PMO_EXCEL_PATH="/path/to/PMO_Stagewise_Master_Corrected 1.xlsx"
python run.py
```

## Project Structure

```text
pm-dash/
├── app.py                  # Flask routes, REST APIs, and unified TRACKER_CONFIGS
├── data_handler.py         # openpyxl Excel reader/writer + custom_timeline.json manager
├── run.py                  # Dev server launcher
├── requirements.txt        # Python dependencies
├── data/
│   ├── PMO_Stagewise_Master_Corrected 1.xlsx
│   └── custom_timeline.json
├── static/
│   ├── css/
│   │   ├── style.css       # Light (default) & Dark mode tokens, Golden-Ratio grids
│   │   └── timeline.css    # Pure CSS scrollable timeline, icon pills, milestone pins, agenda
│   └── js/
│       ├── main.js         # Theme switcher, sidebar, tooltips, toasts, global search
│       ├── charts.js       # Pure SVG interactive charts (1.618:1 Golden Ratio)
│       ├── timeline.js     # Pure JS scrollable timeline + icon events + milestones + agenda
│       └── tracker.js      # Reusable CRUD, search, filter, sort, & add/remove Excel fields
└── templates/
    ├── base.html           # Persistent sidebar & topbar layout
    ├── index.html          # Executive Summary Control Tower
    ├── timeline.html       # Custom Project Timeline & Agenda List
    ├── tracker.html        # Unified template for OPL, Deliverables, Actions, Contracts, Risks
    ├── milestones.html     # Inline-editable Milestone Matrix + markers
    ├── project_detail.html # Single project variant deep-dive
    ├── all_data.html       # Raw multi-sheet Excel inspector
    └── reports.html        # Printable executive brief & CSV exports
```

## Key Features

- **Executive Summary (`/`)**: Global cross-filters (`Model`, `Vehicle Type`, `Destination`, `Transmission`, `Project Status`), 6 clickable KPI cards, 4 interactive Golden-Ratio (`1.618:1`) SVG charts, stage-chevron timeline preview, and compact summary tables linked to each dedicated page.
- **Custom Project Timeline (`/timeline`)**: Built with pure HTML, CSS, and JavaScript (no external timeline library).
  - Horizontally scrollable with **Month / Quarter / Year** zoom and **Jump to Today**.
  - Add unlimited **Custom Events** with a **Start Date**, selectable **Icon** (pulled from your Excel `Icon` sheet), and optional **End Date**.
  - Drop **Milestone Markers** (vertical dashed line + flag badge) on any date.
  - Switch instantly between **Visual Timeline** and **Chronological Agenda List**.
  - Toggle layers (Excel Phases, Calibrations, Custom Events, Milestones) and visible row fields.
- **Dynamic Fields & Full Excel CRUD**: Every tracker (`OPL`, `Deliverables`, `Actions`, `Contracts`, `Risks`) lets you add/edit/delete rows directly in Excel using `openpyxl` (without corrupting other sheets), plus open **Customize Fields** to toggle columns or add/remove columns directly in Excel.
- **Light & Dark Mode**: Designed primarily for crisp **Light Mode**, with a persistent **Dark Mode** toggle in the topbar.
