// ByteMart - a deliberately vulnerable demo shop for teaching parameter tampering.
// Zero dependencies: run with `node server.js` and open http://127.0.0.1:4000
// FOR TRAINING ONLY. Binds to localhost. Never deploy the /api/vuln endpoints anywhere.

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 4000;
const PUBLIC_DIR = path.join(__dirname, "public");

// ---------------------------------------------------------------------------
// Server-side source of truth
// ---------------------------------------------------------------------------
const CATALOG = {
  P100: { id: "P100", name: "Gaming Laptop", price: 49999, emoji: "💻" },
  P200: { id: "P200", name: "Wireless Headphones", price: 2999, emoji: "🎧" },
  P300: { id: "P300", name: "USB-C Cable", price: 199, emoji: "🔌" },
  P400: { id: "P400", name: "Phone Case", price: 499, emoji: "📱" },
};
const COUPONS = { STUDENT10: { percent: 10, singleUse: true } };
const SHIPPING_FEE = 99;
const MAX_QTY = 10;
// Approximate rates, for showing "what was really charged" in rupees.
const RATE_TO_INR = { INR: 1, USD: 85, EUR: 92, IDR: 0.0053, VND: 0.0034 };

const usedCoupons = new Set(); // "<sessionId>:<code>"
const orders = new Map(); // orderId -> order (in memory; restarts clear it)
let orderSeq = 1000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function inr(n) {
  return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function sessionId(req, res) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{16})/.exec(req.headers.cookie || "");
  if (m) return m[1];
  const sid = crypto.randomBytes(8).toString("hex");
  res.setHeader("Set-Cookie", `sid=${sid}; HttpOnly; SameSite=Lax; Path=/`);
  return sid;
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body, null, 2));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 100_000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
  });
}

// What the goods that actually ship SHOULD have cost, used to show the loss
// on the receipt. Lines with zero or negative quantity ship nothing.
function realTotal(items) {
  let subtotal = 0;
  for (const item of items || []) {
    const product = CATALOG[item && item.id];
    const qty = Math.floor(Number(item && item.qty));
    if (!product || !(qty > 0)) continue;
    subtotal += product.price * qty;
  }
  return subtotal + (subtotal > 0 ? SHIPPING_FEE : 0);
}

function logSecurity(sid, message) {
  console.warn(`\x1b[31m[SECURITY]\x1b[0m session=${sid} ${message}`);
}

// ---------------------------------------------------------------------------
// Orders and payment (shared by both modes)
// ---------------------------------------------------------------------------
// Saves the order with the amount the checkout computed. Payment later charges
// exactly this stored amount, so whatever the checkout got wrong is what gets paid.
function createOrder(sid, mode, o) {
  const id = "BM-" + orderSeq++;
  orders.set(id, {
    id, sid, mode, status: "awaiting_payment", createdAt: new Date().toISOString(),
    lines: o.lines, subtotal: o.subtotal, discount: o.discount, shipping: o.shipping,
    amount: o.amount, currency: o.currency, realValueInr: o.realValueInr,
  });
  return { status: 200, body: { orderId: id, amount: o.amount, currency: o.currency } };
}

// What the browser may see about an order (no session id, no "real value").
function publicOrder(order) {
  const { sid, realValueInr, ...rest } = order;
  return rest;
}

// Orders are only visible to the session that created them (no IDOR in this lab).
function findOrder(id, sid) {
  const order = orders.get(String(id || ""));
  return order && order.sid === sid ? order : null;
}

function payOrder(body, sid) {
  const order = findOrder(body.orderId, sid);
  if (!order) return { status: 404, body: { error: "Order not found" } };
  if (order.status === "paid") return { status: 409, body: { error: "This order is already paid" } };
  order.status = "paid";
  order.paidAt = new Date().toISOString();
  order.txnId = "TXN" + crypto.randomBytes(5).toString("hex").toUpperCase();
  console.log(
    `\x1b[32m[payment]\x1b[0m PAID ${order.id}: ${order.amount} ${order.currency} ` +
    `(real value of goods ${inr(order.realValueInr)})`
  );
  return { status: 200, body: { orderId: order.id, status: order.status, amount: order.amount, currency: order.currency, txnId: order.txnId, paidAt: order.paidAt } };
}

