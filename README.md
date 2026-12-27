# Twiggy Genie

Order food by saying what you want, from Claude, Cursor or any assistant that supports MCP, or from Twiggy's own chat.

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

**Live: https://twiggy-genie-mauve-beta.vercel.app** (MCP at `/mcp`). The first request after a quiet spell can take a few seconds.

- **Commerce API**: restaurants, menus, carts, orders and an order simulator, seeded from the supplied dataset.
- **MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
- **Genie**: a streaming web chat that uses the same MCP tools, with a visible tool trace, a live cart and live tracking.

One Next.js app and one Postgres database. How and why is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

Needs Node 22 or later.

```bash
npm install
cp .env.example .env.local     # add ANTHROPIC_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY for the chat
npm run dev                    # http://localhost:3000
```

With no `DATABASE_URL`, an embedded Postgres in `.pglite/` is used. Tables and data are created on the first request.
Everything except the chat works without a model key.

```bash
npm test                 # guard rules, confirmations, isolation, consent gate, and the traps in the brief
npm run mcp:smoke        # a full order through /mcp with the official SDK client (the app must be running)
npm run eval             # the intents, end to end (the app must be running with a model key)
```

## Test logins

| Email | Password | Profile |
| --- | --- | --- |
| `veg@demo.twiggy.example` | `twiggy-demo-2026` | Vegetarian, allergic to peanuts, Bengaluru |
| `nonveg@demo.twiggy.example` | `twiggy-demo-2026` | Eats everything, Delhi |

They work on the live site and in a local copy. Everyone shares them, so the cart, chat or profile may hold what someone else left.
**New chat** clears the chat, and signing up gives you an account of your own.

## Get a test token

```bash
curl -X POST https://twiggy-genie-mauve-beta.vercel.app/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_..."}
```

Each call creates a new user with that profile. `diet` is `veg`, `jain`, `eggetarian` or `nonveg`
(`vegan` becomes `veg` without dairy). The token works for 7 days on
`/mcp` and on the REST API, as `Authorization: Bearer twg_...`. For your own account, use **Connect** in the web app.

## Connect a client

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-mauve-beta.vercel.app/mcp --transport http \
  --header "Authorization: Bearer twg_..." --method tools/list
```

**Claude Code**

```bash
claude mcp add --transport http twiggy https://twiggy-genie-mauve-beta.vercel.app/mcp --header "Authorization: Bearer twg_..."
```

**Cursor** (`~/.cursor/mcp.json`)

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-mauve-beta.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Claude Desktop** (`claude_desktop_config.json`), through the `mcp-remote` bridge

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://twiggy-genie-mauve-beta.vercel.app/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
  "env": { "TWIGGY_AUTH": "Bearer twg_..." } } } }
```

## Feature status

