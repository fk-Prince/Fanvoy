# Screens

## Navigation

Four tabs: **Concerts**, **My trips**, **Chats**, **Profile**. Welcome and profile setup come before the tabs. Everything else opens on top of a tab.

**Main flow:** find a concert → "I'm going" → fill in the plan → see matches → ask to join → get accepted → chat.

Every screen that loads data needs five states: loading, content, empty, error with retry, and offline. An empty state says what to do next.

## Stage 1

### 1. Welcome
- Logo, one line on what the app does, and signing up and logging in with email and password, or with Google or Apple
- Links to terms and privacy
- Browsing concerts without an account is allowed; joining one is not

### 2. Profile setup
- Required: display name, birth date, home city
- Optional: photo, languages, favorite artists, concert style, short bio
- Concert styles: front row, in the crowd, seated and relaxed, at the back
- Under 18: explain politely that the app is for adults, and keep no profile
- Progress is kept if the user leaves

### 3. Concerts
- Search by artist, festival, venue or city
- Filters: city or country, date range, festival or single concert
- Each item: artist, city, venue, venue date and time, number going
- Cancelled and postponed shows are clearly marked

### 4. Concert page
- Artist, date, venue, city, link to the official event page
- Number of fans going and number of open groups
- Main button: "I'm going", or "Edit my plan" once joined
- If cancelled or past: no joining, with the reason shown

### 5. Your plan
- Ticket status: have one, buying one, not sure
- Ticket section
- Travelling from (city), arrival and departure dates
- Total trip budget with currency
- Needs: company, a ride, a room (any combination)
- If a room is needed: own room, own bed, or shared bed is fine; same gender only or no preference
- Preferred age range of the group
- "Withdraw" asks for confirmation and explains the effect on the group

### 6. Matches
- Suggested groups, best first, each with two or three plain reasons, such as "Also travelling from Osaka"
- Open spots and member first names or display names
- "Ask to join" with an optional short note
- "Start a group" is always available
- No good match: offer to start a group or loosen a preference

### 7. Group page
- Name, concert, members, open spots, status
- Requests: the group organizer accepts or declines
- Members can leave; the organizer can pass on the role or remove a member
- Hotel and meeting details appear only to confirmed members

### 8. Chat
- Text messages, sending and failed states with retry, unread count
- Pinned meeting point: place, time and note
- Long press on a message: report or block
- Only current members can read or write

### 9. Safety and settings
- Verification status, blocked people, privacy choices, notifications, language, currency
- Report a problem, community rules, emergency advice
- Delete account inside the app, with a clear statement of what is removed and what must be kept

## Stage 2

- **Trip plan:** dates, travel options, hotel, costs, and what still needs a decision
- **Hotels:** shortlist, vote, details, who is booking, free cancellation deadline
- **Costs:** each person's share, paid or not paid, and history of changes
- **Rooms:** suggested sharing, with agree or decline for each person
- **Changes:** old plan beside the new plan, with confirm buttons

## Stage 3 and 4

- **Tonight:** meeting point, tickets, plan, opt-in map, SOS and "I'm home"
- **Memories:** shared album, reviews and the next concert

## Accessibility

- Every control has a spoken label, and touch areas are at least 48 by 48
- Information is never shown by color alone
- Everything works at large text sizes and with a screen reader
- Animations follow the system's reduced motion setting