// ---------------------------------------------------------------------------
// VULNERABLE checkout: trusts everything the client sends
// ---------------------------------------------------------------------------
function vulnerableCheckout(body, sid) {
  const items = Array.isArray(body.items) ? body.items : [];
  const lines = [];
  let subtotal = 0;

  for (const item of items) {
    // BUG 5: price is looked up from variantId, but the item that ships is item.id
    const priceSource = CATALOG[item.variantId] || CATALOG[item.id];
    const shipped = CATALOG[item.id] || priceSource;
    // BUG 1: the client-supplied price wins over the catalogue price
    const unitPrice = item.price !== undefined ? Number(item.price) : priceSource.price;
    // BUG 2: quantity is never validated (negative, decimal, huge all accepted)
    const qty = Number(item.qty);
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;
    lines.push({ name: shipped ? shipped.name : item.id, unitPrice, qty, lineTotal });
  }

  // BUG 3: the discount percent comes from the client, and every coupon in the
  // array is applied again; nothing records that a coupon was already used.
  let discount = 0;
  const coupons = Array.isArray(body.coupons) ? body.coupons : [];
  if (body.discountPercent !== undefined) {
    for (const _code of coupons) discount += (subtotal * Number(body.discountPercent)) / 100;
  }

  // BUG 4: shipping fee and currency are taken from the request
  const shipping = body.shippingFee !== undefined ? Number(body.shippingFee) : SHIPPING_FEE;
  const currency = body.currency || "INR";
  const charged = Math.round((subtotal - discount + shipping) * 100) / 100;

  const shouldCost = realTotal(items);
  const chargedInInr = Math.round(charged * (RATE_TO_INR[currency] || 1) * 100) / 100;
  console.log(
    `[vuln]   order accepted: total ${charged} ${currency} (≈ ${inr(chargedInInr)}) ` +
    `but goods are worth ${inr(shouldCost)} → loss ${inr(Math.round((shouldCost - chargedInInr) * 100) / 100)}`
  );

  return createOrder(sid, "vuln", { lines, subtotal, discount, shipping, amount: charged, currency, realValueInr: shouldCost });
}

