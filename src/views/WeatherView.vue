<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { DEFAULT_POSITION, getCurrentPosition } from '../services/maps.js'
import { fetchForecast, weatherSymbol } from '../services/weather.js'
const forecast = ref(null)
const loading = ref(false)
const error = ref('')
const vertical = ref(false)
const locationLabel = ref('현재 위치')
const position = ref(null)
const updatedAt = ref(null)
let alive = true, requestId = 0, controller
const items = computed(() => forecast.value?.items.slice(0, 12) || [])
const first = computed(() => items.value[0])
const formatTime = timestamp => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(timestamp)
const value = (number, unit, rounded = false) => number === null || number === undefined ? '정보 없음' : `${rounded ? Math.round(number) : number}${unit}`
async function refresh(source = 'gps') {
  const id = ++requestId
  controller?.abort()
  controller = new AbortController()
  const signal = controller.signal
  loading.value = true
  error.value = ''
  forecast.value = null
  updatedAt.value = null
  position.value = null
  locationLabel.value = source === 'seoul' ? '서울시청 기준' : '현재 위치'
  try {
    if (!window.APP_CONFIG?.OPENWEATHER_API_KEY) throw new Error('config.js의 OPENWEATHER_API_KEY를 입력하면 시간별 예보를 표시합니다.')
    const point = source === 'seoul' ? DEFAULT_POSITION : await getCurrentPosition()
    if (!alive || id !== requestId) return
    position.value = point
    const result = await fetchForecast(point, { signal })
    if (!alive || id !== requestId) return
    forecast.value = result
    updatedAt.value = Date.now()
  } catch (cause) {
    if (alive && id === requestId && cause.name !== 'AbortError') error.value = cause.message
  } finally { if (alive && id === requestId) loading.value = false }
}
onMounted(() => refresh())
onBeforeUnmount(() => { alive = false; requestId++; controller?.abort() })
</script>

<template>
  <section class="page weather-page">
    <header class="weather-header">
      <div><p class="eyebrow">WEATHER FORECAST</p><h1 class="page-title">시간별 날씨</h1><p class="muted">{{ locationLabel }} · OpenWeather 3시간 간격 예보</p></div>
      <button type="button" class="button secondary" :aria-pressed="vertical" @click="vertical = !vertical">{{ vertical ? '가로 보기' : '세로 보기' }}</button>
    </header>
    <div class="weather-tools">
      <button type="button" class="button primary" :disabled="loading" @click="refresh('gps')">{{ loading ? '날씨 확인 중…' : '현재 위치 날씨' }}</button>
      <button type="button" class="button secondary" :disabled="loading" @click="refresh('seoul')">서울시청 날씨</button>
      <span v-if="updatedAt" class="muted">갱신 {{ formatTime(updatedAt) }} · KST</span>
    </div>
    <div v-if="loading" class="card empty-state" role="status">위치와 예보 데이터를 확인하고 있습니다…</div>
    <div v-else-if="error" class="card empty-state" role="alert"><p class="error-text">{{ error }}</p><p class="muted">현재 위치 사용을 허용하거나 서울시청 날씨를 선택할 수 있습니다. API 키 변경 후에는 새로고침하세요.</p></div>
    <template v-else-if="forecast && first">
      <article class="card weather-summary">
        <div><span class="badge">{{ locationLabel }}</span><h2>{{ forecast.city }} 예보</h2><p class="muted">가장 가까운 예보 시각 {{ formatTime(first.timestamp) }} · KST</p></div>
        <div class="summary-reading"><span aria-hidden="true">{{ weatherSymbol(first.code) }}</span><strong>{{ value(first.temperature, '°C', true) }}</strong><span>{{ first.description }}</span></div>
      </article>
      <div class="forecast-cards" :class="{ vertical }" aria-label="시간별 예보 목록">
        <article v-for="item in items" :key="item.timestamp" class="card forecast-card">
          <time :datetime="new Date(item.timestamp).toISOString()">{{ formatTime(item.timestamp) }}</time>
          <span class="weather-symbol" aria-hidden="true">{{ weatherSymbol(item.code) }}</span>
          <strong class="temperature">{{ value(item.temperature, '°', true) }}</strong>
          <p>{{ item.description }}</p>
          <div class="forecast-meta"><span>습도 {{ value(item.humidity, '%') }}</span><span>바람 {{ value(item.wind, 'm/s') }}</span><span>강수 확률 {{ value(item.precipitation === null ? null : item.precipitation * 100, '%', true) }}</span></div>
        </article>
      </div>
      <p class="muted weather-footnote">표시 시각은 한국 시간(KST)입니다. 가장 가까운 예보를 표시하며 현재 관측값과 차이가 있을 수 있습니다.</p>
    </template>
  </section>
</template>

<style scoped>
.weather-header,.weather-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.weather-header{margin-bottom:20px}.weather-tools{justify-content:flex-start;margin-bottom:18px}.weather-tools .muted{margin-left:auto;font-size:.8rem}.weather-summary{display:flex;justify-content:space-between;align-items:center;gap:24px;margin-bottom:20px;padding:24px}.weather-summary h2{margin:10px 0;font-size:1.7rem}.summary-reading{display:flex;align-items:center;gap:16px}.summary-reading>span:first-child{font-size:3rem}.summary-reading strong{font-size:3rem;font-weight:500}.summary-reading>span:last-child{max-width:100px}.forecast-cards{display:flex;gap:14px;overflow-x:auto;padding-bottom:10px;scroll-snap-type:x proximity}.forecast-card{min-width:155px;flex:1 0 155px;text-align:center;padding:22px 16px;scroll-snap-align:start}.forecast-card time{font-size:.8rem;display:block;opacity:.8}.weather-symbol{display:block;font-size:2.4rem;margin:20px 0 10px}.temperature{font-size:2rem;font-weight:500}.forecast-card p{font-size:.8rem;min-height:1.2em}.forecast-meta{display:flex;flex-direction:column;gap:7px;font-size:.75rem;opacity:.7}.forecast-cards.vertical{display:grid;grid-template-columns:1fr;overflow:visible}.vertical .forecast-card{display:grid;grid-template-columns:1.5fr 55px 65px 1fr 1.5fr;align-items:center;text-align:left;gap:14px;min-width:0}.vertical .weather-symbol{margin:0}.weather-footnote{font-size:.75rem;margin-top:16px}@media(max-width:650px){.weather-summary{align-items:flex-start;flex-direction:column;gap:8px}.summary-reading strong{font-size:2.3rem}.vertical .forecast-card{grid-template-columns:1fr 40px 60px}.vertical .forecast-card p{grid-column:1/3}.vertical .forecast-meta{grid-column:1/-1;flex-direction:row;flex-wrap:wrap}.weather-tools .muted{margin-left:0}}
</style>
