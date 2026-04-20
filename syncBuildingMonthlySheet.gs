// ── Main Entry Point ──────────────────────────────────────────────────────────

/**
 * Public trigger — attach to a time-based trigger or run manually.
 */
function syncBuildingMonthlyReport() {
  syncBuildingMonthlySheet_();
}

// ── Core Function ─────────────────────────────────────────────────────────────

function syncBuildingMonthlySheet_() {

  // ── 1. Resolve report period ──────────────────────────────────────────────
  var yearMonth = CONFIG.REPORT_MONTH || currentYearMonth_();

  // ── 2. Fetch all Odoo data (one RPC call each, no nested loops) ───────────
  var buildings              = fetchBuildings_();              // Array
  var apartmentCountByBranch = fetchApartmentCountByBranch_(); // { branch -> n }
  var vacantUnitsByBranch    = fetchVacantUnitsByBranch_();    // { branch -> n }
  var profitByBranch         = fetchRevenueByBranch_(yearMonth); // { branch -> n }
  var avgUnitPriceByBranch   = fetchAvgUnitPriceByBranch_();   // { branch -> price }

  // ── 3. Resolve sheet ──────────────────────────────────────────────────────
  var ss = CONFIG.SPREADSHEET_ID
    ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();

  var sheet = ss.getSheetByName(CONFIG.SHEET_NAME)
    || ss.insertSheet(CONFIG.SHEET_NAME);

  sheet.clearContents();
  sheet.clearFormats();

  // ── 4. Write base header row ──────────────────────────────────────────────
  var baseHeaders = [
    "Branch", "Neighborhood", "Type", "Investor Expectation",
    "Total Units", "Vacant Units", "Actual Revenue",
    "Period", "Last Updated"
  ];

  var headerRow    = CONFIG.HEADER_ROW;
  var dataStartRow = CONFIG.DATA_START_ROW;
  var branchColIndex = CONFIG.BRANCH_COL;

  sheet.getRange(headerRow, 1, 1, baseHeaders.length)
    .setValues([baseHeaders])
    .setFontWeight("bold")
    .setBackground("#263238")
    .setFontColor("#FFFFFF");

  // ── 5. Build data rows from buildings ────────────────────────────────────
  if (!buildings.length) {
    Logger.log("No buildings returned from Odoo.");
    return;
  }

  var now          = new Date();
  var dataMatrix   = [];
  var branchOrder  = []; // preserve insertion order for leakage engine

  for (var i = 0; i < buildings.length; i++) {
    var b          = buildings[i];
    var name       = b.name || "";
    var totalUnits = safeNum_(apartmentCountByBranch[name]);
    var vacant     = safeNum_(vacantUnitsByBranch[name]);
    var revenue    = safeNum_(profitByBranch[name]);

    branchOrder.push(name);

    dataMatrix.push([
      name,
      b.neighborhood || "",
      b.building_type || "",
      b.investor_expectation || "",
      totalUnits,
      vacant,
      revenue,
      yearMonth,
      now
    ]);
  }

  sheet.getRange(dataStartRow, 1, dataMatrix.length, baseHeaders.length)
    .setValues(dataMatrix);

  // Format date column
  sheet.getRange(dataStartRow, 9, dataMatrix.length, 1)
    .setNumberFormat("yyyy-mm-dd hh:mm");

  // Freeze header and branch column
  sheet.setFrozenRows(headerRow);
  sheet.setFrozenColumns(1);

  // ── 6. Auto-resize base columns ───────────────────────────────────────────
  for (var col = 1; col <= baseHeaders.length; col++) {
    sheet.autoResizeColumn(col);
  }

  // ── 7. Revenue Leakage Engine ─────────────────────────────────────────────
  // ADD THIS INSIDE syncBuildingMonthlySheet_
  // -------------------------------------------------------------------------
  (function leakageEngine() {

    var LEAKAGE_COL_START       = CONFIG.LEAKAGE_COL_START;
    var AVG_UNIT_PRICE_FALLBACK = CONFIG.AVG_UNIT_PRICE_FALLBACK;
    var HIGH_LEAKAGE_THRESHOLD  = CONFIG.HIGH_LEAKAGE_THRESHOLD;
    var LOW_REVENUE_THRESHOLD   = CONFIG.LOW_REVENUE_THRESHOLD;

    var STATUS = {
      HIGH_LEAKAGE : "High Leakage",
      NO_REVENUE   : "No Revenue",
      SUSPICIOUS   : "Suspicious",
      NORMAL       : "Normal"
    };

    var COLOR = {
      HIGH_LEAKAGE : "#FF4C4C",
      NO_REVENUE   : "#FF4C4C",
      SUSPICIOUS   : "#FFC107",
      NORMAL       : "#B7E1CD"
    };

    // ── Helper: classify anomaly status ──────────────────────────────────
    function classify_(leakage, expectedRevenue, occupiedUnits, actualRevenue) {
      if (occupiedUnits > 0 && actualRevenue === 0)                              return STATUS.NO_REVENUE;
      if (expectedRevenue > 0 && (leakage / expectedRevenue) > HIGH_LEAKAGE_THRESHOLD) return STATUS.HIGH_LEAKAGE;
      if (occupiedUnits === safeNum_(apartmentCountByBranch[branch_]) &&
          actualRevenue > 0 && actualRevenue < LOW_REVENUE_THRESHOLD)            return STATUS.SUSPICIOUS;
      return STATUS.NORMAL;
    }

    // ── Write leakage header ──────────────────────────────────────────────
    var leakageHeaders = [
      ["Occupied Units", "Expected Revenue", "Leakage", "Leakage %", "Status Flag"]
    ];
    sheet.getRange(headerRow, LEAKAGE_COL_START, 1, 5)
      .setValues(leakageHeaders)
      .setFontWeight("bold")
      .setBackground("#37474F")
      .setFontColor("#FFFFFF");

    // ── Build value and colour matrices in a single pass ──────────────────
    var numRows    = branchOrder.length;
    var valMatrix  = new Array(numRows);
    var bgMatrix   = new Array(numRows);

    var branch_; // hoisted for classify_ closure access

    for (var r = 0; r < numRows; r++) {
      branch_ = branchOrder[r];

      var totalUnits    = safeNum_(apartmentCountByBranch[branch_]);
      var vacantUnits   = safeNum_(vacantUnitsByBranch[branch_]);
      var occupiedUnits = totalUnits > vacantUnits ? totalUnits - vacantUnits : 0;
      var actualRevenue = safeNum_(profitByBranch[branch_]);

      var avgPrice = (avgUnitPriceByBranch && avgUnitPriceByBranch[branch_])
                       ? safeNum_(avgUnitPriceByBranch[branch_])
                       : AVG_UNIT_PRICE_FALLBACK;

      var expectedRevenue = occupiedUnits * avgPrice;
      var leakage         = expectedRevenue > actualRevenue
                              ? expectedRevenue - actualRevenue : 0;
      var leakagePct      = expectedRevenue > 0 ? leakage / expectedRevenue : 0;
      var status          = classify_(leakage, expectedRevenue, occupiedUnits, actualRevenue);

      var bg = COLOR[status] || COLOR.NORMAL;

      valMatrix[r] = [occupiedUnits, expectedRevenue, leakage, leakagePct, status];
      bgMatrix[r]  = [bg, bg, bg, bg, bg];
    }

    // ── Single batch write ────────────────────────────────────────────────
    var dataRange = sheet.getRange(dataStartRow, LEAKAGE_COL_START, numRows, 5);
    dataRange.setValues(valMatrix);
    dataRange.setBackgrounds(bgMatrix);

    // ── Column-level number formatting ────────────────────────────────────
    sheet.getRange(dataStartRow, LEAKAGE_COL_START,     numRows, 1).setNumberFormat("#,##0");       // Occupied Units
    sheet.getRange(dataStartRow, LEAKAGE_COL_START + 1, numRows, 1).setNumberFormat("#,##0.00");    // Expected Revenue
    sheet.getRange(dataStartRow, LEAKAGE_COL_START + 2, numRows, 1).setNumberFormat("#,##0.00");    // Leakage
    sheet.getRange(dataStartRow, LEAKAGE_COL_START + 3, numRows, 1).setNumberFormat("0.00%");       // Leakage %
    sheet.getRange(dataStartRow, LEAKAGE_COL_START + 4, numRows, 1)
      .setHorizontalAlignment("center")
      .setFontWeight("bold");

    // ── Auto-resize leakage columns ───────────────────────────────────────
    for (var c = LEAKAGE_COL_START; c < LEAKAGE_COL_START + 5; c++) {
      sheet.autoResizeColumn(c);
    }

    // ── Summary stats in a sidebar block below the data ───────────────────
    var summaryStartRow = dataStartRow + numRows + 2;
    writeSummaryBlock_(sheet, summaryStartRow, LEAKAGE_COL_START,
                       valMatrix, yearMonth);

  })();
  // ── END OF LEAKAGE ENGINE ─────────────────────────────────────────────────

  Logger.log("syncBuildingMonthlySheet_ complete for " + yearMonth +
             " | branches: " + buildings.length);
}

