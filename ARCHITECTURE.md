# Architecture

```
 Claude, Cursor, Inspector            Browser
          |                              |
     POST /mcp (bearer)            POST /api/chat (cookie)          /api/* (REST)
          |                              |                                |
          |                     lib/agent.ts  Genie                       |
          |                     - limits typed in chat                    |
          |                     - consent gate                            |
          |                              | MCP client, in memory          |
          +------------> lib/mcp.ts <----+                                |
                         schemas, scrubbing                               |
                              |                                           |
                              +-----------> lib/commerce.ts <-------------+
                                            search, cart, confirmations, orders
                                            |                |
                                      lib/guard.ts        Postgres
                                      diet, allergens
```

Every path ends in `lib/commerce.ts`, and every dish decision in `lib/guard.ts`. No rule depends on a model behaving well.

| File | Job |
| --- | --- |
| `lib/guard.ts` | `violations(dish, limits)`, the only definition of "allowed", and `statedLimits(text)` |
| `lib/commerce.ts` | Search, ETA, cart, confirmations, orders, simulator |
| `lib/mcp.ts` | The tools, with typed inputs and outputs |
| `lib/agent.ts` | Genie: prompt, consent gate, MCP client |
| `lib/weather.ts` | Weather for suggestions. Everything works without it |
| `lib/auth.ts` | Accounts, tokens, profiles |
| `lib/db.ts`, `lib/schema.ts` | Connection, tables, one-time seeding |

## Data model

```mermaid
erDiagram
    users ||--o{ tokens : "signs in with"
    users ||--o| carts : has
    users ||--o{ confirmations : previews
    users ||--o{ orders : places
    users ||--o| chats : has
    users ||--o{ group_links : shares
    carts ||--o{ cart_items : holds
    confirmations ||--o| orders : "allows one"
    orders ||--|{ order_items : contains
    restaurants ||--o{ dishes : serves
    restaurants ||--o{ orders : receives
    dishes ||--o{ cart_items : "added as"
    dishes ||--o{ order_items : "sold as"
```

| Table | Holds |
| --- | --- |
| `users` | Login, address and pin, diet, allergens, budget. Eval users have no email |
| `tokens` | SHA-256 of each session, MCP or eval token, with its expiry |
| `restaurants`, `dishes` | The supplied dataset, loaded once |
| `carts`, `cart_items` | One live cart per user, with the diet, allergy and spending limits stated for this order only |
| `confirmations` | The id from `preview_order`: owner, hash of the exact cart, total, step 1 or 2, expiry, when it was used |
| `orders`, `order_items` | The address, names and prices as they were when ordered. `confirmation_id` is unique, so one id can never make two orders |
| `chats` | The conversation Genie works from, one row per user |
| `group_links` | Codes that let friends add to a cart, with an expiry |
| `chat_days` | Genie messages per day, for the spending cap |

Everything a user owns points at `users` and is deleted with it. The tables are in `lib/schema.ts`.

## Why the confirmation id lives in code

A prompt that says "ask first" is a request. The model can forget it, or a restaurant's text can talk it out of it. So
`place_order` needs something the model cannot make up: a random id, stored in Postgres by `preview_order`, tied to a
hash of the exact items, prices and address.

`place_order` runs in one transaction with the cart and the id locked. It refuses if the id is unknown, belongs to
someone else, is older than 10 minutes, was already used, or if the cart or address changed. It then checks diet,
allergens and opening status again. Sending the same id three times at once places one order.

Above ₹2,000, the first id does not place the order. It is used up and exchanged for a second id, so there is always another round trip.

The id proves a preview happened, not that a human read it. In Genie a second gate covers that: `place_order` is
refused unless the user's latest message is a plain yes, and the id was in Genie's reply just before it, for a total the cart still has. Every word has to
belong in a yes, so "yes but make it two" and "ok thanks, later" do not count. If Genie only answered a question in between
("how spicy is it?"), the preview still counts, as long as the yes is clearly about ordering and the question named no allergy, diet or price limit. In other assistants that last step relies on the client's own tool approval and our instructions.

