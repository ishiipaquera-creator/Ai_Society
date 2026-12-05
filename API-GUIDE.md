# AI Society REST API

## Start the website and API

1. Install **Node.js LTS** on your computer.
2. Open this project folder in VS Code.
3. Open Terminal > New Terminal.
4. Run:

```bash
npm install
npm start
```

5. Open `http://localhost:3000` in your browser. Do not open the HTML file directly when testing API features.

## Available endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Check if the API is running |
| GET | `/api/products` | Get all clothing items |
| GET | `/api/products?category=Formal` | Filter products by category |
| GET | `/api/products/1` | Get one product by ID |
| POST | `/api/orders` | Submit a rental order |
| GET | `/api/orders` | View demo orders |

## Example order request

Send a POST request to `http://localhost:3000/api/orders` with JSON:

```json
{
  "customer": {
    "name": "Jamie Cruz",
    "email": "jamie@example.com",
    "phone": "09123456789",
    "address": "Cebu City, Philippines"
  },
  "eventDate": "2026-12-20",
  "deliveryDate": "2026-12-18",
  "notes": "Size small, please.",
  "items": [
    { "productId": 1, "quantity": 1 },
    { "productId": 2, "quantity": 1 }
  ]
}
```

The server validates product IDs and quantities, calculates the total using its own product catalog, and saves the order to `data/orders.json`.

## Important notes

- The front end now requests the product catalog from `/api/products` and sends checkout requests to `/api/orders`.
- Product and order data are stored in local JSON files for a school-project demonstration.
- `/api/orders` GET is intentionally a simple demo endpoint. Do not expose customer orders publicly on a real website.
- The current login/register screen still uses browser LocalStorage. It is not secure authentication. For real customers, use Firebase Authentication or another secure authentication provider.
- Before publishing, add server-side authentication/authorization for admin routes, secure database storage, input validation, HTTPS, and privacy protections.
- Product images are remote Unsplash images and need an internet connection. Replace them with your own licensed product photos before launch.


## Update: admin sign-in and rental rules
- Admin routes need a signed-in administrator (cookie set by POST /api/admin/login): GET /api/orders, PATCH /api/orders/:number/status (optional returnedDate), PATCH /api/orders/:number/deposit, GET/PUT /api/inventory, PUT /api/admin/settings, POST /api/admin/password. Others: POST /api/admin/logout, GET /api/admin/me.
- Public: GET /api/settings (deposit, late fee, cleaning days, cancellation days, refund days, termsVersion), POST /api/orders (needs "agreedToTerms": true; the server checks stock including cleaning days and adds the deposit), POST /api/track-order (now returns deposit, late fee and total due).
