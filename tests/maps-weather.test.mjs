import test from 'node:test'
import assert from 'node:assert/strict'
import * as maps from '../src/services/maps.js'
import * as weather from '../src/services/weather.js'

const routeData = () => ({ routes: [{ result_code: 0, summary: { distance: 1400, duration: 600, fare: { toll: 0, taxi: 4200 } }, sections: [{ roads: [{ vertexes: [127, 37, 127.1, 37.1, 128] }], guides: [{ guidance: '우회전', x: 127.1, y: 37.1, distance: 300 }] }] }] })

test('route normalization preserves zero toll and complete longitude/latitude pairs', () => {
  assert.equal(typeof maps.normalizeRoute, 'function')
  const result = maps.normalizeRoute(routeData())
  assert.deepEqual(result.path, [{ lng: 127, lat: 37 }, { lng: 127.1, lat: 37.1 }])
  assert.equal(result.toll, 0)
  assert.equal(result.taxi, 4200)
  assert.equal(result.duration, 600)
  assert.equal(result.guides[0].guidance, '우회전')
})

test('route normalization rejects API error, empty route and invalid geometry', () => {
  assert.equal(typeof maps.normalizeRoute, 'function')
  assert.throws(() => maps.normalizeRoute({ routes: [] }))
  const denied = routeData(); denied.routes[0].result_code = 104
  assert.throws(() => maps.normalizeRoute(denied))
  const invalid = routeData(); invalid.routes[0].sections[0].roads[0].vertexes = [999, 37, 127, 999]
  assert.throws(() => maps.normalizeRoute(invalid))
})

test('missing route metrics do not become zero-priced zero-distance routes', () => {
  assert.equal(typeof maps.normalizeRoute, 'function')
  const data = routeData(); data.routes[0].summary.distance = ''
  assert.throws(() => maps.normalizeRoute(data))
  const absentFare = routeData(); delete absentFare.routes[0].summary.fare
  assert.equal(maps.normalizeRoute(absentFare).toll, null)
})

test('forecast normalization parses timestamps/numeric strings and preserves real zero', () => {
  assert.equal(typeof weather.normalizeForecast, 'function')
  const result = weather.normalizeForecast({ cod: '200', city: { name: 'Seoul' }, list: [
    { dt: '1800000000', main: { temp: '0', humidity: '0' }, wind: { speed: '0' }, weather: [{ id: 800, description: '맑음' }], pop: 0 },
    { dt: 1800010800, main: { temp: '', humidity: null }, weather: [] },
    { dt: 'invalid', main: { temp: 20 } },
  ] })
  assert.equal(result.city, 'Seoul')
  assert.equal(result.items.length, 2)
  assert.equal(result.items[0].timestamp, 1800000000000)
  assert.equal(result.items[0].temperature, 0)
  assert.equal(result.items[0].humidity, 0)
  assert.equal(result.items[0].wind, 0)
  assert.equal(result.items[1].temperature, null)
  assert.equal(result.items[1].wind, null)
})

test('forecast API errors and empty valid timestamps are surfaced', () => {
  assert.equal(typeof weather.normalizeForecast, 'function')
  assert.throws(() => weather.normalizeForecast({ cod: '401', message: 'denied' }))
  assert.throws(() => weather.normalizeForecast({ cod: 200, list: [] }))
  assert.throws(() => weather.normalizeForecast({ list: [{ dt: null }] }))
})

test('directions request sends longitude first and toll avoidance only for free option', async () => {
  assert.equal(typeof maps.fetchRoute, 'function')
  let request
  const result = await maps.fetchRoute(maps.ROUTE_OPTIONS[0], { lat: 37, lng: 127 }, { lat: 38, lng: 128 }, {
    config: { KAKAO_REST_API_KEY: 'test-key' }, fetchImpl: async (url, init) => { request = { url: new URL(url), init }; return { ok: true, json: async () => routeData() } },
  })
  assert.equal(request.url.searchParams.get('origin'), '127,37')
  assert.equal(request.url.searchParams.get('destination'), '128,38')
  assert.equal(request.url.searchParams.get('avoid'), 'toll')
  assert.equal(request.init.headers.Authorization, 'KakaoAK test-key')
  assert.equal(result.id, 'free')
})

test('weather fetch rejects missing config and HTTP failure without fabricating data', async () => {
  assert.equal(typeof weather.fetchForecast, 'function')
  await assert.rejects(weather.fetchForecast({ lat: 37, lng: 127 }, { config: {} }), /OPENWEATHER/)
  await assert.rejects(weather.fetchForecast({ lat: 37, lng: 127 }, { config: { OPENWEATHER_API_KEY: 'test-key' }, fetchImpl: async () => ({ ok: false, status: 401 }) }), /401/)
})

test('whitespace metrics and blank coordinates are missing values instead of real zero', () => {
  const data = routeData(); data.routes[0].summary.duration = '   '
  assert.throws(() => maps.normalizeRoute(data))
  assert.equal(maps.validPosition({ lat: '  ', lng: 127 }), false)
  const forecast = weather.normalizeForecast({ list: [{ dt: 1800000000, main: { temp: '   ' }, wind: { speed: '  ' } }] })
  assert.equal(forecast.items[0].temperature, null)
  assert.equal(forecast.items[0].wind, null)
})
