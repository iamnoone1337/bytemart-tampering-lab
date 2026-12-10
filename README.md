# ByteMart: parameter tampering demo shop

A tiny, deliberately vulnerable web shop for teaching **parameter tampering / price manipulation**.
It works like a real online shop: **shop & cart → Place order → payment page → Pay → order confirmation** ("Payment successful, Amount paid ₹…").
A small **Lab mode** switch (top right) selects one of two checkouts:

| Endpoint | Behaviour |
|---|---|
| `POST /api/vuln/checkout` | Trusts price, quantity, discount, coupons, shipping fee, currency and variant ID from the browser |
| `POST /api/secure/checkout` | Uses the server catalogue for prices, validates quantity, enforces single-use coupons, fixes currency and shipping, and logs tampering attempts |

Both checkouts store the order with the total they calculated. Paying sends only the order ID, so whatever total was stored at checkout is what gets "paid".

> **Training use only.** The server listens on `127.0.0.1` and must never be exposed to a network.
> Only test applications you own or are explicitly authorised to test.
> The payment page is a demo: it is prefilled with the standard test card `4111 1111 1111 1111`, card fields are never sent to the server, and nothing is charged.

## Run it

Requires Node.js 18+ and no `npm install` (zero dependencies).

```powershell
cd demo-shop
node server.js
# open http://127.0.0.1:4000
```

Port 4000 is the default. To change it: `$env:PORT=5000; node server.js` (PowerShell) or `PORT=5000 node server.js` (bash).
Port 3000 is often inside a Windows/Hyper-V reserved range, and Burp Suite uses 8080, so avoid both.

The server terminal logs the real value of the goods for every order and payment, for example
`[vuln] order accepted: total 100 INR (≈ ₹100) but goods are worth ₹50,098 → loss ₹49,998`. The website itself never shows it.

## API

| Method & path | Body | Returns |
|---|---|---|
| `GET /api/products` | | Catalogue |
| `POST /api/{vuln\|secure}/checkout` | `{items:[{id, variantId, price, qty}], coupons, discountPercent, shippingFee, currency}` | `{orderId, amount, currency}` or 400 `{error}` (secure) |
| `GET /api/orders/:id` | | The order (only to the session that created it, otherwise 404) |
| `POST /api/{vuln\|secure}/pay` | `{orderId}` | `{orderId, status: "paid", amount, currency, txnId, paidAt}`; 404 unknown order, 409 already paid |
| `POST /api/reset` | | Clears this session's used coupons and orders |

Orders are kept in memory, so restarting the server clears them.

## What's vulnerable

| # | Flaw | Tampered field | Example |
|---|---|---|---|
| 1 | Client-supplied price | `items[].price` | Laptop `49999` → `1`: pays ₹100 |
| 2 | No quantity validation | `items[].qty` | `-16` headphones cancels out the laptop: pays ₹2,114 |
| 3 | Client-controlled discount, reusable coupons | `discountPercent`, `coupons[]` | `STUDENT10` sent 10 times = 100% off: pays ₹99 |
| 4 | Client-controlled shipping and currency | `shippingFee`, `currency` | `-99` shipping, `IDR` instead of `INR`: pays 49,900 IDR |
| 5 | Price looked up from a different ID than the one shipped | `items[].variantId` | Ship a laptop, pay for a cable: pays ₹298 |

The **Reset demo** link under the cart clears the cart and this session's coupons and orders, so the secure checkout accepts `STUDENT10` again.

See [DEMO_SCRIPT.md](DEMO_SCRIPT.md) for the step-by-step presenter script.

## Files

- `server.js`: HTTP server, catalogue, vulnerable and secure checkout logic, orders and payment
- `public/index.html`, `public/app.js`: shop and cart (product forms with hidden price fields, browser-only quantity and coupon checks)
- `public/payment.html`, `public/payment.js`: payment page (order summary, test card, Pay)
- `public/success.html`, `public/success.js`: order confirmation (amount paid, order and transaction IDs)
- `public/common.js`, `public/style.css`: shared helpers and styles
