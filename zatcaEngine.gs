// ── ZATCA Validation Engine ────────────────────────────────────────────────────
// Validates a normalised invoice object against Saudi Arabia ZATCA e-invoicing
// rules for Phase 1 (11 checks) and Phase 2 (5 checks).
//
// ZATCA QR code uses TLV (Tag-Length-Value) encoding per the official spec:
//   Tag 1 = Seller name
//   Tag 2 = VAT registration number
//   Tag 3 = Invoice timestamp
//   Tag 4 = Invoice total (with VAT)
//   Tag 5 = VAT amount

/**
 * Validates a single invoice object against ZATCA Phase 1 and Phase 2 rules.
 *
 * @param {Object} inv  Normalised invoice (see vatInvoiceData.gs)
 * @returns {{
 *   invoice:       Object,
 *   phase1:        { pass: boolean, score: number, checks: Array },
 *   phase2:        { pass: boolean, score: number, checks: Array },
 *   compliancePct: number,
 *   allIssues:     Array<string>
 * }}
 */
function validateInvoice(inv) {
  var p1 = _runPhase1Checks_(inv);
  var p2 = _runPhase2Checks_(inv);

  var totalPassed = p1.passed + p2.passed;
  var totalChecks = VAT_CONFIG.PHASE1_CHECKS_TOTAL + VAT_CONFIG.PHASE2_CHECKS_TOTAL;
  var compliancePct = Math.round((totalPassed / totalChecks) * 100);

  var allIssues = [];
  for (var i = 0; i < p1.checks.length; i++) {
    if (!p1.checks[i].pass) allIssues.push("[P1] " + p1.checks[i].issue);
  }
  for (var j = 0; j < p2.checks.length; j++) {
    if (!p2.checks[j].pass) allIssues.push("[P2] " + p2.checks[j].issue);
  }

  return {
    invoice       : inv,
    phase1        : { pass: p1.passed === VAT_CONFIG.PHASE1_CHECKS_TOTAL, score: p1.passed, checks: p1.checks },
    phase2        : { pass: p2.passed === VAT_CONFIG.PHASE2_CHECKS_TOTAL, score: p2.passed, checks: p2.checks },
    compliancePct : compliancePct,
    allIssues     : allIssues
  };
}

// ── Phase 1 (11 mandatory field checks) ───────────────────────────────────────

function _runPhase1Checks_(inv) {
  var checks = [
    _checkInvoiceNumber_(inv),
    _checkInvoiceType_(inv),
    _checkIssueDate_(inv),
    _checkSellerName_(inv),
    _checkSellerVat_(inv),
    _checkBuyerName_(inv),
    _checkBuyerVat_(inv),
    _checkNetAmountPositive_(inv),
    _checkVatAmount_(inv),
    _checkTotalAmount_(inv),
    _checkCreditNoteRef_(inv)
  ];
  var passed = 0;
  for (var i = 0; i < checks.length; i++) { if (checks[i].pass) passed++; }
  return { passed: passed, checks: checks };
}

function _checkInvoiceNumber_(inv) {
  var ok = !!(inv.invoiceNumber && inv.invoiceNumber.length > 0);
  return { name: "Invoice number present", pass: ok,
           issue: ok ? "" : "Invoice number is missing" };
}

function _checkInvoiceType_(inv) {
  var valid = ["Standard", "Simplified", "Credit Note"];
  var ok = valid.indexOf(inv.invoiceType) !== -1;
  return { name: "Invoice type valid", pass: ok,
           issue: ok ? "" : "Invoice type must be Standard, Simplified, or Credit Note (got: " + inv.invoiceType + ")" };
}

function _checkIssueDate_(inv) {
  if (!inv.issueDate) {
    return { name: "Issue date valid", pass: false, issue: "Issue date is missing" };
  }
  var d = new Date(inv.issueDate);
  if (isNaN(d.getTime())) {
    return { name: "Issue date valid", pass: false, issue: "Issue date is not a valid date: " + inv.issueDate };
  }
  if (d > new Date()) {
    return { name: "Issue date valid", pass: false, issue: "Issue date is in the future: " + inv.issueDate };
  }
  return { name: "Issue date valid", pass: true, issue: "" };
}

function _checkSellerName_(inv) {
  var ok = !!(inv.sellerName && inv.sellerName.length > 0);
  return { name: "Seller name present", pass: ok,
           issue: ok ? "" : "Seller name is missing" };
}

