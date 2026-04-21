// ── VAT Report Builder ─────────────────────────────────────────────────────────
// Writes validation results to a Google Sheet and sends an HTML summary email.

var REPORT_HEADERS = [
  "Source", "Invoice #", "Type", "Issue Date",
  "Seller Name", "Seller VAT", "Buyer Name", "Buyer VAT",
  "Net (SAR)", "VAT (SAR)", "Total (SAR)",
  "Phase 1", "Phase 2", "Compliance %", "Issues"
];

var SUMMARY_ROW    = 1;   // row where the summary block starts
var TABLE_ROW      = 6;   // row where the results table header starts

/**
 * Clears the report sheet, writes a summary block and a colour-coded results
 * table, then returns basic stats for use by the email sender.
 *
 * @param {Array<Object>} results  Array of validateInvoice() outputs
 */
function buildVatReport_(results) {
  var ss    = _openSpreadsheet_();
  var sheet = ss.getSheetByName(VAT_CONFIG.REPORT_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(VAT_CONFIG.REPORT_SHEET_NAME);
  } else {
    sheet.clearContents();
    sheet.clearFormats();
  }

  var stats = _computeStats_(results);

  _writeSummaryBlock_(sheet, stats);
  _writeResultsTable_(sheet, results);

  // Freeze top TABLE_ROW rows so the summary stays visible while scrolling
  sheet.setFrozenRows(TABLE_ROW);
  sheet.setFrozenColumns(2);

  try {
    sheet.autoResizeColumns(1, REPORT_HEADERS.length);
  } catch (e) { /* autoResize may fail on empty sheets */ }
}

/**
 * Sends an HTML summary email to VAT_CONFIG.EMAIL_RECIPIENT.
 *
 * @param {Array<Object>} results
 */
function sendVatSummaryEmail_(results) {
  var stats = _computeStats_(results);
  var html  = _buildEmailHtml_(results, stats);

  MailApp.sendEmail({
    to      : VAT_CONFIG.EMAIL_RECIPIENT,
    subject : "VAT Invoice Validation Report — " + _todayLabel_(),
    htmlBody: html
  });
}

// ── Summary block ──────────────────────────────────────────────────────────────

function _writeSummaryBlock_(sheet, stats) {
  var titleCell = sheet.getRange(SUMMARY_ROW, 1, 1, REPORT_HEADERS.length);
  titleCell.merge();
  titleCell.setValue("ZATCA VAT Invoice Validation Report — " + _todayLabel_());
  titleCell.setFontSize(13).setFontWeight("bold")
    .setBackground("#1155cc").setFontColor("#ffffff")
    .setHorizontalAlignment("center");

  var labels = [
    ["Total Invoices",   "Phase 1 Pass",   "Phase 2 Pass",
     "Avg Compliance",   "Total VAT (SAR)", "Run Time"],
    [stats.total,
     stats.p1Pass + " / " + stats.total,
     stats.p2Pass + " / " + stats.total,
     stats.avgCompliance + "%",
     _formatNumber_(stats.totalVat) + " SAR",
     _todayLabel_()]
  ];

  var summaryRange = sheet.getRange(SUMMARY_ROW + 1, 1, 2, 6);
  summaryRange.setValues(labels);
  summaryRange.setBackground("#c9daf8").setFontWeight("bold");
  sheet.getRange(SUMMARY_ROW + 2, 1, 1, 6).setFontWeight("normal");
}

// ── Results table ──────────────────────────────────────────────────────────────

function _writeResultsTable_(sheet, results) {
  // Header row
  var headerRange = sheet.getRange(TABLE_ROW, 1, 1, REPORT_HEADERS.length);
  headerRange.setValues([REPORT_HEADERS]);
  headerRange.setBackground("#434343").setFontColor("#ffffff").setFontWeight("bold");

  if (!results.length) return;

  var rows  = [];
  var colors = [];

  for (var i = 0; i < results.length; i++) {
    var res = results[i];
    var inv = res.invoice;
    rows.push([
      inv.source,
      inv.invoiceNumber,
      inv.invoiceType,
      inv.issueDate,
      inv.sellerName,
      inv.sellerVat,
      inv.buyerName,
      inv.buyerVat,
      inv.netAmount,
      inv.vatAmount,
      inv.totalAmount,
      res.phase1.pass ? "PASS ✓" : "FAIL ✗ (" + res.phase1.score + "/11)",
      res.phase2.pass ? "PASS ✓" : "FAIL ✗ (" + res.phase2.score + "/5)",
      res.compliancePct,
      res.allIssues.join(" | ")
    ]);
    colors.push(_rowColor_(res.compliancePct));
  }

  var dataRange = sheet.getRange(TABLE_ROW + 1, 1, rows.length, REPORT_HEADERS.length);
  dataRange.setValues(rows);

  // Apply row background colors
  for (var r = 0; r < colors.length; r++) {
    sheet.getRange(TABLE_ROW + 1 + r, 1, 1, REPORT_HEADERS.length)
         .setBackground(colors[r]);
  }

  // Right-align numeric columns (9=Net, 10=VAT, 11=Total, 14=Compliance%)
  sheet.getRange(TABLE_ROW + 1, 9,  rows.length, 3).setHorizontalAlignment("right");
  sheet.getRange(TABLE_ROW + 1, 14, rows.length, 1).setHorizontalAlignment("right");
}

