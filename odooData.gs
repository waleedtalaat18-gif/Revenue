// ── Odoo Data Fetchers ────────────────────────────────────────────────────────
// Each function returns a plain object (map) keyed by branch name.
// All fetches use a single RPC call and avoid nested loops.

/**
 * Returns buildings metadata.
 * @returns {Array<{name, neighborhood, type, investorExpectation}>}
 */
function fetchBuildings_() {
  var records = odooCall_(
    "res.branch",
    "search_read",
    [[]], // domain: all branches
    {
      fields : ["name", "neighborhood", "building_type", "investor_expectation"],
      limit  : 0
    }
  );
  return records || [];
}

/**
 * Returns { branchName -> totalUnitCount } from product.template.
 */
function fetchApartmentCountByBranch_() {
  var records = odooCall_(
    "product.template",
    "read_group",
    [[["type", "=", "consu"]]],  // adjust domain to match your apartment products
    {
      fields  : ["branch_id"],
      groupby : ["branch_id"],
      lazy    : false,
      limit   : 0
    }
  );

  var map = {};
  if (!records) return map;

  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var branchName = rec.branch_id ? rec.branch_id[1] : null;
    if (branchName) map[branchName] = rec.branch_id_count || 0;
  }
  return map;
}

/**
 * Returns { branchName -> vacantUnitCount } from crm.lead in vacant stages.
 */
function fetchVacantUnitsByBranch_() {
  var stageRecords = odooCall_(
    "crm.stage",
    "search_read",
    [[["name", "in", CONFIG.VACANT_STAGE_NAMES]]],
    { fields: ["id"], limit: 0 }
  );

  var stageIds = [];
  for (var s = 0; s < (stageRecords || []).length; s++) {
    stageIds.push(stageRecords[s].id);
  }
  if (!stageIds.length) return {};

  var records = odooCall_(
    "crm.lead",
    "read_group",
    [[["stage_id", "in", stageIds]]],
    {
      fields  : ["branch_id"],
      groupby : ["branch_id"],
      lazy    : false,
      limit   : 0
    }
  );

  var map = {};
  if (!records) return map;

  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var branchName = rec.branch_id ? rec.branch_id[1] : null;
    if (branchName) map[branchName] = rec.branch_id_count || 0;
  }
  return map;
}

/**
 * Returns { branchName -> totalRevenue } for the given year-month string "YYYY-MM".
 * Filters account.move.line by revenue account codes and date range.
 */
function fetchRevenueByBranch_(yearMonth) {
  var firstDay = yearMonth + "-01";
  var lastDay  = getLastDayOfMonth_(yearMonth);

  var domain = [
    ["move_id.state",       "=",  "posted"],
    ["move_id.move_type",   "in", ["out_invoice", "out_refund"]],
    ["account_id.code",     "in", CONFIG.REVENUE_ACCOUNT_CODES],
    ["date",                ">=", firstDay],
    ["date",                "<=", lastDay]
  ];

  var records = odooCall_(
    "account.move.line",
    "read_group",
    [domain],
    {
      fields  : ["branch_id", "credit"],
      groupby : ["branch_id"],
      lazy    : false,
      limit   : 0
    }
  );

  var map = {};
  if (!records) return map;

  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var branchName = rec.branch_id ? rec.branch_id[1] : null;
    if (branchName) map[branchName] = rec.credit || 0;
  }
  return map;
}

/**
 * Returns { branchName -> avgUnitPrice } derived from product list price.
 * Falls back to CONFIG.AVG_UNIT_PRICE_FALLBACK for missing branches.
 */
function fetchAvgUnitPriceByBranch_() {
  var records = odooCall_(
    "product.template",
    "read_group",
    [[["type", "=", "consu"]]],
    {
      fields  : ["branch_id", "list_price:avg"],
      groupby : ["branch_id"],
      lazy    : false,
      limit   : 0
    }
  );

  var map = {};
  if (!records) return map;

  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var branchName = rec.branch_id ? rec.branch_id[1] : null;
    if (branchName) map[branchName] = rec.list_price || CONFIG.AVG_UNIT_PRICE_FALLBACK;
  }
  return map;
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function currentYearMonth_() {
  var now = new Date();
  var y   = now.getFullYear();
  var m   = String(now.getMonth() + 1);
  return y + "-" + (m.length === 1 ? "0" + m : m);
}

function getLastDayOfMonth_(yearMonth) {
  var parts = yearMonth.split("-");
  var y = Number(parts[0]);
  var m = Number(parts[1]);
  var last = new Date(y, m, 0); // day 0 of next month = last day of this month
  var d = String(last.getDate());
  return yearMonth + "-" + (d.length === 1 ? "0" + d : d);
}
