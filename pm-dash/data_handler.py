"""
data_handler.py
===============
Central data access layer for the Project Control Tower Flask application.

Responsibilities:
1. Reads all 12 sheets from the master Excel workbook (`PMO_Stagewise_Master_Corrected 1.xlsx`)
   using `openpyxl` so formatting and untouched sheets are NEVER overwritten.
2. Parses the transposed `Main_Timeline_ Master` sheet into structured project variants
   and timeline stage ranges (Mule, DP, PP, MPP, Pilot, SOP, MSIL/Aisin Calibration).
3. Provides full CRUD (Create, Read, Update, Delete) for tabular tracker sheets
   (OPL Sheet, Deliverables, Action_Tracker, Contract_Tracker, Risk_Register, Milestone).
4. Supports dynamic schema customization: adding or removing columns (fields) on any
   tracker sheet directly in Excel.
5. Manages custom timeline events (Start/End + Icon) and Milestone Markers in a clean
   JSON sidecar (`data/custom_timeline.json`) so users can add unlimited timeline items.
"""

from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, date
from typing import Any, Dict, List, Optional

import openpyxl


# ---------------------------------------------------------------------------
# Default Icon Catalog (merges with Excel "Icon" sheet and fixes #VALUE! cells)
# ---------------------------------------------------------------------------
DEFAULT_ICON_FALLBACKS: Dict[str, str] = {
    "Software Preparation": "👨‍💻",
    "Vehicle Build": "🚗",
    "Calibration Fix": "🔧",
    "Data Review": "📊",
    "Software Sharing": "📤",
    "Software Release": "🚀",
    "Reflash": "⚡",
    "MRD": "📦",
    "High Altitude testing": "🏔️",
    "DQR": "📋",
    "Milestone": "🏁",
    "Risk / Blocker": "⚠️",
    "Testing / Validation": "🧪",
    "Sign-off / Approval": "✅",
    "Supplier Delivery": "🚚",
}

# Stage definitions for Main_Timeline_ Master pairing (Start Row, End Row, Label, Color)
STAGE_DEFINITIONS = [
    {"id": "mule", "label": "Mule", "start_key": "Mule Start", "end_key": "Mule End", "color": "#475569", "category": "phase"},
    {"id": "dp", "label": "DP", "start_key": "DP Plan", "end_key": "DP Actual", "color": "#0284C7", "category": "phase"},
    {"id": "pp", "label": "PP", "start_key": "PP Start", "end_key": "PP End", "color": "#2563EB", "category": "phase"},
    {"id": "mpp", "label": "MPP", "start_key": "MPP Start", "end_key": "MPP End", "color": "#4F46E5", "category": "phase"},
    {"id": "pilot", "label": "Pilot", "start_key": "Pilot Start", "end_key": "Pilot End", "color": "#9333EA", "category": "phase"},
    {"id": "sop", "label": "SOP", "start_key": "SOP Start", "end_key": "SOP End", "color": "#059669", "category": "phase"},
    {"id": "msil_p1", "label": "MSIL Cal P1", "start_key": "MSIL Calibration Start P1", "end_key": "MSIL Calibration End P1", "color": "#D97706", "category": "calibration"},
    {"id": "msil_p2", "label": "MSIL Cal P2", "start_key": "MSIL Calibration Start P2", "end_key": "MSIL Calibration End P2", "color": "#EA580C", "category": "calibration"},
    {"id": "aisin_p1", "label": "Aisin Cal P1", "start_key": "Aisin Calibration Start P1", "end_key": "Aisin Calibration End P1", "color": "#0D9488", "category": "calibration"},
    {"id": "aisin_p2", "label": "Aisin Cal P2", "start_key": "Aisin Calibration Start P2", "end_key": "Aisin Calibration End P2", "color": "#0891B2", "category": "calibration"},
]


