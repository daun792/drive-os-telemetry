<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { DEFAULT_POSITION, ROUTE_OPTIONS, loadKakaoMaps, markerImage, watchPosition, getCurrentPosition, searchPlaces, fetchRoute, formatDuration, distanceMeters, validPosition } from '../services/maps.js'
import { useSettings } from '../composables/settings.js'
import { notify } from '../composables/ui.js'
const { settings } = useSettings()
const mapElement = ref(null)
const mapReady = ref(false)
const mapLoading = ref(true)
const mapError = ref('')
const gpsError = ref('')
const position = ref(null)
const locating = ref(false)
const query = ref('')
const places = ref([])
const searching = ref(false)
const searched = ref(false)
const searchError = ref('')
const destination = ref(null)
const routes = ref([])
const routeLoading = ref(false)
const routeError = ref('')
const selectedId = ref('')
const originLabel = ref('')
const driving = ref(false)
const guideIndex = ref(0)
const arrived = ref(false)
const recent = ref(readRecent())
let alive = true, maps, map, currentMarker, destinationMarker, routeLine, resizeObserver
let stopGps = () => {}, searchId = 0, routeId = 0, routeController
const selected = computed(() => routes.value.find(route => route.id === selectedId.value))
const guides = computed(() => selected.value?.guides || [])
const guide = computed(() => guides.value[guideIndex.value])
const guideDistance = computed(() => position.value && validPosition(guide.value) ? Math.round(distanceMeters(position.value, guide.value)) : null)
const suggestions = computed(() => query.value.trim() ? recent.value.filter(item => item.toLowerCase().includes(query.value.toLowerCase())).slice(0, 4) : recent.value.slice(0, 4))
function readRecent() {
  try { const data = JSON.parse(localStorage.getItem('drive-searches') || '[]'); return Array.isArray(data) ? data.filter(item => typeof item === 'string').slice(0, 15) : [] }
  catch { return [] }
}
function remember(text) {
  recent.value = [text, ...recent.value.filter(item => item !== text)].slice(0, 15)
  try { localStorage.setItem('drive-searches', JSON.stringify(recent.value)) } catch { /* Searches continue when storage is unavailable. */ }
}
async function search(text = query.value) {
  const id = ++searchId
  query.value = text.trim()
  places.value = []
  searchError.value = ''
  searched.value = true
  if (!query.value) { searching.value = false; return }
  if (!maps || !mapReady.value) { searchError.value = mapError.value || '지도를 연결한 뒤 장소를 검색할 수 있습니다.'; return }
  searching.value = true
  remember(query.value)
  try { const result = await searchPlaces(maps, query.value, position.value); if (alive && id === searchId) places.value = result }
  catch (cause) { if (alive && id === searchId) searchError.value = cause.message }
  finally { if (alive && id === searchId) searching.value = false }
}
function clearRoute() {
  routeId++
  routeController?.abort()
  routeLine?.setMap(null)
  destinationMarker?.setMap(null)
  routeLine = destinationMarker = null
  destination.value = null
  routes.value = []
  selectedId.value = ''
  routeError.value = ''
  routeLoading.value = false
  driving.value = false
  arrived.value = false
  nextTick(() => map?.relayout())
}
async function choosePlace(place) {
  if (!map || !alive) return
  clearRoute()
  destination.value = place
  const point = new maps.LatLng(place.lat, place.lng)
  destinationMarker = new maps.Marker({ map, position: point, title: place.name, image: markerImage(maps, 'pin', settings.routeColor), zIndex: 100 })
  map.panTo(point)
  const id = ++routeId
  const origin = { ...(position.value || DEFAULT_POSITION) }
  originLabel.value = position.value ? '현재 위치 출발' : '서울시청 출발 · GPS 미확인'
  if (!window.APP_CONFIG?.KAKAO_REST_API_KEY) { routeError.value = '목적지 위치를 표시했습니다. config.js의 KAKAO_REST_API_KEY를 설정하면 실제 경로를 비교할 수 있습니다.'; return }
  routeLoading.value = true
  routeController = new AbortController()
  const signal = routeController.signal
  try {
    const result = await Promise.allSettled(ROUTE_OPTIONS.map(option => fetchRoute(option, origin, place, { signal })))
    if (!alive || id !== routeId) return
    routes.value = result.filter(item => item.status === 'fulfilled').map(item => item.value)
    if (!routes.value.length) throw result.find(item => item.status === 'rejected')?.reason || new Error('표시할 경로가 없습니다.')
    const failed = result.flatMap((item, index) => item.status === 'rejected' ? [ROUTE_OPTIONS[index].label] : [])
    if (failed.length) routeError.value = `${failed.join(' · ')} 조회에 실패했습니다. 사용 가능한 경로를 표시합니다.`
    selectRoute(routes.value.find(route => route.id === 'recommend') || routes.value[0])
  } catch (cause) { if (alive && id === routeId && cause.name !== 'AbortError') routeError.value = cause.message }
  finally { if (alive && id === routeId) routeLoading.value = false }
}
function selectRoute(route) {
  if (!map) return
  driving.value = false
  selectedId.value = route.id
  routeLine?.setMap(null)
  const path = route.path.map(point => new maps.LatLng(point.lat, point.lng))
  routeLine = new maps.Polyline({ map, path, strokeWeight: 7, strokeColor: settings.routeColor, strokeOpacity: .9, strokeStyle: 'solid' })
  const bounds = new maps.LatLngBounds()
  path.forEach(point => bounds.extend(point))
  bounds.extend(destinationMarker.getPosition())
  map.setBounds(bounds)
}
function updateDriving() {
  if (!driving.value || !map || !position.value) return
  map.panTo(new maps.LatLng(position.value.lat, position.value.lng))
  const speed = position.value.speed
  map.setLevel(speed === null || speed === undefined || speed <= 30 ? 2 : speed <= 70 ? 3 : 4)
  arrived.value = destination.value && distanceMeters(position.value, destination.value) <= 40
  const next = guides.value[guideIndex.value]
  if (validPosition(next) && distanceMeters(position.value, next) <= 35 && guideIndex.value < guides.value.length - 1) guideIndex.value++
}
function startDriving() {
  if (!selected.value) return
  driving.value = true
  guideIndex.value = 0
  arrived.value = false
  updateDriving()
  nextTick(() => map?.relayout())
  notify('선택한 경로의 주행 안내를 시작합니다.')
}
function stopDriving() { driving.value = false; nextTick(() => { map?.relayout(); if (selected.value) selectRoute(selected.value) }) }
function applyPosition(point, center = false) {
  position.value = point
  if (!map) return
  const latlng = new maps.LatLng(point.lat, point.lng)
  if (!currentMarker) currentMarker = new maps.Marker({ map, position: latlng, title: '현재 위치', image: markerImage(maps, settings.marker, settings.routeColor) })
  else currentMarker.setPosition(latlng)
  if (center) map.panTo(latlng)
  updateDriving()
}
async function locate() {
  if (!map || locating.value) return
  locating.value = true
  try { const point = await getCurrentPosition(); if (alive) { gpsError.value = ''; applyPosition(point, true) } }
  catch (cause) { if (alive) { gpsError.value = cause.message; notify(cause.message, 'error') } }
  finally { if (alive) locating.value = false }
}
onMounted(async () => {
  try {
    maps = await loadKakaoMaps()
    if (!alive) return
    map = new maps.Map(mapElement.value, { center: new maps.LatLng(DEFAULT_POSITION.lat, DEFAULT_POSITION.lng), level: 5 })
    mapReady.value = true
    resizeObserver = new ResizeObserver(() => map?.relayout())
    resizeObserver.observe(mapElement.value)
    stopGps = watchPosition(point => { if (alive) { gpsError.value = ''; applyPosition(point, !position.value) } }, cause => { if (alive) { gpsError.value = cause.message; if (position.value) position.value = { ...position.value, speed: null } } })
  } catch (cause) { if (alive) mapError.value = cause.message }
  finally { if (alive) mapLoading.value = false }
})
watch(() => [settings.marker, settings.routeColor], () => {
  if (!maps) return
  currentMarker?.setImage(markerImage(maps, settings.marker, settings.routeColor))
  destinationMarker?.setImage(markerImage(maps, 'pin', settings.routeColor))
  routeLine?.setOptions({ strokeColor: settings.routeColor })
})
onBeforeUnmount(() => { alive = false; searchId++; routeId++; routeController?.abort(); stopGps(); resizeObserver?.disconnect(); currentMarker?.setMap(null); destinationMarker?.setMap(null); routeLine?.setMap(null); map = null })
</script>

