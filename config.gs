// ── Global Configuration ──────────────────────────────────────────────────────
// Edit these values to match your Odoo instance and Google Sheet layout.
// VAT_CONFIG controls the ZATCA invoice validator module (see runVatValidator.gs).

var CONFIG = {

  // Odoo connection
  ODOO_URL      : "https://your-odoo-instance.com",   // no trailing slash
  ODOO_DB       : "your_database_name",
  ODOO_USERNAME : "admin@example.com",
  ODOO_PASSWORD : "your_password",                    // store in Script Properties in prod

  // Google Sheet
  SPREADSHEET_ID  : "",    // leave blank to use the bound spreadsheet
  SHEET_NAME      : "Building Monthly Report",
  HEADER_ROW      : 1,     // 1-based row index of the header
  DATA_START_ROW  : 2,     // 1-based row where branch data begins
  BRANCH_COL      : 1,     // 1-based col index of the branch-name column

  // Report period (override at runtime if needed)
  REPORT_MONTH    : null,  // null = current month; or set to "2025-03" etc.

  // Revenue account codes to include (from account.move.line)
  REVENUE_ACCOUNT_CODES : ["400000", "400001", "400002", "410000"],

  // CRM stages that represent vacant units
  VACANT_STAGE_NAMES : ["Available", "Vacant", "Free"],

  // Leakage engine
  LEAKAGE_COL_START       : 10,     // 1-based col where leakage columns begin
  AVG_UNIT_PRICE_FALLBACK : 5000,   // fallback avg rent when no per-branch price exists
  HIGH_LEAKAGE_THRESHOLD  : 0.20,   // 20%
  LOW_REVENUE_THRESHOLD   : 1000,   // "suspiciously low" revenue ceiling
  MAX_ROWS_PER_BATCH      : 5000    // Sheets API batch limit guard
};

// ── VAT Invoice Validator Configuration (ZATCA — Saudi Arabia) ────────────────
var VAT_CONFIG = {

  // Google Sheet tab names
  REPORT_SHEET_NAME   : "VAT Validation Report",
  INPUT_SHEET_NAME    : "VAT Invoices Input",

  // Email recipient for post-run summary (change to your real address)
  EMAIL_RECIPIENT     : "admin@example.com",

  // Saudi Arabia standard VAT rate
  VAT_RATE            : 0.15,

  // Acceptable rounding gap (SAR) when checking VAT math
  AMOUNT_TOLERANCE    : 0.01,

  // ZATCA VAT number: exactly 15 digits, first digit = 3, last digit = 3
  VAT_NUMBER_REGEX    : "^3[0-9]{13}3$",

  // RFC 4122 UUID format required by ZATCA Phase 2
  UUID_REGEX          : "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",

  // How many days back to pull invoices from Odoo on each run
  ODOO_FETCH_DAYS     : 30,

  // Total checks per phase (used for compliance % calculation)
  PHASE1_CHECKS_TOTAL : 11,
  PHASE2_CHECKS_TOTAL : 5
};
