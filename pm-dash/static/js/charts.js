/**
 * charts.js
 * ---------
 * Zero-dependency interactive SVG charts sized in Golden Ratio (1.618:1).
 * Works 100% offline, adapts automatically to Light & Dark mode, and supports:
 *   - Hover tooltips
 *   - Click-to-filter / click-to-navigate callbacks
 *
 * Exports on `window.PMOCharts`:
 *   1. renderDonutChart(container, segments, options)
 *   2. renderStackedHorizontalBar(container, rows, options)
 *   3. renderVerticalBarChart(container, bars, options)
 */

(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    if (text !== null) node.textContent = text;
    return node;
  }

  /**
   * 1. Interactive Donut Chart (viewBox 420 x 260 -> ~1.615 Golden Ratio)
   * segments: [{ label, value, color, key }]
   */
  function renderDonutChart(container, segments, options = {}) {
    if (!container) return;
    container.innerHTML = "";

    const total = segments.reduce((sum, s) => sum + (s.value || 0), 0);
    const svg = el("svg", { viewBox: "0 0 420 250", role: "img" });
    const cx = 115;
    const cy = 125;
    const radius = 78;
    const strokeWidth = 28;
    const circumference = 2 * Math.PI * radius;

    // Background track circle
    svg.appendChild(el("circle", {
      cx, cy, r: radius,
      fill: "none",
      stroke: "var(--border-color)",
      "stroke-width": strokeWidth,
    }));

    if (total > 0) {
      let offset = 0;
      segments.forEach((seg) => {
        if (!seg.value) return;
        const frac = seg.value / total;
        const dash = frac * circumference;
        const isSelected = options.activeKey && options.activeKey === seg.key;

        const arc = el("circle", {
          cx, cy, r: radius,
          fill: "none",
          stroke: seg.color,
          "stroke-width": isSelected ? strokeWidth + 6 : strokeWidth,
          "stroke-dasharray": `${Math.max(0, dash - 1.5)} ${circumference}`,
          "stroke-dashoffset": -offset,
          transform: `rotate(-90 ${cx} ${cy})`,
          style: "cursor:pointer; transition: stroke-width 0.15s, opacity 0.15s;",
          opacity: options.activeKey && !isSelected ? "0.45" : "1",
        });

        arc.addEventListener("mousemove", (e) => {
          const pct = Math.round(frac * 100);
          window.PMO.showTooltip(
            `<strong>${window.PMO.escapeHtml(seg.label)}</strong><br>${seg.value} (${pct}%)<br><span style="opacity:0.75">Click to filter</span>`,
            e.clientX, e.clientY
          );
        });
        arc.addEventListener("mouseleave", () => window.PMO.hideTooltip());
        arc.addEventListener("click", () => {
          if (options.onSliceClick) options.onSliceClick(seg);
        });

        svg.appendChild(arc);
        offset += dash;
      });
    }

    // Center KPI Readout
    svg.appendChild(el("text", {
      x: cx, y: cy - 4,
      "text-anchor": "middle",
      fill: "var(--text-primary)",
      "font-size": "28",
      "font-weight": "800",
    }, String(total)));

    svg.appendChild(el("text", {
      x: cx, y: cy + 16,
      "text-anchor": "middle",
      fill: "var(--text-muted)",
      "font-size": "12",
      "font-weight": "600",
    }, options.centerLabel || "Total"));

    // Right-side Legend
    const legendX = 228;
    const startY = Math.max(40, 125 - (segments.length * 32) / 2);

    segments.forEach((seg, idx) => {
      const y = startY + idx * 34;
      const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
      const g = el("g", { style: "cursor:pointer;" });
      g.appendChild(el("rect", { x: legendX, y: y - 10, width: 12, height: 12, rx: 3, fill: seg.color }));
      g.appendChild(el("text", {
        x: legendX + 20, y: y,
        fill: "var(--text-primary)",
        "font-size": "12.5",
        "font-weight": "600",
      }, seg.label));
      g.appendChild(el("text", {
        x: 408, y: y,
        "text-anchor": "end",
        fill: "var(--text-secondary)",
        "font-size": "12",
        "font-weight": "700",
      }, `${seg.value} (${pct}%)`));

      g.addEventListener("click", () => {
        if (options.onSliceClick) options.onSliceClick(seg);
      });
      svg.appendChild(g);
    });

    container.appendChild(svg);
  }

  /**
   * 2. Stacked Horizontal Bar Chart (viewBox 420 x 260)
   * rows: [{ label, key, segments: [{ label, value, color }] }]
   */
  function renderStackedHorizontalBar(container, rows, options = {}) {
    if (!container) return;
    container.innerHTML = "";

    if (!rows.length) {
      container.innerHTML = `<div class="empty-state"><strong>No matching projects</strong>Adjust filters to view breakdown.</div>`;
      return;
    }

    const svg = el("svg", { viewBox: "0 0 420 250", role: "img" });
    const leftPad = 62;
    const rightPad = 24;
    const topPad = 14;
    const chartW = 420 - leftPad - rightPad;
    const maxTotal = Math.max(1, ...rows.map((r) => r.segments.reduce((a, b) => a + b.value, 0)));
    const rowStep = Math.min(38, Math.floor(190 / rows.length));
    const barH = Math.min(24, rowStep - 10);

    rows.forEach((row, i) => {
      const y = topPad + i * rowStep;
      const rowTotal = row.segments.reduce((a, b) => a + b.value, 0);

      // Model Label
      const lbl = el("text", {
        x: leftPad - 10,
        y: y + barH / 2 + 4,
        "text-anchor": "end",
        fill: "var(--text-primary)",
        "font-size": "12.5",
        "font-weight": "700",
        style: "cursor:pointer;",
      }, row.label);
      lbl.addEventListener("click", () => options.onBarClick && options.onBarClick(row));
      svg.appendChild(lbl);

      // Background rail
      svg.appendChild(el("rect", {
        x: leftPad, y, width: chartW, height: barH, rx: 5,
        fill: "var(--bg-surface-subtle)",
      }));

      // Stacked segments
      let curX = leftPad;
      row.segments.forEach((seg) => {
        if (!seg.value) return;
        const w = (seg.value / maxTotal) * chartW;
        const rect = el("rect", {
          x: curX, y, width: Math.max(4, w - 1.5), height: barH, rx: 4,
          fill: seg.color,
          style: "cursor:pointer; transition: opacity 0.15s;",
        });
        rect.addEventListener("mousemove", (e) => {
          window.PMO.showTooltip(
            `<strong>${window.PMO.escapeHtml(row.label)}</strong> — ${window.PMO.escapeHtml(seg.label)}<br>Variants: <strong>${seg.value}</strong> / ${rowTotal}<br><span style="opacity:0.75">Click to filter model</span>`,
            e.clientX, e.clientY
          );
        });
        rect.addEventListener("mouseleave", () => window.PMO.hideTooltip());
        rect.addEventListener("click", () => options.onBarClick && options.onBarClick(row));
        svg.appendChild(rect);

        if (w >= 24) {
          svg.appendChild(el("text", {
            x: curX + w / 2,
            y: y + barH / 2 + 4,
            "text-anchor": "middle",
            fill: "#FFFFFF",
            "font-size": "11",
            "font-weight": "700",
            "pointer-events": "none",
          }, String(seg.value)));
        }
        curX += w;
      });
    });

    // Bottom Legend
    const legendItems = options.legend || [];
    const legY = 234;
    let legX = leftPad;
    legendItems.forEach((item) => {
      svg.appendChild(el("rect", { x: legX, y: legY - 9, width: 10, height: 10, rx: 2, fill: item.color }));
      svg.appendChild(el("text", {
        x: legX + 15, y: legY,
        fill: "var(--text-secondary)",
        "font-size": "11",
        "font-weight": "600",
      }, item.label));
      legX += item.label.length * 6.5 + 34;
    });

    container.appendChild(svg);
  }

  /**
   * 3. Interactive Vertical Bar Chart (viewBox 420 x 260)
   * bars: [{ label, key, value, color }]
   */
  function renderVerticalBarChart(container, bars, options = {}) {
    if (!container) return;
    container.innerHTML = "";

    const svg = el("svg", { viewBox: "0 0 420 250", role: "img" });
    const leftPad = 32;
    const rightPad = 20;
    const topPad = 28;
    const bottomPad = 40;
    const chartW = 420 - leftPad - rightPad;
    const chartH = 250 - topPad - bottomPad;
    const maxVal = Math.max(1, ...bars.map((b) => b.value || 0));

    // Baseline
    svg.appendChild(el("line", {
      x1: leftPad, y1: topPad + chartH,
      x2: leftPad + chartW, y2: topPad + chartH,
      stroke: "var(--border-strong)", "stroke-width": "1",
    }));

    const slotW = chartW / Math.max(1, bars.length);
    const barW = Math.min(54, slotW * 0.56);

    bars.forEach((bar, i) => {
      const val = bar.value || 0;
      const h = val > 0 ? Math.max(6, (val / maxVal) * chartH) : 3;
      const x = leftPad + i * slotW + (slotW - barW) / 2;
      const y = topPad + chartH - h;

      const rect = el("rect", {
        x, y, width: barW, height: h, rx: 6,
        fill: val > 0 ? bar.color : "var(--border-color)",
        style: "cursor:pointer; transition: filter 0.15s;",
      });

      rect.addEventListener("mousemove", (e) => {
        window.PMO.showTooltip(
          `<strong>${window.PMO.escapeHtml(bar.label)}</strong><br>Count: <strong>${val}</strong><br><span style="opacity:0.75">Click to view in tracker</span>`,
          e.clientX, e.clientY
        );
      });
      rect.addEventListener("mouseleave", () => window.PMO.hideTooltip());
      rect.addEventListener("click", () => options.onBarClick && options.onBarClick(bar));
      svg.appendChild(rect);

      // Value above bar
      svg.appendChild(el("text", {
        x: x + barW / 2,
        y: y - 7,
        "text-anchor": "middle",
        fill: "var(--text-primary)",
        "font-size": "13",
        "font-weight": "800",
      }, String(val)));

      // Category label below baseline
      svg.appendChild(el("text", {
        x: x + barW / 2,
        y: topPad + chartH + 20,
        "text-anchor": "middle",
        fill: "var(--text-secondary)",
        "font-size": "12",
        "font-weight": "600",
      }, bar.label));
    });

    container.appendChild(svg);
  }

  window.PMOCharts = {
    renderDonutChart,
    renderStackedHorizontalBar,
    renderVerticalBarChart,
  };
})();
