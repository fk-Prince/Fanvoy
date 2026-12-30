# App Store and Google Play: proposed answers

For the owner. Nothing here has been sent to a store. The answers describe what the app and the server did on 30 December 2026. Go through them again before every release, because a wrong privacy answer can get the app removed. [OWNER: …] still has to be filled in.

The store rules were read on **30 December 2026**. They change often, so open the links again before you submit.

## Can Fanvoy be submitted now?

**No.** With account deletion switched off, both stores' rules are broken, and other points are open too.

| # | What blocks it | Rule |
|---|---|---|
| 1 | **Nobody can delete their account in the app** (`ACCOUNT_DELETION=false`). An email to support is not enough for Apple. Google wants a way in the app **and** a web page | [Apple 5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage): "you must also offer account deletion within the app". [Apple's explanation](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion): apps outside highly regulated industries should not require a call, an email or a support chat. [Google, User Data](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en): "from within your app and outside of your app". [Google, details](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en) |
| 2 | **Nobody agrees to the terms.** The welcome page only links to them | [Google, User Generated Content](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en): people must accept the terms before they can create or upload anything |
| 3 | **Nothing filters bad content before it is posted.** Only web addresses and @names are refused, in names of people, groups and concerts. Messages, photos, videos and profile texts are not checked | [Apple 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content): "A method for filtering objectionable material from being posted to the app" |
| 4 | **No way to contact you in the app.** `EXPO_PUBLIC_SUPPORT_URL` is set, but no page uses it. "Report a problem" gives no address and no answer | Apple 1.2: "Published contact information so users can easily reach you" |
| 5 | **Terms, privacy notice and support address are `example.com`** | [Apple 2.1](https://developer.apple.com/app-store/review/guidelines/#app-completeness): no placeholder text, and working addresses. Google also asks for a privacy policy |
| 6 | **Nobody is named who reads the reports** | Apple 1.2: "timely responses to concerns". Google: moderation must be effective and ongoing |
| 7 | The name and app identifier are not confirmed, and there is no server on the internet | Apple 2.1: the server must be on during the review |

To fix 1, set `ACCOUNT_DELETION=true` on the server and `EXPO_PUBLIC_ACCOUNT_DELETION=true` in the app, and put `legal/delete-your-account.md` online. It is built already. The owner decides.

The stores accept that some data stays after a deletion when there is a good reason, such as safety, and people are told. Apple mentions data that the law makes you keep, so ask the lawyer about the reports and codes that stay for 60 days.

## Apple: App Privacy

[What Apple means by each kind of data](https://developer.apple.com/app-store/app-privacy-details/)

**Tracking: No.** The app has no advertising, no analytics and no advertising identifier.

Everything below is **linked to the person** and used for **App Functionality** only.

| Kind of data | Answer | Why |
|---|---|---|
| Name | Yes | Display name (`users.display_name`) |
| Email Address | Yes | Signing up and logging in |
| Photos or Videos | Yes | Profile photo and group chat |
| Audio Data | Yes | The sound of videos. The app does not use the microphone |
| Emails or Text Messages | Yes | Group chat |
| Other User Content | Yes | Bio, group names, notes, meeting points, reports, concerts |
| Customer Support | Yes | "Report a problem" |
| Other Financial Info | Yes | The budget in a plan. Apple names salary and debts as examples, so this is the careful answer |
| User ID | Yes | Account id |
| Device ID | Yes, if notifications are on | Notification address of the phone (`push_tokens`) |
| Coarse Location | Yes | Home city and the city someone travels from. Typed in, never read from the phone. The careful answer |
| Precise Location | Yes | Pins on the map for a meeting point. Chosen by hand, but as exact as a location. The careful answer |
| Other Data Types | Yes | Birth date, gender, languages, travel dates, ticket section, phone model |
| Sensitive Info | No | The app does not ask for any of the examples Apple gives. Gender is not in Apple's list. [OWNER: let the lawyer confirm] |
| Search History | No | Searches are answered, not stored by the server. Check what the logs of the host keep. The place search goes to Photon: [OWNER: check what Photon stores] |
| Product Interaction, Crash Data, Performance Data | No | Nothing is measured. **Change this when error monitoring is added** |
| Contacts, Health, Browsing History, Purchases, Payment Info | No | Not in the app |

## Google Play: Data safety

[How to fill in the form](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)

| Question | Answer |
|---|---|
| Does the app collect or share data? | Yes, it collects |
| Is all data encrypted on the way? | Yes. A store build stops at the start with an address that is not `https` or `wss` (`src/config/server.ts`) |
| Can people ask for their data to be deleted? | **Not honestly "yes" until blocker 1 is solved.** Then: yes, with the address of the web page |
| How can people make an account? | Email and password. Add Google and Apple when they are switched on |

| Kind of data | Collected | Shared | Needed or optional | Purpose |
|---|---|---|---|---|
| Name | Yes | No | Needed | App functionality, Account management |
| Email address | Yes | No | Needed | Account management |
| User IDs | Yes | No | Needed | App functionality, Account management |
| Other info (birth date, gender, languages) | Yes | No | Birth date needed, gender optional | App functionality, Fraud prevention, security and compliance |
| Approximate location (cities) | Yes | No | Needed | App functionality |
| Precise location (pins) | Yes | See below | Optional | App functionality |
| Other financial info (budget) | Yes | No | Optional | App functionality |
| Other in-app messages | Yes | No | Optional | App functionality |
| Photos, Videos | Yes | No | Optional | App functionality |
| Other user-generated content | Yes | No | Optional | App functionality |
| Device or other IDs (notifications) | Yes, if they are on | No | Optional | App functionality |

- **Shared: No** holds when the host, mail service, Supabase and Expo only work for you. Google calls these service providers. Have an agreement with each.
- **The map:** the words of a place search and the pinned spot go to Photon, which has no agreement with you. Google makes an exception for something the person starts and expects. Whether that fits is the owner's decision with the lawyer. The careful answer is "shared" for precise location.

## Age

| | Proposed answer |
|---|---|
| Apple, questions | User-Generated Content: yes. Messaging and Chat: yes. Shared Location: yes (a pin for the group, never live). Social Media: no, there is no feed. Dating and Relationships: no, as long as the rules say "not dating". Age Assurance: no, the app only asks for a birth date. Everything else: none |
| Apple, rating | The answers alone may give a low rating. Choose **Override to Higher Age Rating** and **18+**. Apple allows this when an app's own terms have an age limit ([how](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating/), [what each answer means](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)) |
| Google, audience | **18 and over** only, and switch on **Restrict Minor Access** ([how](https://support.google.com/googleplay/android-developer/answer/9867159?hl=en)) |
| Google, content rating | Fill in the questionnaire honestly: people can talk to each other and share content. The rating may come out lower than 18, and the audience setting still keeps minors out |

**Matching people.** Google asks dating and matchmaking apps to use Restrict Minor Access, and warns that a simple age question that is easy to get around may not be enough ([page](https://support.google.com/googleplay/android-developer/answer/16838200?hl=en)). Fanvoy forms groups for concerts and is not for dating, but it does match strangers. So switch it on anyway, and say clearly what Fanvoy is.

**Child safety.** If you choose the category Social in Google Play, you must publish rules against child sexual abuse, let people report in the app, and name a contact ([page](https://support.google.com/googleplay/android-developer/answer/14747720?hl=en)). `legal/community-rules.md` has a draft. Do this in any category.

**Age laws.** Some US states, such as Texas, Utah, Louisiana and California, have made laws about checking age through the app store. Their dates and court cases kept changing, and this was **not** checked at the source. [OWNER: ask the lawyer, if Fanvoy opens in the USA.] A [guide from a law firm](https://www.bakerlaw.com/insights/an-app-developers-guide-to-app-store-age-assurance-laws/) is a place to start.

## Notes for the reviewers

Fill in and paste into both stores. Make the account on the real server, with a finished profile, and put it in a group with a second account of yours, so that the chat isn't empty. Never write the password in this file.

> Fanvoy helps adults who are going to the same concert form a small group and plan together. It is not a dating app. It does not sell tickets and does not handle money.
>
> Email: [OWNER: review account] · Password: [OWNER: only in the store's form]
> Logging in needs no code.
>
> Try it: open a concert, choose "I'm going", fill in the plan, and open a suggested group. The account is already a member of the group [OWNER: name], under Chats.
>
> Report and block: open a profile, or press and hold a message. A concert added by a fan has a Report button on its page. Every report is read by a person, within [OWNER: time].
>
> Delete the account: Profile, Safety and settings, Delete account. [OWNER: only true once blocker 1 is solved]
>
> The app does not read the phone's location. A meeting point is a pin that a member chooses on the map. Photos and videos are chosen in the phone's own picker.

Leave out the identity check: it says "Not available yet" until there is a provider.

## Listing text

**Name:** Fanvoy [OWNER: after the trademark check. A travel app called FanVoyage is very similar]

**Subtitle / short description** (Apple 30 characters, Google 80):

- Apple: `Find your concert group`
- Google: `Find a small group for your next concert and plan the trip together.`

**Description:**

> Going to a concert, but nobody you know is? Fanvoy helps you find a small group of fans who are going to the same show, and plan it together.
>
> **Find your concert.** Search by artist, city or date. Is it missing? Add it with a link to the official page.
>
> **Meet a group that fits.** Say how you travel, what you'd like to spend and where you'll be in the venue. Fanvoy suggests groups of up to six people and tells you why they fit.
>
> **Plan together.** Chat with your group, share photos and videos, pin what matters and choose a meeting point on the map.
>
> **You stay in control.** Your birth date, age, gender and budget are never shown to other people. You decide whether your city, photo and favorite artists are. You can report or block anyone, and leave a group at any time.
>
> Fanvoy is for people aged 18 and over. It doesn't sell tickets, and it isn't a dating app. Meet in public places first, and check concert details with the official seller before you pay for anything.

Don't promise hotels, shared costs, room matching, checked identities or live location: they are not in the app yet. Don't add numbers of users or reviews that aren't real.

**Category:** [OWNER: Travel, or Social with the child safety page above. Travel describes the plan, Social describes the chat]
**Languages:** English only
**Price:** free, no purchases in the app, no advertising

**Screenshots:** use invented people and concerts, without real artists' names or photos. The app also runs on iPad (`supportsTablet` is on), so Apple asks for iPad pictures too. [OWNER: or switch iPad support off]

## Before you press Submit

- [ ] All seven blockers above are solved
- [ ] The lawyer has checked the four pages in `docs/legal`, and they are online
- [ ] The answers here still match the app, also for notifications, Supabase, error monitoring and the ways to log in
- [ ] If Google sign-in is on, check [Apple 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services) on offering another way to log in
- [ ] The review account works on the real server
- [ ] Both apps were tried on a real iPhone and a real Android phone
