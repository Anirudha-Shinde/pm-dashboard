"""
app.py
======
Main Flask application for the Project Control Tower (Vehicle Development PMO).

Architecture:
- Page Routes (HTML via Jinja2 templates):
    /                       -> Executive Summary Control Tower
    /timeline               -> Custom Interactive Scrollable Timeline & Agenda View
    /milestones             -> Milestone Matrix & Upcoming Milestones
    /deliverables           -> Deliverables Tracker (CRUD + Custom Fields)
    /opl                    -> Open Point List (OPL) Tracker (CRUD + Custom Fields)
    /actions                -> Action Tracker (CRUD + Custom Fields)
    /contracts              -> Contract Tracker (CRUD + Custom Fields)
    /risks                  -> Risk Register (CRUD + Custom Fields)
    /project/<project_id>   -> Single Project Variant Deep-Dive
    /all-data               -> Raw Excel Multi-Sheet Inspector
    /reports                -> Printable Executive Brief & CSV/JSON Exporter

- JSON REST API Routes (for live filtering, CRUD, custom fields, & timeline):
    GET  /api/dashboard
    POST /api/project/status
    GET/POST/PUT/DELETE /api/tracker/<slug>...
    POST/DELETE /api/tracker/<slug>/columns
    GET/POST/PUT/DELETE /api/timeline/events
    GET/POST/PUT/DELETE /api/timeline/milestones
    POST /api/milestones/cell
    GET  /api/export/<slug>.csv
"""

import csv
import io
import os
from flask import Flask, jsonify, render_template, request, Response

from data_handler import DataHandler

# ---------------------------------------------------------------------------
# App Initialization & Configurable Data Paths
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Override via environment variable PMO_EXCEL_PATH if your Excel file lives elsewhere
DEFAULT_EXCEL_PATH = os.path.join(BASE_DIR, "data", "PMO_Stagewise_Master_Corrected 1.xlsx")
DATA_PATH = os.environ.get("PMO_EXCEL_PATH", DEFAULT_EXCEL_PATH)
CUSTOM_TIMELINE_PATH = os.path.join(BASE_DIR, "data", "custom_timeline.json")

app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("FLASK_SECRET_KEY", "pm-control-tower-dev-key")

data_handler = DataHandler(DATA_PATH, CUSTOM_TIMELINE_PATH)

# ---------------------------------------------------------------------------
# Unified Tracker Configuration (Easy to maintain & extend!)
# ---------------------------------------------------------------------------
TRACKER_CONFIGS = {
    "opl": {
        "slug": "opl",
        "title": "Open Point List (OPL) Tracker",
        "subtitle": "Track engineering issues, countermeasures, owners, and daily updates",
        "sheet_name": "OPL Sheet",
        "nav_key": "opl",
        "accent": "#DC2626",
        "filter_fields": ["Model", "Priority", "Status", "Resposibility"],
        "badge_fields": {"Priority": "priority", "Status": "status"},
    },
    "deliverables": {
        "slug": "deliverables",
        "title": "Deliverables Tracker",
        "subtitle": "Monitor stage deliverables, owners, due dates, and completion progress",
        "sheet_name": "Deliverables",
        "nav_key": "deliverables",
        "accent": "#2563EB",
        "filter_fields": ["Model", "Status", "Owner"],
        "badge_fields": {"Status": "status"},
    },
    "actions": {
        "slug": "actions",
        "title": "Action Tracker",
        "subtitle": "Manage cross-functional action items, owners, and due dates",
        "sheet_name": "Action_Tracker",
        "nav_key": "actions",
        "accent": "#EA580C",
        "filter_fields": ["Status", "Owner"],
        "badge_fields": {"Status": "status"},
    },
    "contracts": {
        "slug": "contracts",
        "title": "Contract Tracker",
        "subtitle": "Track supplier contracts, purchase orders, scope, and approval status",
        "sheet_name": "Contract_Tracker",
        "nav_key": "contracts",
        "accent": "#059669",
        "filter_fields": ["Supplier", "Status"],
        "badge_fields": {"Status": "status"},
    },
    "risks": {
        "slug": "risks",
        "title": "Risk Register",
        "subtitle": "Identify program risks, probability, impact, and mitigation owners",
        "sheet_name": "Risk_Register",
        "nav_key": "risks",
        "accent": "#D97706",
        "filter_fields": ["Impact", "Probability", "Status", "Owner"],
        "badge_fields": {"Impact": "priority", "Probability": "priority", "Status": "status"},
    },
}


@app.context_processor
def inject_globals():
    """Make file metadata available in every template (header timestamp, etc.)."""
    return {"file_meta": data_handler.get_file_metadata()}


