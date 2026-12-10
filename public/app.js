// ByteMart shop page. Everything here runs in the visitor's browser,
// so none of it is a security control. That is the lesson of the demo.

const SHIPPING_FEE = 99; // the browser "knows" the shipping fee and sends it (bad idea)
const state = { cart: getCart(), coupons: [], discountPercent: undefined, products: [] };

async function loadProducts() {
  state.products = await (await fetch("/api/products")).json();
  renderProducts("");
}

function renderProducts(filter) {
  const list = state.products.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()));
  // Each product is a form with HIDDEN fields for id, variantId and price,
  // the same pattern the 2000 ISS X-Force advisory found in 11 shopping carts.
  $("products").innerHTML = list.map((p) => `
    <div class="product">
      <div class="img">${EMOJI[p.id] || "📦"}</div>
      <div class="body">
        <h3>${esc(p.name)}</h3>
        <div class="stars">★★★★☆<span>(${(p.price % 97) + 23} reviews)</span></div>
        <div class="price">${money(p.price).replace(".00", "")}<small>${money(Math.round(p.price * 1.25)).replace(".00", "")}</small></div>
        <div class="delivery">Free delivery in 3-5 days</div>
        <form class="add-form">
          <input type="hidden" name="id" value="${esc(p.id)}">
          <input type="hidden" name="variantId" value="${esc(p.id)}">
          <input type="hidden" name="name" value="${esc(p.name)}">
          <input type="hidden" name="price" value="${p.price}">
          <input class="qty" type="number" name="qty" value="1" min="1" max="10" aria-label="Quantity">
          <button class="btn add" type="submit">Add to cart</button>
        </form>
      </div>
    </div>`).join("");

  document.querySelectorAll(".add-form").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const qty = Number(f.get("qty"));
      // Client-side validation only: easy to bypass with a proxy.
      if (!(Number.isInteger(qty) && qty >= 1 && qty <= 10)) return alert("Please choose a quantity between 1 and 10");
      state.cart.push({ id: f.get("id"), variantId: f.get("variantId"), name: f.get("name"), price: Number(f.get("price")), qty });
      setCart(state.cart);
      render();
    });
  });
}

function totals() {
  const subtotal = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
  const discount = state.discountPercent ? (subtotal * state.discountPercent) / 100 : 0;
  const shipping = state.cart.length ? SHIPPING_FEE : 0;
  return { subtotal, discount, shipping, total: subtotal - discount + shipping };
}

function render() {
  const vuln = getMode() === "vuln";
  $("btnVuln").classList.toggle("on", vuln);
  $("btnSecure").classList.toggle("on", !vuln);
  $("badge").textContent = state.cart.reduce((n, i) => n + i.qty, 0);

  $("cart").innerHTML = state.cart.length
    ? state.cart.map((i, idx) => `
      <div class="cart-item">
        <div class="e">${EMOJI[i.id] || "📦"}</div>
        <div class="n">${esc(i.name)}<small>Qty ${esc(i.qty)} · ${money(i.price)}</small></div>
        <div>${money(i.price * i.qty)}</div>
        <button class="x" data-i="${idx}" title="Remove">×</button>
      </div>`).join("")
    : '<p class="empty">Your cart is empty. Add something you like!</p>';
  document.querySelectorAll(".cart-item .x").forEach((b) => b.addEventListener("click", () => {
    state.cart.splice(Number(b.dataset.i), 1); setCart(state.cart); render();
  }));

  $("couponNote").innerHTML = state.coupons.length ? `<p class="applied">✓ ${esc(state.coupons.join(", "))} applied: 10% off</p>` : "";
  const t = totals();
  $("totals").innerHTML = state.cart.length ? `
    <div><span>Subtotal</span><span>${money(t.subtotal)}</span></div>
    ${t.discount ? `<div class="disc"><span>Discount</span><span>-${money(t.discount)}</span></div>` : ""}
    <div><span>Shipping</span><span>${money(t.shipping)}</span></div>
    <div class="grand"><span>Total</span><span>${money(t.total)}</span></div>` : "";
  $("placeOrder").disabled = !state.cart.length;
}

// The order the browser sends. An attacker edits this in Burp before it reaches the server.
function buildOrder() {
  return {
    items: state.cart.map(({ id, variantId, price, qty }) => ({ id, variantId, price, qty })),
    coupons: state.coupons,
    discountPercent: state.discountPercent,
    shippingFee: SHIPPING_FEE,
    currency: "INR",
  };
}

async function placeOrder() {
  $("error").innerHTML = "";
  $("placeOrder").disabled = true;
  $("placeOrder").innerHTML = '<span class="spinner"></span>Placing order...';
  try {
    const res = await fetch(`/api/${getMode()}/checkout`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(buildOrder()),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Something went wrong");
    location.href = "payment.html?order=" + encodeURIComponent(data.orderId);
  } catch (err) {
    $("error").innerHTML = `<div class="error">We couldn't place your order: ${esc(err.message)}</div>`;
    $("placeOrder").disabled = false;
    $("placeOrder").textContent = "Place order";
  }
}

$("applyCoupon").addEventListener("click", () => {
  const code = $("coupon").value.trim().toUpperCase();
  if (code !== "STUDENT10") return alert("Sorry, that coupon code isn't valid");
  if (state.coupons.includes(code)) return alert("This coupon is already applied"); // client-side check only
  state.coupons.push(code);
  state.discountPercent = 10;
  $("coupon").value = "";
  render();
});
$("placeOrder").addEventListener("click", placeOrder);
$("search").addEventListener("input", (e) => renderProducts(e.target.value));
$("reset").addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/api/reset", { method: "POST" });
  state.cart = []; state.coupons = []; state.discountPercent = undefined; setCart([]);
  $("error").innerHTML = ""; render();
});
$("btnVuln").addEventListener("click", () => { setMode("vuln"); render(); });
$("btnSecure").addEventListener("click", () => { setMode("secure"); render(); });

loadProducts();
render();
