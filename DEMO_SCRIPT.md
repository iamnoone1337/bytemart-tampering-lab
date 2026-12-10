# Live demo script: ByteMart price manipulation (15 min attacks + 4 min fix)

Matches slides 11–14 (attacks) and 19 (the fix) of the deck. Each scenario has a **Burp Suite** path and a **no-Burp** path
(browser DevTools or PowerShell), so the demo still works if the proxy misbehaves.
The deck's demo slides double as a backup if the live demo fails.

**How ByteMart works (like a real shop):** add to cart → **Place order** → payment page (*Amount payable*) → **Pay** → confirmation (*Payment successful, Amount paid*).
- Every attack is done on the **Place order** request (`POST /api/vuln/checkout`). That is when the server calculates and stores the total.
- The **Pay** request (`POST /api/vuln/pay`) only carries `{"orderId": "BM-1001"}`. The server charges the stored total, so a tampered order gets *paid* at the tampered price.
- The payment page uses a prefilled **test card** (4111 1111 1111 1111). The card fields are never sent to the server and nothing is charged.
- The website never shows the "real" price after checkout, just like a real shop. **The server terminal shows the loss** for every order:
  `[vuln] order accepted: total 100 INR (≈ ₹100) but goods are worth ₹50,098 → loss ₹49,998` and then `[payment] PAID BM-1001: 100 INR ...`.

## Before the session (5 minutes, do it before people arrive)

