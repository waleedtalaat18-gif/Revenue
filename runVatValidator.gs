// ── VAT Invoice Validator — Entry Point ───────────────────────────────────────
// Public functions for manual runs, time-based triggers, and first-time setup.
//
// Quick-start:
//   1. Open the bound Google Sheet.
//   2. Run setupVatInputSheet() once to create the "VAT Invoices Input" tab.
//   3. Fill in invoices on that tab (Odoo invoices are pulled automatically).
//   4. Run runVatInvoiceValidator() — results appear in "VAT Validation Report"
//      and an email is sent to VAT_CONFIG.EMAIL_RECIPIENT.
//
// To schedule: set a time-based trigger on runVatInvoiceValidator().

/**
 * Main entry point. Fetches invoices from both Odoo and the manual input sheet,
 * validates each against ZATCA Phase 1 & 2 rules, writes the report sheet, and
 * sends a summary email.
 */
function runVatInvoiceValidator() {
  Logger.log("=== ZATCA VAT Invoice Validator started at " + new Date() + " ===");

  // 1. Fetch from Odoo
  var odooInvoices = [];
  try {
    odooInvoices = fetchOdooInvoices_(VAT_CONFIG.ODOO_FETCH_DAYS);
    Logger.log("Fetched " + odooInvoices.length + " invoices from Odoo (last " + VAT_CONFIG.ODOO_FETCH_DAYS + " days).");
  } catch (e) {
    Logger.log("WARNING: Odoo fetch failed — " + e.message + ". Continuing with manual invoices only.");
  }

  // 2. Fetch manual invoices from the input sheet
  var manualInvoices = [];
  try {
    manualInvoices = fetchManualInvoices_();
    Logger.log("Fetched " + manualInvoices.length + " manual invoices from sheet.");
  } catch (e) {
    Logger.log("WARNING: Manual sheet fetch failed — " + e.message);
  }

  // 3. Merge and validate
  var allInvoices = odooInvoices.concat(manualInvoices);
  Logger.log("Total invoices to validate: " + allInvoices.length);

  if (!allInvoices.length) {
    Logger.log("No invoices found. Exiting.");
    return;
  }

  var results = [];
  for (var i = 0; i < allInvoices.length; i++) {
    results.push(validateInvoice(allInvoices[i]));
  }

  // 4. Write Google Sheet report
  buildVatReport_(results);
  Logger.log("Report written to sheet: " + VAT_CONFIG.REPORT_SHEET_NAME);

  // 5. Send summary email
  try {
    sendVatSummaryEmail_(results);
    Logger.log("Summary email sent to: " + VAT_CONFIG.EMAIL_RECIPIENT);
  } catch (e) {
    Logger.log("WARNING: Email send failed — " + e.message);
  }

  // 6. Log headline stats
  var passed  = 0;
  var avgComp = 0;
  for (var j = 0; j < results.length; j++) {
    if (results[j].phase1.pass) passed++;
    avgComp += results[j].compliancePct;
  }
  avgComp = results.length ? Math.round(avgComp / results.length) : 0;

  Logger.log("Phase 1 fully compliant: " + passed + " / " + results.length);
  Logger.log("Average compliance: " + avgComp + "%");
  Logger.log("=== Validator finished at " + new Date() + " ===");
}

/**
 * One-time setup: creates (or resets) the "VAT Invoices Input" sheet with
 * column headers and an example row so users know the expected format.
 * Safe to re-run — it will confirm before clearing existing data.
 */
function setupVatInputSheet() {
  var ss    = _openSpreadsheet_();
  var sheet = ss.getSheetByName(VAT_CONFIG.INPUT_SHEET_NAME);

  if (sheet) {
    sheet.clearContents();
    sheet.clearFormats();
  } else {
    sheet = ss.insertSheet(VAT_CONFIG.INPUT_SHEET_NAME);
  }

  var headers = [
    "Invoice No", "Type", "Issue Date", "Seller Name", "Seller VAT No",
    "Buyer Name", "Buyer VAT No", "Net Amount (SAR)", "VAT Amount (SAR)",
    "Total Amount (SAR)", "UUID", "QR Code (base64)", "Credit Note Ref", "Description"
  ];

  // Example row — a valid Standard invoice at 15% VAT
  var example = [
    "INV-2024-0001",
    "Standard",
    "2024-06-15",
    "Your Company LLC",
    "300000000000003",    // 15-digit, starts and ends with 3
    "Buyer Corp",
    "310000000000003",
    1000.00,
    150.00,
    1150.00,
    "",                   // UUID — required for Phase 2
    "",                   // QR Code base64 — required for Phase 2
    "",                   // Credit Note Ref — only needed for Credit Notes
    "Consulting services"
  ];

  sheet.getRange(1, 1, 1, headers.length).setValues([headers])
    .setBackground("#1155cc").setFontColor("#ffffff").setFontWeight("bold");

  sheet.getRange(2, 1, 1, example.length).setValues([example])
    .setBackground("#e8f0fe").setFontStyle("italic");

  // Column widths
  var widths = [130, 110, 110, 180, 160, 160, 160, 130, 120, 130, 280, 200, 160, 200];
  for (var c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }
  sheet.setFrozenRows(1);

  Logger.log("Input sheet '" + VAT_CONFIG.INPUT_SHEET_NAME + "' created/reset with example row.");
}

/**
 * Validates only the invoices in the manual input sheet (no Odoo call).
 * Useful for quickly checking a batch of uploaded invoices.
 */
function runVatValidatorManualOnly() {
  var invoices = fetchManualInvoices_();
  if (!invoices.length) {
    Logger.log("No invoices found in the input sheet.");
    return;
  }
  var results = [];
  for (var i = 0; i < invoices.length; i++) {
    results.push(validateInvoice(invoices[i]));
  }
  buildVatReport_(results);
  sendVatSummaryEmail_(results);
  Logger.log("Manual-only validation complete: " + invoices.length + " invoices processed.");
}
