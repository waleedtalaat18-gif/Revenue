// ============================================================
// ADD THIS INSIDE syncBuildingMonthlySheet_
// ============================================================
//
// Prerequisites — these must already exist in scope before
// this block runs (all are produced by the existing function):
//
//   profitByBranch          : { branchName -> Number }  (actual revenue)
//   apartmentCountByBranch  : { branchName -> Number }  (total units)
//   vacantUnitsByBranch     : { branchName -> Number }  (vacant units)
//   avgUnitPriceByBranch    : { branchName -> Number }  (avg rent/price)
//                             If this map does not exist, derive it from
//                             totalExpectedByBranch or fall back to a
//                             portfolio-level constant (see AVG_UNIT_PRICE_FALLBACK).
//   branches                : Array of branch objects with at least { name: String }
//   sheet                   : the active Sheet object being written to
//   headerRow               : 1-based row index of the header row
//   dataStartRow            : 1-based row index where branch data begins
//   branchColIndex          : 1-based column index of the branch-name column
//
// The block appends five columns to whatever columns already exist.
// Adjust LEAKAGE_COL_START if your sheet has a different width.
// ============================================================

(function syncBuildingMonthlySheet_LeakageEngine() {

  // ── Configuration ──────────────────────────────────────────
  var LEAKAGE_COL_START      = 10;   // 1-based col where new columns begin
  var AVG_UNIT_PRICE_FALLBACK = 5000; // used when avgUnitPriceByBranch is absent
  var HIGH_LEAKAGE_THRESHOLD = 0.20;  // 20 %
  var LOW_REVENUE_THRESHOLD  = 1000;  // "low" revenue ceiling for Suspicious flag

  var STATUS = {
    HIGH_LEAKAGE : "High Leakage",
    NO_REVENUE   : "No Revenue",
    SUSPICIOUS   : "Suspicious",
    NORMAL       : "Normal"
  };

  var COLOR = {
    HIGH_LEAKAGE : "#FF4C4C",  // red
    SUSPICIOUS   : "#FFC107",  // amber
    NO_REVENUE   : "#FF4C4C",  // red  (same urgency as high leakage)
    NORMAL       : "#B7E1CD"   // green
  };

  // ── Helpers ────────────────────────────────────────────────
  function safeNum(val) {
    var n = Number(val);
    return isNaN(n) ? 0 : n;
  }

  function pct(numerator, denominator) {
    return denominator === 0 ? 0 : numerator / denominator;
  }

  function classifyStatus(leakage, expectedRevenue, occupiedUnits, actualRevenue) {
    if (occupiedUnits > 0 && actualRevenue === 0) return STATUS.NO_REVENUE;
    if (expectedRevenue > 0 && pct(leakage, expectedRevenue) > HIGH_LEAKAGE_THRESHOLD) return STATUS.HIGH_LEAKAGE;
    if (occupiedUnits > 0 && leakage === 0 && actualRevenue < LOW_REVENUE_THRESHOLD) return STATUS.SUSPICIOUS;
    return STATUS.NORMAL;
  }

  function statusColor(status) {
    switch (status) {
      case STATUS.HIGH_LEAKAGE: return COLOR.HIGH_LEAKAGE;
      case STATUS.NO_REVENUE:   return COLOR.NO_REVENUE;
      case STATUS.SUSPICIOUS:   return COLOR.SUSPICIOUS;
      default:                  return COLOR.NORMAL;
    }
  }

  // ── Build branch index for O(1) row look-up ────────────────
  // Reads the branch-name column once to map branchName -> sheetRowIndex.
  var lastRow = sheet.getLastRow();
  var numDataRows = lastRow - dataStartRow + 1;

  if (numDataRows <= 0) return; // nothing to process

  var branchNamesRange = sheet.getRange(dataStartRow, branchColIndex, numDataRows, 1);
  var branchNamesValues = branchNamesRange.getValues(); // 2-D array

  // branchRowMap : branchName -> 0-based offset into data rows
  var branchRowMap = {};
  for (var r = 0; r < branchNamesValues.length; r++) {
    var name = String(branchNamesValues[r][0]).trim();
    if (name) branchRowMap[name] = r;
  }

  // ── Write leakage header row ────────────────────────────────
  var headers = [
    ["Occupied Units", "Expected Revenue", "Leakage", "Leakage %", "Status Flag"]
  ];
  sheet
    .getRange(headerRow, LEAKAGE_COL_START, 1, headers[0].length)
    .setValues(headers)
    .setFontWeight("bold")
    .setBackground("#37474F")
    .setFontColor("#FFFFFF");

  // ── Pre-allocate value and colour arrays (avoid per-cell API calls) ─
  // Using sparse object first, then materialise into ordered arrays.
  var valueMatrix = [];
  var colorMatrix = [];

  for (var i = 0; i < numDataRows; i++) {
    valueMatrix.push(["", "", "", "", ""]);
    colorMatrix.push(["#FFFFFF", "#FFFFFF", "#FFFFFF", "#FFFFFF", "#FFFFFF"]);
  }

  // ── Compute leakage metrics per branch ─────────────────────
  var branchNames = Object.keys(branchRowMap);

  for (var b = 0; b < branchNames.length; b++) {
    var branch        = branchNames[b];
    var rowOffset     = branchRowMap[branch];

    var totalUnits    = safeNum(apartmentCountByBranch[branch]);
    var vacantUnits   = safeNum(vacantUnitsByBranch[branch]);
    var occupiedUnits = Math.max(0, totalUnits - vacantUnits);
    var actualRevenue = safeNum(profitByBranch[branch]);

    var avgPrice      = (typeof avgUnitPriceByBranch !== "undefined" && avgUnitPriceByBranch[branch])
                          ? safeNum(avgUnitPriceByBranch[branch])
                          : AVG_UNIT_PRICE_FALLBACK;

    var expectedRevenue = occupiedUnits * avgPrice;
    var leakage         = Math.max(0, expectedRevenue - actualRevenue);
    var leakagePct      = pct(leakage, expectedRevenue);
    var status          = classifyStatus(leakage, expectedRevenue, occupiedUnits, actualRevenue);
    var bgColor         = statusColor(status);

    valueMatrix[rowOffset] = [
      occupiedUnits,
      expectedRevenue,
      leakage,
      leakagePct,          // stored as decimal; format the column as % below
      status
    ];

    colorMatrix[rowOffset] = [bgColor, bgColor, bgColor, bgColor, bgColor];
  }

  // ── Write all values in a single batch call ─────────────────
  var dataRange = sheet.getRange(dataStartRow, LEAKAGE_COL_START, numDataRows, 5);
  dataRange.setValues(valueMatrix);
  dataRange.setBackgrounds(colorMatrix);

  // ── Number formatting ───────────────────────────────────────
  sheet.getRange(dataStartRow, LEAKAGE_COL_START,     numDataRows, 1).setNumberFormat("#,##0");        // Occupied Units
  sheet.getRange(dataStartRow, LEAKAGE_COL_START + 1, numDataRows, 1).setNumberFormat("#,##0.00");     // Expected Revenue
  sheet.getRange(dataStartRow, LEAKAGE_COL_START + 2, numDataRows, 1).setNumberFormat("#,##0.00");     // Leakage
  sheet.getRange(dataStartRow, LEAKAGE_COL_START + 3, numDataRows, 1).setNumberFormat("0.00%");        // Leakage %
  sheet.getRange(dataStartRow, LEAKAGE_COL_START + 4, numDataRows, 1).setHorizontalAlignment("center"); // Status Flag

  // ── Auto-resize the new columns for readability ─────────────
  for (var col = LEAKAGE_COL_START; col < LEAKAGE_COL_START + 5; col++) {
    sheet.autoResizeColumn(col);
  }

})();
// ============================================================
// END OF REVENUE LEAKAGE ENGINE BLOCK
// ============================================================
