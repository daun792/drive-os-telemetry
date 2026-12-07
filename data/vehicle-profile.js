/*
 * 차량·운전자 프로필. 주행 로그에는 누적 주행거리와 정비 이력이 없어서 따로 관리합니다.
 * 본인 차량에 맞게 값을 수정하세요. 교체 주기(intervalKm)는 일반적인 권장값이며 제조사 매뉴얼이 우선입니다.
 */
window.VEHICLE_PROFILE = {
  driver: { name: '김싸피', userId: 'user_ssafy', membership: 'SSAFY 16기' },
  model: '아반떼 CN7 1.6 가솔린',
  odometerKm: 48250,
  consumables: [
    { id: 'engine-oil', name: '엔진 오일', lastReplacedKm: 39800, intervalKm: 10000 },
    { id: 'brake-pad', name: '브레이크 패드', lastReplacedKm: 21000, intervalKm: 30000 },
    { id: 'tire', name: '타이어', lastReplacedKm: 8000, intervalKm: 50000 },
    { id: 'air-filter', name: '에어컨 필터', lastReplacedKm: 31500, intervalKm: 15000 },
    { id: 'wiper', name: '와이퍼 블레이드', lastReplacedKm: 40000, intervalKm: 12000 },
  ],
};
