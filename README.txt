AI SOCIETY — DRESS RENTAL WEBSITE + REST API

RUN THE PROJECT:
1. Install Node.js LTS.
2. Open this folder in VS Code.
3. Open Terminal > New Terminal.
4. Run: npm install
5. Run: npm start
6. Visit: http://localhost:3000

PAGES:
- index.html: Login and registration
- home.html: Home page
- collection.html: Expanded clothing catalog, filters and sorting
- about.html: Brand story and philosophy
- contact.html: Contact page
- cart.html: Shopping bag
- checkout.html: Rental order form
- order-success.html: Order confirmation
- account.html: My account (profile, username, password, orders)
- availability.html: Rental availability calendar
- track-order.html: Customer order tracking

API:
See API-GUIDE.md for endpoints, examples, and setup instructions.
- GET /api/health
- GET /api/products
- GET /api/products?category=Formal
- GET /api/products/:id
- POST /api/orders
- GET /api/orders

Products are stored in data/products.json. Submitted orders are stored in data/orders.json.

This is a school-project demo. Login uses LocalStorage, and the JSON-file API is not a production-ready database/authentication system. Protect customer data and use a secure database/authentication provider before real deployment.

PRODUCT DETAILS UPDATE:
- Click a clothing photo or View Details to open the product details panel.
- Select size XS, S, M, L, or XL and choose quantity before adding to bag.
- Add-to-bag confirmation appears as a small toast instead of a browser alert.
- Selected size is saved with the cart item and included in the order API request.

PAYMENT OPTIONS + EXPANDED CATALOG UPDATE:
- Checkout now offers Cash on delivery, GCash, Maya, Bank transfer and Credit/debit card (demo).
- Edit your real GCash/Maya/bank details in PAYMENT_METHODS near the top of the checkout section in js/app.js.
- The chosen payment method is added to the order notes and shown on the order confirmation page. Card details are only validated in the browser and are never saved or sent.
- 20 new pieces (ids 17-36) in new categories: Cocktail, Casual, Wedding Guest, Separates, Outerwear. Images are in images/products/ (illustrations; replace with real photos by changing the "img" path in data/products.json and the products array in js/app.js).


FEATURES ADDED IN THE NOVEMBER 2026 UPDATE:
- Collection search for product names, categories and descriptions.
- Wishlist hearts on product cards; saved items are stored in this browser.
- Wishlist page: wishlist.html.
- Size guide shown from the product details window (approximate body measurements).
- Rental date availability check during checkout. Delivery/start date must be on or before event/return date.
- Inventory editor: admin-inventory.html (administrator sign-in required). Initial demo stock is 2 units per listed size; update quantities here.
- Admin order manager: admin-orders.html (administrator sign-in required). Update status, record returns and late fees, and settle deposits.
- Order tracking page: track-order.html. Customers must enter the order number and checkout email.
- Inventory and availability endpoints: GET /api/inventory, PUT /api/inventory/:id, POST /api/availability.
- Order lookup endpoint: POST /api/track-order. Demo order status endpoint: PATCH /api/orders/:number/status.

IMPORTANT DEMO LIMITATIONS:
The admin pages and admin API now need the administrator sign-in (see ADMIN SIGN-IN below). The project still stores data in JSON files and customer accounts in browser LocalStorage, so move to a real database and customer authentication before a public launch, and serve the site over HTTPS.


SEARCH, SIZE CHARTS, ACCOUNT, TRACKING AND CALENDAR UPDATE:
- Search bar in the header of every page. Type part of a dress name (accents and capital letters are ignored, so "soiree" finds "Rouge Soirée"). Pick a suggestion to open that dress, or press Enter to see all matches on the collection page (collection.html?q=...).
- Size chart for every dress: open a dress, then "Size chart". Each dress has its own table, shown in inches or cm, with the selected size highlighted. The numbers live in data/products.json under "sizeChart" (and in the fallback catalog at the top of js/app.js). THE CURRENT NUMBERS ARE STANDARD-SIZE PLACEHOLDERS (bust/waist/hips from the old size guide, lengths typical for each type of garment). Replace them with the real measurements of your garments. Dresses, co-ord sets, trousers, skirts, tops and coats use different columns.
- My account (account.html): change full name, username, email, contact number and delivery address; change password (asks for the current one); see orders placed on this device. Profile details are filled in at checkout.
- Usernames: choose one when creating an account. Sign in with either email or username. Accounts created before this update can add a username in My account.
- Passwords are now stored salted and hashed (older plain-text accounts are upgraded the next time they sign in). This is still browser LocalStorage, not real authentication.
- Order tracking (track-order.html): progress timeline with the date each step was reached, cancelled-order notice, and automatic lookup from "Track this order" on the confirmation page or "Track" in My account. The customer still needs the order number and checkout email.
- Rental availability calendar (availability.html, also linked from every dress window): pick a dress and size, then a start and return date. Days show Available, Few left or Booked, based on inventory (admin-inventory.html) and existing orders. "Add to bag with these dates" fills in the checkout dates.
- Availability is now worked out day by day. Cancelled, Returned and Completed orders free the piece again, and the checkout check uses the same rules as the calendar.
- New endpoint: GET /api/availability/calendar?productId=1&size=M&month=2026-12
- The calendar, tracking and My orders need the Node server running (npm start).