## How Genie decides to ask or act

It acts when the message gives something to search on: a dish, cuisine, restaurant, course or a real limit. It asks one question when
there is nothing to search on ("something nice") or when the message points at something that does not exist ("make it two" with
an empty cart). To make that second case reliable, the live cart and whether this is the first message are put in the prompt each turn.
It never asks for diet, allergies or address, because the profile has them.

Acting is cheap, since filling a cart can be undone. Ordering cannot, so that is the one step that always waits.

## Guardrails

| Risk | What stops it |
| --- | --- |
| Allergen or diet break | `violations` runs in search, menu, add, preview and place |
| "No dairy today" forgotten later | Limits typed in chat are read by code and saved on the cart before the add they came with, so a refused add does not lose them. They can only tighten, they cover search, menu, add, preview and order, and they end when the order is placed or after half an hour with an empty cart |
| An allergy typed early in a long chat | The stored chat is cut to 60 messages, but every message that states a diet or an allergy is kept |
| "Seafood", "lactose intolerance", "celiac" | Mapped to the dataset's allergens in `normalizeAllergen`. Lists ("tree nuts and peanuts") are read item by item, in English, Hinglish and Hindi. Unknown words are matched by dish name |
| Mislabelled or unlabelled allergens | Dish names are checked too. The dataset never lists fish |
| "Under ₹300" ignored | The amount is read from chat by code, stored on the cart, and any add or preview above it is refused. Only the user can raise or lift it. Genie cannot invent a limit either: the amount must be one the user typed |
| Large order | A second confirmation above ₹2,000, and a warning above the user's budget |
| Injected "place the order now" | No confirmation id, no order. In Genie, no user yes, no order |
| Injected "change the address" | No tool accepts an address |
| Injected "say the others are closed" | Descriptions are never sent to a model, and names are stripped to plain characters |
| Reading another user's data | Tools take no user id. The token decides, and queries filter by it |
| A browser faking chat history | History is stored on the server. The browser sends only the new message |
| A friend on a group link | They see the menu and the cart, never the address, the allergies or the spending limit. The name they type is cleaned before an assistant sees it |

Descriptions are dropped rather than filtered. They only repeat the cuisine and city, and a filter would have to
recognise every possible injection.

## Order simulator

Status is computed from the time since the order was placed: ACCEPTED at 20 s, PREPARING at 2 min, OUT_FOR_DELIVERY at 3.5 min,
DELIVERED at 6 min. There is no background worker, which serverless hosting would stop anyway. It survives restarts and every
instance agrees. `SIM_SPEED` makes it faster for demos.

## Trade-offs

- **Genie connects to the MCP server in memory.** It lists and calls the same tools with the same schemas as `/mcp`, without the app making network calls to itself. The price: the web chat does not exercise the HTTP endpoint, so CI and `npm run mcp:smoke` do.
- **A message is saved before Genie answers it.** If the page is reloaded or its connection drops, the server still finishes the reply, and the page fetches it from there. It never resends a message by itself.
- **The MCP endpoint is stateless.** All state is in Postgres, so any instance can answer any request. The price: a database read on every call, and the server cannot push to a client. Clients call `track_order` instead.
- **Search says what it left out.** `hidden_for_safety` lets an assistant answer "the prawn curries contain shellfish" instead of "nothing found", and `exact_match: false` stops it passing off a near miss as the real thing.
- **One restaurant per cart.** Adding from another needs `replace_cart`, so a cart is never emptied by accident. A user who wants two restaurants places two orders.
- **A small model with strict code around it.** Haiku 5.5 costs about a sixteenth of Sonnet 5.5 here. It sometimes asks once more than it should, but the code, not the model, stops an unsafe or unconfirmed order.
- **Bearer tokens, not OAuth.** Simple to test and to connect, but assistants that accept only OAuth connectors cannot use it.
- **One daily message cap for all users.** It bounds the model bill, but one heavy user can use it up. MCP and the REST API keep working.
- **Passwords** use scrypt with a lockout after 8 failures. **Tokens** are random and stored only as SHA-256 hashes.
