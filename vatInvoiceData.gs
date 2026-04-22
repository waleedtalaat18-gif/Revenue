// ── VAT Invoice Data Layer ─────────────────────────────────────────────────────
// Fetches invoices from Odoo (account.move) and from the manual input sheet,
// then normalises both into a common invoice object for the ZATCA engine.

/**
 * Fetches posted invoices from Odoo for the last `daysBack` days.
 * Resolves partner VAT numbers via a secondary res.partner read.
 * Returns an array of normalised invoice objects.
 *
 * @param {number} daysBack
 * @returns {Array<Object>}
 */
function fetchOdooInvoices_(daysBack) {
  var fromDate = _daysAgo_(daysBack);

  var domain = [
    ["state",         "=",  "posted"],
    ["move_type",     "in", ["out_invoice", "out_refund", "in_invoice", "in_refund"]],
    ["invoice_date",  ">=", fromDate]
  ];

  var raw = odooCall_("account.move", "search_read", [domain], {
    fields: [
      "name", "invoice_date", "move_type",
      "partner_id", "amount_untaxed", "amount_tax", "amount_total",
      "ref", "l10n_sa_qr_code_str", "l10n_sa_uuid"
    ],
    limit: 2000
  });

  if (!raw || !raw.length) return [];

  // Resolve partner VAT numbers in one batch call
  var partnerIds = [];
  var seen = {};
  for (var i = 0; i < raw.length; i++) {
    var pid = raw[i].partner_id ? raw[i].partner_id[0] : null;
    if (pid && !seen[pid]) { partnerIds.push(pid); seen[pid] = true; }
  }

  var vatMap = {};
  if (partnerIds.length) {
    var partners = odooCall_("res.partner", "read", [partnerIds], {
      fields: ["id", "name", "vat"]
    });
    if (partners) {
      for (var p = 0; p < partners.length; p++) {
        vatMap[partners[p].id] = partners[p].vat || "";
      }
    }
  }

  var results = [];
  for (var j = 0; j < raw.length; j++) {
    var r = raw[j];
    var partnerId   = r.partner_id ? r.partner_id[0] : null;
    var partnerName = r.partner_id ? r.partner_id[1] : "";
    results.push(_normaliseOdoo_(r, partnerName, vatMap[partnerId] || ""));
  }
  return results;
}

/**
 * Reads invoices entered manually into the "VAT Invoices Input" sheet.
 * Row 1 is the header; data starts at row 2. Blank rows are skipped.
 *
 * Column layout (1-based):
 *  1  Invoice No          8  Net Amount (SAR)
 *  2  Type                9  VAT Amount (SAR)
 *  3  Issue Date         10  Total Amount (SAR)
 *  4  Seller Name        11  UUID
 *  5  Seller VAT No      12  QR Code (base64)
 *  6  Buyer Name         13  Credit Note Ref
 *  7  Buyer VAT No       14  Description
 *
 * @returns {Array<Object>}
 */
function fetchManualInvoices_() {
  var ss    = _openSpreadsheet_();
  var sheet = ss.getSheetByName(VAT_CONFIG.INPUT_SHEET_NAME);
  if (!sheet) return [];

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var data = sheet.getRange(2, 1, lastRow - 1, 14).getValues();
  var results = [];

  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    // Skip blank rows (invoice number must be present)
    if (!row[0] || String(row[0]).trim() === "") continue;

    results.push({
      source        : "MANUAL",
      invoiceNumber : String(row[0]).trim(),
      invoiceType   : _normaliseType_(String(row[1]).trim()),
      issueDate     : _formatDateCell_(row[2]),
      sellerName    : String(row[3]).trim(),
      sellerVat     : String(row[4]).trim(),
      buyerName     : String(row[5]).trim(),
      buyerVat      : String(row[6]).trim(),
      netAmount     : _safeNum_(row[7]),
      vatAmount     : _safeNum_(row[8]),
      totalAmount   : _safeNum_(row[9]),
      uuid          : String(row[10]).trim(),
      qrCode        : String(row[11]).trim(),
      creditNoteRef : String(row[12]).trim(),
      description   : String(row[13]).trim()
    });
  }
  return results;
}

// ── Private helpers ────────────────────────────────────────────────────────────

function _normaliseOdoo_(r, partnerName, partnerVat) {
  var moveType = r.move_type || "";
  return {
    source        : "ODOO",
    invoiceNumber : String(r.name || "").trim(),
    invoiceType   : _moveTypeToLabel_(moveType),
    issueDate     : r.invoice_date ? String(r.invoice_date) : "",
    sellerName    : _isOutgoing_(moveType) ? "" : partnerName,   // for outgoing, seller = your company
    sellerVat     : _isOutgoing_(moveType) ? "" : partnerVat,    // populated by company config if needed
    buyerName     : _isOutgoing_(moveType) ? partnerName  : "",
    buyerVat      : _isOutgoing_(moveType) ? partnerVat   : "",
    netAmount     : _safeNum_(r.amount_untaxed),
    vatAmount     : _safeNum_(r.amount_tax),
    totalAmount   : _safeNum_(r.amount_total),
    uuid          : String(r.l10n_sa_uuid          || "").trim(),
    qrCode        : String(r.l10n_sa_qr_code_str   || "").trim(),
    creditNoteRef : String(r.ref                   || "").trim(),
    description   : ""
  };
}

function _moveTypeToLabel_(moveType) {
  var map = {
    out_invoice : "Standard",
    in_invoice  : "Standard",
    out_refund  : "Credit Note",
    in_refund   : "Credit Note"
  };
  return map[moveType] || "Standard";
}

function _isOutgoing_(moveType) {
  return moveType === "out_invoice" || moveType === "out_refund";
}

function _normaliseType_(raw) {
  var lower = raw.toLowerCase();
  if (lower === "credit note" || lower === "credit" || lower === "refund") return "Credit Note";
  if (lower === "simplified")                                               return "Simplified";
  return "Standard";
}

function _formatDateCell_(cell) {
  if (!cell) return "";
  if (cell instanceof Date) {
    var y = cell.getFullYear();
    var m = String(cell.getMonth() + 1);
    var d = String(cell.getDate());
    return y + "-" + (m.length < 2 ? "0" + m : m) + "-" + (d.length < 2 ? "0" + d : d);
  }
  return String(cell).trim();
}

function _safeNum_(val) {
  var n = Number(val);
  return isNaN(n) ? 0 : n;
}

function _daysAgo_(days) {
  var d = new Date();
  d.setDate(d.getDate() - days);
  var y = d.getFullYear();
  var m = String(d.getMonth() + 1);
  var day = String(d.getDate());
  return y + "-" + (m.length < 2 ? "0" + m : m) + "-" + (day.length < 2 ? "0" + day : day);
}

function _openSpreadsheet_() {
  return CONFIG.SPREADSHEET_ID
    ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
}
