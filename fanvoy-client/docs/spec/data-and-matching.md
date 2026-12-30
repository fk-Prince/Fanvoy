# Data and matching

## Main records

| Record | Holds |
|---|---|
| User | display name, birth date (private), home city, country, languages, photo, bio, style, favorite artists, verification status |
| Artist | name, genres |
| Venue | name, city, country, time zone, coordinates |
| Concert | artists, venue, start time, status, official link, festival or single show |
| Plan | user, concert, ticket status and section, origin city, dates, budget and currency, needs, room preferences, age range, status |
| Group | concert, name, organizer, maximum size, status |
| Membership | group, user, status, dates of each change |
| Message | group, sender, text, time, status |
| Meeting point | group, place, time, note, set by |
| Block | who blocked, who is blocked |
| Report | reporter, target, reason, details, status |

Use generated ids, plus created and updated times, on every record.

## Statuses

- **Concert:** scheduled, postponed, cancelled, finished
- **Plan:** active, withdrawn. One active plan per user per concert.
- **Group:** forming (1 or 2 members), open (3 or more, with space), full, closed
- **Membership:** requested, member, declined, waitlisted, left, removed

## Group rules

- A group has at most 6 members and aims for at least 3. The organizer can lower the maximum, but not below the current number.
- A user can belong to one group per concert, and can have up to 3 open requests for it.
- Joining one group cancels the user's other requests for that concert.
- Two people accepted for the last spot at the same time must never make 7. Check and save the count as one step.
- If the organizer leaves, the longest-standing member takes over. If nobody is left, the group closes.
- A removed person cannot ask to join the same group again.
- Leaving or being removed ends access to the chat and private details immediately.
- If the concert is cancelled, tell members and keep the chat readable. If postponed, ask each member to confirm the new date.

## Matching

Matching is a clear set of rules, not an AI model. The same input always gives the same result.

**First, remove** a group when any of these is true:
- it is for another concert, or is full or closed
- a block exists between the user and any member, in either direction
- the user was removed from it
- the user is outside a member's age range, or a member is outside theirs
- the user needs a shared room and nobody in the group has a compatible room preference

**Then score** out of 100, using the average across members:

| Factor | Points | Full score when |
|---|---|---|
| Travel | 25 | same origin city; about half for the same country |
| Budget | 20 | budgets are within 15%; falls to 0 at a 60% difference |
| Ticket section | 15 | same section; about half if one is undecided |
| Music taste | 15 | several shared artists or genres |
| Concert style | 15 | same style; about half for a neighboring style |
| Language | 10 | at least one shared language |

- An unanswered question scores half, so nobody is punished for skipping it.
- Compare budgets in one currency, using a dated exchange rate. Round each one down to a step first (`budgetSteps` in `src/config/matching.ts`), so nobody can find out another person's budget by trying amounts.
- Sort by score, then by fewest open spots, then by oldest group.
- Below 40, label it "Not a close match" instead of hiding it.
- Show reasons only for factors that scored high. Never reveal another person's budget, age or birth date in a reason.
- Never use nationality, ethnicity, religion or appearance.
- Keep the weights in one configuration place.

**Tests to write:** same city beats different country; a block removes the group in both directions; age ranges work both ways; missing answers do not crash; budgets in different currencies compare correctly; ties always sort the same way; a full group never appears.

## Sample data

- 12 invented artists, 10 venues in at least 8 countries, 20 concerts, 60 invented users and 15 groups
- Include every awkward case: a full group, a cancelled concert, a postponed one, a festival over several days, a currency without decimals, a very long name, a name in a non-Latin script, a blocked user and a user with almost no answers
- Generate dates relative to today so that concerts stay in the future
- Mark the app clearly as a demo while it uses sample data
