// Order confirmation: shows exactly what the server says was paid.
const orderId = orderIdFromUrl();

async function loadReceipt() {
  const res = orderId ? await fetch("/api/orders/" + encodeURIComponent(orderId)) : null;
  if (!res || !res.ok) { $("error").innerHTML = '<div class="error">We couldn\'t find this order.</div>'; return; }
  const order = await res.json();
  if (order.status !== "paid") { location.replace("payment.html?order=" + encodeURIComponent(order.id)); return; }

  setCart([]); // order is paid, so empty the cart like a real shop
  $("amount").textContent = money(order.amount, order.currency);
  $("orderId").textContent = order.id;
  $("txnId").textContent = order.txnId;
  $("paidAt").textContent = new Date(order.paidAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  $("items").innerHTML = order.lines.map((l) => `
    <div class="kv"><span>${EMOJI_BY_NAME[l.name] || "📦"} ${esc(l.name)} × ${esc(l.qty)}</span><span>${money(l.lineTotal, order.currency)}</span></div>`).join("");
}

const EMOJI_BY_NAME = { "Gaming Laptop": "💻", "Wireless Headphones": "🎧", "USB-C Cable": "🔌", "Phone Case": "📱" };

$("continue").addEventListener("click", () => { setCart([]); location.href = "/"; });
loadReceipt();
