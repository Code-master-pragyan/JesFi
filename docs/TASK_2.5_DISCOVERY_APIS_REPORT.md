# Task 2.5 Completion Report — Town, Shop & Distance-Aware Product APIs

**Project:** JesFi (ZesFi) — Hyperlocal Grocery Ordering & Delivery Platform  
**Architecture:** Version 2.0 Multi-Store Architecture  
**Stage:** 2 — Backend Implementation  
**Task:** 2.5 — Town, Shop & Distance-Aware Product APIs  
**Date:** November 13, 2026  
**Status:** COMPLETE (All 76 Discovery Tests Passing, 100% Regression Suite Pass)

---

## 1. Initial Audit Findings

Prior to Task 2.5, the repository had models and authentication middleware aligned with Version 2.0, but discovery routes suffered from legacy single-store assumptions:

1. **Missing Town Discovery Endpoints**:
   - There was no `/api/towns` router or controller in the codebase.
   - Customers had no mechanism to discover active district launch towns or obtain service radii.
2. **Missing Shop Discovery Endpoints**:
   - There was no `/api/shops` router or controller in the codebase.
   - Customers could not filter shops by town or category or compute delivery distances to physical shop storefronts.
3. **Legacy Single-Store Product Routes**:
   - `backend/src/routes/products.js` assumed a flat, single-store catalogue without `town` or `shop` foreign keys.
   - Products from inactive shops or inactive towns were not filtered out.
   - The obsolete role `'admin'` was hardcoded in mutations instead of `super_admin` / `shop_manager`.
   - Critical Security Flaw: The raw product document was returned directly to clients, leaking internal merchant `costPrice` to public consumers.
   - Pagination was completely absent (all items loaded in memory).
   - Distance calculation to merchant storefronts was missing.

---

## 2. Files Created and Modified

### Created Files
- `backend/src/utils/geo.js`: Coordinate validation (`isValidCoordinate`) and Haversine distance calculation (`calculateDistanceKm`) in kilometers.
- `backend/src/routes/towns.js`: Public town discovery endpoints (`GET /api/towns`, `GET /api/towns/:townId`).
- `backend/src/routes/shops.js`: Public shop discovery endpoints (`GET /api/shops?townId=...`, `GET /api/shops/:shopId`) with 2dsphere `$geoNear` distance calculation.
- `backend/test-discovery.js`: Comprehensive 76-assertion automated test suite for towns, shops, products, distance, and multi-store tenant isolation.
- `docs/TASK_2.5_DISCOVERY_APIS_REPORT.md`: This completion report.

### Modified Files
- `backend/src/routes/products.js`: Refactored to enforce town/shop tenancy, category filtering, case-insensitive search, database pagination, distance enrichment, and complete stripping of internal `costPrice`. Updated product mutations to enforce `shop_manager` store ownership.
- `backend/src/server.js`: Mounted `/api/towns` and `/api/shops` routes.
- `backend/package.json`: Added `"test:discovery": "node test-discovery.js"` script.

---

## 3. APIs Implemented & Query Parameter Specifications

### A. Town Discovery APIs
| Method | Endpoint | Access | Query Parameters | Description |
|---|---|---|---|---|
| `GET` | `/api/towns` | Public | None | Returns all active launch towns with coordinates and service radii. |
| `GET` | `/api/towns/:townId` | Public | None | Returns metadata for a specific active town. Returns 404 if inactive. |

### B. Shop Discovery APIs
| Method | Endpoint | Access | Query Parameters | Description |
|---|---|---|---|---|
| `GET` | `/api/shops` | Public | `townId` (required), `category`, `search`, `lat`, `lng` | Discovers active shops in a town. When `lat`/`lng` are supplied, calculates distance in km using 2dsphere index and sorts nearest-first. |
| `GET` | `/api/shops/:shopId` | Public | `lat`, `lng` (optional) | Retrieves detailed information of an active shop, omitting sensitive manager credentials and commission rates. |

