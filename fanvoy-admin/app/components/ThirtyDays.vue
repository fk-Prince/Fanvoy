<script setup lang="ts">
import type { Overview } from '#shared/types/admin-api';

/**
 * Four measures over the same 30 days, one under the other. Each has its own scale; the days line up, so pointing at one day (or
 * the arrow keys on the line of dates) marks it in all four and reads it out at the right.
 */
type Day = Overview['days'][number];
const { days } = defineProps<{ days: Day[] }>();

const HEIGHT = 64, TOP = 8;
const measures = (['messages', 'newPeople', 'newGroups', 'reports'] as const).map((name) => ({ name, label: texts.days[name] }));

const plots = useTemplateRef<HTMLElement[]>('plots');
const width = ref(600);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => { if (entry && entry.contentRect.width > 0) width.value = entry.contentRect.width; });
  if (plots.value?.[0]) observer.observe(plots.value[0]);
});
onUnmounted(() => observer?.disconnect());

const pointed = ref<number | null>(null), kept = ref<number | null>(null);
const last = computed(() => days.length - 1);
const chosen = computed(() => Math.min(pointed.value ?? kept.value ?? last.value, last.value));
const day = computed(() => days[chosen.value]!);
const dayName = (index: number, long = false) => (index === last.value ? texts.days.today : utcDayText(days[index]!.date, long));

const band = computed(() => width.value / days.length);
const bar = computed(() => Math.min(24, Math.max(3, band.value - Math.max(2, band.value * 0.38))));

/** The next round number, so that the line at the top has a clean value. */
function roundUp(value: number): number {
  if (value <= 5) return Math.max(value, 1);
  const size = 10 ** Math.floor(Math.log10(value));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((step) => step * size).find((step) => step >= value)!;
}
const rows = computed(() => measures.map(({ name, label }) => {
  const values = days.map((d) => d[name]), most = Math.max(...values), top = roundUp(most);
  return {
    name, label, top, total: values.reduce((a, b) => a + b, 0), isEmpty: most === 0,
    bars: values.map((value, i) => {
      if (value === 0) return '';
      const tall = Math.max(2, (value / top) * (HEIGHT - TOP)), left = i * band.value + (band.value - bar.value) / 2, r = Math.min(4, bar.value / 2, tall);
      return `M${left} ${HEIGHT}v${r - tall}q0 ${-r} ${r} ${-r}h${bar.value - 2 * r}q${r} 0 ${r} ${r}v${tall - r}z`;
    }),
  };
}));

function point(event: PointerEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const index = Math.min(last.value, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * days.length)));
  pointed.value = index;
  // A finger has no "away", so its day stays.
  if (event.pointerType !== 'mouse') kept.value = index;
}
function leave() { pointed.value = null; }

function step(event: KeyboardEvent) {
  const moves: Record<string, number> = { ArrowLeft: chosen.value - 1, ArrowDown: chosen.value - 1, ArrowRight: chosen.value + 1, ArrowUp: chosen.value + 1, PageDown: chosen.value - 7, PageUp: chosen.value + 7, Home: 0, End: last.value };
  const next = moves[event.key];
  if (next === undefined) return;
  event.preventDefault();
  kept.value = Math.min(last.value, Math.max(0, next));
}
const inWords = computed(() => `${dayName(chosen.value, true)}: ${measures.map(({ name, label }) => `${label} ${texts.number(day.value[name])}`).join(', ')}`);
/** Few enough that they never touch: about one for every 90 pixels, counted back from today. */
const dates = computed(() => {
  const every = Math.max(1, Math.ceil(80 / band.value));
  return days.map((d, i) => ({ i, text: utcDayText(d.date) })).filter(({ i }) => (last.value - i) % every === 0 && i > 0);
});
</script>

