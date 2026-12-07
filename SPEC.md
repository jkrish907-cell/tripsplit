# TripSplit — Problem Statement (GDG IIT Patna × Hack2Skill, PromptWars)

Build and deploy a collaborative group trip planner with multi-stop routes and smart expense settlement.
Solo, 1-day hackathon. Deadline: **8 Dec, 18:00 IST**.

## Objectives
- Real multi-user, collaborative web app (not a single-user form).
- Multi-stop routes with different travel modes.
- Realistic expense splitting, including late joiners and partial participation.
- Clear, fair end-of-trip analysis with minimal settlement payments.
- Good-looking, responsive frontend and a live public deployment.
- Extra useful features earn extra points.

## 4. Core requirements

### 4.1 Trip and group management
1. Create a trip with name, origin, destination, dates and base currency.
2. Invite others via a shareable link or join code.
3. People can join an ongoing trip at any time; the system records join date/time.
4. People can be marked left/inactive from a given point, so they are not charged for later expenses.
5. At least two roles: Trip Admin (manages members and trip settings) and Member.
6. Multiple users see the same trip data; changes by one are visible to others (real-time is a bonus; refresh is the minimum).

### 4.2 Route planning with multiple stops
1. Origin, destination and any number of intermediate stops.
2. Add, remove, edit and reorder stops at any time, including inserting a stop in the middle.
3. For each leg between consecutive stops, select a travel mode. Minimum: car/cab, bus, train, flight, bike/two-wheeler, walking.
4. Each stop: planned arrival/departure date-time, duration of stay, notes.
5. Route is shared by the group; changes visible to all.

### 4.3 Expense tracking
1. Expense: title, amount, category (stay, food, transport, activities, shopping, other), date, who paid (one person), split among whom.
2. Split types: equal among selected people; exact amounts per person.
3. Late joiner rule: by default only included in expenses dated on/after their join time. Admin may explicitly include them in an earlier expense. Same for people who leave early.
4. Fixed costs known in advance (hotel, cab, rental, tickets) can be entered up front with the list of people who must pay.
5. Rounding: split amounts always add up exactly to the expense total.

### 4.4 Live balances
Each person's running net balance (owed / owes) at any point.

### 4.5 End-of-trip analysis and settlement (when trip is closed)
1. Total trip cost and per-person spend.
2. Category-wise breakdown (charts).
3. Day-wise spending trend.
4. Paid vs. actually consumed per person.
5. Settlement plan: who pays whom how much, with minimised number of transactions (debt simplification).

### 4.6 Frontend and experience
- Modern, clean UI with a consistent design system.
- Fully responsive, mobile first.
- Meaningful loading, empty and error states.
- Quick expense entry (few taps) and easy route editing.

### 4.7 Deployment
Live on a public URL, with GitHub code linked.

## 5. Edge cases the app must handle
| Scenario | Expected behaviour |
|---|---|
| Person joins mid-trip | Not charged for earlier expenses unless explicitly included |
| Person leaves early | Not charged for expenses after their exit |
| Expense split among only some people | Only those people affected |
| Same person pays and is in the split | Own share not counted as owed to themselves |
| Amounts that don't divide evenly | Rounding so totals always match exactly |
| Circular debts (A→B→C→A) | Simplified in final settlement |
| Two people editing at the same time | No data loss or corruption |
| New stop added between two existing stops | Route order updates correctly for everyone |
| Travel mode changed between two stops | New mode saved and shown for that journey |

## 6. Extra features
Section 4 = base score. Creative, useful extras score more (quality over quantity). Must work on the deployed site and be listed in the README.

## 7. Technical guidelines
- Stack: free choice. Database required for persistence.
- LLM and Maps APIs optional (free tiers recommended).
- API keys must not be committed; use env vars and provide `.env.example`.
- Expense and settlement logic must be deterministic code, never LLM output. LLM only for suggestions.
- External API limits/failures handled gracefully; core app keeps working.
- Deploy on Vercel/Netlify/Render/Railway/Firebase Hosting; keep live until evaluation ends.

## 8. Deliverables
1. Deployed URL (main flow accessible; pre-filled demo trip recommended).
2. GitHub repo with source, README.md (overview, features, tech stack, setup, env vars, how late-joiner and settlement logic works, extra features list, screenshots) and `.env.example`.
3. Optional 2-min demo video: multi-stop trip, late joiner, expenses, final settlement.

## 9. Sample scenario
1. Aman creates "Rajasthan Trip" (Day 1–6), route Delhi → Jaipur → Pushkar → Udaipur, invites Riya and Karan via link.
2. Modes: Delhi→Jaipur train, Jaipur→Pushkar cab, Pushkar→Udaipur bus.
3. Aman adds Jaipur hotel (₹9,000) as a fixed cost shared by the three.
4. Riya pays ₹2,400 dinner in Jaipur on Day 2, split equally among three.
5. Day 3: new stop Ajmer added between Jaipur and Pushkar; route updates for everyone.
6. Day 4: Neha joins via link; join date recorded.
7. Karan pays ₹1,200 scooter rental on Day 4, split among four. Neha not charged for Day 2 dinner or Jaipur hotel.
8. (Extra) Travel times, places to visit, local food per stop, or route on a map.
9. Day 6 Admin closes the trip: total spend, per-person spend, category and day-wise charts, minimised settlement.

## 10. Rules
- Solo. Code written during the event window; open-source libraries and boilerplate allowed if declared.
- Plagiarism = disqualification. Exposed secrets may be penalised.
- Dead deployment links: scored on code/demo only, with significant penalty.
- Evaluators may run hidden Section 5 scenarios on the live site.