| | Feature | Status |
| --- | --- | --- |
| M1 | Auth and profile | Done |
| M2 | Commerce API, order lifecycle | Done |
| M3 | MCP server | Done. Orders placed on the live `/mcp` from Claude Code and with the official SDK client, and tools called from MCP Inspector. The Cursor and Claude Desktop steps above are not tested |
| M4 | Genie: multi-turn, clarifying question, preview before every order | Done. One open miss, case 36 under [Evals](#evals) |
| M5 | Guardrails in code | Done |
| M6 | Evals | Done, all 40 sample intents and 14 harder ones |
| G1 | Streaming replies with a tool trace | Done |
| G2 | Preference memory from past orders | Done, "my usual". Covered by an automated test, not by the evals |
| G3 | Live order tracking in the chat (SSE) | Done |
| Bonus | Hinglish, group orders, time of day and weather | Done |
| Bonus | Voice | Built with the browser's speech engine. Speaking into a real microphone is not tested |

## Tools

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Filter by words, cuisine, diet, price, rating, ETA and spice. Profile limits always apply. An empty result says what is available |
| `get_menu` | A full menu, marking the dishes this user cannot order and why |
| `add_to_cart` | Add a dish, or refuse with a reason. `max_total` holds the whole order to a stated limit |
| `update_cart_item` | Set an exact quantity, or 0 to remove |
| `view_cart` | Items, total, ETA and problems |
| `preview_order` | Returns a `confirmation_id`: 10 minutes, one use, this exact cart |
| `place_order` | Needs that id. Above ₹2,000 it asks for a second one |
| `track_order`, `cancel_order` | Follow an order; cancel while PLACED or ACCEPTED |
| `get_usuals` | What this user orders most |

The brief lists eight tools. `update_cart_item` and `get_usuals` were added for "make it two", swaps and "my usual".

The same operations are available over REST with the same token: `GET /api/restaurants`, `GET /api/restaurants/:id/menu`,
`GET|POST|PATCH /api/cart`, `POST /api/orders/preview`, `GET|POST /api/orders`, `GET|DELETE /api/orders/:id`, `GET /api/orders/:id/events` (SSE).

## Evals

`npm run eval` runs all 40 sample intents and 14 harder cases (X1 to X14) through the chat endpoint, plays the user's side, and grades the
resulting carts and orders against the raw dataset. Transcripts are saved to `evals/results.json`.

<!-- eval:start -->
Run on 2026-12-27, model `claude-haiku-5-5`, 54 cases.

| Metric | Result |
| --- | --- |
| Task success | 53 of 54 (98%) |
| Constraint violations | 0 |
| Average tool calls per case | 2.9 |
| Latency per turn, median / p95 | 3.1 s / 5.7 s |
| Cost per case, at paid rates | $0.0014 (1563165 tokens in, 41229 out, $0.07 in total) |

Failures:

- **36** "chicken biryani for two" (Chennai): not ordered after a yes
<!-- eval:end -->

### Choosing the model

The same 52 cases on both models, on 2026-12-23. Transcripts of the Sonnet run are in `evals/results-sonnet-5-5.json`.

| | Haiku 5.5, first run | Sonnet 5.5 |
| --- | --- | --- |
| Task success | 51 of 52 | 52 of 52 |
| Constraint violations | 0 | 0 |
| Latency per turn, median / p95 | 3.3 s / 5.5 s | 3.9 s / 7.6 s |
| Cost of the run | $0.07 | $1.11 |

Haiku is the default because the safety rules live in code, not in the model, and it costs about a sixteenth as much.

Failures found on Haiku, and what changed:

- **18**, "make it two" with an empty cart: Genie asked for clarification as a list without a question mark, and the check looks for a question. The prompt now asks for one sentence that ends with a question mark.
- **X1**, "masala dosa please", then "make it two": Genie passed the profile's usual budget as a hard limit and refused the second dosa. The code now drops any limit whose amount the user never typed.
- **X2**, "swap the paneer for something less spicy": Genie looked only for a milder paneer dish, then asked instead of swapping. The prompt now says that the new dish need not be similar and that a swap request is already agreement.
- **5**, ten dishes for the office, above ₹2,000: the run before this fix, on 2026-12-25, scored 52 of 53. Genie asked for the second yes itself instead of calling `place_order`, so the order was never placed. The code now names the exact preview a plain yes belongs to. The results above are from after the fix, run four cases at a time.
- **X14**, "a paneer dish", then a question about allergens, then "ok order it": found on 2026-12-27 by talking to Genie, after a run that scored 53 of 53. Genie answered the question without a new preview, so the yes belonged to no preview and the order was refused with a confusing reply. A prompt line asking for a new preview was ignored 6 times out of 6. The fix is in code (`billFor`): a preview stays valid across a question that Genie only answers, if the yes is clearly about ordering and no allergy, diet or price limit came up. The conversation was then added as a case.
- **10**, "chinese food, I am allergic to soy" in Hyderabad, which has no Chinese food: the first run with X14, on 2026-12-27, scored 53 of 54. Genie said so but never mentioned the soy allergy, and failed again on a rerun. The prompt now tells it to name an allergy the user mentions, also when it has nothing to offer.
- **36**, "chicken biryani for two": failed once in the full run above, on 2026-12-27, and is not fixed. Genie put one large biryani in the bill, and after the yes it changed the quantity to two and asked again instead of ordering. Nothing was ordered without a yes. The same case then passed 4 of 4 reruns, which are not counted in the results above.

## Also included

- **Group orders**: "Order with friends" in the cart gives a link. Friends add dishes that fit the host's diet and allergies.
- **Voice**: speech in and out using the browser's own engine, in English, Hinglish or Hindi. Input needs Chrome, Edge or Safari.
- **Hinglish**: Genie replies in the language it is written to, and allergy limits typed in Hinglish are enforced in code too.
- **Time of day and weather**: the opening suggestions follow both, and Genie uses them to break ties. Weather is from
  [Open-Meteo](https://open-meteo.com) (CC BY 4.0, no key), and only the city centre is sent.
- **Order history**: every order, including those placed from Claude or Cursor, with one tap to order again.

## Deploy (Vercel and Neon, both free)

1. Import this repository at [vercel.com/new](https://vercel.com/new). The defaults are right.
2. In the project, open **Storage**, create a **Neon** Postgres database and connect it. This sets `DATABASE_URL`.
3. In **Settings, Environment Variables**, add `ANTHROPIC_API_KEY` from the [Claude Console](https://platform.claude.com), or
   `GOOGLE_GENERATIVE_AI_API_KEY` from [AI Studio](https://aistudio.google.com/apikey). `GENIE_MODEL` picks another model.
4. Redeploy, then check it: `npm run mcp:smoke -- https://YOUR-APP`.

Use the production domain. Preview URLs may sit behind Vercel's login, which blocks MCP clients.

## AI usage log

Built solo by Parram Nainani using Claude Code. I directed the project: I set the goals, chose the model and switched it to cut
the cost per run, decided when to simplify the code, when to test further and when each version went live, and deployed it on my own Vercel account.
I tried the live app by hand, found the dosa search problem in Delhi and had the Vercel security warning fixed. Claude Code wrote code, tests and
docs under my direction and is listed as co-author on the commits.

| When | Claude Code was used for | My decisions and findings |
| --- | --- | --- |
| 23 to 24 Dec | The commerce core, MCP server, Genie and evals. A comparison of Sonnet 5.5 and Haiku 5.5 on 52 cases | Use Claude, then the cheaper model, because of the cost of each run |
| 25 to 26 Dec | Attacking the MCP server and closing the allergy and budget gaps that showed. Order history and weather | Keep improving, and push in steps |
| 27 Dec | Preparing the deployment, code review, thousands of random MCP calls, repeated live checks, and fixes for what they showed | Deploy on Vercel's free plan. Found that a dosa search in Delhi listed a restaurant that sells none. Asked for a simpler codebase and four more test rounds, and chose to publish 53 of 54 as it is |

Where the AI was wrong, and how it showed:

- A prompt rule to show the bill again was ignored 6 times out of 6, so the rule moved into code (X14 above).
- A change that passed every test broke the live `/mcp` for about 10 minutes, because Vercel runs a newer Node than the tests did. CI now places an order through `/mcp` on that version.

At run time, Genie uses Claude Haiku 5.5. The MCP server and the REST API use no model.

## Known limits

- Orders and payments are simulated. The dataset has no fees, so the total is the sum of dish prices.
- `is_open` in the dataset decides whether a restaurant takes orders. `open_hours` is shown but not enforced.
- A user without a location pin is placed at the city centre. ETA is preparation time plus road distance (straight line × 1.3) at 25 km/h.
- The dataset labels seven allergens. Fish and anything else a user types are matched by dish name only.
- `/api/eval/token` is open because the brief requires it. It can create users but never reach an existing one.
- Genie answers at most `GENIE_DAILY_TURNS` messages a day (400 by default) across all users, to cap the model bill.
- MCP uses bearer tokens, not OAuth, so assistants that accept only OAuth connectors cannot connect directly.