# ===========================================================================
# PAGE ROUTES
# ===========================================================================

@app.route("/")
def index():
    """Main Executive Summary Control Tower."""
    payload = data_handler.get_dashboard_payload()
    return render_template("index.html", active_nav="summary", dashboard_data=payload)


@app.route("/timeline")
def timeline():
    """Custom Interactive Scrollable Project Timeline + Agenda List."""
    payload = data_handler.get_dashboard_payload()
    return render_template("timeline.html", active_nav="timeline", timeline_payload=payload)


@app.route("/milestones")
def milestones():
    """Milestone Matrix (from Excel) + Custom Milestone Markers."""
    matrix = data_handler.get_milestone_matrix()
    custom_tl = data_handler.get_custom_timeline()
    projects = data_handler.get_all_projects()
    return render_template(
        "milestones.html",
        active_nav="milestones",
        matrix=matrix,
        markers=custom_tl["milestones"],
        projects=projects,
    )


@app.route("/opl")
def opl_page():
    return _render_tracker("opl")


@app.route("/deliverables")
def deliverables_page():
    return _render_tracker("deliverables")


@app.route("/actions")
def actions_page():
    return _render_tracker("actions")


@app.route("/contracts")
def contracts_page():
    return _render_tracker("contracts")


@app.route("/risks")
def risks_page():
    return _render_tracker("risks")


def _render_tracker(slug: str):
    cfg = TRACKER_CONFIGS[slug]
    sheet_data = data_handler.get_sheet_records(cfg["sheet_name"])
    dropdowns = data_handler.get_dropdown_options()
    return render_template(
        "tracker.html",
        active_nav=cfg["nav_key"],
        config=cfg,
        sheet_data=sheet_data,
        dropdowns=dropdowns,
    )


@app.route("/project/<path:project_id>")
def project_detail(project_id: str):
    """Detailed view for a single vehicle development project variant."""
    project = data_handler.get_project_by_id(project_id)
    if not project:
        return render_template("project_detail.html", active_nav="summary", project=None, related={}), 404

    model = project["model"]
    opls = [r for r in data_handler.get_sheet_records("OPL Sheet")["rows"] if r.get("Model") == model]
    deliverables = [r for r in data_handler.get_sheet_records("Deliverables")["rows"] if r.get("Model") == model]
    custom_tl = data_handler.get_custom_timeline()
    events = [e for e in custom_tl["events"] if e.get("project") in (project["name"], "All Projects") or e.get("model") == model]
    markers = [m for m in custom_tl["milestones"] if m.get("project") in (project["name"], "All Projects") or m.get("model") == model]

    return render_template(
        "project_detail.html",
        active_nav="summary",
        project=project,
        related={"opls": opls, "deliverables": deliverables, "events": events, "markers": markers},
    )


@app.route("/all-data")
def all_data():
    """Raw Excel Workbook Inspector across all sheets."""
    sheets = data_handler.get_all_sheets_raw()
    return render_template("all_data.html", active_nav="all_data", sheets=sheets)


@app.route("/reports")
def reports():
    """Executive Printable Report & Data Export Center."""
    payload = data_handler.get_dashboard_payload()
    return render_template("reports.html", active_nav="reports", dashboard_data=payload, trackers=TRACKER_CONFIGS)


# ===========================================================================
# REST API ROUTES
# ===========================================================================

@app.route("/api/dashboard")
def api_dashboard():
    return jsonify(data_handler.get_dashboard_payload())


@app.route("/api/project/status", methods=["POST"])
def api_update_project_status():
    body = request.get_json(force=True)
    col_index = int(body.get("col_index", 0))
    new_status = str(body.get("status", "")).strip()
    if not col_index or not new_status:
        return jsonify({"ok": False, "error": "col_index and status are required"}), 400
    ok = data_handler.update_project_status(col_index, new_status)
    return jsonify({"ok": ok})


# --- Tracker CRUD & Dynamic Fields API ---
@app.route("/api/tracker/<slug>", methods=["GET"])
def api_tracker_list(slug: str):
    if slug not in TRACKER_CONFIGS:
        return jsonify({"error": "Unknown tracker"}), 404
    return jsonify(data_handler.get_sheet_records(TRACKER_CONFIGS[slug]["sheet_name"]))


@app.route("/api/tracker/<slug>/rows", methods=["POST"])
def api_tracker_add_row(slug: str):
    if slug not in TRACKER_CONFIGS:
        return jsonify({"error": "Unknown tracker"}), 404
    payload = request.get_json(force=True) or {}
    row = data_handler.add_sheet_row(TRACKER_CONFIGS[slug]["sheet_name"], payload)
    return jsonify({"ok": True, "row": row})


