<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { DEFAULT_POSITION, loadKakaoMaps, markerImage, watchPosition, getCurrentPosition } from '../services/maps.js'
import { useSettings } from '../composables/settings.js'
const { settings } = useSettings()
const element = ref(null)
const error = ref('')
const gpsError = ref('')
const loading = ref(true)
const locating = ref(false)
const position = ref(null)
let alive = true, maps, map, marker, resizeObserver, stopGps = () => {}
function applyPosition(point, center = false) {
  position.value = point
  if (!map) return
  const latlng = new maps.LatLng(point.lat, point.lng)
  if (!marker) marker = new maps.Marker({ map, position: latlng, title: '현재 위치', image: markerImage(maps, settings.marker, settings.routeColor) })
  else marker.setPosition(latlng)
  if (center) map.panTo(latlng)
}
async function locate() {
  if (!map || locating.value) return
  locating.value = true
  try { const point = await getCurrentPosition(); if (alive) { gpsError.value = ''; applyPosition(point, true) } }
  catch (cause) { if (alive) gpsError.value = cause.message }
  finally { if (alive) locating.value = false }
}
onMounted(async () => {
  try {
    maps = await loadKakaoMaps()
    if (!alive) return
    map = new maps.Map(element.value, { center: new maps.LatLng(DEFAULT_POSITION.lat, DEFAULT_POSITION.lng), level: 5 })
    resizeObserver = new ResizeObserver(() => { map?.relayout(); if (position.value) map?.setCenter(new maps.LatLng(position.value.lat, position.value.lng)) })
    resizeObserver.observe(element.value)
    stopGps = watchPosition(point => {
      if (!alive) return
      gpsError.value = ''
      applyPosition(point, !position.value)
    }, cause => { if (alive) gpsError.value = cause.message })
  } catch (cause) { if (alive) error.value = cause.message }
  finally { if (alive) loading.value = false }
})
watch(() => [settings.marker, settings.routeColor], () => { if (marker && maps) marker.setImage(markerImage(maps, settings.marker, settings.routeColor)) })
onBeforeUnmount(() => { alive = false; stopGps(); resizeObserver?.disconnect(); marker?.setMap(null); marker = map = null })
</script>

<template>
  <section class="home-map" aria-label="현재 위치 지도">
    <div ref="element" class="map-canvas"></div>
    <div v-if="loading || error" class="map-placeholder empty-state" role="status">{{ loading ? '지도를 연결하고 있습니다…' : error }}</div>
    <div v-else class="map-caption">
      <span>{{ position ? '● 현재 위치' : '서울시청 기준 · 위치 확인 대기' }}</span>
      <button type="button" class="button secondary" :disabled="locating" @click="locate">{{ locating ? '확인 중…' : '현재 위치로' }}</button>
    </div>
    <p v-if="gpsError && !error" class="gps-message" role="status">{{ gpsError }} 위치 확인 전에는 서울시청 기준 지도를 표시합니다.</p>
  </section>
</template>

<style scoped>
.home-map{position:relative;min-height:280px;height:100%;overflow:hidden;border-radius:18px;background:var(--panel,#172932)}.map-canvas{height:100%;min-height:280px;width:100%}.map-placeholder{position:absolute;inset:0;display:grid;place-items:center;padding:2rem;text-align:center;background:var(--panel,#172932)}.map-caption{position:absolute;bottom:18px;left:18px;right:18px;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(14,29,35,.9);color:white;font-size:.8rem}.map-caption .button{padding:7px 10px;white-space:nowrap}.gps-message{position:absolute;top:12px;left:12px;right:12px;z-index:2;padding:10px 12px;border-radius:10px;background:rgba(14,29,35,.92);color:#fff;font-size:.75rem;margin:0}
</style>