function _checkSellerVat_(inv) {
  var regex = new RegExp(VAT_CONFIG.VAT_NUMBER_REGEX);
  var ok = !!(inv.sellerVat && regex.test(inv.sellerVat));
  return { name: "Seller VAT number format", pass: ok,
           issue: ok ? "" : "Seller VAT number must be 15 digits starting and ending with 3 (got: \"" + inv.sellerVat + "\")" };
}

function _checkBuyerName_(inv) {
  // Buyer name is mandatory on Standard invoices; optional on Simplified
  if (inv.invoiceType !== "Standard") {
    return { name: "Buyer name present", pass: true, issue: "" };
  }
  var ok = !!(inv.buyerName && inv.buyerName.length > 0);
  return { name: "Buyer name present", pass: ok,
           issue: ok ? "" : "Buyer name is required for Standard tax invoices" };
}

function _checkBuyerVat_(inv) {
  // Only validated if a buyer VAT is actually provided
  if (!inv.buyerVat || inv.buyerVat.length === 0) {
    return { name: "Buyer VAT number format", pass: true, issue: "" };
  }
  var regex = new RegExp(VAT_CONFIG.VAT_NUMBER_REGEX);
  var ok = regex.test(inv.buyerVat);
  return { name: "Buyer VAT number format", pass: ok,
           issue: ok ? "" : "Buyer VAT number must be 15 digits starting and ending with 3 (got: \"" + inv.buyerVat + "\")" };
}

function _checkNetAmountPositive_(inv) {
  var ok = inv.netAmount > 0;
  return { name: "Net amount positive", pass: ok,
           issue: ok ? "" : "Net amount must be greater than 0 (got: " + inv.netAmount + ")" };
}

function _checkVatAmount_(inv) {
  var expected = Math.round(inv.netAmount * VAT_CONFIG.VAT_RATE * 100) / 100;
  var diff     = Math.abs(inv.vatAmount - expected);
  var ok       = diff <= VAT_CONFIG.AMOUNT_TOLERANCE;
  return { name: "VAT amount correct (15%)", pass: ok,
           issue: ok ? "" : "VAT amount " + inv.vatAmount.toFixed(2) + " SAR does not equal 15% of net amount " +
                            inv.netAmount.toFixed(2) + " SAR (expected: " + expected.toFixed(2) + " SAR, diff: " + diff.toFixed(4) + ")" };
}

function _checkTotalAmount_(inv) {
  var expected = Math.round((inv.netAmount + inv.vatAmount) * 100) / 100;
  var diff     = Math.abs(inv.totalAmount - expected);
  var ok       = diff <= VAT_CONFIG.AMOUNT_TOLERANCE;
  return { name: "Total amount correct", pass: ok,
           issue: ok ? "" : "Total amount " + inv.totalAmount.toFixed(2) + " SAR does not equal net + VAT (" +
                            inv.netAmount.toFixed(2) + " + " + inv.vatAmount.toFixed(2) + " = " + expected.toFixed(2) + " SAR)" };
}

function _checkCreditNoteRef_(inv) {
  if (inv.invoiceType !== "Credit Note") {
    return { name: "Credit note has original reference", pass: true, issue: "" };
  }
  var ok = !!(inv.creditNoteRef && inv.creditNoteRef.length > 0);
  return { name: "Credit note has original reference", pass: ok,
           issue: ok ? "" : "Credit notes must reference the original invoice number in the Credit Note Ref field" };
}

// ── Phase 2 (5 ZATCA e-invoicing checks) ──────────────────────────────────────

function _runPhase2Checks_(inv) {
  var checks = [
    _checkUuidPresent_(inv),
    _checkUuidFormat_(inv),
    _checkQrPresent_(inv),
    _checkQrDecodes_(inv),
    _checkQrFieldsMatch_(inv)
  ];
  var passed = 0;
  for (var i = 0; i < checks.length; i++) { if (checks[i].pass) passed++; }
  return { passed: passed, checks: checks };
}

function _checkUuidPresent_(inv) {
  var ok = !!(inv.uuid && inv.uuid.length > 0);
  return { name: "UUID present", pass: ok,
           issue: ok ? "" : "UUID is required for Phase 2 compliance (field is empty)" };
}

