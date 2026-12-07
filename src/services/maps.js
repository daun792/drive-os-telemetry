export const DEFAULT_POSITION = Object.freeze({ lat: 37.5665, lng: 126.978 })
export const ROUTE_OPTIONS = Object.freeze([
  { id: 'free', label: '무료 경로', priority: 'RECOMMEND', avoid: 'toll' },
  { id: 'distance', label: '최단 경로', priority: 'DISTANCE' },
  { id: 'recommend', label: '추천 경로', priority: 'RECOMMEND' },
])
const configOf = () => globalThis.window?.APP_CONFIG || {}
const numberOrNull = value => value == null || (typeof value === 'string' && !value.trim()) || !['string', 'number'].includes(typeof value) ? null : Number.isFinite(Number(value)) ? Number(value) : null
export function validPosition(position) {
  return position && numberOrNull(position.lat) !== null && numberOrNull(position.lng) !== null && Math.abs(Number(position.lat)) <= 90 && Math.abs(Number(position.lng)) <= 180
}

export function normalizeRoute(data) {
  const route = data?.routes?.[0]
  if (!route || (route.result_code != null && Number(route.result_code) !== 0)) throw new Error('이 목적지까지의 경로를 찾을 수 없습니다.')
  const distance = numberOrNull(route.summary?.distance)
  const duration = numberOrNull(route.summary?.duration)
  if (distance === null || distance < 0 || duration === null || duration < 0 || !Array.isArray(route.sections)) throw new Error('경로 응답의 거리·시간 정보가 올바르지 않습니다.')
  const path = []
  const guides = []
  for (const section of route.sections) {
    for (const road of section.roads || []) {
      const vertexes = road.vertexes || []
      for (let i = 0; i + 1 < vertexes.length; i += 2) {
        const point = { lng: numberOrNull(vertexes[i]), lat: numberOrNull(vertexes[i + 1]) }
        if (validPosition(point)) path.push(point)
      }
    }
    for (const guide of section.guides || []) {
      guides.push({ guidance: String(guide.guidance || ''), distance: numberOrNull(guide.distance), lat: numberOrNull(guide.y), lng: numberOrNull(guide.x) })
    }
  }
  if (path.length < 2) throw new Error('경로 좌표 정보가 없습니다.')
  return { distance, duration, toll: numberOrNull(route.summary.fare?.toll), taxi: numberOrNull(route.summary.fare?.taxi), path, guides }
}

export async function fetchRoute(option, origin, destination, { config = configOf(), signal, fetchImpl = globalThis.fetch } = {}) {
  if (!config.KAKAO_REST_API_KEY) throw new Error('config.js의 KAKAO_REST_API_KEY를 설정하면 경로 비교를 사용할 수 있습니다.')
  if (!validPosition(origin) || !validPosition(destination)) throw new Error('출발지 또는 목적지 좌표가 올바르지 않습니다.')
  const params = new URLSearchParams({ origin: `${origin.lng},${origin.lat}`, destination: `${destination.lng},${destination.lat}`, priority: option.priority, alternatives: 'false' })
  if (option.avoid) params.set('avoid', option.avoid)
  const response = await fetchImpl(`https://apis-navi.kakaomobility.com/v1/directions?${params}`, { headers: { Authorization: `KakaoAK ${config.KAKAO_REST_API_KEY}` }, signal })
  if (!response.ok) throw new Error(`경로 요청 오류 (${response.status}). REST 키·API 권한·네트워크를 확인하세요.`)
  return { ...option, ...normalizeRoute(await response.json()) }
}

