// Small helpers shared by the shop, payment and confirmation pages.
const $ = (id) => document.getElementById(id);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ₹1,234.00 for rupees; "49,900 IDR" for anything else (shows exactly what the order says).
function money(amount, currency = "INR") {
  const n = Number(amount);
  if (currency === "INR") {
    return (n < 0 ? "-₹" : "₹") + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " " + currency;
}

const EMOJI = { P100: "💻", P200: "🎧", P300: "🔌", P400: "📱" };

function getCart() { return JSON.parse(localStorage.getItem("bm-cart") || "[]"); }
function setCart(c) { localStorage.setItem("bm-cart", JSON.stringify(c)); }
function getMode() { return localStorage.getItem("bm-mode") || "vuln"; }
function setMode(m) { localStorage.setItem("bm-mode", m); }

function orderIdFromUrl() { return new URLSearchParams(location.search).get("order"); }