function _checkUuidFormat_(inv) {
  if (!inv.uuid || inv.uuid.length === 0) {
    return { name: "UUID format valid", pass: false, issue: "UUID is empty; cannot validate format" };
  }
  var regex = new RegExp(VAT_CONFIG.UUID_REGEX, "i");
  var ok = regex.test(inv.uuid);
  return { name: "UUID format valid", pass: ok,
           issue: ok ? "" : "UUID must be a valid RFC 4122 GUID (e.g. xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx), got: \"" + inv.uuid + "\"" };
}

function _checkQrPresent_(inv) {
  var ok = !!(inv.qrCode && inv.qrCode.length > 0);
  return { name: "QR code present", pass: ok,
           issue: ok ? "" : "QR code (base64) is required for Phase 2 compliance" };
}

function _checkQrDecodes_(inv) {
  if (!inv.qrCode || inv.qrCode.length === 0) {
    return { name: "QR code decodes", pass: false, issue: "QR code is empty; cannot decode" };
  }
  try {
    Utilities.base64Decode(inv.qrCode);
    return { name: "QR code decodes", pass: true, issue: "" };
  } catch (e) {
    return { name: "QR code decodes", pass: false,
             issue: "QR code is not valid base64: " + e.message };
  }
}

function _checkQrFieldsMatch_(inv) {
  if (!inv.qrCode || inv.qrCode.length === 0) {
    return { name: "QR code fields match invoice", pass: false,
             issue: "QR code is empty; cannot verify TLV fields" };
  }
  var tlv = decodeQrTlv_(inv.qrCode);
  if (!tlv) {
    return { name: "QR code fields match invoice", pass: false,
             issue: "QR code TLV decoding failed — data may be corrupt or not in ZATCA format" };
  }

  var errors = [];

  // Seller VAT comparison
  if (tlv.vatNumber && inv.sellerVat && tlv.vatNumber !== inv.sellerVat) {
    errors.push("QR VAT number (" + tlv.vatNumber + ") does not match seller VAT (" + inv.sellerVat + ")");
  }

  // Total amount comparison (allow small rounding)
  var qrTotal = parseFloat(tlv.total);
  if (!isNaN(qrTotal) && Math.abs(qrTotal - inv.totalAmount) > VAT_CONFIG.AMOUNT_TOLERANCE) {
    errors.push("QR total (" + qrTotal.toFixed(2) + ") does not match invoice total (" + inv.totalAmount.toFixed(2) + ")");
  }

  // VAT amount comparison
  var qrVat = parseFloat(tlv.vatAmount);
  if (!isNaN(qrVat) && Math.abs(qrVat - inv.vatAmount) > VAT_CONFIG.AMOUNT_TOLERANCE) {
    errors.push("QR VAT amount (" + qrVat.toFixed(2) + ") does not match invoice VAT (" + inv.vatAmount.toFixed(2) + ")");
  }

  var ok = errors.length === 0;
  return { name: "QR code fields match invoice", pass: ok,
           issue: ok ? "" : errors.join("; ") };
}

// ── QR TLV Decoder (ZATCA spec) ───────────────────────────────────────────────

/**
 * Decodes a ZATCA Phase-2 QR code from base64 TLV format.
 * Returns null if decoding fails.
 *
 * @param {string} base64
 * @returns {{ sellerName, vatNumber, timestamp, total, vatAmount } | null}
 */
function decodeQrTlv_(base64) {
  try {
    var bytes = Utilities.base64Decode(base64);
    var result = { sellerName: "", vatNumber: "", timestamp: "", total: "", vatAmount: "" };
    var i = 0;

    while (i < bytes.length) {
      var tag = bytes[i];
      i++;
      if (i >= bytes.length) break;
      var len = bytes[i];
      i++;
      if (i + len > bytes.length) break;

      var valueBytes = bytes.slice(i, i + len);
      var value = "";
      for (var k = 0; k < valueBytes.length; k++) {
        value += String.fromCharCode(valueBytes[k]);
      }
      i += len;

      if      (tag === 1) result.sellerName = value;
      else if (tag === 2) result.vatNumber  = value;
      else if (tag === 3) result.timestamp  = value;
      else if (tag === 4) result.total      = value;
      else if (tag === 5) result.vatAmount  = value;
    }

    return result;
  } catch (e) {
    return null;
  }
}
