# Ratings

US-20 provides product and seller ratings after a delivered purchase.

## Authorization and eligibility

Only authenticated accounts whose sole application role is `buyer` may submit
ratings. Accounts with the `seller` or `admin` role receive `403 Forbidden`,
including sellers rating their own products, other sellers, or products.

A product rating is accepted only when the buyer owns an order in `delivered`
status containing the requested product. A seller rating is accepted only when
the buyer owns a delivered order containing at least one product belonging to
that seller. Orders in `pending`, `confirmed`, `shipped`, or `cancelled` status
do not grant rating eligibility. Ineligible attempts receive `403 Forbidden`.

Each buyer may rate a given product once and a given seller once, regardless of
the number of delivered orders. A repeated buyer-target rating receives
`409 Conflict`. This seller-wide uniqueness rule prevents multiple ratings
from the same buyer inflating a seller's average.

## Rating and notification behavior

Ratings contain a score from 1 to 5 and an optional title or comment. Creating a
rating recalculates the product or seller average and rating count in the
database transaction. The transactional outbox emits a `rating.received` event;
the existing notification consumer delivers it to the product owner or rated
seller. Audit logging records successful rating creation.

## Endpoints

| Method | Endpoint                   | Access                   | Description                                                                                                 |
| ------ | -------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `POST` | `/v1/ratings`              | Authenticated buyer-only | Submit a product or seller rating with an `order_id` and a target identifier (`product_id` or `seller_id`). |
| `GET`  | `/v1/products/:id/ratings` | Public                   | List paginated ratings for a product.                                                                       |
| `GET`  | `/v1/sellers/:id/ratings`  | Public                   | List paginated ratings for a seller.                                                                        |

Successful submission returns `201 Created`. Invalid input returns `400`,
unauthenticated requests return `401`, role or purchase eligibility failures
return `403`, missing targets return `404`, and duplicate ratings return `409`.
Timestamp fields honor the resolved locale and timezone headers.