def _clean_str(value: Any) -> str:
    """Safely convert any Excel cell value to a stripped string."""
    if value is None:
        return ""
    if isinstance(value, (datetime, date)):
        return value.strftime("%Y-%m-%d")
    s = str(value).strip()
    if s.lower() in ("none", "nan", "<na>"):
        return ""
    return s


def _parse_iso_date(value: Any) -> Optional[str]:
    """Convert an Excel date/datetime or date string into ISO 'YYYY-MM-DD' format."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, date):
        return value.strftime("%Y-%m-%d")
    s = str(value).strip()
    if not s or s in ("-", "N/A", "TBD", "None", "nan"):
        return None
    # Try common date formats
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


class DataHandler:
    """
    Thread-friendly Excel + JSON data manager.
    Always opens the Excel workbook fresh on read/write so external edits made
    in Excel are reflected immediately without restarting Flask.
    """

    def __init__(self, excel_path: str, custom_timeline_path: str):
        self.excel_path = excel_path
        self.custom_timeline_path = custom_timeline_path
        self._ensure_custom_timeline_file()

    # -----------------------------------------------------------------------
    # Internal Helpers
    # -----------------------------------------------------------------------
    def _load_wb(self, data_only: bool = True) -> openpyxl.Workbook:
        if not os.path.exists(self.excel_path):
            raise FileNotFoundError(f"Excel workbook not found at: {self.excel_path}")
        return openpyxl.load_workbook(self.excel_path, data_only=data_only)

    def _ensure_custom_timeline_file(self) -> None:
        """Create the custom timeline JSON sidecar if it does not exist yet."""
        os.makedirs(os.path.dirname(self.custom_timeline_path), exist_ok=True)
        if not os.path.exists(self.custom_timeline_path):
            initial = {"events": [], "milestones": []}
            with open(self.custom_timeline_path, "w", encoding="utf-8") as f:
                json.dump(initial, f, indent=2)

    def _read_custom_timeline(self) -> Dict[str, List[Dict[str, Any]]]:
        self._ensure_custom_timeline_file()
        with open(self.custom_timeline_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        data.setdefault("events", [])
        data.setdefault("milestones", [])
        return data

    def _write_custom_timeline(self, data: Dict[str, List[Dict[str, Any]]]) -> None:
        with open(self.custom_timeline_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)

    def get_file_metadata(self) -> Dict[str, Any]:
        """Return workbook path, existence, size, and last modified timestamp."""
        exists = os.path.exists(self.excel_path)
        if not exists:
            return {"path": self.excel_path, "exists": False, "last_updated": "N/A", "size_kb": 0}
        mtime = datetime.fromtimestamp(os.path.getmtime(self.excel_path))
        return {
            "path": self.excel_path,
            "filename": os.path.basename(self.excel_path),
            "exists": True,
            "last_updated": mtime.strftime("%d-%b-%Y %I:%M %p"),
            "size_kb": round(os.path.getsize(self.excel_path) / 1024, 2),
        }

    # -----------------------------------------------------------------------
    # 1. Projects & Main_Timeline_ Master (Transposed Sheet)
    # -----------------------------------------------------------------------
    def get_all_projects(self) -> List[Dict[str, Any]]:
        """
        Parse `Main_Timeline_ Master` (transposed layout: attributes in Col A,
        project variants in Cols B..N) and enrich with Project_Master IDs.
        """
        wb = self._load_wb(data_only=True)
        if "Main_Timeline_ Master" not in wb.sheetnames:
            return []

        ws = wb["Main_Timeline_ Master"]
        # Build a lookup map: stripped_attribute_name -> row_index
        attr_rows: Dict[str, int] = {}
        for r in range(1, ws.max_row + 1):
            key = _clean_str(ws.cell(r, 1).value)
            if key:
                attr_rows[key] = r

        # Optional Project_Master lookup for Project ID & Project Manager
        pm_rows = self.get_sheet_records("Project_Master")["rows"]

        projects: List[Dict[str, Any]] = []
        model_counts: Dict[str, int] = {}

        for col_idx in range(2, ws.max_column + 1):
            model = _clean_str(ws.cell(attr_rows.get("Model", 1), col_idx).value)
            if not model:
                continue

            model_counts[model] = model_counts.get(model, 0) + 1
            variant_num = model_counts[model]

            def val(attr_name: str) -> str:
                r_idx = attr_rows.get(attr_name)
                return _clean_str(ws.cell(r_idx, col_idx).value) if r_idx else ""

            vehicle_type = val("Vehicle Type")
            destination = val("Destination")
            transmission = val("Transmission")
            engine = val("Engine")
            status = val("Status") or "Not Started"

            # Unique human-friendly project key (matches col index for safe updates)
            project_key = f"{model} — {destination}" if destination else f"{model} #{variant_num}"
            project_id = f"PRJ-{col_idx - 1:03d}"
            project_manager = "TBD"

            # Match against Project_Master if available
            if col_idx - 2 < len(pm_rows):
                pm = pm_rows[col_idx - 2]
                project_id = pm.get("Project ID") or project_id
                project_manager = pm.get("Project Manager") or "TBD"

            # Extract all stage intervals for this variant
            stages: List[Dict[str, Any]] = []
            raw_dates: Dict[str, str] = {}
            for attr_name, r_idx in attr_rows.items():
                if attr_name not in ("Model", "Vehicle Type", "Destination", "Transmission", "Engine", "Status"):
                    iso = _parse_iso_date(ws.cell(r_idx, col_idx).value)
                    raw_dates[attr_name] = iso or "-"

            for st in STAGE_DEFINITIONS:
                s_date = _parse_iso_date(ws.cell(attr_rows[st["start_key"]], col_idx).value) if st["start_key"] in attr_rows else None
                e_date = _parse_iso_date(ws.cell(attr_rows[st["end_key"]], col_idx).value) if st["end_key"] in attr_rows else None
                if s_date or e_date:
                    # Handle inverted or single-point dates cleanly
                    start_final = s_date or e_date
                    end_final = e_date or s_date
                    if start_final and end_final and end_final < start_final:
                        start_final, end_final = end_final, start_final
                    stages.append({
                        "id": st["id"],
                        "label": st["label"],
                        "start": start_final,
                        "end": end_final,
                        "color": st["color"],
                        "category": st["category"],
                    })

            projects.append({
                "col_index": col_idx,
                "project_id": project_id,
                "name": project_key,
                "model": model,
                "vehicle_type": vehicle_type,
                "destination": destination,
                "transmission": transmission,
                "engine": engine,
                "project_manager": project_manager,
                "status": status,
                "stages": stages,
                "raw_dates": raw_dates,
            })

        wb.close()
        return projects

    def get_project_by_id(self, project_id: str) -> Optional[Dict[str, Any]]:
        """Fetch a single project variant by Project ID or name."""
        for p in self.get_all_projects():
            if p["project_id"] == project_id or p["name"] == project_id:
                return p
        return None

    def update_project_status(self, col_index: int, new_status: str) -> bool:
        """Update project Status in both Main_Timeline_ Master and Project_Master."""
        wb = self._load_wb(data_only=False)
        if "Main_Timeline_ Master" not in wb.sheetnames:
            wb.close()
            return False

        ws = wb["Main_Timeline_ Master"]
        updated = False
        for r in range(1, ws.max_row + 1):
            if _clean_str(ws.cell(r, 1).value) == "Status":
                ws.cell(r, col_index).value = new_status
                updated = True
                break

        # Mirror to Project_Master row if matching row exists
        if updated and "Project_Master" in wb.sheetnames:
            pm_ws = wb["Project_Master"]
            headers = [_clean_str(pm_ws.cell(1, c).value) for c in range(1, pm_ws.max_column + 1)]
            if "Status" in headers:
                status_col = headers.index("Status") + 1
                pm_row = col_index  # col 2 -> row 2
                if pm_row <= pm_ws.max_row:
                    pm_ws.cell(pm_row, status_col).value = new_status

        if updated:
            wb.save(self.excel_path)
        wb.close()
        return updated

    # -----------------------------------------------------------------------
    # 2. Dropdown Options & Icons
    # -----------------------------------------------------------------------
    def get_dropdown_options(self) -> Dict[str, List[str]]:
        """Read valid dropdown lists from the Excel `Drop Down` sheet."""
        wb = self._load_wb(data_only=True)
        options: Dict[str, List[str]] = {}
        if "Drop Down" not in wb.sheetnames:
            wb.close()
            return options

        ws = wb["Drop Down"]
        for c in range(1, ws.max_column + 1):
            header = _clean_str(ws.cell(1, c).value)
            if not header:
                continue
            vals: List[str] = []
            for r in range(2, ws.max_row + 1):
                v = _clean_str(ws.cell(r, c).value)
                if v and v not in vals:
                    vals.append(v)
            options[header] = vals

        wb.close()
        return options

    def get_icons(self) -> List[Dict[str, str]]:
        """Read icons from the Excel `Icon` sheet and patch #VALUE! with clean emojis."""
        wb = self._load_wb(data_only=True)
        icons: List[Dict[str, str]] = []
        seen_names = set()

        if "Icon" in wb.sheetnames:
            ws = wb["Icon"]
            for r in range(2, ws.max_row + 1):
                name = _clean_str(ws.cell(r, 1).value)
                sym = _clean_str(ws.cell(r, 2).value)
                if not name:
                    continue
                if not sym or sym.startswith("#"):
                    sym = DEFAULT_ICON_FALLBACKS.get(name, "📌")
                icons.append({"name": name, "symbol": sym})
                seen_names.add(name.lower())

        wb.close()

        # Append extra useful icons not already in Excel
        for name, sym in DEFAULT_ICON_FALLBACKS.items():
            if name.lower() not in seen_names:
                icons.append({"name": name, "symbol": sym})
        return icons

    # -----------------------------------------------------------------------
    # 3. Generic Tabular Sheet CRUD + Column Customization
    # -----------------------------------------------------------------------
    def _get_header_and_data_start(self, sheet_name: str) -> tuple[int, int]:
        """
        Return (header_row, data_start_row) for a sheet.
        Note: `OPL Sheet` has Row 1 = Headers, Row 2 = 'Date →' subheader, Row 3+ = Data.
        All other tracker sheets have Row 1 = Headers, Row 2+ = Data.
        """
        if sheet_name == "OPL Sheet":
            return (1, 3)
        return (1, 2)

    def get_sheet_records(self, sheet_name: str) -> Dict[str, Any]:
        """
        Read any tabular sheet into `{columns: [...], rows: [{_row_num, ...}]}`.
        Skips blank/template placeholder rows (like pre-numbered empty rows in OPL Sheet).
        """
        wb = self._load_wb(data_only=True)
        if sheet_name not in wb.sheetnames:
            wb.close()
            return {"sheet_name": sheet_name, "columns": [], "rows": []}

        ws = wb[sheet_name]
        header_row, data_start = self._get_header_and_data_start(sheet_name)

        columns: List[str] = []
        col_indices: List[int] = []
        for c in range(1, ws.max_column + 1):
            h = _clean_str(ws.cell(header_row, c).value)
            if h:
                columns.append(h)
                col_indices.append(c)

        rows: List[Dict[str, Any]] = []
        for r in range(data_start, ws.max_row + 1):
            record: Dict[str, Any] = {"_row_num": r}
            non_empty_content = False
            for col_name, c_idx in zip(columns, col_indices):
                raw_val = ws.cell(r, c_idx).value
                val = _clean_str(raw_val)
                record[col_name] = val
                # For OPL Sheet, ignore pre-filled "Sr. No" alone when checking if row has data
                if val and col_name.lower().replace(".", "").strip() not in ("sr no", "sr"):
                    non_empty_content = True
            if non_empty_content:
                rows.append(record)

        wb.close()
        return {"sheet_name": sheet_name, "columns": columns, "rows": rows}

    def add_sheet_row(self, sheet_name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Append a new record to a tabular Excel sheet (reusing first blank row if pre-numbered)."""
        wb = self._load_wb(data_only=False)
        if sheet_name not in wb.sheetnames:
            wb.close()
            raise ValueError(f"Sheet '{sheet_name}' not found.")

        ws = wb[sheet_name]
        header_row, data_start = self._get_header_and_data_start(sheet_name)
        headers = [_clean_str(ws.cell(header_row, c).value) for c in range(1, ws.max_column + 1)]

        # Find first empty content row (important for OPL Sheet which has Sr. No 1..95 pre-filled)
        target_row = ws.max_row + 1
        for r in range(data_start, ws.max_row + 1):
            has_content = False
            for idx, h in enumerate(headers, start=1):
                if not h or h.lower().replace(".", "").strip() in ("sr no", "sr"):
                    continue
                if _clean_str(ws.cell(r, idx).value):
                    has_content = True
                    break
            if not has_content:
                target_row = r
                break

        # Auto-assign ID/Sr. No if left blank
        for idx, h in enumerate(headers, start=1):
            if not h:
                continue
            val = payload.get(h, "")
            if not val and h.lower().replace(".", "").strip() in ("sr no", "sr"):
                existing_sr = _clean_str(ws.cell(target_row, idx).value)
                val = existing_sr if existing_sr else str(target_row - data_start + 1)
            elif not val and h.endswith(" ID"):
                prefix = h.split()[0][:3].upper()
                val = f"{prefix}-{target_row - data_start + 1:03d}"
            ws.cell(target_row, idx).value = val

        wb.save(self.excel_path)
        wb.close()
        result = {h: payload.get(h, "") for h in headers if h}
        result["_row_num"] = target_row
        return result

    def update_sheet_row(self, sheet_name: str, row_num: int, payload: Dict[str, Any]) -> bool:
        """Update an existing row in a tabular Excel sheet by its 1-indexed Excel row number."""
        wb = self._load_wb(data_only=False)
        if sheet_name not in wb.sheetnames:
            wb.close()
            return False

        ws = wb[sheet_name]
        header_row, data_start = self._get_header_and_data_start(sheet_name)
        if row_num < data_start or row_num > ws.max_row:
            wb.close()
            return False

        for c in range(1, ws.max_column + 1):
            h = _clean_str(ws.cell(header_row, c).value)
            if h and h in payload:
                ws.cell(row_num, c).value = payload[h]

        wb.save(self.excel_path)
        wb.close()
        return True

    def delete_sheet_row(self, sheet_name: str, row_num: int) -> bool:
        """Delete a row from a tabular Excel sheet."""
        wb = self._load_wb(data_only=False)
        if sheet_name not in wb.sheetnames:
            wb.close()
            return False

        ws = wb[sheet_name]
        _, data_start = self._get_header_and_data_start(sheet_name)
        if row_num < data_start or row_num > ws.max_row:
            wb.close()
            return False

        ws.delete_rows(row_num, 1)
        wb.save(self.excel_path)
        wb.close()
        return True

    def add_sheet_column(self, sheet_name: str, column_name: str, default_value: str = "") -> bool:
        """Add a brand-new custom field (column) to a tabular Excel sheet."""
        col_clean = column_name.strip()
        if not col_clean:
            return False

        wb = self._load_wb(data_only=False)
        if sheet_name not in wb.sheetnames:
            wb.close()
            return False

        ws = wb[sheet_name]
        header_row, data_start = self._get_header_and_data_start(sheet_name)
        existing = [_clean_str(ws.cell(header_row, c).value).lower() for c in range(1, ws.max_column + 1)]
        if col_clean.lower() in existing:
            wb.close()
            return False

        new_col = ws.max_column + 1
        ws.cell(header_row, new_col).value = col_clean
        if default_value:
            for r in range(data_start, ws.max_row + 1):
                # Populate only rows that already have content
                if any(_clean_str(ws.cell(r, c).value) for c in range(1, new_col)):
                    ws.cell(r, new_col).value = default_value

        wb.save(self.excel_path)
        wb.close()
        return True

    def delete_sheet_column(self, sheet_name: str, column_name: str) -> bool:
        """Remove a field (column) from a tabular Excel sheet."""
        col_clean = column_name.strip().lower()
        wb = self._load_wb(data_only=False)
        if sheet_name not in wb.sheetnames:
            wb.close()
            return False

        ws = wb[sheet_name]
        header_row, _ = self._get_header_and_data_start(sheet_name)
        target_col = None
        for c in range(1, ws.max_column + 1):
            if _clean_str(ws.cell(header_row, c).value).lower() == col_clean:
                target_col = c
                break

        if target_col is None:
            wb.close()
            return False

        ws.delete_cols(target_col, 1)
        wb.save(self.excel_path)
        wb.close()
        return True

    # -----------------------------------------------------------------------
    # 4. Milestone Matrix Sheet
    # -----------------------------------------------------------------------
    def get_milestone_matrix(self) -> Dict[str, Any]:
        """Read the `Milestone` sheet (Items vs Models matrix)."""
        return self.get_sheet_records("Milestone")

    def update_milestone_cell(self, row_num: int, model_col: str, value: str) -> bool:
        """Update a single date/status cell in the Milestone matrix."""
        return self.update_sheet_row("Milestone", row_num, {model_col: value})

    # -----------------------------------------------------------------------
    # 5. Custom Timeline Events & Milestone Markers (JSON Sidecar)
    # -----------------------------------------------------------------------
    def get_custom_timeline(self) -> Dict[str, List[Dict[str, Any]]]:
        return self._read_custom_timeline()

    def add_timeline_event(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        data = self._read_custom_timeline()
        event = {
            "id": f"evt-{uuid.uuid4().hex[:8]}",
            "title": str(payload.get("title", "Untitled Event")).strip(),
            "project": str(payload.get("project", "All Projects")).strip(),
            "model": str(payload.get("model", "")).strip(),
            "start_date": _parse_iso_date(payload.get("start_date")) or date.today().strftime("%Y-%m-%d"),
            "end_date": _parse_iso_date(payload.get("end_date")) or "",
            "icon": str(payload.get("icon", "📌")).strip() or "📌",
            "icon_name": str(payload.get("icon_name", "Custom")).strip(),
            "color": str(payload.get("color", "#2563EB")).strip() or "#2563EB",
            "status": str(payload.get("status", "Planned")).strip() or "Planned",
            "owner": str(payload.get("owner", "")).strip(),
            "notes": str(payload.get("notes", "")).strip(),
        }
        data["events"].append(event)
        self._write_custom_timeline(data)
        return event

    def update_timeline_event(self, event_id: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        data = self._read_custom_timeline()
        for evt in data["events"]:
            if evt["id"] == event_id:
                for field in ("title", "project", "model", "icon", "icon_name", "color", "status", "owner", "notes"):
                    if field in payload:
                        evt[field] = str(payload[field]).strip()
                if "start_date" in payload:
                    evt["start_date"] = _parse_iso_date(payload["start_date"]) or evt["start_date"]
                if "end_date" in payload:
                    evt["end_date"] = _parse_iso_date(payload["end_date"]) or ""
                self._write_custom_timeline(data)
                return evt
        return None

    def delete_timeline_event(self, event_id: str) -> bool:
        data = self._read_custom_timeline()
        before = len(data["events"])
        data["events"] = [e for e in data["events"] if e["id"] != event_id]
        if len(data["events"]) < before:
            self._write_custom_timeline(data)
            return True
        return False

    def add_milestone_marker(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        data = self._read_custom_timeline()
        marker = {
            "id": f"ms-{uuid.uuid4().hex[:8]}",
            "title": str(payload.get("title", "Milestone Reached")).strip(),
            "project": str(payload.get("project", "All Projects")).strip(),
            "model": str(payload.get("model", "")).strip(),
            "date": _parse_iso_date(payload.get("date")) or date.today().strftime("%Y-%m-%d"),
            "status": str(payload.get("status", "Planned")).strip() or "Planned",
            "color": str(payload.get("color", "#D97706")).strip() or "#D97706",
            "icon": str(payload.get("icon", "🏁")).strip() or "🏁",
            "notes": str(payload.get("notes", "")).strip(),
        }
        data["milestones"].append(marker)
        self._write_custom_timeline(data)
        return marker

    def update_milestone_marker(self, marker_id: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        data = self._read_custom_timeline()
        for ms in data["milestones"]:
            if ms["id"] == marker_id:
                for field in ("title", "project", "model", "status", "color", "icon", "notes"):
                    if field in payload:
                        ms[field] = str(payload[field]).strip()
                if "date" in payload:
                    ms["date"] = _parse_iso_date(payload["date"]) or ms["date"]
                self._write_custom_timeline(data)
                return ms
        return None

    def delete_milestone_marker(self, marker_id: str) -> bool:
        data = self._read_custom_timeline()
        before = len(data["milestones"])
        data["milestones"] = [m for m in data["milestones"] if m["id"] != marker_id]
        if len(data["milestones"]) < before:
            self._write_custom_timeline(data)
            return True
        return False

    # -----------------------------------------------------------------------
    # 6. Executive Dashboard Aggregated Payload
    # -----------------------------------------------------------------------
    def get_dashboard_payload(self) -> Dict[str, Any]:
        """
        Return the complete normalized dataset used by the Executive Summary
        so client-side cross-filtering across KPIs, SVG charts, timeline, and
        summary tables is instantaneous.
        """
        projects = self.get_all_projects()
        opls = self.get_sheet_records("OPL Sheet")["rows"]
        actions = self.get_sheet_records("Action_Tracker")["rows"]
        deliverables = self.get_sheet_records("Deliverables")["rows"]
        contracts = self.get_sheet_records("Contract_Tracker")["rows"]
        risks = self.get_sheet_records("Risk_Register")["rows"]
        custom_tl = self.get_custom_timeline()
        dropdowns = self.get_dropdown_options()
        icons = self.get_icons()

        return {
            "meta": self.get_file_metadata(),
            "projects": projects,
            "opls": opls,
            "actions": actions,
            "deliverables": deliverables,
            "contracts": contracts,
            "risks": risks,
            "custom_events": custom_tl["events"],
            "milestone_markers": custom_tl["milestones"],
            "dropdowns": dropdowns,
            "icons": icons,
            "stage_definitions": STAGE_DEFINITIONS,
        }

    # -----------------------------------------------------------------------
    # 7. All-Sheets Raw Inspector (preserves legacy /all-data capability)
    # -----------------------------------------------------------------------
    def get_all_sheets_raw(self) -> List[Dict[str, Any]]:
        """Return every sheet in the workbook for the Raw Excel Data viewer."""
        wb = self._load_wb(data_only=True)
        sheets: List[Dict[str, Any]] = []
        for name in wb.sheetnames:
            ws = wb[name]
            headers = [_clean_str(ws.cell(1, c).value) or f"Col {c}" for c in range(1, ws.max_column + 1)]
            rows = []
            for r in range(2, ws.max_row + 1):
                vals = [_clean_str(ws.cell(r, c).value) for c in range(1, ws.max_column + 1)]
                if any(vals):
                    rows.append(vals)
            sheets.append({
                "name": name,
                "columns": headers,
                "rows": rows,
                "row_count": len(rows),
                "col_count": len(headers),
            })
        wb.close()
        return sheets
