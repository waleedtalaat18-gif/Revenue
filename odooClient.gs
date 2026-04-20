// ── Odoo JSON-RPC Client ──────────────────────────────────────────────────────

/**
 * Authenticates with Odoo and returns the uid.
 * Result is cached in Script Cache for 25 minutes to minimise round-trips.
 */
function odooAuthenticate_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get("odoo_uid");
  if (cached) return Number(cached);

  var payload = {
    jsonrpc : "2.0",
    method  : "call",
    id      : 1,
    params  : {
      db       : CONFIG.ODOO_DB,
      login    : CONFIG.ODOO_USERNAME,
      password : CONFIG.ODOO_PASSWORD
    }
  };

  var response = odooPost_("/web/session/authenticate", payload);
  var uid = response && response.result && response.result.uid;
  if (!uid) throw new Error("Odoo authentication failed: " + JSON.stringify(response));

  cache.put("odoo_uid", String(uid), 1500); // 25 min
  return uid;
}

/**
 * Calls the Odoo JSON-RPC /web/dataset/call_kw endpoint.
 *
 * @param {string} model      - Odoo model name
 * @param {string} method     - ORM method (search_read, read_group, etc.)
 * @param {Array}  args       - positional args
 * @param {Object} kwargs     - keyword args (domain, fields, limit, …)
 * @returns {*} result field of the JSON-RPC response
 */
function odooCall_(model, method, args, kwargs) {
  var uid = odooAuthenticate_();

  var payload = {
    jsonrpc : "2.0",
    method  : "call",
    id      : 2,
    params  : {
      model  : model,
      method : method,
      args   : args || [],
      kwargs : kwargs || {},
      context: { lang: "en_US", uid: uid }
    }
  };

  // Inject auth credentials expected by some Odoo versions
  payload.params.kwargs.uid      = uid;
  payload.params.kwargs.password = CONFIG.ODOO_PASSWORD;

  var response = odooPost_("/web/dataset/call_kw", payload);

  if (!response || response.error) {
    throw new Error("Odoo RPC error [" + model + "." + method + "]: " +
                    JSON.stringify(response && response.error));
  }
  return response.result;
}

/**
 * Low-level HTTP POST with JSON body.
 */
function odooPost_(path, payload) {
  var url = CONFIG.ODOO_URL + path;
  var options = {
    method      : "post",
    contentType : "application/json",
    payload     : JSON.stringify(payload),
    muteHttpExceptions : true
  };

  var raw = UrlFetchApp.fetch(url, options);
  return JSON.parse(raw.getContentText());
}