REAL DRESS PHOTOS AND PROFILE PICTURES:
- To replace an illustration with a real photo, save the photo in images/products/ with the SAME file name as the illustration but ending in .jpg, .jpeg, .png or .webp (for example 02-the-ros-edit.jpg next to 02-the-ros-edit.svg). The site picks it up automatically (the server lists the folder), no code changes. Use a portrait photo (4:5 works best) of the dress only, no people.
- Every dress now has a real photo (no illustrations left). 31 Tailored Black Trousers became Spring Butterfly (Wedding Guest) to match the photo; its price is unchanged, so check it. The Separates filter was removed because no products are in that style; add the button back in collection.html when you add separates. The home page picture, the Our story banner and the sign-in panel also use your photos. No photos of people remain on the site.
- Styles match the photos (Formal, Cocktail, Casual, Wedding Guest, Party, Co-ords, Outerwear, Minimal, Separates). Names changed where the old name no longer fit the photo (see the product list in data/products.json). Descriptions and size charts were updated to match; prices were NOT changed, so check them (gowns, coats and capes usually rent for more).
- My account now has a Profile picture section: upload, change or remove. Photos are cropped to a square, shrunk in the browser and saved with the account in this browser (not on the server). The photo also appears next to "My account" in the header.


ADMIN SIGN-IN AND PRIVACY:
- Admin pages: admin-orders.html, admin-inventory.html, admin-rules.html. They are not linked anywhere on the customer site. Sign in on the normal customer sign-in page (index.html) with the admin username and password, or open /admin-login.html. Either one takes you to the Orders page. Customers cannot register the usernames "admin" or "administrator".
- Default first-time admin login: username `admin`, password `Admin@12345`. You can sign in from the customer login page (enter admin as the username) or open `/admin-login.html`. Change the password from the Rental rules page after signing in. If this project already created `data/admin.json` using an earlier version, stop the server, delete `data/admin.json`, and restart `npm start` to initialize the default login. To choose a different first password, set ADMIN_USERNAME and ADMIN_PASSWORD before the first start.
- Only a salted hash of the password is stored (data/admin.json). Sessions last 8 hours, use a private cookie, and are cleared when the server restarts. After 5 wrong passwords the sign-in is locked for 15 minutes.
- Customers cannot open the admin pages, the admin script (js/admin.js) or any admin API. Orders and inventory data can only be read after signing in.
- IMPORTANT FIX: the old server made every file in the project folder downloadable, including data/orders.json (customer names, phones, addresses) and server.js. The server now only serves the website pages and the css, js and images folders.
- When you put the site online, use HTTPS (the sign-in cookie is marked Secure automatically behind an HTTPS proxy).

RENTAL RULES:
- Rental terms page: rental-terms.html (linked in the footer, the cart, checkout and every dress window). Customers must tick "I agree to the rental terms" at checkout, and each order records the terms version and the time agreed.
- Refundable deposit per piece, added to every order (default PHP 500). Orders show rental fee, deposit and total due. The admin marks the deposit Awaiting payment, Held, Refunded, Partly refunded or Kept and sees a suggested refund (deposit minus late fee minus any amount kept).
- Late fee per piece per day after the return date (default PHP 200). When the admin marks an order Returned and enters the return date, the late fee is worked out automatically. Customers see "overdue" and the late fee so far on the tracking page.
- Cleaning days after each return (default 1). The dress cannot be booked during them. The calendar shows them as booked, and checkout refuses bookings that would start or end inside them. A rental that is still out after its return date keeps blocking the dress until it comes back.
- Also set in Rental rules: free cancellation days before delivery (default 3) and days to refund the deposit (default 5).
- THESE NUMBERS AND THE WORDING OF rental-terms.html ARE SAMPLE RULES. Change the numbers on the Rental rules page and edit the text in rental-terms.html so they match your real policy (especially damage and cancellation).
- Order status meaning: Returned = the dress is back and being checked or cleaned. Completed = checked, cleaned and the deposit settled, so the dress is available again.
- Search: the header search box now has a search icon button next to it.


VERSION 12 ACCOUNT & CHECKOUT PRIVACY
- Checkout form details are saved per signed-in customer while moving to Rental Terms and returning to Checkout. Card number, expiry and CVC are never saved.
- Customer carts, wishlists, rental dates, checkout drafts, order history and last order are separated by account email in browser storage.
- A newly registered account starts with its own empty bag and wishlist; it cannot see another account's saved outfits.
- Existing shared demo data is assigned to the first account that signs in after this update, then removed from shared keys to prevent it appearing in other accounts.
