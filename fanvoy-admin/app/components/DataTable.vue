<script setup lang="ts" generic="Row extends object, Name extends string">
/**
 * A table that turns into readable rows where there is little room (it measures its own width, not the window).
 *   <DataTable caption="People" :columns="columns" :rows="people.data.items" :row-key="(p) => p.id" :to="(p) => `/people/${p.id}`">
 *     <template #name="{ row }">{{ row.name }}</template>
 *   </DataTable>
 * The first column is the name of the row. With `to` the whole row opens that page; other links and buttons in it still work
 * when they have the class `relative`. A cell of a narrow row says its column's label, unless `isPlain`.
 */
export interface Column<N extends string> { name: N; label: string; isPlain?: boolean; isNumber?: boolean; width?: string }
defineProps<{ caption: string; columns: readonly Column<Name>[]; rows: readonly Row[]; rowKey: (row: Row) => string; to?: (row: Row) => string | undefined }>();
defineSlots<{ [K in Name]?: (props: { row: Row }) => unknown }>();
</script>

<template>
  <div class="@container">
    <!-- The roles are written out, because display: block takes them away from the elements. -->
    <table role="table" class="block w-full text-left @2xl:table">
      <caption class="sr-only">{{ caption }}</caption>
      <thead role="rowgroup" class="sr-only @2xl:not-sr-only @2xl:table-header-group">
        <tr role="row">
          <th v-for="column in columns" :key="column.name" role="columnheader" scope="col" class="border-b border-line pr-6 pb-2.5 text-small font-semibold text-soft last:pr-0" :class="[column.isNumber && 'text-right', column.width]">{{ column.label }}</th>
        </tr>
      </thead>
      <tbody role="rowgroup" class="block border-t border-line @2xl:table-row-group @2xl:border-0">
        <tr
          v-for="row in rows"
          :key="rowKey(row)"
          role="row"
          class="relative block border-b border-line py-4 @2xl:table-row @2xl:py-0"
          :class="to?.(row) && 'transition-colors duration-150 hover:bg-panel'"
        >
          <component
            :is="index === 0 ? 'th' : 'td'"
            v-for="(column, index) in columns"
            :key="column.name"
            :role="index === 0 ? 'rowheader' : 'cell'"
            :scope="index === 0 ? 'row' : undefined"
            class="block font-normal @2xl:table-cell @2xl:py-3.5 @2xl:pr-6 @2xl:align-middle @2xl:last:pr-0"
            :class="[index === 0 ? 'pr-8 text-left @2xl:pr-6' : 'mt-1.5 empty:hidden @2xl:mt-0', index > 0 && !column.isPlain && '@max-2xl:flex', column.isNumber && 'tabular-nums @2xl:text-right']"
          >
            <template v-if="index > 0 && !column.isPlain">
              <span aria-hidden="true" class="w-26 shrink-0 pt-0.5 pr-2 text-small text-soft @2xl:hidden">{{ column.label }}</span>
              <div class="min-w-0 flex-1 @2xl:contents"><slot :name="column.name" :row="row" /></div>
            </template>
            <NuxtLink v-else-if="index === 0 && to?.(row)" :to="to(row)" class="covers-row font-semibold underline decoration-transparent underline-offset-4 wrap-anywhere hover:decoration-outline"><slot :name="column.name" :row="row" /></NuxtLink>
            <slot v-else :name="column.name" :row="row" />
          </component>
        </tr>
      </tbody>
    </table>
  </div>
</template>