### C. Product Discovery APIs
| Method | Endpoint | Access | Query Parameters | Description |
|---|---|---|---|---|
| `GET` | `/api/products/categories` | Public | `townId` (optional), `shopId` (optional) | Returns distinct available product categories for a town or shop. |
| `GET` | `/api/products` | Public | `townId`, `shopId`, `category`, `search`, `lat`, `lng`, `page`, `limit`, `sort` | Discovers products across shops in a town. Enforces active shop & town filters. Never leaks `costPrice`. Calculates distance from customer to product's shop. |
| `GET` | `/api/products/:id` | Public | `lat`, `lng` (optional) | Retrieves individual product details with shop & town context, omitting `costPrice`. |
| `POST` | `/api/products` | Super Admin, Shop Manager | None | Creates a product. Shop Manager is strictly bound to `req.user.shop`. |
| `PATCH` | `/api/products/:id` | Super Admin, Shop Manager | None | Updates a product. Shop Manager can only update their own shop's products. |
| `DELETE` | `/api/products/:id` | Super Admin, Shop Manager | None | Deletes a product. Shop Manager can only delete their own shop's products. |

---

## 4. Example API Responses

### `GET /api/towns`
```json
{
  "success": true,
  "data": [
    {
      "id": "6af5f6736b684118953aa453",
      "name": "Central Town",
      "district": "Kozhikode",
      "serviceRadiusKm": 10,
      "location": {
        "type": "Point",
        "coordinates": [75.7804, 11.2588]
      }
    }
  ]
}
```

### `GET /api/shops?townId=6af5f6736b684118953aa453&lat=11.2580&lng=75.7800`
```json
{
  "success": true,
  "data": [
    {
      "id": "6af5f6736b684118953aa459",
      "name": "Central Supermarket",
      "category": "Grocery",
      "address": "Shop 12, Commercial Complex, Central Town",
      "phone": "+919876540001",
      "operatingHours": {
        "opensAt": "08:00",
        "closesAt": "21:00"
      },
      "location": {
        "type": "Point",
        "coordinates": [75.7810, 11.2590]
      },
      "town": {
        "id": "6af5f6736b684118953aa453",
        "name": "Central Town",
        "district": "Kozhikode"
      },
      "distanceKm": 0.15
    }
  ]
}
```

### `GET /api/products?townId=6af5f6736b684118953aa453&lat=11.2580&lng=75.7800&page=1&limit=2`
```json
{
  "success": true,
  "data": [
    {
      "id": "6af5f6746b684118953aa461",
      "name": "Fresh Farm Tomatoes",
      "category": "Fruits & Vegetables",
      "description": "Locally grown vine-ripened red tomatoes",
      "unit": "1 kg",
      "price": 38,
      "originalPrice": 45,
      "stock": 80,
      "image": "https://res.cloudinary.com/.../tomato.webp",
      "isAvailable": true,
      "shop": {
        "id": "6af5f6736b684118953aa459",
        "name": "Central Supermarket",
        "category": "Grocery",
        "address": "Shop 12, Commercial Complex, Central Town",
        "location": {
          "type": "Point",
          "coordinates": [75.7810, 11.2590]
        }
      },
      "town": {
        "id": "6af5f6736b684118953aa453",
        "name": "Central Town",
        "district": "Kozhikode"
      },
      "distanceKm": 0.15
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 2,
    "total": 4,
    "totalPages": 2
  }
}
```

---

## 5. Geospatial Implementation Details

- **Distance Reference Point**: In a multi-store platform, products do not have standalone coordinates; **distance is strictly measured from the customer's location to the physical storefront (`shop.location`)**.
- **MongoDB 2dsphere Index**:
  - `Shop.location` utilizes the registered `{ location: '2dsphere' }` index.
  - When querying `/api/shops` with `lat` and `lng`, MongoDB's native `$geoNear` aggregation stage is executed:
    ```javascript
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [customerLng, customerLat] },
        distanceField: 'distanceMeters',
        spherical: true,
        query: matchFilter
      }
    }
    ```
  - Distances are converted to kilometers and rounded to 2 decimal places (`distanceKm`).