// ── Stats helper ───────────────────────────────────────────────────────────────

function _computeStats_(results) {
  var p1Pass = 0, p2Pass = 0, totalCompliance = 0, totalVat = 0;
  for (var i = 0; i < results.length; i++) {
    if (results[i].phase1.pass)  p1Pass++;
    if (results[i].phase2.pass)  p2Pass++;
    totalCompliance += results[i].compliancePct;
    totalVat        += results[i].invoice.vatAmount;
  }
  return {
    total          : results.length,
    p1Pass         : p1Pass,
    p2Pass         : p2Pass,
    avgCompliance  : results.length ? Math.round(totalCompliance / results.length) : 0,
    totalVat       : Math.round(totalVat * 100) / 100
  };
}

// ── Email HTML ─────────────────────────────────────────────────────────────────

function _buildEmailHtml_(results, stats) {
  var failed = [];
  for (var i = 0; i < results.length; i++) {
    if (results[i].compliancePct < 100) failed.push(results[i]);
  }

  var failedRows = "";
  for (var f = 0; f < failed.length; f++) {
    var res = failed[f];
    var inv = res.invoice;
    var rowColor = res.compliancePct >= 70 ? "#fff9c4" : "#ffcdd2";
    failedRows +=
      "<tr style='background:" + rowColor + "'>" +
        "<td style='padding:4px 8px;border:1px solid #ccc'>" + _esc_(inv.invoiceNumber) + "</td>" +
        "<td style='padding:4px 8px;border:1px solid #ccc'>" + _esc_(inv.invoiceType)   + "</td>" +
        "<td style='padding:4px 8px;border:1px solid #ccc'>" + _esc_(inv.sellerName)    + "</td>" +
        "<td style='padding:4px 8px;border:1px solid #ccc'>" + res.compliancePct + "%"  + "</td>" +
        "<td style='padding:4px 8px;border:1px solid #ccc;color:#c62828'>" +
          _esc_(res.allIssues.join("<br>")) + "</td>" +
      "</tr>";
  }

  return [
    "<html><body style='font-family:Arial,sans-serif;font-size:14px;color:#333'>",
    "<h2 style='color:#1155cc'>ZATCA VAT Invoice Validation Report</h2>",
    "<p><strong>Run date:</strong> " + _todayLabel_() + "</p>",

    "<h3>Summary</h3>",
    "<table style='border-collapse:collapse;min-width:360px'>",
    _summaryRow_("Total invoices checked",  stats.total),
    _summaryRow_("Phase 1 compliant",        stats.p1Pass + " / " + stats.total),
    _summaryRow_("Phase 2 compliant",        stats.p2Pass + " / " + stats.total),
    _summaryRow_("Average compliance",       stats.avgCompliance + "%"),
    _summaryRow_("Total VAT amount (SAR)",   _formatNumber_(stats.totalVat)),
    "</table>",

    failed.length
      ? [
          "<h3 style='color:#c62828'>Invoices Requiring Attention (" + failed.length + ")</h3>",
          "<table style='border-collapse:collapse;width:100%'>",
          "<tr style='background:#424242;color:#fff'>",
            "<th style='padding:6px 10px;border:1px solid #ccc;text-align:left'>Invoice #</th>",
            "<th style='padding:6px 10px;border:1px solid #ccc;text-align:left'>Type</th>",
            "<th style='padding:6px 10px;border:1px solid #ccc;text-align:left'>Seller</th>",
            "<th style='padding:6px 10px;border:1px solid #ccc;text-align:left'>Compliance</th>",
            "<th style='padding:6px 10px;border:1px solid #ccc;text-align:left'>Issues</th>",
          "</tr>",
          failedRows,
          "</table>"
        ].join("")
      : "<p style='color:green'><strong>All invoices passed validation.</strong></p>",

    "<hr><p style='font-size:12px;color:#777'>Generated by the ZATCA VAT Invoice Validator (Google Apps Script)</p>",
    "</body></html>"
  ].join("");
}

function _summaryRow_(label, value) {
  return "<tr><td style='padding:4px 12px 4px 0;font-weight:bold'>" + label + ":</td>" +
         "<td style='padding:4px 0'>" + value + "</td></tr>";
}

// ── Utilities ──────────────────────────────────────────────────────────────────

function _rowColor_(pct) {
  if (pct >= 100) return "#b7e1cd";   // green
  if (pct >=  70) return "#fce8b2";   // amber
  return "#f4c7c3";                   // red
}

function _formatNumber_(n) {
  return n.toLocaleString !== undefined
    ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : n.toFixed(2);
}

function _todayLabel_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
}

function _esc_(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
