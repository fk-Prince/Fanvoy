# Adding a page

A page is one file in `app/pages/`. The navigation already has its link. Look at `team.vue` (tables, dialogs) and `index.vue` first, and at `DESIGN.md` for how things look.

1. **The address must be allowed.** Every address of `docs/ADMIN-API.md` (in fanvoy-server) is already on the list in `server/utils/allow-list.ts`. The types are in `shared/types/admin-api.ts`, a copy: never edit it, copy it again.
2. **Load** with `useLoad<T>(() => '/address')`, **change** with `useApi().post(...)`. Both throw or hold a `Failure` with `.text` for people. A session that ended leads to the login page by itself.
3. **Put `StateBox` around what is loaded.** It shows loading, errors with "Try again", and the empty text. An empty text says what to do next.
4. **Every decision goes through `DecisionDialog`.** Its words are in `texts.decide.actions`. Send `seenAt`, `shown` and `personId` back as they came. On `@stale` load again.
5. **All words go into `app/utils/texts.ts`**, times through `<LocalTime>`, states through `<StatusWord v-bind="lookOf.person(status)" />`, names of reports through `nameOfReport()`.
6. **Reported photos and videos:** `/media/report/{reportId}`, still picture `/media/report/{reportId}/still`. Only put the element into the page after a click. A `photo` in an answer is already an address of this website.
7. No `style="…"` with fixed values and nothing from other websites: the security policy blocks both.
8. Try it with `npm run fake` and `npm run dev`, in every state (see the top of `fake/server.ts`), at 390 and 1440 wide, light and dark, and with only the keyboard. Then `npm run lint`, `npm run typecheck`, `npm test`.

For the page of one thing (`people/[id].vue`): `DetailBox` instead of `StateBox` (it also says when the thing is gone), `PageSection`, `FactItem` in a `<dl>`, `ShortList` for rows that can be many, `ReportRows`, `DecisionHistory`. Text a person wrote gets the class `any-script`, a name goes into `<bdi>`.

One real example, a complete list with filter, search and pages (a shorter version of `app/pages/people/index.vue`):

```vue
<script setup lang="ts">
import type { List, PersonItem } from '#shared/types/admin-api';

const list = useListAddress({ status: ['all', 'active', 'suspended', 'unfinished'] });
const people = useLoad<List<PersonItem>>(() => `/people${list.query}`);
const filters = [{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }, { value: 'unfinished', label: 'Not finished' }] as const;
const columns = [{ name: 'name', label: 'Name' }, { name: 'status', label: 'Status' }, { name: 'place', label: 'Home' }, { name: 'seen', label: 'Last here' }] as const;
</script>

<template>
  <div>
    <PageHeader title="People" />
    <div class="mb-6 space-y-5">
      <SearchField label="Name, or a whole email address" :value="list.q" @search="(q) => navigateTo(list.to({ q }))" />
      <FilterLinks label="Status" :options="filters" :chosen="list.choice.status" :to="(status) => list.to({ status })" />
    </div>
    <StateBox :of="people" :is-empty="!people.data?.items.length" :empty="texts.list.noMatch" :empty-hint="texts.list.noMatchHint" empty-icon="search">
      <template v-if="people.data">
        <DataTable caption="People" :columns="columns" :rows="people.data.items" :row-key="(p) => p.id" :to="(p) => `/people/${p.id}`">
          <template #name="{ row }">{{ row.name ?? 'No name yet' }}</template>
          <template #status="{ row }"><StatusWord v-bind="lookOf.person(row.status)" /></template>
          <template #place="{ row }">{{ placeText(row.city, row.country) || 'Not shown' }}</template>
          <template #seen="{ row }"><LocalTime v-if="row.lastActiveAt" :at="row.lastActiveAt" as="ago" /><template v-else>Logged out</template></template>
        </DataTable>
        <PagerLinks v-bind="people.data" :to="(page) => list.to({ page })" />
      </template>
    </StateBox>
  </div>
</template>
```

(The words stand in the example only to keep it in one place. In a real page they belong in `texts.ts`.)