<template>
  <div>
    <div class="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[9.5rem_minmax(0,1fr)_7.5rem]">
      <div class="col-span-full flex items-baseline justify-between gap-4 border-b border-line pb-2.5 text-small text-soft md:col-span-3">
        <p><span class="pointer-coarse:hidden">{{ texts.days.hint }}</span><span class="hidden pointer-coarse:inline">{{ texts.days.hintTouch }}</span></p>
        <p class="text-right font-semibold whitespace-nowrap text-ink">{{ dayName(chosen) }}</p>
      </div>

      <div v-for="row in rows" :key="row.name" class="contents">
        <div class="col-span-full flex items-center justify-between gap-4 pt-4 md:col-span-1 md:block md:border-b md:border-line md:py-4">
          <div>
            <h3 class="font-semibold">{{ row.label }}</h3>
            <p class="text-small text-soft tabular-nums">{{ texts.days.total(row.total) }}</p>
          </div>
          <p class="text-figure font-semibold md:hidden" aria-hidden="true">{{ texts.number(day[row.name]) }}</p>
        </div>
        <div class="col-span-full border-b border-line pt-1 md:col-span-1 md:pt-4">
          <div ref="plots" class="relative ml-10 h-16 touch-pan-y" @pointermove="point" @pointerdown="point" @pointerleave="leave">
            <svg :viewBox="`0 0 ${width} ${HEIGHT}`" class="block h-full w-full overflow-visible" role="img" :aria-label="`${row.label}, ${texts.days.total(row.total)}`">
              <rect :x="chosen * band" y="0" :width="band" :height="HEIGHT" class="fill-blush" />
              <line v-if="!row.isEmpty" x1="-6" :x2="width" :y1="TOP" :y2="TOP" class="stroke-line" stroke-width="1" />
              <path v-for="(shape, i) in row.bars" :key="i" :d="shape" :class="i === chosen ? 'fill-ink' : 'fill-data'" />
            </svg>
            <span aria-hidden="true" class="pointer-events-none absolute top-2 -left-10 w-8 -translate-y-1/2 text-[0.75rem] leading-none text-soft tabular-nums">{{ row.isEmpty ? '' : texts.number(row.top) }}</span>
          </div>
        </div>
        <p class="hidden border-b border-line py-4 pl-5 text-right text-figure leading-16 font-semibold md:block" aria-hidden="true">{{ texts.number(day[row.name]) }}</p>
      </div>

      <div
        class="relative col-span-full mt-1 ml-10 h-8 cursor-ew-resize touch-pan-y rounded-field md:col-span-1 md:col-start-2"
        role="slider"
        tabindex="0"
        :aria-label="texts.days.pick"
        aria-valuemin="1"
        :aria-valuemax="days.length"
        :aria-valuenow="chosen + 1"
        :aria-valuetext="inWords"
        @keydown="step"
        @pointermove="point"
        @pointerdown="point"
        @pointerleave="leave"
      >
        <svg :viewBox="`0 0 ${width} 32`" class="block h-full w-full overflow-visible" aria-hidden="true">
          <text v-for="date in dates" :key="date.i" :x="(date.i + 0.5) * band" y="20" :text-anchor="date.i === last ? 'end' : 'middle'" :dx="date.i === last ? band / 2 : 0" class="fill-soft text-[0.75rem] tabular-nums">{{ date.text }}</text>
        </svg>
      </div>
    </div>

    <details class="group mt-2">
      <summary class="-mx-1 inline-flex min-h-9 items-center gap-1.5 rounded-field px-1 text-small text-soft underline decoration-outline underline-offset-4 hover:text-ink [&::-webkit-details-marker]:hidden">
        <AppIcon name="chevron-right" class="size-4 transition-transform duration-150 group-open:rotate-90" />{{ texts.days.table }}
      </summary>
      <p class="mt-3 text-small text-soft">{{ texts.days.utc }}</p>
      <div class="mt-2 max-h-96 overflow-auto rounded-field border border-line" tabindex="0" role="region" :aria-label="texts.days.title">
        <table class="w-full text-right tabular-nums">
          <thead class="sticky top-0 bg-panel text-small text-soft">
            <tr><th scope="col" class="px-3 py-2 text-left font-semibold sm:px-4">{{ texts.days.day }}</th><th v-for="m in measures" :key="m.name" scope="col" class="px-3 py-2 font-semibold sm:px-4">{{ m.label }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="(d, i) in [...days].reverse()" :key="d.date" class="border-t border-line">
              <th scope="row" class="px-3 py-1.5 text-left font-normal whitespace-nowrap sm:px-4">{{ dayName(last - i) }}</th><td v-for="m in measures" :key="m.name" class="px-3 py-1.5 sm:px-4">{{ texts.number(d[m.name]) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>