// ── Summary Block ─────────────────────────────────────────────────────────────

/**
 * Writes a compact KPI summary block below the data table.
 * @param {Sheet}  sheet
 * @param {number} startRow   - 1-based row for the summary
 * @param {number} startCol   - 1-based col for the summary
 * @param {Array}  valMatrix  - the leakage value matrix (numRows x 5)
 * @param {string} yearMonth
 */
function writeSummaryBlock_(sheet, startRow, startCol, valMatrix, yearMonth) {
  var totalExpected  = 0;
  var totalActual    = 0;
  var totalLeakage   = 0;
  var highLeakage    = 0;
  var noRevenue      = 0;
  var suspicious     = 0;

  for (var i = 0; i < valMatrix.length; i++) {
    var row = valMatrix[i];
    // row: [occupiedUnits, expectedRevenue, leakage, leakagePct, status]
    totalExpected += row[1] || 0;
    totalLeakage  += row[2] || 0;
    var status = row[4];
    if (status === "High Leakage") highLeakage++;
    else if (status === "No Revenue") noRevenue++;
    else if (status === "Suspicious") suspicious++;
  }
  totalActual = totalExpected - totalLeakage;

  var overallLeakagePct = totalExpected > 0 ? totalLeakage / totalExpected : 0;

  var summaryData = [
    ["Revenue Leakage Summary — " + yearMonth, ""],
    ["Total Expected Revenue",  totalExpected],
    ["Total Actual Revenue",    totalActual],
    ["Total Leakage",           totalLeakage],
    ["Overall Leakage %",       overallLeakagePct],
    ["Branches — High Leakage", highLeakage],
    ["Branches — No Revenue",   noRevenue],
    ["Branches — Suspicious",   suspicious]
  ];

  var range = sheet.getRange(startRow, startCol, summaryData.length, 2);
  range.setValues(summaryData);

  // Header style
  sheet.getRange(startRow, startCol, 1, 2)
    .merge()
    .setBackground("#263238")
    .setFontColor("#FFFFFF")
    .setFontWeight("bold")
    .setHorizontalAlignment("center");

  // Label column
  sheet.getRange(startRow + 1, startCol, summaryData.length - 1, 1)
    .setFontWeight("bold")
    .setBackground("#ECEFF1");

  // Value column number formats
  sheet.getRange(startRow + 1, startCol + 1, 3, 1).setNumberFormat("#,##0.00"); // revenue rows
  sheet.getRange(startRow + 4, startCol + 1, 1, 1).setNumberFormat("0.00%");    // leakage %
  sheet.getRange(startRow + 5, startCol + 1, 3, 1).setNumberFormat("#,##0");    // branch counts

  // Highlight leakage row red if above threshold
  if (overallLeakagePct > CONFIG.HIGH_LEAKAGE_THRESHOLD) {
    sheet.getRange(startRow + 3, startCol, 1, 2).setBackground("#FF4C4C").setFontColor("#FFFFFF");
    sheet.getRange(startRow + 4, startCol, 1, 2).setBackground("#FF4C4C").setFontColor("#FFFFFF");
  }

  sheet.autoResizeColumn(startCol);
  sheet.autoResizeColumn(startCol + 1);
}

// ── Shared Utility ─────────────────────────────────────────────────────────────

function safeNum_(val) {
  var n = Number(val);
  return isNaN(n) ? 0 : n;
}