let sdkPromise
export function loadKakaoMaps(config = configOf()) {
  if (globalThis.window?.kakao?.maps?.services && window.kakao.maps.Map) return Promise.resolve(window.kakao.maps)
  if (!config.KAKAO_MAP_APP_KEY) return Promise.reject(new Error('config.js의 KAKAO_MAP_APP_KEY에 Kakao JavaScript 키를 입력하면 지도가 표시됩니다.'))
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      script.onload = script.onerror = null
      if (error) { script.remove(); reject(error) }
      else resolve(window.kakao.maps)
    }
    const timer = setTimeout(() => finish(new Error('지도 연결 시간이 초과되었습니다. 키·등록 도메인·네트워크를 확인하세요.')), 15000)
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(config.KAKAO_MAP_APP_KEY)}&autoload=false&libraries=services`
    script.onerror = () => finish(new Error('Kakao 지도 SDK를 불러오지 못했습니다. 키·등록 도메인·네트워크를 확인하세요.'))
    script.onload = () => {
      if (!window.kakao?.maps?.load) return finish(new Error('Kakao 지도 API가 준비되지 않았습니다. JavaScript 키와 등록 도메인을 확인하세요.'))
      window.kakao.maps.load(() => window.kakao.maps.services ? finish() : finish(new Error('Kakao 장소 검색 서비스를 불러오지 못했습니다.')))
    }
    document.head.append(script)
  }).catch(error => { sdkPromise = undefined; throw error })
  return sdkPromise
}

export function markerImage(maps, shape, color) {
  const fill = /^#[\da-f]{6}$/i.test(color) ? color : '#42e3ad'
  const shapes = {
    pin: `<path d="M20 2C10 2 4 10 4 19c0 13 16 27 16 27s16-14 16-27C36 10 30 2 20 2z"/><circle cx="20" cy="19" r="6" fill="white"/>`,
    dot: '<circle cx="20" cy="20" r="16"/><circle cx="20" cy="20" r="5" fill="white"/>',
    car: '<path d="M8 16l5-8h14l5 8 5 4v13H3V20z"/><path d="M13 17h14l-2-5H15z" fill="white"/><circle cx="10" cy="33" r="3" fill="#18232d"/><circle cx="30" cy="33" r="3" fill="#18232d"/>',
  }
  const pin = !shapes[shape] || shape === 'pin'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="${pin ? 48 : 40}" viewBox="0 0 40 ${pin ? 48 : 40}"><g fill="${fill}" stroke="white" stroke-width="2">${shapes[shape] || shapes.pin}</g></svg>`
  return new maps.MarkerImage(`data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, new maps.Size(40, pin ? 48 : 40), { offset: new maps.Point(20, pin ? 46 : 20) })
}

export function geolocationError(error) {
  return error?.code === 1 ? '위치 권한이 거부되었습니다. 브라우저에서 위치 사용을 허용하세요.' : error?.code === 3 ? '현재 위치 확인 시간이 초과되었습니다. 다시 시도하세요.' : '현재 위치를 확인하지 못했습니다. 위치 서비스와 네트워크를 확인하세요.'
}
export function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!globalThis.navigator?.geolocation) return reject(new Error('이 브라우저는 위치 서비스를 지원하지 않습니다.'))
    navigator.geolocation.getCurrentPosition(position => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }), error => reject(new Error(geolocationError(error))), { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 })
  })
}

export function watchPosition(onPosition, onError) {
  const gps = globalThis.navigator?.geolocation
  if (!gps) { onError(new Error('이 브라우저는 위치 서비스를 지원하지 않습니다.')); return () => {} }
  let active = true
  const id = gps.watchPosition(position => {
    if (active) onPosition({ lat: position.coords.latitude, lng: position.coords.longitude, speed: Number.isFinite(position.coords.speed) ? Math.round(position.coords.speed * 3.6) : null })
  }, error => { if (active) onError(new Error(geolocationError(error))) }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 })
  return () => { active = false; gps.clearWatch(id) }
}

export function searchPlaces(maps, query, position) {
  const lookup = (service, method, options) => new Promise((resolve, reject) => {
    service[method](query, (data, status) => {
      if (status === maps.services.Status.OK) resolve(data)
      else if (status === maps.services.Status.ZERO_RESULT) resolve([])
      else reject(new Error('장소 검색이 실패했습니다. API 설정과 네트워크를 확인하세요.'))
    }, options)
  })
  return Promise.allSettled([
    lookup(new maps.services.Places(), 'keywordSearch', validPosition(position) ? { location: new maps.LatLng(position.lat, position.lng), size: 7 } : { size: 7 }),
    lookup(new maps.services.Geocoder(), 'addressSearch', { size: 7 }),
  ]).then(results => {
    if (results.every(result => result.status === 'rejected')) throw results[0].reason
    const places = results.filter(result => result.status === 'fulfilled').flatMap(result => result.value).map(place => ({ id: String(place.id || `${place.x},${place.y}`), name: place.place_name || place.address_name, address: place.road_address_name || place.road_address?.address_name || place.address_name, lat: numberOrNull(place.y), lng: numberOrNull(place.x) })).filter(validPosition)
    return places.filter((place, index) => places.findIndex(item => item.lat === place.lat && item.lng === place.lng) === index).slice(0, 10)
  })
}

export function distanceMeters(a, b) {
  if (!validPosition(a) || !validPosition(b)) return Infinity
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)))
}
export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60))
  return minutes >= 60 ? `${Math.floor(minutes / 60)}시간 ${minutes % 60}분` : `${minutes}분`
}