@app.route("/api/tracker/<slug>/rows/<int:row_num>", methods=["PUT"])
def api_tracker_update_row(slug: str, row_num: int):
    if slug not in TRACKER_CONFIGS:
        return jsonify({"error": "Unknown tracker"}), 404
    payload = request.get_json(force=True) or {}
    ok = data_handler.update_sheet_row(TRACKER_CONFIGS[slug]["sheet_name"], row_num, payload)
    return jsonify({"ok": ok})


@app.route("/api/tracker/<slug>/rows/<int:row_num>", methods=["DELETE"])
def api_tracker_delete_row(slug: str, row_num: int):
    if slug not in TRACKER_CONFIGS:
        return jsonify({"error": "Unknown tracker"}), 404
    ok = data_handler.delete_sheet_row(TRACKER_CONFIGS[slug]["sheet_name"], row_num)
    return jsonify({"ok": ok})


@app.route("/api/tracker/<slug>/columns", methods=["POST"])
def api_tracker_add_column(slug: str):
    if slug not in TRACKER_CONFIGS:
        return jsonify({"error": "Unknown tracker"}), 404
    body = request.get_json(force=True) or {}
    col_name = str(body.get("column_name", "")).strip()
    default_val = str(body.get("default_value", "")).strip()
    if not col_name:
        return jsonify({"ok": False, "error": "column_name is required"}), 400
    ok = data_handler.add_sheet_column(TRACKER_CONFIGS[slug]["sheet_name"], col_name, default_val)
    return jsonify({"ok": ok, "error": None if ok else "Column already exists or invalid"})


@app.route("/api/tracker/<slug>/columns", methods=["DELETE"])
def api_tracker_delete_column(slug: str):
    if slug not in TRACKER_CONFIGS:
        return jsonify({"error": "Unknown tracker"}), 404
    body = request.get_json(force=True) or {}
    col_name = str(body.get("column_name", "")).strip()
    ok = data_handler.delete_sheet_column(TRACKER_CONFIGS[slug]["sheet_name"], col_name)
    return jsonify({"ok": ok})


# --- Milestone Matrix API ---
@app.route("/api/milestones/cell", methods=["POST"])
def api_milestone_update_cell():
    body = request.get_json(force=True) or {}
    ok = data_handler.update_milestone_cell(
        int(body.get("row_num", 0)),
        str(body.get("model_col", "")),
        str(body.get("value", "")),
    )
    return jsonify({"ok": ok})


# --- Custom Timeline Events & Milestone Markers API ---
@app.route("/api/timeline/events", methods=["GET", "POST"])
def api_timeline_events():
    if request.method == "GET":
        return jsonify(data_handler.get_custom_timeline()["events"])
    payload = request.get_json(force=True) or {}
    event = data_handler.add_timeline_event(payload)
    return jsonify({"ok": True, "event": event})


@app.route("/api/timeline/events/<event_id>", methods=["PUT", "DELETE"])
def api_timeline_event_item(event_id: str):
    if request.method == "PUT":
        payload = request.get_json(force=True) or {}
        evt = data_handler.update_timeline_event(event_id, payload)
        return jsonify({"ok": evt is not None, "event": evt})
    ok = data_handler.delete_timeline_event(event_id)
    return jsonify({"ok": ok})


@app.route("/api/timeline/milestones", methods=["GET", "POST"])
def api_timeline_milestones():
    if request.method == "GET":
        return jsonify(data_handler.get_custom_timeline()["milestones"])
    payload = request.get_json(force=True) or {}
    marker = data_handler.add_milestone_marker(payload)
    return jsonify({"ok": True, "milestone": marker})


@app.route("/api/timeline/milestones/<marker_id>", methods=["PUT", "DELETE"])
def api_timeline_milestone_item(marker_id: str):
    if request.method == "PUT":
        payload = request.get_json(force=True) or {}
        ms = data_handler.update_milestone_marker(marker_id, payload)
        return jsonify({"ok": ms is not None, "milestone": ms})
    ok = data_handler.delete_milestone_marker(marker_id)
    return jsonify({"ok": ok})


# --- CSV Export API ---
@app.route("/api/export/<slug>.csv")
def api_export_csv(slug: str):
    if slug not in TRACKER_CONFIGS:
        return "Unknown tracker", 404
    sheet_data = data_handler.get_sheet_records(TRACKER_CONFIGS[slug]["sheet_name"])
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(sheet_data["columns"])
    for row in sheet_data["rows"]:
        writer.writerow([row.get(col, "") for col in sheet_data["columns"]])
    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={slug}_export.csv"},
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