<template>
  <section class="page navigation-page">
    <header class="navigation-header"><div><p class="eyebrow">NAVIGATION</p><h1 class="page-title">어디로 떠날까요?</h1><p class="muted">장소와 주소를 검색하고 경로를 비교하세요.</p></div><span class="badge">{{ position ? 'GPS 현재 위치' : '서울시청 기준' }}</span></header>
    <div class="navigation-layout" :class="{ driving }">
      <aside v-if="!driving" class="navigation-search card">
        <form @submit.prevent="search()"><label class="field"><span>목적지 검색</span><input v-model="query" type="search" autocomplete="off" placeholder="장소 이름 또는 주소" :disabled="!mapReady" /></label><button type="submit" class="button primary search-button" :disabled="!mapReady || searching || !query.trim()">{{ searching ? '검색 중…' : '검색' }}</button></form>
        <div v-if="suggestions.length" class="recent-searches"><span class="muted">최근 검색</span><button v-for="text in suggestions" :key="text" type="button" class="recent-button" :disabled="!mapReady" @click="search(text)">{{ text }}</button></div>
        <p v-if="searchError" class="error-text" role="alert">{{ searchError }}</p>
        <p v-else-if="searching" class="empty-state" role="status">장소를 찾고 있습니다…</p>
        <div v-else-if="places.length" class="search-results"><button v-for="place in places" :key="place.id" type="button" class="place-result" :class="{ active: destination?.id === place.id }" @click="choosePlace(place)"><strong>{{ place.name }}</strong><small>{{ place.address }}</small><span aria-hidden="true">→</span></button></div>
        <p v-else class="empty-state">{{ searched ? '검색 결과가 없습니다. 다른 장소나 주소를 입력하세요.' : '목적지를 검색하면 여기에 결과가 표시됩니다.' }}</p>
      </aside>
      <div class="navigation-map-area">
        <div class="map-shell"><div ref="mapElement" class="map-canvas"></div><div v-if="mapLoading || mapError" class="map-placeholder empty-state" role="status">{{ mapLoading ? '지도를 연결하고 있습니다…' : mapError }}</div><button v-if="mapReady" type="button" class="button locate-button" :disabled="locating" @click="locate">{{ locating ? '위치 확인 중…' : '◎ 현재 위치' }}</button><span v-if="!position && mapReady" class="map-location-label">서울시청 기준 · GPS 미확인</span></div>
        <p v-if="gpsError" class="gps-error muted" role="status">{{ gpsError }}</p>
        <section v-if="destination && !driving" class="route-preview card" aria-label="경로 비교">
          <header class="route-header"><div><strong>{{ destination.name }}</strong><p class="muted">{{ originLabel }}</p></div><button type="button" class="button secondary" aria-label="경로 닫기" @click="clearRoute">×</button></header>
          <p v-if="routeLoading" class="muted" role="status">무료 · 최단 · 추천 경로를 계산하고 있습니다…</p>
          <p v-if="routeError" class="error-text" role="status">{{ routeError }}</p>
          <div v-if="routes.length" class="route-options"><button v-for="route in routes" :key="route.id" type="button" class="route-option" :class="{ selected: selectedId === route.id }" :aria-pressed="selectedId === route.id" @click="selectRoute(route)"><strong>{{ route.label }}</strong><span>{{ formatDuration(route.duration) }} · {{ (route.distance / 1000).toFixed(1) }} km</span><small>{{ route.toll === null ? '통행료 정보 없음' : route.toll === 0 ? '통행료 없음' : `통행료 ${route.toll.toLocaleString('ko-KR')}원` }}</small><small v-if="route.taxi !== null">예상 택시 요금 {{ route.taxi.toLocaleString('ko-KR') }}원</small></button></div>
          <button v-if="selected" type="button" class="button primary start-button" @click="startDriving">선택 경로 안내 시작 →</button>
        </section>
        <section v-if="driving && selected" class="driving-guide card" aria-label="주행 안내" aria-live="polite">
          <div class="driving-header"><span class="badge">주행 안내</span><button type="button" class="button secondary" @click="stopDriving">안내 종료</button></div>
          <h2>{{ arrived ? '목적지 근처에 도착했습니다.' : guide?.guidance || '이 경로에 상세 안내 문구가 없습니다.' }}</h2>
          <p v-if="guideDistance !== null && !arrived" class="muted">안내 지점까지 직선 거리 {{ guideDistance.toLocaleString('ko-KR') }} m</p>
          <div class="driving-metrics"><strong>{{ gpsError || position?.speed === null || position?.speed === undefined ? 'GPS 속도 대기' : `${position.speed} km/h` }}</strong><span>{{ destination.name }} · {{ selected.label }}</span><span>전체 예상 {{ formatDuration(selected.duration) }} · {{ (selected.distance / 1000).toFixed(1) }} km</span></div>
          <div v-if="guides.length" class="guide-controls"><button type="button" class="button secondary" :disabled="guideIndex === 0" @click="guideIndex--">이전 안내</button><span class="muted">{{ guideIndex + 1 }} / {{ guides.length }}</span><button type="button" class="button secondary" :disabled="guideIndex >= guides.length - 1" @click="guideIndex++">다음 안내</button></div>
          <p class="muted guide-note">{{ originLabel }} · 위치 신호로 안내 지점을 갱신합니다. 경로를 다시 계산하려면 목적지를 다시 선택하세요.</p>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.navigation-header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:20px}.navigation-layout{display:grid;grid-template-columns:260px minmax(0,1fr);gap:18px;align-items:start}.navigation-search{padding:20px;min-height:420px}.search-button{width:100%;margin-top:12px}.recent-searches{display:flex;flex-wrap:wrap;gap:7px;margin:18px 0}.recent-searches>.muted{width:100%;font-size:.75rem}.recent-button{background:var(--panel-soft,rgba(255,255,255,.06));border:1px solid var(--border,rgba(255,255,255,.12));color:inherit;padding:6px 9px;border-radius:8px;font-size:.75rem;cursor:pointer}.search-results{display:grid;gap:8px;margin-top:16px}.place-result{position:relative;display:flex;flex-direction:column;gap:6px;text-align:left;padding:14px 27px 14px 12px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:10px;background:transparent;color:inherit;cursor:pointer}.place-result small{font-size:.7rem;opacity:.6}.place-result>span{position:absolute;right:10px;top:15px}.place-result:hover,.place-result.active{border-color:var(--accent,#42e3ad);background:rgba(66,227,173,.06)}.map-shell{position:relative;height:385px;border-radius:16px;overflow:hidden;background:var(--panel,#172932)}.map-canvas{height:100%;width:100%}.map-placeholder{position:absolute;inset:0;display:grid;place-items:center;padding:28px;background:var(--panel,#172932);text-align:center}.locate-button{position:absolute;z-index:2;bottom:18px;right:18px;background:rgba(14,29,35,.92);color:#fff;box-shadow:0 4px 18px #0003}.map-location-label{position:absolute;top:14px;left:14px;z-index:2;border-radius:8px;padding:8px 12px;background:rgba(14,29,35,.9);color:#fff;font-size:.75rem}.gps-error{font-size:.75rem;margin:10px 4px}.route-preview{padding:18px;margin-top:16px}.route-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.route-header .muted{font-size:.75rem;margin:7px 0}.route-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}.route-option{display:flex;flex-direction:column;gap:7px;border:1px solid var(--border,rgba(255,255,255,.15));background:transparent;color:inherit;border-radius:10px;text-align:left;padding:14px 12px;cursor:pointer}.route-option.selected{border-color:var(--accent,#42e3ad);background:rgba(66,227,173,.08)}.route-option strong{font-size:.85rem}.route-option span,.route-option small{font-size:.72rem}.route-option small{opacity:.65}.start-button{width:100%;margin-top:14px}.navigation-layout.driving{grid-template-columns:1fr}.driving .map-shell{height:400px}.driving-guide{padding:22px;margin-top:16px}.driving-header{display:flex;align-items:center;justify-content:space-between}.driving-guide h2{font-size:1.6rem;margin:18px 0 10px}.driving-metrics{display:flex;align-items:center;gap:18px;flex-wrap:wrap;font-size:.85rem}.driving-metrics strong{font-size:1.4rem;color:var(--accent,#42e3ad)}.guide-controls{display:flex;align-items:center;gap:14px;margin-top:16px}.guide-note{font-size:.75rem;margin-top:18px}.navigation-search .empty-state{font-size:.82rem;padding:25px 0}@media(max-width:850px){.navigation-layout{grid-template-columns:220px minmax(0,1fr)}.route-options{grid-template-columns:1fr}.route-option{gap:5px}}@media(max-width:600px){.navigation-header{align-items:flex-start}.navigation-header .badge{font-size:.65rem}.navigation-layout{grid-template-columns:1fr}.navigation-search{min-height:0;padding:16px}.map-shell{height:330px}.search-results{max-height:240px;overflow:auto}.route-options{grid-template-columns:1fr}.driving .map-shell{height:320px}.driving-guide h2{font-size:1.25rem}}
</style>