- **Product Distance Enrichment**:
  - In `/api/products`, the system looks up the pre-indexed shop coordinates and maps distances directly onto returned catalog items without N+1 database queries.
  - Sorting by `sort=distance_asc` allows customers to order products from the closest shop to the furthest shop across the town.

---

## 6. Multi-Store Tenancy & Security Isolation Measures

1. **Cross-Town Isolation**:
   - A customer browsing Town Alpha cannot see shops or products from Town Beta.
   - If a client attempts to supply a `shopId` belonging to Town Beta alongside `townId=TownAlpha`, the API rejects the request with `400 Bad Request ("Requested shop does not belong to the designated town.")`.
2. **Inactive Entity Filtering**:
   - Inactive towns (`isActive: false`) return `404 Not Found`.
   - Inactive shops (`isActive: false`) are excluded from `/api/shops` and return `404 Not Found` on `/api/shops/:shopId`.
   - Products belonging to inactive shops or inactive towns are omitted from catalogue discovery.
3. **Zero Financial Leakage**:
   - `costPrice` is projected out (`-costPrice`) from all public product responses.
   - `commissionRate` and `manager` user references are stripped from shop payloads.
4. **Merchant Ownership Integrity**:
   - Shop Managers can only create, update, or delete products for their assigned `shop`. Any client attempt to inject a foreign `shop` ID is ignored or rejected with `403 Forbidden`.

---

## 7. Database Indexes Leveraged

The implementation relies on indexes established in Task 2.2:
- `Town`: `{ location: '2dsphere' }`
- `Shop`: `{ location: '2dsphere' }`
- `Shop`: `{ town: 1, category: 1, isActive: 1 }`
- `Product`: `{ shop: 1, isAvailable: 1, stock: 1 }`
- `Product`: `{ town: 1, isAvailable: 1, stock: 1 }`
- `Product`: `{ name: 'text', description: 'text' }`

No redundant indexes were created.

---

## 8. Test Execution Results

The dedicated test suite (`backend/test-discovery.js`) was executed via `npm run test:discovery`:

```text
=== STARTING JESFI v2.0 DISCOVERY APIS TEST SUITE ===

1. Setting up test fixtures in MongoDB...
2. Starting Test HTTP Express Server...

--- 3. Town Discovery APIs ---
  [PASS] GET /api/towns returns 200 OK
  [PASS] Response contains success: true
  [PASS] data is an array
  [PASS] Includes active Town Alpha
  [PASS] Includes active Town Beta
  [PASS] Excludes inactive Town Gamma
  [PASS] Town payload includes id, district, serviceRadiusKm
  [PASS] Town payload includes GeoJSON Point location
  [PASS] Internal __v field is not leaked
  [PASS] GET /api/towns/:townId returns 200 OK for active town
  [PASS] Returns correct town details
  [PASS] GET /api/towns/:townId returns 404 for inactive town
  [PASS] GET /api/towns/:townId returns 400 for invalid ObjectId format
  [PASS] GET /api/towns/:townId returns 404 for nonexistent town

--- 4. Shop Discovery APIs ---
  [PASS] GET /api/shops without townId returns 400 Bad Request
  [PASS] GET /api/shops with invalid townId returns 400 Bad Request
  [PASS] GET /api/shops for inactive town returns 404 Not Found
  [PASS] GET /api/shops?townId=:id returns 200 OK
  [PASS] Includes active shop Alpha Grocery
  [PASS] Includes active shop Alpha Bakery
  [PASS] Excludes inactive shop Alpha Closed Store
  [PASS] Does not leak shop from Town Beta
  [PASS] Shop manager user reference is stripped
  [PASS] Sensitive commissionRate is stripped
  [PASS] Operating hours are provided
  [PASS] Town context populated correctly
  [PASS] Category filter correctly isolates Bakery shop
  [PASS] Search by name returns matching shop case-insensitively
  [PASS] Shops with lat/lng returns 200 OK
  [PASS] Returns active shops with distance
  [PASS] distanceKm is calculated and attached as numeric value
  [PASS] Shops are sorted ascending by distance
  [PASS] Latitude outside [-90, 90] is rejected with 400 Bad Request
  [PASS] Providing lat without lng is rejected with 400 Bad Request
  [PASS] GET /api/shops/:shopId returns 200 OK
  [PASS] Returns requested shop details
  [PASS] Returns distanceKm when coordinates passed
  [PASS] No sensitive manager or commission fields returned
  [PASS] GET /api/shops/:shopId for inactive shop returns 404 Not Found

--- 5. Product Discovery APIs ---
  [PASS] GET /api/products/categories returns 200 OK
  [PASS] Categories array includes "All"
  [PASS] Categories include active shop categories
  [PASS] GET /api/products?townId=:id returns 200 OK
  [PASS] Response has success: true
  [PASS] Pagination metadata is included
  [PASS] Includes apples from Shop A1
  [PASS] Includes milk from Shop A1
  [PASS] Includes bread from Shop A2
  [PASS] Excludes product from inactive Shop A3
  [PASS] Does NOT leak product from Town Beta
  [PASS] costPrice is not exposed for product: Discovery Test Artisan Sourdough
  [PASS] costPrice is not exposed for product: Discovery Test Fresh Dairy Milk
  [PASS] costPrice is not exposed for product: Discovery Test Fresh Kashmir Apples
  [PASS] Filtering by shopId isolates only that shop's items
  [PASS] Requesting shopId belonging to another town is rejected with 400 Bad Request
  [PASS] Category filter returns only Dairy products
  [PASS] Search finds product case-insensitively
  [PASS] Page 1 limit=2 returns exactly 2 products
  [PASS] Pagination total reports exactly 3 products in Town Alpha
  [PASS] Pagination reports totalPages = 2
  [PASS] Page 2 returns remaining 1 product
  [PASS] Products with lat/lng returns 200 OK
  [PASS] Each product is enriched with distanceKm to its shop
  [PASS] Product includes populated shop and town context
  [PASS] Products sort=distance_asc returns 200 OK
  [PASS] Products ordered ascending by distance to shop
  [PASS] GET /api/products/:id returns 200 OK
  [PASS] Returns correct product details
  [PASS] Single product view does NOT expose costPrice
  [PASS] Single product view enriches distanceKm
  [PASS] Single product view embeds shop context
  [PASS] Product belonging to inactive shop returns 404 Not Found

--- 6. Multi-Store Merchant Product Authorization ---
  [PASS] Shop Manager A product creation is strictly bound to Manager A shop, ignoring body.shop
  [PASS] Shop Manager A is blocked with 403 Forbidden when trying to edit Shop B product
  [PASS] Shop Manager A is blocked with 403 Forbidden when trying to delete Shop B product
  [PASS] Super Admin can update products across any shop

======================================================
TOTAL TESTS PASSED: 76
TOTAL TESTS FAILED: 0
ALL TOWN, SHOP & PRODUCT DISCOVERY TESTS PASSED!
======================================================
```

---

## 9. Full Regression Suite Results

| Test Suite | Command | Total Tests | Result | Status |
|---|---|---|---|---|
| **Database Models** | `npm run test:models` | 44 | **44 / 44 PASSED** | 100% |
| **Authentication & RBAC** | `npm run test:auth` | 33 | **33 / 33 PASSED** | 100% |
| **Cloudinary Media Uploads** | `npm run test:uploads` | 26 | **26 / 26 PASSED** | 100% |
| **Town, Shop & Product Discovery** | `npm run test:discovery` | 76 | **76 / 76 PASSED** | 100% |
| **Local Environment & Health Check** | `npm run check` | N/A | **ALL OK** | Ready |

---

## 10. Known Limitations & Architectural Notes

- **Scope Boundary**: As specified, this task implements only catalogue and discovery APIs. Order checkout, shopping-slip OCR processing, socket events, and rider assignment remain scoped for subsequent stages.
- **Client Distance**: Coordinate calculations require device location permission on the client. If client coordinates are not provided, distances are omitted gracefully, and alphabetical sorting is applied by default.

