/**
 * main.js
 * -------
 * Shared UI utilities for Project Control Tower:
 * - Light (default) / Dark mode switcher persisted in localStorage
 * - Mobile sidebar toggle
 * - Floating chart/timeline tooltip
 * - Toast notifications & semantic badge formatting
 */

(function () {
  "use strict";

  // -------------------------------------------------------------------------
  // 1. Theme Management (Default: Light Mode)
  // -------------------------------------------------------------------------
  const THEME_KEY = "pmo-control-tower-theme";

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const btn = document.getElementById("themeToggleBtn");
    if (btn) {
      btn.textContent = theme === "dark" ? "☀️" : "🌙";
      btn.title = theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "light";
    applyTheme(saved);
    const btn = document.getElementById("themeToggleBtn");
    if (btn) {
      btn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        localStorage.setItem(THEME_KEY, next);
        applyTheme(next);
        window.dispatchEvent(new CustomEvent("pmo:themechange", { detail: { theme: next } }));
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. Mobile Sidebar Drawer
  // -------------------------------------------------------------------------
  function initSidebar() {
    const toggle = document.getElementById("mobileMenuBtn");
    const sidebar = document.getElementById("appSidebar");
    if (!toggle || !sidebar) return;
    toggle.addEventListener("click", () => sidebar.classList.toggle("open"));
    document.addEventListener("click", (e) => {
      if (window.innerWidth <= 960 && sidebar.classList.contains("open")) {
        if (!sidebar.contains(e.target) && !toggle.contains(e.target)) {
          sidebar.classList.remove("open");
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // 3. Global Tooltip & Toasts
  // -------------------------------------------------------------------------
  let tooltipEl = null;

  function showTooltip(html, clientX, clientY) {
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "chart-tooltip";
      document.body.appendChild(tooltipEl);
    }
    tooltipEl.innerHTML = html;
    tooltipEl.classList.add("visible");
    const pad = 14;
    let left = clientX + pad;
    let top = clientY + pad;
    const rect = tooltipEl.getBoundingClientRect();
    if (left + rect.width > window.innerWidth - 10) left = clientX - rect.width - pad;
    if (top + rect.height > window.innerHeight - 10) top = clientY - rect.height - pad;
    tooltipEl.style.left = `${Math.max(8, left)}px`;
    tooltipEl.style.top = `${Math.max(8, top)}px`;
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.classList.remove("visible");
  }

  function showToast(message, type = "info") {
    let stack = document.getElementById("toastStack");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "toastStack";
      stack.className = "toast-stack";
      document.body.appendChild(stack);
    }
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    stack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s";
      setTimeout(() => toast.remove(), 260);
    }, 3000);
  }

  // -------------------------------------------------------------------------
  // 4. Semantic Badge Class Helper
  // -------------------------------------------------------------------------
  function badgeClass(value) {
    const v = String(value || "").trim().toLowerCase();
    if (["critical", "overdue", "delayed", "high", "cancelled"].includes(v)) return "badge-red";
    if (["at risk", "medium", "on-going", "ongoing", "in progress", "pending approval", "hold"].includes(v)) return "badge-amber";
    if (["on track", "completed", "close", "closed", "active", "reached", "low", "po released"].includes(v)) return "badge-green";
    if (["open", "planned"].includes(v)) return "badge-blue";
    return "badge-slate";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // -------------------------------------------------------------------------
  // 5. Global Topbar Search Broadcast
  // -------------------------------------------------------------------------
  function initGlobalSearch() {
    const input = document.getElementById("globalSearchInput");
    if (!input) return;
    input.addEventListener("input", () => {
      window.dispatchEvent(new CustomEvent("pmo:globalsearch", { detail: { query: input.value.trim() } }));
    });
  }

  // Expose helpers cleanly on window.PMO
  window.PMO = {
    showTooltip,
    hideTooltip,
    showToast,
    badgeClass,
    escapeHtml,
    openModal(id) {
      const el = document.getElementById(id);
      if (el) el.classList.add("open");
    },
    closeModal(id) {
      const el = document.getElementById(id);
      if (el) el.classList.remove("open");
    },
  };

  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initSidebar();
    initGlobalSearch();

    // Close modals on backdrop click or Escape key
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.remove("open");
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });
  });
})();
