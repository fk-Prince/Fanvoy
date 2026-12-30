# How this server is built

Laravel, PHP 8.3, PostgreSQL. The app's TypeScript rules are the reference; port them exactly, including order of checks and error codes.

- **Layers.** `routes/api/<module>.php` → thin controller in `App\Http\Controllers\Api` (validate, call, answer) → rules in `App\Domain\<Module>` → views in `App\Views`. Controllers hold no rules.
- **Errors.** `throw new App\Support\ServiceError('group_full')`. Failed validation becomes `invalid` by itself. Never put a reason, SQL or a stack trace in an answer.
- **People are only shown through `App\Views\PublicUserView`.** Never return an Eloquent model. Models hide everything by default.
- **Current user.** `$request->user()`. Middleware `profile` = has a profile, `account` = signed in and not suspended.
- **Changes.** Anything that touches plans, groups or memberships of a concert runs inside `App\Support\ConcertLock::run($concertIds, fn)`: a transaction that locks those concert rows in id order. Counts and checks go inside, never before. That one lock is what stops two people taking the last place.
- **Blocks.** Use `App\Domain\Safety\Blocks` (`between`, `idsFor`). A block in either direction hides the person and every group they are a member of.
- **Live updates.** Call `App\Support\Changes::notify($userIds, ['groups'])` after a change. It waits for the commit.
- **Time.** Store UTC `timestampTz`; answer with `App\Support\Iso::instant($date)`. In tests use `$this->travelTo()`.
- **Files** of people only through `App\Support\MediaFiles`, never `Storage` directly: it knows whether they are here or in Supabase. Give them out with `MediaFiles::answer()`, after the permission checks.
- **Text for people** (push, email) lives in `lang/en`. Admin pages too.
- **Secrets** only in `.env`, which is never committed. `.env.example` has names without values.
- **Logs** never contain an email, code, token, message text, birth date or place.
- **Style.** `declare(strict_types=1)`, typed everything, small classes, comments only for a reason that is not obvious. Run `vendor/bin/pint`.
- **Tests** (`tests/Feature/<Module>`, PHPUnit). Every endpoint: the normal case, a guest, a stranger, a blocked person, bad input. Run `composer test -- --filter=<Module>` with your own database: `DB_DATABASE=fanvoy_test_<name>`.
