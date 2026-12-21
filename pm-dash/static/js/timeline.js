/**
 * timeline.js
 * -----------
 * Pure HTML / CSS / JavaScript Customizable Scrollable Project Timeline & Agenda Engine.
 *
 * Capabilities:
 * - Zero external libraries — easy to read, debug, and customize.
 * - Renders Excel project stage bars (Mule, DP, PP, MPP, Pilot, SOP, Calibrations).
 * - Unlimited Custom Events: pick a Start Date + Icon (from Excel Icon sheet) + optional End Date.
 *   * Start-only event -> floating icon pill at exact Start Date.
 *   * Start + End event -> connected colored range bar with start icon & end cap.
 * - Milestone Markers: vertical dashed line + flag badge ("Milestone 1 Reached") on any date.
 * - Smooth horizontal scrolling, Zoom levels (Month / Quarter / Year), Jump to Today.
 * - Dual View: Visual Timeline <-> Chronological Agenda List.
 * - Live Search, Model/Status Filters, and Show/Hide Layer & Metadata Field toggles.
 */

(function () {
  "use strict";

  const payloadEl = document.getElementById("timelinePayloadData");
  if (!payloadEl) return;

  const DATA = JSON.parse(payloadEl.textContent);
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // Zoom -> pixels per month
  const ZOOM_PX = { month: 88, quarter: 44, year: 22 };

  const state = {
    view: "timeline",       // "timeline" | "agenda"
    zoom: "month",          // "month" | "quarter" | "year"
    filterModel: "All",
    filterStatus: "All",
    search: "",
    layers: {
      phases: true,
      calibrations: true,
      customEvents: true,
      milestones: true,
    },
    fields: {
      destination: true,
      transmission: true,
      engine: false,
    },
    selectedIcon: (DATA.icons[0] && DATA.icons[0].symbol) || "📌",
    selectedIconName: (DATA.icons[0] && DATA.icons[0].name) || "Custom",
  };

  // -------------------------------------------------------------------------
  // Date Math Helpers
  // -------------------------------------------------------------------------
  function parseDate(iso) {
    if (!iso || iso === "-") return null;
    const parts = iso.split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatReadable(iso) {
    const d = parseDate(iso);
    if (!d) return "—";
    return `${String(d.getDate()).padStart(2, "0")}-${MONTH_NAMES[d.getMonth()]}-${d.getFullYear()}`;
  }

  function computeTimelineBounds() {
    const allDates = [new Date()];
    DATA.projects.forEach((p) => {
      p.stages.forEach((s) => {
        if (s.start) allDates.push(parseDate(s.start));
        if (s.end) allDates.push(parseDate(s.end));
      });
    });
    DATA.custom_events.forEach((e) => {
      if (e.start_date) allDates.push(parseDate(e.start_date));
      if (e.end_date) allDates.push(parseDate(e.end_date));
    });
    DATA.milestone_markers.forEach((m) => {
      if (m.date) allDates.push(parseDate(m.date));
    });

    const valid = allDates.filter(Boolean);
    let minD = new Date(Math.min(...valid.map((d) => d.getTime())));
    let maxD = new Date(Math.max(...valid.map((d) => d.getTime())));

    // Add 2 months padding on left and 3 months on right
    const startMonth = new Date(minD.getFullYear(), minD.getMonth() - 2, 1);
    const endMonth = new Date(maxD.getFullYear(), maxD.getMonth() + 3, 1);

    const months = [];
    const cur = new Date(startMonth.getFullYear(), startMonth.getMonth(), 1);
    while (cur <= endMonth) {
      months.push({ year: cur.getFullYear(), month: cur.getMonth(), label: MONTH_NAMES[cur.getMonth()] });
      cur.setMonth(cur.getMonth() + 1);
    }
    return { startMonth, months };
  }

  function dateToPx(iso, startMonth, pxPerMonth) {
    const d = parseDate(iso);
    if (!d) return null;
    const monthsDiff = (d.getFullYear() - startMonth.getFullYear()) * 12 + (d.getMonth() - startMonth.getMonth());
    const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const dayFraction = (d.getDate() - 1) / daysInMonth;
    return Math.round((monthsDiff + dayFraction) * pxPerMonth);
  }

  // -------------------------------------------------------------------------
  // Filtering Helpers
  // -------------------------------------------------------------------------
  function getFilteredProjects() {
    const q = state.search.toLowerCase();
    return DATA.projects.filter((p) => {
      if (state.filterModel !== "All" && p.model !== state.filterModel) return false;
      if (state.filterStatus !== "All" && p.status !== state.filterStatus) return false;
      if (q) {
        const hay = `${p.name} ${p.model} ${p.destination} ${p.engine} ${p.status}`.toLowerCase();
        const hasMatchingEvent = DATA.custom_events.some(
          (e) => (e.project === p.name || e.model === p.model) && e.title.toLowerCase().includes(q)
        );
        if (!hay.includes(q) && !hasMatchingEvent) return false;
      }
      return true;
    });
  }

  function eventMatchesSearch(evt) {
    if (!state.search) return true;
    const q = state.search.toLowerCase();
    return `${evt.title} ${evt.project} ${evt.owner} ${evt.notes} ${evt.status}`.toLowerCase().includes(q);
  }

  // -------------------------------------------------------------------------
  // Render Visual Scrollable Timeline
  // -------------------------------------------------------------------------
  function renderTimeline() {
    const host = document.getElementById("timelineCanvasHost");
    if (!host) return;

    const { startMonth, months } = computeTimelineBounds();
    const pxPerMonth = ZOOM_PX[state.zoom];
    const totalTrackWidth = months.length * pxPerMonth;
    const projects = getFilteredProjects();

    // Group years for top header band
    const yearGroups = [];
    months.forEach((m) => {
      const last = yearGroups[yearGroups.length - 1];
      if (last && last.year === m.year) last.count += 1;
      else yearGroups.push({ year: m.year, count: 1 });
    });

    const todayPx = dateToPx(new Date().toISOString().slice(0, 10), startMonth, pxPerMonth);

    // Build Header HTML
    const yearHtml = yearGroups
      .map((y) => `<div class="tl-year-cell" style="width:${y.count * pxPerMonth}px">${y.year}</div>`)
      .join("");
    const monthHtml = months
      .map((m) => `<div class="tl-month-cell" style="width:${pxPerMonth}px">${state.zoom === "year" && m.month % 3 !== 0 ? "" : m.label}</div>`)
      .join("");
    const gridHtml = months.map(() => `<div class="tl-grid-cell" style="width:${pxPerMonth}px"></div>`).join("");

    // Global Milestone Markers ("All Projects")
    const globalMarkers = state.layers.milestones
      ? DATA.milestone_markers.filter((m) => m.project === "All Projects" || !m.project)
      : [];

    let rowsHtml = "";

    // Optional Program-Wide Swimlane if there are "All Projects" events or global milestones
    const globalEvents = state.layers.customEvents
      ? DATA.custom_events.filter((e) => (e.project === "All Projects" || !e.project) && eventMatchesSearch(e))
      : [];

    if (globalEvents.length || globalMarkers.length) {
      rowsHtml += buildSwimlaneHtml({
        title: "Program-Wide Milestones & Events",
        subtitle: "Applies across all vehicle programs",
        projectKey: "All Projects",
        stages: [],
        events: globalEvents,
        markers: globalMarkers,
        startMonth,
        pxPerMonth,
        totalTrackWidth,
        gridHtml,
        todayPx,
        isGlobal: true,
      });
    }

    projects.forEach((p) => {
      const visibleStages = p.stages.filter((s) => {
        if (s.category === "phase" && !state.layers.phases) return false;
        if (s.category === "calibration" && !state.layers.calibrations) return false;
        return true;
      });

      const laneEvents = state.layers.customEvents
        ? DATA.custom_events.filter((e) => e.project === p.name && eventMatchesSearch(e))
        : [];

      const laneMarkers = state.layers.milestones
        ? DATA.milestone_markers.filter((m) => m.project === p.name)
        : [];

      const metaBits = [];
      if (state.fields.destination && p.destination) metaBits.push(p.destination);
      if (state.fields.transmission && p.transmission) metaBits.push(p.transmission);
      if (state.fields.engine && p.engine) metaBits.push(p.engine);

      rowsHtml += buildSwimlaneHtml({
        title: `<a href="/project/${encodeURIComponent(p.project_id)}" style="color:inherit;text-decoration:underline dotted;">${window.PMO.escapeHtml(p.model)}</a> <span class="badge ${window.PMO.badgeClass(p.status)}">${window.PMO.escapeHtml(p.status)}</span>`,
        subtitle: metaBits.join(" • ") || p.project_id,
        projectKey: p.name,
        stages: visibleStages,
        events: laneEvents,
        markers: laneMarkers,
        startMonth,
        pxPerMonth,
        totalTrackWidth,
        gridHtml,
        todayPx,
        isGlobal: false,
      });
    });

    if (!rowsHtml) {
      rowsHtml = `<div class="empty-state"><strong>No projects match your current filters</strong>Try clearing search or filter dropdowns.</div>`;
    }

    host.innerHTML = `
      <div class="tl-canvas" style="width:${240 + totalTrackWidth}px">
        <div class="tl-header-row">
          <div class="tl-sticky-col">Project / Variant</div>
          <div class="tl-axis-track" style="width:${totalTrackWidth}px">
            <div class="tl-year-band">${yearHtml}</div>
            <div class="tl-month-band">${monthHtml}</div>
            ${todayPx !== null && todayPx >= 0 && todayPx <= totalTrackWidth
              ? `<div class="tl-today-tag" style="left:${todayPx}px">Today</div>`
              : ""}
          </div>
        </div>
        ${rowsHtml}
      </div>
    `;

    bindTimelineInteractions(host);
    host.dataset.todayPx = todayPx !== null ? String(todayPx) : "0";
  }

  function buildSwimlaneHtml(cfg) {
    const { title, subtitle, stages, events, markers, startMonth, pxPerMonth, totalTrackWidth, gridHtml, todayPx } = cfg;

    // Pack overlapping items cleanly into sub-tracks so bars/events NEVER collide!
    const stageTracksEnd = [];
    const placedStages = stages
      .map((s) => {
        const x1 = dateToPx(s.start, startMonth, pxPerMonth);
        const x2 = dateToPx(s.end, startMonth, pxPerMonth);
        if (x1 === null) return null;
        const w = Math.max(28, (x2 !== null ? x2 : x1) - x1 + 6);
        let track = stageTracksEnd.findIndex((endX) => x1 >= endX + 4);
        if (track === -1) {
          track = stageTracksEnd.length;
          stageTracksEnd.push(x1 + w);
        } else {
          stageTracksEnd[track] = x1 + w;
        }
        return { ...s, x: x1, w, track };
      })
      .filter(Boolean);

    const baseEventTop = Math.max(10, placedStages.length ? stageTracksEnd.length * 28 + 12 : 12);
    const eventTracksEnd = [];
    const placedEvents = events
      .map((e) => {
        const x1 = dateToPx(e.start_date, startMonth, pxPerMonth);
        const x2 = e.end_date ? dateToPx(e.end_date, startMonth, pxPerMonth) : null;
        if (x1 === null) return null;
        const hasEnd = x2 !== null && x2 > x1 + 6;
        const w = hasEnd ? Math.max(88, x2 - x1) : Math.max(120, e.title.length * 7 + 44);
        let track = eventTracksEnd.findIndex((endX) => x1 >= endX + 8);
        if (track === -1) {
          track = eventTracksEnd.length;
          eventTracksEnd.push(x1 + w);
        } else {
          eventTracksEnd[track] = x1 + w;
        }
        return { ...e, x: x1, w, hasEnd, top: baseEventTop + track * 32 };
      })
      .filter(Boolean);

    const laneHeight = Math.max(76, baseEventTop + eventTracksEnd.length * 32 + 16);

    const stageBarsHtml = placedStages
      .map((s) => {
        const top = 10 + s.track * 28;
        const tip = `${s.label} (${formatReadable(s.start)} → ${formatReadable(s.end)})`;
        return `<div class="tl-stage-bar" style="left:${s.x}px; width:${s.w}px; top:${top}px; background:${s.color}" data-tip="${window.PMO.escapeHtml(tip)}">${window.PMO.escapeHtml(s.label)}</div>`;
      })
      .join("");

    const eventBarsHtml = placedEvents
      .map((e) => {
        const rangeText = e.end_date ? `${formatReadable(e.start_date)} → ${formatReadable(e.end_date)}` : `${formatReadable(e.start_date)} (Single Event)`;
        const tip = `${e.icon} ${e.title}<br>${rangeText}${e.owner ? `<br>Owner: ${e.owner}` : ""}${e.notes ? `<br>${e.notes}` : ""}<br><span style="opacity:0.75">Click to edit or delete</span>`;
        return `
          <div class="tl-event-item ${e.hasEnd ? "" : "point-only"}"
               data-event-id="${window.PMO.escapeHtml(e.id)}"
               data-tip="${window.PMO.escapeHtml(tip)}"
               style="left:${e.x}px; ${e.hasEnd ? `width:${e.w}px;` : ""} top:${e.top}px; background:${e.color}">
            <span class="tl-event-icon-badge">${e.icon}</span>
            <span>${window.PMO.escapeHtml(e.title)}</span>
            ${e.hasEnd ? `<span class="tl-event-end-cap" title="Ends ${e.end_date}"></span>` : ""}
          </div>
        `;
      })
      .join("");

    const markerHtml = markers
      .map((m) => {
        const x = dateToPx(m.date, startMonth, pxPerMonth);
        if (x === null) return "";
        const tip = `${m.icon} <strong>${m.title}</strong><br>Date: ${formatReadable(m.date)}<br>Status: ${m.status}${m.notes ? `<br>${m.notes}` : ""}<br><span style="opacity:0.75">Click to edit or delete</span>`;
        return `
          <div class="tl-milestone-pin" style="left:${x}px; --ms-color:${m.color}">
            <div class="tl-milestone-line"></div>
            <div class="tl-milestone-flag" data-milestone-id="${window.PMO.escapeHtml(m.id)}" data-tip="${window.PMO.escapeHtml(tip)}">
              <span>${m.icon}</span><span>${window.PMO.escapeHtml(m.title)}</span>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="tl-row" style="min-height:${laneHeight}px">
        <div class="tl-sticky-col">
          <div class="tl-project-title">${title}</div>
          <div class="tl-project-meta">${subtitle}</div>
        </div>
        <div class="tl-lane-track" style="width:${totalTrackWidth}px; min-height:${laneHeight}px">
          <div class="tl-gridlines">${gridHtml}</div>
          ${todayPx !== null && todayPx >= 0 && todayPx <= totalTrackWidth ? `<div class="tl-today-line" style="left:${todayPx}px"></div>` : ""}
          ${stageBarsHtml}
          ${eventBarsHtml}
          ${markerHtml}
        </div>
      </div>
    `;
  }

  function bindTimelineInteractions(host) {
    host.querySelectorAll("[data-tip]").forEach((node) => {
      node.addEventListener("mousemove", (e) => window.PMO.showTooltip(node.dataset.tip, e.clientX, e.clientY));
      node.addEventListener("mouseleave", () => window.PMO.hideTooltip());
    });

    host.querySelectorAll("[data-event-id]").forEach((node) => {
      node.addEventListener("click", () => openEventModal(node.dataset.eventId));
    });

    host.querySelectorAll("[data-milestone-id]").forEach((node) => {
      node.addEventListener("click", () => openMilestoneModal(node.dataset.milestoneId));
    });
  }

  // -------------------------------------------------------------------------
  // Render Chronological Agenda List View
  // -------------------------------------------------------------------------
  function renderAgenda() {
    const host = document.getElementById("agendaListHost");
    if (!host) return;

    const items = [];
    const projects = getFilteredProjects();
    const allowedProjectNames = new Set(projects.map((p) => p.name));

    // 1. Excel Stages
    projects.forEach((p) => {
      p.stages.forEach((s) => {
        if (s.category === "phase" && !state.layers.phases) return;
        if (s.category === "calibration" && !state.layers.calibrations) return;
        if (!s.start) return;
        items.push({
          date: s.start,
          endDate: s.end,
          icon: s.category === "calibration" ? "🔧" : "📅",
          title: `${p.model} (${p.destination}) — ${s.label}`,
          subtitle: `Excel Stage • ${formatReadable(s.start)} → ${formatReadable(s.end)}`,
          badge: p.status,
          type: "stage",
          color: s.color,
        });
      });
    });

    // 2. Custom Events
    if (state.layers.customEvents) {
      DATA.custom_events.forEach((e) => {
        if (e.project !== "All Projects" && !allowedProjectNames.has(e.project)) return;
        if (!eventMatchesSearch(e)) return;
        items.push({
          date: e.start_date,
          endDate: e.end_date,
          icon: e.icon || "📌",
          title: e.title,
          subtitle: `${e.project}${e.end_date ? ` • Ends ${formatReadable(e.end_date)}` : " • Single-day event"}${e.owner ? ` • Owner: ${e.owner}` : ""}`,
          badge: e.status,
          type: "event",
          id: e.id,
          color: e.color,
        });
      });
    }

    // 3. Milestone Markers
    if (state.layers.milestones) {
      DATA.milestone_markers.forEach((m) => {
        if (m.project !== "All Projects" && !allowedProjectNames.has(m.project)) return;
        if (state.search && !`${m.title} ${m.project} ${m.notes}`.toLowerCase().includes(state.search.toLowerCase())) return;
        items.push({
          date: m.date,
          icon: m.icon || "🏁",
          title: m.title,
          subtitle: `Milestone Marker • ${m.project}${m.notes ? ` • ${m.notes}` : ""}`,
          badge: m.status,
          type: "milestone",
          id: m.id,
          color: m.color,
        });
      });
    }

    items.sort((a, b) => (a.date || "").localeCompare(b.date || ""));

    if (!items.length) {
      host.innerHTML = `<div class="card"><div class="empty-state"><strong>No agenda items found</strong>Add a custom event, milestone marker, or broaden your filters.</div></div>`;
      return;
    }

    // Group by Year-Month
    const groups = new Map();
    items.forEach((item) => {
      const d = parseDate(item.date);
      const key = d ? `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` : "Unscheduled";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });

    let html = "";
    groups.forEach((groupItems, monthLabel) => {
      html += `
        <div class="agenda-month-group">
          <div class="agenda-month-header">
            <span>${monthLabel}</span>
            <span class="badge badge-slate">${groupItems.length} item${groupItems.length === 1 ? "" : "s"}</span>
          </div>
          ${groupItems.map((it) => `
            <div class="agenda-item">
              <div class="agenda-date">${formatReadable(it.date)}</div>
              <div class="agenda-icon" style="border-color:${it.color}">${it.icon}</div>
              <div class="agenda-info">
                <strong>${window.PMO.escapeHtml(it.title)}</strong>
                <small>${window.PMO.escapeHtml(it.subtitle)}</small>
              </div>
              <div class="agenda-actions">
                <span class="badge ${window.PMO.badgeClass(it.badge)}">${window.PMO.escapeHtml(it.badge)}</span>
                ${it.type === "event" ? `<button class="btn btn-sm" data-edit-evt="${it.id}">Edit</button>` : ""}
                ${it.type === "milestone" ? `<button class="btn btn-sm" data-edit-ms="${it.id}">Edit</button>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      `;
    });

    host.innerHTML = html;
    host.querySelectorAll("[data-edit-evt]").forEach((btn) => btn.addEventListener("click", () => openEventModal(btn.dataset.editEvt)));
    host.querySelectorAll("[data-edit-ms]").forEach((btn) => btn.addEventListener("click", () => openMilestoneModal(btn.dataset.editMs)));
  }

  function renderAll() {
    const tlSection = document.getElementById("timelineViewSection");
    const agSection = document.getElementById("agendaViewSection");
    if (state.view === "timeline") {
      tlSection.style.display = "block";
      agSection.style.display = "none";
      renderTimeline();
    } else {
      tlSection.style.display = "none";
      agSection.style.display = "block";
      renderAgenda();
    }
  }

  // -------------------------------------------------------------------------
  // Modals: Add/Edit Custom Event & Milestone Marker
  // -------------------------------------------------------------------------
  function buildIconPicker() {
    const grid = document.getElementById("iconPickerGrid");
    if (!grid) return;
    grid.innerHTML = DATA.icons
      .map(
        (ic) => `
        <button type="button" class="icon-option ${ic.symbol === state.selectedIcon ? "selected" : ""}"
                data-symbol="${ic.symbol}" data-name="${window.PMO.escapeHtml(ic.name)}" title="${window.PMO.escapeHtml(ic.name)}">
          <div>${ic.symbol}</div>
          <span>${window.PMO.escapeHtml(ic.name)}</span>
        </button>`
      )
      .join("");

    grid.querySelectorAll(".icon-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        grid.querySelectorAll(".icon-option").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        state.selectedIcon = btn.dataset.symbol;
        state.selectedIconName = btn.dataset.name;
      });
    });
  }

  function openEventModal(eventId = null) {
    const form = document.getElementById("eventForm");
    const delBtn = document.getElementById("deleteEventBtn");
    const titleEl = document.getElementById("eventModalTitle");
    form.reset();
    form.dataset.editingId = eventId || "";

    if (eventId) {
      const evt = DATA.custom_events.find((e) => e.id === eventId);
      if (!evt) return;
      titleEl.textContent = "Edit Timeline Event";
      form.title.value = evt.title;
      form.project.value = evt.project;
      form.start_date.value = evt.start_date;
      form.end_date.value = evt.end_date || "";
      form.color.value = evt.color || "#2563EB";
      form.status.value = evt.status || "Planned";
      form.owner.value = evt.owner || "";
      form.notes.value = evt.notes || "";
      state.selectedIcon = evt.icon || "📌";
      state.selectedIconName = evt.icon_name || "Custom";
      delBtn.style.display = "inline-flex";
    } else {
      titleEl.textContent = "Add Custom Timeline Event";
      form.start_date.value = new Date().toISOString().slice(0, 10);
      form.color.value = "#2563EB";
      delBtn.style.display = "none";
    }
    buildIconPicker();
    window.PMO.openModal("eventModal");
  }

  function openMilestoneModal(markerId = null) {
    const form = document.getElementById("milestoneForm");
    const delBtn = document.getElementById("deleteMilestoneBtn");
    const titleEl = document.getElementById("milestoneModalTitle");
    form.reset();
    form.dataset.editingId = markerId || "";

    if (markerId) {
      const ms = DATA.milestone_markers.find((m) => m.id === markerId);
      if (!ms) return;
      titleEl.textContent = "Edit Milestone Marker";
      form.title.value = ms.title;
      form.project.value = ms.project;
      form.date.value = ms.date;
      form.status.value = ms.status;
      form.icon.value = ms.icon || "🏁";
      form.color.value = ms.color || "#D97706";
      form.notes.value = ms.notes || "";
      delBtn.style.display = "inline-flex";
    } else {
      titleEl.textContent = "Add Milestone Marker";
      form.date.value = new Date().toISOString().slice(0, 10);
      form.color.value = "#D97706";
      delBtn.style.display = "none";
    }
    window.PMO.openModal("milestoneModal");
  }

  // -------------------------------------------------------------------------
  // Wire Controls & API Submissions
  // -------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    // View Switcher (Timeline vs Agenda)
    document.querySelectorAll("[data-view-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-view-mode]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.view = btn.dataset.viewMode;
        renderAll();
      });
    });

    // Zoom Switcher
    document.querySelectorAll("[data-zoom-level]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-zoom-level]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.zoom = btn.dataset.zoomLevel;
        renderAll();
      });
    });

    // Jump to Today
    const todayBtn = document.getElementById("jumpTodayBtn");
    if (todayBtn) {
      todayBtn.addEventListener("click", () => {
        const vp = document.getElementById("timelineCanvasHost");
        const px = Number(vp.dataset.todayPx || 0);
        vp.scrollTo({ left: Math.max(0, px - 220), behavior: "smooth" });
      });
    }

    // Filters
    const modelSel = document.getElementById("tlFilterModel");
    const statusSel = document.getElementById("tlFilterStatus");
    const searchInput = document.getElementById("tlSearchInput");
    if (modelSel) modelSel.addEventListener("change", () => { state.filterModel = modelSel.value; renderAll(); });
    if (statusSel) statusSel.addEventListener("change", () => { state.filterStatus = statusSel.value; renderAll(); });
    if (searchInput) searchInput.addEventListener("input", () => { state.search = searchInput.value.trim(); renderAll(); });
    window.addEventListener("pmo:globalsearch", (e) => {
      state.search = e.detail.query;
      if (searchInput) searchInput.value = e.detail.query;
      renderAll();
    });

    // Layer & Field Checkboxes
    document.querySelectorAll("[data-layer-toggle]").forEach((cb) => {
      cb.addEventListener("change", () => {
        state.layers[cb.dataset.layerToggle] = cb.checked;
        renderAll();
      });
    });
    document.querySelectorAll("[data-field-toggle]").forEach((cb) => {
      cb.addEventListener("change", () => {
        state.fields[cb.dataset.fieldToggle] = cb.checked;
        renderAll();
      });
    });

    // Modal Openers
    document.getElementById("openAddEventBtn")?.addEventListener("click", () => openEventModal(null));
    document.getElementById("openAddMilestoneBtn")?.addEventListener("click", () => openMilestoneModal(null));

    // Save Event
    document.getElementById("eventForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const editingId = form.dataset.editingId;
      const projObj = DATA.projects.find((p) => p.name === form.project.value);
      const body = {
        title: form.title.value,
        project: form.project.value,
        model: projObj ? projObj.model : "",
        start_date: form.start_date.value,
        end_date: form.end_date.value,
        icon: state.selectedIcon,
        icon_name: state.selectedIconName,
        color: form.color.value,
        status: form.status.value,
        owner: form.owner.value,
        notes: form.notes.value,
      };
      const url = editingId ? `/api/timeline/events/${editingId}` : "/api/timeline/events";
      const method = editingId ? "PUT" : "POST";
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (json.ok) {
        if (editingId) {
          const idx = DATA.custom_events.findIndex((x) => x.id === editingId);
          if (idx !== -1) DATA.custom_events[idx] = json.event;
        } else {
          DATA.custom_events.push(json.event);
        }
        window.PMO.closeModal("eventModal");
        window.PMO.showToast(editingId ? "Event updated" : "Event added to timeline", "success");
        renderAll();
      }
    });

    // Delete Event
    document.getElementById("deleteEventBtn")?.addEventListener("click", async () => {
      const id = document.getElementById("eventForm").dataset.editingId;
      if (!id) return;
      const res = await fetch(`/api/timeline/events/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.ok) {
        DATA.custom_events = DATA.custom_events.filter((x) => x.id !== id);
        window.PMO.closeModal("eventModal");
        window.PMO.showToast("Event removed", "success");
        renderAll();
      }
    });

    // Save Milestone Marker
    document.getElementById("milestoneForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const editingId = form.dataset.editingId;
      const projObj = DATA.projects.find((p) => p.name === form.project.value);
      const body = {
        title: form.title.value,
        project: form.project.value,
        model: projObj ? projObj.model : "",
        date: form.date.value,
        status: form.status.value,
        icon: form.icon.value,
        color: form.color.value,
        notes: form.notes.value,
      };
      const url = editingId ? `/api/timeline/milestones/${editingId}` : "/api/timeline/milestones";
      const method = editingId ? "PUT" : "POST";
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (json.ok) {
        if (editingId) {
          const idx = DATA.milestone_markers.findIndex((x) => x.id === editingId);
          if (idx !== -1) DATA.milestone_markers[idx] = json.milestone;
        } else {
          DATA.milestone_markers.push(json.milestone);
        }
        window.PMO.closeModal("milestoneModal");
        window.PMO.showToast(editingId ? "Milestone updated" : "Milestone marker added", "success");
        renderAll();
      }
    });

    // Delete Milestone Marker
    document.getElementById("deleteMilestoneBtn")?.addEventListener("click", async () => {
      const id = document.getElementById("milestoneForm").dataset.editingId;
      if (!id) return;
      const res = await fetch(`/api/timeline/milestones/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.ok) {
        DATA.milestone_markers = DATA.milestone_markers.filter((x) => x.id !== id);
        window.PMO.closeModal("milestoneModal");
        window.PMO.showToast("Milestone marker deleted", "success");
        renderAll();
      }
    });

    renderAll();
  });
})();
