/**
 * tracker.js
 * ----------
 * Reusable interactive data-table engine powering:
 *   OPL Tracker, Deliverables, Action Tracker, Contract Tracker, Risk Register.
 *
 * Features:
 * - Instant client-side Search, Multi-Dropdown Filters, and Column Sorting
 * - Add / Edit / Delete rows (persisted directly to Excel via Flask API)
 * - Customize Fields (Columns):
 *     * Show/hide any column (saved in localStorage per tracker)
 *     * Add a brand-new field (writes a new column header to the Excel sheet!)
 *     * Permanently remove a custom field from the Excel sheet
 */

(function () {
  "use strict";

  const cfgEl = document.getElementById("trackerBootData");
  if (!cfgEl) return;

  const BOOT = JSON.parse(cfgEl.textContent);
  const SLUG = BOOT.config.slug;
  const VIS_KEY = `pmo-cols-${SLUG}`;

  let columns = [...BOOT.sheet_data.columns];
  let rows = [...BOOT.sheet_data.rows];
  let hiddenCols = new Set(JSON.parse(localStorage.getItem(VIS_KEY) || "[]"));
  let filters = {};
  let searchQuery = "";
  let sortCol = null;
  let sortAsc = true;

  // Read optional URL query params (e.g. /opl?Priority=Critical)
  const urlParams = new URLSearchParams(window.location.search);
  urlParams.forEach((val, key) => {
    if (key === "q") searchQuery = val;
    else filters[key] = val;
  });

  function saveHiddenCols() {
    localStorage.setItem(VIS_KEY, JSON.stringify([...hiddenCols]));
  }

  function getVisibleColumns() {
    return columns.filter((c) => !hiddenCols.has(c));
  }

  function buildFilterBar() {
    const host = document.getElementById("trackerFiltersHost");
    if (!host) return;
    const filterFields = BOOT.config.filter_fields || [];
    let html = `
      <div class="filter-group" style="max-width:260px">
        <label>Search</label>
        <input type="text" id="trackerSearchInput" placeholder="Search all fields..." value="${window.PMO.escapeHtml(searchQuery)}">
      </div>
    `;

    filterFields.forEach((field) => {
      if (!columns.includes(field)) return;
      const values = new Set();
      rows.forEach((r) => { if (r[field]) values.add(r[field]); });
      (BOOT.dropdowns[field] || []).forEach((v) => values.add(v));
      const sorted = [...values].sort();
      const cur = filters[field] || "All";

      html += `
        <div class="filter-group">
          <label>${window.PMO.escapeHtml(field)}</label>
          <select data-filter-field="${window.PMO.escapeHtml(field)}">
            <option value="All">All</option>
            ${sorted.map((v) => `<option value="${window.PMO.escapeHtml(v)}" ${v === cur ? "selected" : ""}>${window.PMO.escapeHtml(v)}</option>`).join("")}
          </select>
        </div>
      `;
    });

    html += `
      <div class="filter-actions">
        <button class="btn btn-sm" id="clearTrackerFiltersBtn">Clear Filters</button>
        <button class="btn btn-sm" id="openFieldsModalBtn">⚙️ Customize Fields</button>
        <a class="btn btn-sm" href="/api/export/${SLUG}.csv">⬇️ CSV</a>
        <button class="btn btn-primary btn-sm" id="openAddRowBtn">+ Add Record</button>
      </div>
    `;

    host.innerHTML = html;

    document.getElementById("trackerSearchInput").addEventListener("input", (e) => {
      searchQuery = e.target.value.trim();
      renderTable();
    });
    host.querySelectorAll("[data-filter-field]").forEach((sel) => {
      sel.addEventListener("change", () => {
        filters[sel.dataset.filterField] = sel.value;
        renderTable();
      });
    });
    document.getElementById("clearTrackerFiltersBtn").addEventListener("click", () => {
      filters = {};
      searchQuery = "";
      buildFilterBar();
      renderTable();
    });
    document.getElementById("openAddRowBtn").addEventListener("click", () => openRowModal(null));
    document.getElementById("openFieldsModalBtn").addEventListener("click", openFieldsModal);
  }

  function getFilteredRows() {
    const q = searchQuery.toLowerCase();
    let result = rows.filter((r) => {
      for (const [k, v] of Object.entries(filters)) {
        if (v && v !== "All" && String(r[k] || "").toLowerCase() !== v.toLowerCase()) return false;
      }
      if (q) {
        const match = columns.some((c) => String(r[c] || "").toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });

    if (sortCol) {
      result.sort((a, b) => {
        const av = String(a[sortCol] || "");
        const bv = String(b[sortCol] || "");
        return sortAsc ? av.localeCompare(bv, undefined, { numeric: true }) : bv.localeCompare(av, undefined, { numeric: true });
      });
    }
    return result;
  }

  function renderTable() {
    const thead = document.getElementById("trackerTableHead");
    const tbody = document.getElementById("trackerTableBody");
    const countEl = document.getElementById("trackerRowCount");
    const visCols = getVisibleColumns();
    const filtered = getFilteredRows();

    if (countEl) countEl.textContent = `${filtered.length} of ${rows.length} records`;

    thead.innerHTML = `
      <tr>
        ${visCols.map((c) => {
          const arrow = sortCol === c ? (sortAsc ? " ▲" : " ▼") : "";
          return `<th class="sortable" data-sort-col="${window.PMO.escapeHtml(c)}">${window.PMO.escapeHtml(c)}${arrow}</th>`;
        }).join("")}
        <th style="width:120px; text-align:right;">Actions</th>
      </tr>
    `;

    thead.querySelectorAll("[data-sort-col]").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.dataset.sortCol;
        if (sortCol === col) sortAsc = !sortAsc;
        else { sortCol = col; sortAsc = true; }
        renderTable();
      });
    });

    if (!filtered.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="${visCols.length + 1}">
            <div class="empty-state">
              <strong>No records to display</strong>
              Click <b>+ Add Record</b> to insert a new row directly into <code>${window.PMO.escapeHtml(BOOT.config.sheet_name)}</code>.
            </div>
          </td>
        </tr>
      `;
      return;
    }

    const badgeFields = BOOT.config.badge_fields || {};
    tbody.innerHTML = filtered
      .map((r) => `
        <tr>
          ${visCols.map((c) => {
            const val = r[c] || "";
            if (badgeFields[c] && val) {
              return `<td><span class="badge ${window.PMO.badgeClass(val)}">${window.PMO.escapeHtml(val)}</span></td>`;
            }
            return `<td>${window.PMO.escapeHtml(val) || "<span style='color:var(--text-muted)'>—</span>"}</td>`;
          }).join("")}
          <td style="text-align:right; white-space:nowrap;">
            <button class="btn btn-sm" data-edit-row="${r._row_num}">Edit</button>
            <button class="btn btn-danger btn-sm" data-del-row="${r._row_num}">✕</button>
          </td>
        </tr>
      `)
      .join("");

    tbody.querySelectorAll("[data-edit-row]").forEach((btn) => {
      btn.addEventListener("click", () => openRowModal(Number(btn.dataset.editRow)));
    });
    tbody.querySelectorAll("[data-del-row]").forEach((btn) => {
      btn.addEventListener("click", () => deleteRow(Number(btn.dataset.delRow)));
    });
  }

  // -------------------------------------------------------------------------
  // Add / Edit / Delete Row
  // -------------------------------------------------------------------------
  function openRowModal(rowNum) {
    const form = document.getElementById("trackerRowForm");
    const fieldsHost = document.getElementById("trackerRowFormFields");
    const titleEl = document.getElementById("trackerRowModalTitle");
    const existing = rowNum ? rows.find((r) => r._row_num === rowNum) : null;

    form.dataset.rowNum = rowNum ? String(rowNum) : "";
    titleEl.textContent = existing ? `Edit Record (Row ${rowNum})` : `Add New ${BOOT.config.title}`;

    fieldsHost.innerHTML = columns
      .map((col) => {
        const val = existing ? existing[col] || "" : "";
        const ddOpts = BOOT.dropdowns[col];
        const isDate = col.toLowerCase().includes("date");
        if (ddOpts && ddOpts.length) {
          return `
            <div class="form-field">
              <label>${window.PMO.escapeHtml(col)}</label>
              <select name="${window.PMO.escapeHtml(col)}">
                <option value="">-- Select --</option>
                ${ddOpts.map((opt) => `<option value="${window.PMO.escapeHtml(opt)}" ${opt === val ? "selected" : ""}>${window.PMO.escapeHtml(opt)}</option>`).join("")}
              </select>
            </div>
          `;
        }
        return `
          <div class="form-field">
            <label>${window.PMO.escapeHtml(col)}</label>
            <input type="${isDate ? "date" : "text"}" name="${window.PMO.escapeHtml(col)}" value="${window.PMO.escapeHtml(val)}" placeholder="Enter ${window.PMO.escapeHtml(col)}">
          </div>
        `;
      })
      .join("");

    window.PMO.openModal("trackerRowModal");
  }

  async function refreshFromServer() {
    const res = await fetch(`/api/tracker/${SLUG}`);
    const data = await res.json();
    columns = data.columns;
    rows = data.rows;
    buildFilterBar();
    renderTable();
  }

  async function deleteRow(rowNum) {
    if (!confirm("Delete this record from the Excel workbook?")) return;
    const res = await fetch(`/api/tracker/${SLUG}/rows/${rowNum}`, { method: "DELETE" });
    const json = await res.json();
    if (json.ok) {
      window.PMO.showToast("Record deleted from Excel", "success");
      await refreshFromServer();
    }
  }

  // -------------------------------------------------------------------------
  // Customize Fields (Toggle Visibility / Add Excel Column / Remove Excel Column)
  // -------------------------------------------------------------------------
  function openFieldsModal() {
    const list = document.getElementById("fieldsToggleList");
    list.innerHTML = columns
      .map(
        (col) => `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; border:1px solid var(--border-color); border-radius:6px;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-weight:500;">
            <input type="checkbox" data-col-vis="${window.PMO.escapeHtml(col)}" ${hiddenCols.has(col) ? "" : "checked"}>
            <span>${window.PMO.escapeHtml(col)}</span>
          </label>
          <button type="button" class="btn btn-danger btn-sm" data-col-remove="${window.PMO.escapeHtml(col)}" title="Remove column from Excel">Remove</button>
        </div>`
      )
      .join("");

    list.querySelectorAll("[data-col-vis]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) hiddenCols.delete(cb.dataset.colVis);
        else hiddenCols.add(cb.dataset.colVis);
        saveHiddenCols();
        renderTable();
      });
    });

    list.querySelectorAll("[data-col-remove]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const colName = btn.dataset.colRemove;
        if (!confirm(`Permanently remove field "${colName}" from the Excel sheet "${BOOT.config.sheet_name}"?`)) return;
        const res = await fetch(`/api/tracker/${SLUG}/columns`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ column_name: colName }),
        });
        const json = await res.json();
        if (json.ok) {
          window.PMO.showToast(`Removed field "${colName}"`, "success");
          await refreshFromServer();
          openFieldsModal();
        }
      });
    });

    window.PMO.openModal("fieldsModal");
  }

  document.addEventListener("DOMContentLoaded", () => {
    buildFilterBar();
    renderTable();

    window.addEventListener("pmo:globalsearch", (e) => {
      searchQuery = e.detail.query;
      const inp = document.getElementById("trackerSearchInput");
      if (inp) inp.value = searchQuery;
      renderTable();
    });

    // Submit Add/Edit Row
    document.getElementById("trackerRowForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const rowNum = form.dataset.rowNum;
      const payload = {};
      new FormData(form).forEach((v, k) => { payload[k] = v; });

      const url = rowNum ? `/api/tracker/${SLUG}/rows/${rowNum}` : `/api/tracker/${SLUG}/rows`;
      const method = rowNum ? "PUT" : "POST";
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.ok) {
        window.PMO.closeModal("trackerRowModal");
        window.PMO.showToast(rowNum ? "Record updated in Excel" : "Record added to Excel", "success");
        await refreshFromServer();
      }
    });

    // Submit Add New Custom Column
    document.getElementById("addFieldForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const colName = e.target.column_name.value.trim();
      const defVal = e.target.default_value.value.trim();
      if (!colName) return;
      const res = await fetch(`/api/tracker/${SLUG}/columns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ column_name: colName, default_value: defVal }),
      });
      const json = await res.json();
      if (json.ok) {
        e.target.reset();
        window.PMO.showToast(`Added custom field "${colName}" to Excel`, "success");
        await refreshFromServer();
        openFieldsModal();
      } else {
        window.PMO.showToast(json.error || "Could not add field", "error");
      }
    });
  });
})();
