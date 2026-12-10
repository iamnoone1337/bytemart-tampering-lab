// Payment page. It shows whatever total the SERVER stored for this order,
// so a tampered checkout shows up here as the amount payable.
// The Pay request carries only the order ID; card fields never leave the browser.

const orderId = orderIdFromUrl();
let order = null;

function showError(msg) { $("error").innerHTML = `<div class="error">${esc(msg)}</div>`; }

async function loadOrder() {
  if (!orderId) return showError("No order found. Please go back to the shop.");
  const res = await fetch("/api/orders/" + encodeURIComponent(orderId));
  if (!res.ok) return showError("We couldn't find this order. Please go back to the shop.");
  order = await res.json();
  if (order.status === "paid") { location.replace("success.html?order=" + encodeURIComponent(order.id)); return; }

  const cur = order.currency;
  $("orderId").textContent = order.id;
  $("items").innerHTML = order.lines.map((l) => `
    <div class="kv"><span>${esc(l.name)} × ${esc(l.qty)}</span><span>${money(l.lineTotal, cur)}</span></div>`).join("");
  $("totals").innerHTML = `
    <div><span>Subtotal</span><span>${money(order.subtotal, cur)}</span></div>
    ${order.discount ? `<div class="disc"><span>Discount</span><span>-${money(order.discount, cur)}</span></div>` : ""}
    <div><span>Shipping</span><span>${money(order.shipping, cur)}</span></div>`;
  $("payable").textContent = money(order.amount, cur);
  $("payBtn").textContent = "Pay " + money(order.amount, cur);
  $("payBtn").disabled = false;
}

async function pay() {
  $("error").innerHTML = "";
  $("payBtn").disabled = true;
  $("payBtn").innerHTML = '<span class="spinner"></span>Processing payment...';
  await new Promise((r) => setTimeout(r, 1500)); // feels like a real gateway
  try {
    const res = await fetch(`/api/${order.mode}/pay`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: order.id }), // only the order ID is sent
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Payment failed");
    location.href = "success.html?order=" + encodeURIComponent(order.id);
  } catch (err) {
    showError("Payment failed: " + err.message);
    $("payBtn").disabled = false;
    $("payBtn").textContent = "Pay " + money(order.amount, order.currency);
  }
}

$("payBtn").addEventListener("click", pay);
loadOrder();
