// PJT5 UI 검증용 합성 자료. 실제 차량이나 팀원의 주행 기록이 아닙니다.
export function demoLogs() {
  const records = [];
  const start = Date.parse('2026-10-14T09:00:00+09:00');
  for (const [userIndex, user] of ['demo_minji', 'demo_daeun', 'demo_ssafy'].entries()) {
    for (let index = 0; index < 48; index++) {
      const timestamp = start + Math.floor(index / 24) * 86400000 + (index % 24) * 5 * 60000;
      const speed = Math.round(42 + 28 * Math.sin(index / 4 + userIndex) + userIndex * 7 + (index === 14 ? 70 : 0));
      const accel = index === 14 ? 4.2 : index === 15 ? -4.0 : Math.round(Math.sin(index + userIndex) * 19) / 10;
      const temp = index === 35 && userIndex === 1 ? 117 : Math.round(84 + index / 7 + Math.sin(index / 3) * 4 + userIndex * 2);
      const fuel = (13.8 + Math.cos(index / 5 + userIndex) * 2 - userIndex * 0.7).toFixed(1);
      const level = temp > 110 ? 'ERROR' : speed > 100 || Math.abs(accel) > 3 ? 'WARN' : 'INFO';
      const message = `Speed=${speed} km/h  Accel=${accel} m/s²  EngineTemp=${index === 9 ? '' : temp} °C  FuelEconomy=${fuel} km/L  Brake=${accel < -3 ? 'ON' : 'OFF'}`;
      records.push({ id: `demo-${userIndex}-${index}`, timestamp, user, level, message, raw: JSON.stringify({ timestamp, user, level, message }), sourceFile: 'PJT5 합성 시연 데이터' });
    }
  }
  return records;
}
