import { validPosition } from './maps.js'
const numberOrNull = value => value == null || (typeof value === 'string' && !value.trim()) || !['string', 'number'].includes(typeof value) ? null : Number.isFinite(Number(value)) ? Number(value) : null

export function normalizeForecast(data) {
  if (data?.cod != null && Number(data.cod) !== 200) throw new Error('날씨 API에서 요청을 거부했습니다. API 키와 권한을 확인하세요.')
  const items = (Array.isArray(data?.list) ? data.list : []).map(item => {
    const dt = numberOrNull(item.dt)
    return { timestamp: dt === null || !Number.isFinite(new Date(dt * 1000).getTime()) ? null : dt * 1000, temperature: numberOrNull(item.main?.temp), humidity: numberOrNull(item.main?.humidity), wind: numberOrNull(item.wind?.speed), precipitation: numberOrNull(item.pop), code: numberOrNull(item.weather?.[0]?.id), description: String(item.weather?.[0]?.description || '상태 정보 없음') }
  }).filter(item => item.timestamp !== null).sort((a, b) => a.timestamp - b.timestamp)
  if (!items.length) throw new Error('표시할 날씨 예보가 없습니다.')
  return { city: String(data.city?.name || '선택한 위치'), items }
}

export async function fetchForecast(position, { config = globalThis.window?.APP_CONFIG || {}, signal, fetchImpl = globalThis.fetch } = {}) {
  if (!config.OPENWEATHER_API_KEY) throw new Error('config.js의 OPENWEATHER_API_KEY를 입력하면 시간별 예보를 표시합니다.')
  if (!validPosition(position)) throw new Error('날씨를 조회할 위치가 올바르지 않습니다.')
  const params = new URLSearchParams({ lat: String(position.lat), lon: String(position.lng), appid: config.OPENWEATHER_API_KEY, units: 'metric', lang: 'kr' })
  const response = await fetchImpl(`https://api.openweathermap.org/data/2.5/forecast?${params}`, { signal })
  if (!response.ok) throw new Error(`날씨 요청 오류 (${response.status}). API 키·권한·네트워크를 확인하세요.`)
  return normalizeForecast(await response.json())
}

export function weatherSymbol(code) {
  if (code >= 200 && code < 300) return '⛈'
  if (code >= 300 && code < 600) return '🌧'
  if (code >= 600 && code < 700) return '❄'
  if (code >= 700 && code < 800) return '🌫'
  return code === 800 ? '☀' : code === null ? '—' : '☁'
}
