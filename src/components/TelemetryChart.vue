<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Chart from 'chart.js/auto';
import { useSettings } from '../composables/settings.js';

const props = defineProps({
  type: { type: String, default: 'line' },
  data: { type: Object, default: () => ({ labels: [], datasets: [] }) },
  unit: { type: String, default: '' },
  title: { type: String, default: '' },
});

const { settings } = useSettings();
const canvas = ref(null);
let chart;
let mounted = false;
const hasMeasurements = computed(() => (props.data?.datasets ?? []).some(dataset => (dataset.data ?? []).some(value => Number.isFinite(typeof value === 'object' && value !== null ? value.y : value))));
const timeFormatter = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const tickFormatter = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function timeTick(timestamp) {
  const parts = Object.fromEntries(tickFormatter.formatToParts(Number(timestamp)).map(part => [part.type, part.value]));
  return [`${parts.month}.${parts.day}`, `${parts.hour}:${parts.minute}`];
}

function chartData() {
  // Chart.js mutates its input, so give it independent arrays outside Vue reactivity.
  return {
    labels: [...(props.data?.labels ?? [])],
    datasets: (props.data?.datasets ?? []).map(dataset => ({
      ...dataset,
      data: (dataset.data ?? []).map(value => typeof value === 'object' && value !== null ? { ...value } : value),
      ...(Array.isArray(dataset.backgroundColor) ? { backgroundColor: [...dataset.backgroundColor] } : {}),
      ...(Array.isArray(dataset.borderColor) ? { borderColor: [...dataset.borderColor] } : {}),
    })),
  };
}

function chartOptions() {
  const dark = settings.theme === 'dark';
  const text = dark ? '#c6d7e8' : '#384a5c';
  const grid = dark ? 'rgba(194,215,236,0.12)' : 'rgba(42,64,89,0.12)';
  const radial = ['doughnut', 'pie', 'polarArea'].includes(props.type);
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    locale: 'ko-KR',
    interaction: { mode: 'nearest', intersect: false },
    plugins: {
      title: { display: Boolean(props.title), text: props.title, color: text },
      legend: { display: radial || (props.data?.datasets?.length ?? 0) > 1, position: 'bottom', labels: { color: text, usePointStyle: true, boxWidth: 8, padding: 16 } },
      tooltip: {
        callbacks: {
          title(contexts) {
            const timestamp = contexts[0]?.parsed?.x;
            return props.data?.timeSeries && Number.isFinite(timestamp) ? timeFormatter.format(timestamp) : contexts[0]?.label || '';
          },
          label(context) {
            const value = typeof context.parsed === 'number' ? context.parsed : context.parsed?.y;
            return `${context.dataset.label || context.label || ''}: ${Number.isFinite(value) ? value.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : '데이터 없음'}${props.unit ? ` ${props.unit}` : ''}`;
          },
        },
      },
    },
    ...(!radial ? {
      scales: {
        x: { ...(props.data?.timeSeries ? { type: 'linear' } : {}), ticks: { color: text, maxRotation: 0, autoSkip: true, maxTicksLimit: props.data?.timeSeries ? 4 : 6, ...(props.data?.timeSeries ? { callback: timeTick, font: { size: 10 } } : {}) }, grid: { display: false }, border: { color: grid } },
        y: { ticks: { color: text }, grid: { color: grid }, border: { display: false }, title: { display: Boolean(props.unit), text: props.unit, color: text } },
      },
    } : {}),
  };
}

function renderChart() {
  if (!mounted || !canvas.value) return;
  if (!chart || chart.config.type !== props.type) {
    chart?.destroy();
    chart = new Chart(canvas.value, { type: props.type, data: chartData(), options: chartOptions() });
  } else {
    chart.data = chartData();
    chart.options = chartOptions();
    chart.update('none');
  }
}

onMounted(() => { mounted = true; renderChart(); });
watch(() => props.data, renderChart, { deep: true, flush: 'post' });
watch(() => [props.type, props.unit, props.title, settings.theme], renderChart, { flush: 'post' });
onBeforeUnmount(() => { mounted = false; chart?.destroy(); chart = undefined; });
</script>

<template>
  <div class="telemetry-chart" :class="{ 'telemetry-chart--empty': !hasMeasurements }">
    <canvas ref="canvas" role="img" :aria-label="title || '주행 데이터 차트'">{{ title || '주행 데이터 차트' }}</canvas>
    <p v-if="!hasMeasurements" class="telemetry-chart__empty" role="status">표시할 측정 데이터가 없습니다.</p>
  </div>
</template>

<style scoped>
.telemetry-chart { position: relative; width: 100%; min-width: 0; height: var(--telemetry-chart-height, 260px); }
.telemetry-chart canvas { width: 100%; height: 100%; }
.telemetry-chart--empty canvas { opacity: 0.2; }
.telemetry-chart__empty { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 1rem; text-align: center; color: var(--text-muted, #8ba1b8); font-size: 0.85rem; pointer-events: none; }
</style>