1. Start the shop: `cd demo-shop` then `node server.js`. Keep this terminal visible next to the browser: it prints the real value of each order and the red `[SECURITY]` lines.
2. Open Burp Suite → **Proxy → Intercept → Open browser** (Burp's built-in Chromium proxies `127.0.0.1` without extra setup).
   - Using Firefox instead? Set `network.proxy.allow_hijacking_localhost = true` in `about:config` and point it at `127.0.0.1:8080`.
3. Browse to `http://127.0.0.1:4000`. Make sure **Lab mode: Vulnerable** (top right) is red.
4. Turn intercept **off** until a scenario needs it. Zoom the browser to 125% so the room can read it.
5. Click **Reset demo** under the cart (clears cart, coupons and orders).

Talk track for the opening (30 s): *"This is ByteMart. The laptop costs ₹49,999. It works like any shop: cart, payment, confirmation. But the browser builds the order and the server, in vulnerable mode, believes whatever the browser says. Let's see how far that goes."*

**Burp tip:** with intercept on, after you Forward the checkout request the browser also sends `GET /api/orders/...` and later `POST /api/vuln/pay`. Just **Forward** those unchanged (or turn intercept off right after forwarding the checkout).

---

## Scenario 1: Hidden price field (2.5 min)

**Story:** this is the 2000 ISS X-Force bug, and still CWE-472 today.

No-Burp path (best opener, everyone can see it):
1. Right-click the laptop's **Add to cart** → **Inspect**.
2. In the Elements panel, find `<input type="hidden" name="price" value="49999">` and change it to `1`.
3. Click **Add to cart** (the cart shows ₹1), then **Place order**.
4. Payment page: **Amount payable ₹100.00**. Click **Pay ₹100.00** → *Processing…* → **Payment successful, Amount paid ₹100.00**.
5. Point at the server terminal: *goods are worth ₹50,098 → loss ₹49,998*.

Burp path:
1. Add the laptop normally. Turn **Intercept on**. Click **Place order**.
2. In the intercepted `POST /api/vuln/checkout`, change `"price": 49999` → `"price": 1`. **Forward**, then intercept off.
3. Payment page shows ₹100.00 → **Pay**. Show the Pay request in HTTP history: only the order ID.

Say: *"Hidden doesn't mean protected. Anything in the browser is attacker-controlled input. And notice: the payment step didn't save them, because the damage was done when the order was placed."*

## Scenario 2: Negative quantity (2.5 min)

**Story:** Shopizer CVE-2020-11007, where negative quantities produced a negative cart total.

1. Remove items from the cart (×). Add the laptop and the headphones.
2. Try typing `-16` in the quantity box. The browser blocks it ("Please choose a quantity between 1 and 10"). Say: *"Client-side validation, so it's a speed bump, not a wall."*
3. Intercept on → **Place order** → change the headphones' `"qty": 1` to `"qty": -16` → Forward.
   - The math: 49,999 + (2,999 × −16) + 99 = **₹2,114** for a ₹50,098 laptop.
4. Payment page: **₹2,114.00** → Pay → **Amount paid ₹2,114.00**. Terminal: *loss ₹47,984*.

No-Burp path: send the request to Repeater or use PowerShell (creates an order you can see in the terminal):
```powershell
$body = '{"items":[{"id":"P100","price":49999,"qty":1},{"id":"P200","price":2999,"qty":-16}],"currency":"INR"}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4000/api/vuln/checkout -ContentType 'application/json' -Body $body
```

## Scenario 3: Coupon abuse (2.5 min)

1. Empty the cart. Add the laptop. Type `STUDENT10` → **Apply** (10% off shows). Apply again → *"This coupon is already applied"*, which is another client-side-only check.
2. Intercept on → **Place order**. Change `"coupons": ["STUDENT10"]` to ten copies:
   `"coupons": ["STUDENT10","STUDENT10","STUDENT10","STUDENT10","STUDENT10","STUDENT10","STUDENT10","STUDENT10","STUDENT10","STUDENT10"]`
   - Alternative: keep one coupon and change `"discountPercent": 10` → `100`.
3. Payment page: **₹99.00**, which is shipping only → Pay → **Amount paid ₹99.00**.
4. Mention the race-condition cousin: Starbucks 2015, two parallel gift-card transfers credited twice. In Burp: Repeater → group tabs → *Send group in parallel*.

## Scenario 4: Currency and shipping swap (2 min)

1. Empty the cart, add the laptop, intercept the order.
2. Change `"currency": "INR"` → `"IDR"` and `"shippingFee": 99` → `-99`. Forward.
3. Payment page: **Amount payable 49,900 IDR** → Pay → **Amount paid 49,900 IDR** (≈ ₹264). Same number, different currency, so a 99.5% discount.

Say: *"The number didn't change, the meaning did. The server must decide currency, shipping and tax."*

## Scenario 5: Product ID swap (1.5 min)

1. Empty the cart, add the laptop, intercept the order.
2. Delete the `"price"` line and change `"variantId": "P100"` → `"P300"` (the ₹199 cable). Keep `"id": "P100"`.
3. Payment page: **₹298.00**, and the summary still says *Gaming Laptop* → Pay → **Amount paid ₹298.00**.

Say: *"Two fields that should always agree. The server priced one and shipped the other. Uber's free-rides bug was the same idea: the server trusted the `payment_method_id` it was given."*

## The fix: switch to Secure mode (4 min)

> **When:** not straight after scenario 5. After the attacks, go back to the slides for "What just happened" (slides 15–18), then return to the browser for this part on slide 19. Leave the shop and Burp open in the meantime.

1. Click **Lab mode: Secure** (green). Click **Reset demo**.
2. Replay scenarios 1–5 quickly (Burp Repeater: change the path to `/api/secure/checkout`):

| Scenario | Secure result |
|---|---|
| 1 price = 1 | Order goes through, but the payment page asks for the real **₹50,098.00** (client price ignored) |
| 2 qty = −16 | *We couldn't place your order: Invalid quantity -16 for P200 (allowed: 1-10)* (400) |
| 3 ten coupons | *Only one coupon per order* (400). Second legit use → *already used* |
| 4 IDR / −99 | *Unsupported currency IDR* (400) |
| 5 variant swap | Payment page asks for **₹50,098.00** (variantId ignored) |

3. Show the server terminal: red `[SECURITY]` lines, which are your detection and alerting hook.
4. Open `server.js` and show `secureCheckout()` side by side with `vulnerableCheckout()` (or use slide 20).

Closing line: *"The fix isn't clever. The server is the only source of truth for anything that costs money."*

---

## If something goes wrong

| Problem | Fix |
|---|---|
| `Port 4000 is not available` | `$env:PORT=5000; node server.js` and browse to that port |
| Burp doesn't see requests | Use Burp's built-in browser, or skip to the DevTools/PowerShell path |
| Payment page stuck on "Loading..." | A request is still held in Burp: Forward it or turn intercept off |
| "We couldn't find this order" | The server was restarted (orders live in memory). Go back to the shop and place the order again |
| Secure mode says coupon already used | Click **Reset demo** |
| Everything fails | Present slides 12–14 and 19: they show the real requests and results from this app |