// ---------------------------------------------------------------------------
// SECURE checkout: the server is the only source of truth
// ---------------------------------------------------------------------------
function secureCheckout(body, sid) {
  const warnings = [];
  const reject = (msg) => {
    logSecurity(sid, "REJECTED: " + msg);
    return { status: 400, body: { mode: "SECURE", error: msg } };
  };

  const items = body.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
    return reject("Cart must contain 1-20 items");
  }

  const lines = [];
  let subtotal = 0;
  for (const item of items) {
    const product = CATALOG[item && item.id];
    if (!product) return reject(`Unknown product id ${JSON.stringify(item && item.id)}`);

    // Quantity: integer in an allowed range, nothing else.
    const qty = item.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      return reject(`Invalid quantity ${JSON.stringify(qty)} for ${product.id} (allowed: 1-${MAX_QTY})`);
    }

    // Price: always from the catalogue. Client values are ignored and logged.
    if (item.price !== undefined && Number(item.price) !== product.price) {
      warnings.push(`Client price ${item.price} for ${product.id} ignored; catalogue price used`);
      logSecurity(sid, `price tampering: client sent ${item.price} for ${product.id} (real ${product.price})`);
    }
    if (item.variantId !== undefined && item.variantId !== product.id) {
      warnings.push(`variantId ${item.variantId} ignored for ${product.id}`);
      logSecurity(sid, `id mismatch: variantId=${item.variantId} id=${product.id}`);
    }

    const lineTotal = product.price * qty;
    subtotal += lineTotal;
    lines.push({ name: product.name, unitPrice: product.price, qty, lineTotal });
  }

  // Coupon: one code, validated server-side, recorded as used (single-use per session).
  // Node runs this synchronously, so the check-and-mark below cannot race.
  // In a real system use a DB transaction or a unique constraint.
  let discount = 0;
  const codes = Array.isArray(body.coupons) ? body.coupons : body.coupon ? [body.coupon] : [];
  if (codes.length > 1) return reject(`Only one coupon per order (got ${codes.length})`);
  if (codes.length === 1) {
    const code = String(codes[0]).toUpperCase();
    const coupon = COUPONS[code];
    if (!coupon) return reject(`Unknown coupon ${code}`);
    const key = `${sid}:${code}`;
    if (coupon.singleUse && usedCoupons.has(key)) return reject(`Coupon ${code} already used`);
    usedCoupons.add(key);
    discount = Math.round((subtotal * coupon.percent) / 100);
  }
  if (body.discountPercent !== undefined && codes.length === 0) {
    logSecurity(sid, `discountPercent=${body.discountPercent} sent without a coupon; ignored`);
    warnings.push("Client discountPercent ignored");
  }

  // Shipping and currency are decided by the server.
  if (body.currency !== undefined && body.currency !== "INR") {
    return reject(`Unsupported currency ${body.currency}`);
  }
  if (body.shippingFee !== undefined && Number(body.shippingFee) !== SHIPPING_FEE) {
    warnings.push(`Client shippingFee ${body.shippingFee} ignored`);
    logSecurity(sid, `shipping tampering: client sent ${body.shippingFee}`);
  }

  const charged = subtotal - discount + SHIPPING_FEE;
  console.log(`[secure] order accepted: total ${inr(charged)}${warnings.length ? " (client values ignored: " + warnings.length + ")" : ""}`);
  return createOrder(sid, "secure", { lines, subtotal, discount, shipping: SHIPPING_FEE, amount: charged, currency: "INR", realValueInr: charged });
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath));
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: "Forbidden" });
  fs.readFile(file, (err, data) => {
    if (err) return sendJson(res, 404, { error: "Not found" });
    res.writeHead(200, { "Content-Type": (MIME[path.extname(file)] || "text/plain") + "; charset=utf-8" });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const sid = sessionId(req, res);
  const { pathname } = new URL(req.url, "http://x");

  try {
    if (req.method === "GET" && pathname === "/api/products") {
      return sendJson(res, 200, Object.values(CATALOG));
    }
    if (req.method === "POST" && pathname === "/api/reset") {
      for (const key of [...usedCoupons]) if (key.startsWith(sid + ":")) usedCoupons.delete(key);
      for (const [id, o] of orders) if (o.sid === sid) orders.delete(id);
      return sendJson(res, 200, { ok: true, message: "Coupons and orders reset for this session" });
    }
    if (req.method === "POST" && (pathname === "/api/vuln/checkout" || pathname === "/api/secure/checkout")) {
      const body = await readBody(req);
      const result = pathname.includes("/vuln/") ? vulnerableCheckout(body, sid) : secureCheckout(body, sid);
      return sendJson(res, result.status, result.body);
    }
    const orderMatch = /^\/api\/orders\/([A-Za-z0-9-]+)$/.exec(pathname);
    if (req.method === "GET" && orderMatch) {
      const order = findOrder(orderMatch[1], sid);
      return order ? sendJson(res, 200, publicOrder(order)) : sendJson(res, 404, { error: "Order not found" });
    }
    if (req.method === "POST" && (pathname === "/api/vuln/pay" || pathname === "/api/secure/pay")) {
      const result = payOrder(await readBody(req), sid);
      return sendJson(res, result.status, result.body);
    }
    if (req.method === "GET") return serveStatic(req, res);
    return sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE" || err.code === "EACCES") {
    console.error(`Port ${PORT} is not available (${err.code}). Try another one, e.g.:`);
    console.error(`  PowerShell:  $env:PORT=8080; node server.js`);
    console.error(`  bash:        PORT=8080 node server.js`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`ByteMart demo shop running at http://${HOST}:${PORT}`);
  console.log("Flow: shop → POST /api/{vuln|secure}/checkout → payment page → POST /api/{vuln|secure}/pay → confirmation");
  console.log("FOR TRAINING ONLY - do not expose this server to a network.\n");
});
