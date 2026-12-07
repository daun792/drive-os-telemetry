/*
 * 주행 로그 분석 (순수 함수). 브라우저와 node 테스트에서 함께 사용합니다.
 * 입력: 로그 앱의 정제 레코드 { timestamp(ms), level, message } 배열
 * 로그 메시지 형식: "Speed=72 km/h  Accel=-2.7 m/s²  Brake=ON", "Event=Collision"
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DrivingAnalysis = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const THRESHOLDS = Object.freeze({
    harshAccel: 3.0, // m/s² 이상이면 급가속
    harshBrake: -3.5, // m/s² 이하면 급제동
    overspeedKmh: 100,
    tripGapMs: 5 * 60 * 1000, // 이 이상 기록이 끊기면 다른 주행으로 본다
    maxStepMs: 60 * 1000, // 거리 적분에 쓰는 최대 샘플 간격
    nightStartHour: 22,
    nightEndHour: 5,
  });
  const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

  const numberAfter = (message, key) => {
    const match = new RegExp(`${key}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(message);
    return match ? Number(match[1]) : null;
  };

  function parseSample(log) {
    const message = String(log?.message ?? '');
    const brake = /Brake\s*=\s*(ON|OFF)/i.exec(message);
    const event = /Event\s*=\s*([^\s|,;]+)/i.exec(message);
    return {
      t: Number(log?.timestamp),
      level: log?.level ?? 'INFO',
      speed: numberAfter(message, 'Speed'),
      accel: numberAfter(message, 'Accel'),
      brake: brake ? brake[1].toUpperCase() === 'ON' : null,
      event: event ? event[1] : null,
    };
  }

  const round = (value, digits = 1) => {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const kstHour = (t) => new Date(t + KST_OFFSET_MS).getUTCHours();
  const kstDate = (t) => new Date(t + KST_OFFSET_MS).toISOString().slice(0, 10);

  function splitTrips(samples) {
    const trips = [];
    for (const sample of samples) {
      const current = trips[trips.length - 1];
      if (!current || sample.t - current[current.length - 1].t > THRESHOLDS.tripGapMs) trips.push([sample]);
      else current.push(sample);
    }
    return trips;
  }

  function summarizeTrip(trip) {
    let distanceKm = 0;
    for (let i = 1; i < trip.length; i++) {
      const dt = trip[i].t - trip[i - 1].t;
      const a = trip[i - 1].speed;
      const b = trip[i].speed;
      if (dt <= 0 || dt > THRESHOLDS.maxStepMs || a === null || b === null) continue;
      distanceKm += ((a + b) / 2) * (dt / 3600000);
    }
    return {
      start: trip[0].t,
      end: trip[trip.length - 1].t,
      durationMin: round((trip[trip.length - 1].t - trip[0].t) / 60000, 0),
      distanceKm: round(distanceKm),
      harshAccel: trip.filter((s) => s.accel !== null && s.accel >= THRESHOLDS.harshAccel).length,
      harshBrake: trip.filter((s) => s.accel !== null && s.accel <= THRESHOLDS.harshBrake).length,
      maxSpeed: Math.max(0, ...trip.map((s) => s.speed ?? 0)),
    };
  }

  function scoreOf(metrics) {
    const per100 = (count) => (metrics.distanceKm > 0 ? (count / metrics.distanceKm) * 100 : count);
    const penalty =
      per100(metrics.harshBrake) * 1.5 +
      per100(metrics.harshAccel) * 1.0 +
      metrics.overspeedRatio * 60 +
      metrics.events.length * 8 +
      metrics.nightRatio * 5;
    return Math.round(clamp(100 - penalty, 0, 100));
  }

  const gradeOf = (score) => (score >= 85 ? '우수' : score >= 70 ? '양호' : score >= 50 ? '주의' : '위험');

  function analyzeConsumables(vehicle) {
    if (!vehicle || !Number.isFinite(vehicle.odometerKm)) return [];
    return (vehicle.consumables ?? []).map((item) => {
      const usedKm = vehicle.odometerKm - item.lastReplacedKm;
      const remainingKm = item.intervalKm - usedKm;
      const status = remainingKm < 0 ? 'overdue' : remainingKm <= Math.max(1000, item.intervalKm * 0.1) ? 'soon' : 'ok';
      return {
        id: item.id,
        name: item.name,
        intervalKm: item.intervalKm,
        usedKm,
        remainingKm,
        usedRatio: clamp(usedKm / item.intervalKm, 0, 1),
        status,
      };
    });
  }

  function buildTips(metrics, consumables) {
    const tips = [];
    const per100 = (count) => (metrics.distanceKm > 0 ? round((count / metrics.distanceKm) * 100) : count);
    if (metrics.harshBrake > 0 && per100(metrics.harshBrake) >= 3)
      tips.push(`급제동이 100km당 ${per100(metrics.harshBrake)}회입니다. 앞차와 3초 이상 간격을 두고, 신호가 바뀌기 전에 가속 페달에서 미리 발을 떼 보세요.`);
    if (metrics.harshAccel > 0 && per100(metrics.harshAccel) >= 3)
      tips.push(`급가속이 100km당 ${per100(metrics.harshAccel)}회입니다. 출발 후 5초 동안 시속 20km까지만 올린다는 느낌으로 밟으면 연료 소모가 줄어듭니다.`);
    if (metrics.overspeedRatio >= 0.05)
      tips.push(`주행 기록의 ${round(metrics.overspeedRatio * 100)}%가 시속 ${THRESHOLDS.overspeedKmh}km를 넘었습니다. 고속 구간에서는 크루즈 컨트롤로 속도를 고정하는 편이 안전하고 연비에도 유리합니다.`);
    if (metrics.idleRatio >= 0.15)
      tips.push(`정차(공회전) 비중이 ${round(metrics.idleRatio * 100)}%입니다. 2분 이상 정차할 때는 시동을 끄는 것이 좋습니다.`);
    if (metrics.nightRatio >= 0.25)
      tips.push(`야간(22~05시) 주행이 ${round(metrics.nightRatio * 100)}%입니다. 피로 누적에 주의하고 2시간마다 쉬어 가세요.`);
    if (metrics.events.length)
      tips.push(`충돌·이상 이벤트가 ${metrics.events.length}건 기록되어 있습니다. 해당 시점 이후 차량 점검을 받지 않았다면 점검을 권장합니다.`);
    const brakePad = consumables.find((item) => item.id === 'brake-pad');
    if (brakePad && per100(metrics.harshBrake) >= 3)
      tips.push('급제동이 잦으면 브레이크 패드 마모가 빨라집니다. 표시된 교체 주기보다 일찍 점검하세요.');
    if (!tips.length) tips.push('뚜렷한 위험 습관이 보이지 않습니다. 지금의 부드러운 가감속을 유지하세요.');
    return tips;
  }

  function analyze(logs, vehicle) {
    const samples = (logs ?? [])
      .map(parseSample)
      .filter((sample) => Number.isFinite(sample.t))
      .sort((a, b) => a.t - b.t);
    const consumables = analyzeConsumables(vehicle);
    if (!samples.length) return { empty: true, sampleCount: 0, consumables, vehicle: vehicle ?? null, tips: [] };

    const withSpeed = samples.filter((s) => s.speed !== null);
    const moving = withSpeed.filter((s) => s.speed > 0);
    const trips = splitTrips(samples).map(summarizeTrip);
    const levels = { INFO: 0, WARNING: 0, CRITICAL: 0 };
    for (const sample of samples) if (sample.level in levels) levels[sample.level]++;

    const metrics = {
      sampleCount: samples.length,
      period: { start: samples[0].t, end: samples[samples.length - 1].t },
      levels,
      tripCount: trips.length,
      distanceKm: round(trips.reduce((sum, trip) => sum + trip.distanceKm, 0)),
      drivingMin: trips.reduce((sum, trip) => sum + trip.durationMin, 0),
      avgSpeed: moving.length ? round(moving.reduce((sum, s) => sum + s.speed, 0) / moving.length) : 0,
      maxSpeed: withSpeed.length ? Math.max(...withSpeed.map((s) => s.speed)) : 0,
      harshAccel: samples.filter((s) => s.accel !== null && s.accel >= THRESHOLDS.harshAccel).length,
      harshBrake: samples.filter((s) => s.accel !== null && s.accel <= THRESHOLDS.harshBrake).length,
      overspeedRatio: withSpeed.length ? withSpeed.filter((s) => s.speed > THRESHOLDS.overspeedKmh).length / withSpeed.length : 0,
      idleRatio: withSpeed.length ? withSpeed.filter((s) => s.speed === 0).length / withSpeed.length : 0,
      nightRatio: samples.filter((s) => kstHour(s.t) >= THRESHOLDS.nightStartHour || kstHour(s.t) < THRESHOLDS.nightEndHour).length / samples.length,
      missingSensorRatio: samples.filter((s) => s.speed === null && s.accel === null && !s.event).length / samples.length,
      events: samples.filter((s) => s.event).map((s) => ({ t: s.t, name: s.event, level: s.level })),
    };

    const byDay = new Map();
    for (const trip of trips) {
      const key = kstDate(trip.start);
      const day = byDay.get(key) ?? { date: key, distanceKm: 0, harsh: 0 };
      day.distanceKm = round(day.distanceKm + trip.distanceKm);
      day.harsh += trip.harshAccel + trip.harshBrake;
      byDay.set(key, day);
    }

    const score = scoreOf(metrics);
    return {
      empty: false,
      ...metrics,
      trips,
      days: [...byDay.values()],
      score,
      grade: gradeOf(score),
      consumables,
      vehicle: vehicle ?? null,
      tips: buildTips(metrics, consumables),
    };
  }

  const formatKm = (km) => `${Math.round(km).toLocaleString('ko-KR')}km`;
  const consumableLine = (item) =>
    item.status === 'overdue'
      ? `${item.name}: 교체 주기를 ${formatKm(-item.remainingKm)} 초과 (즉시 교체 권장)`
      : `${item.name}: 교체까지 ${formatKm(item.remainingKm)} 남음${item.status === 'soon' ? ' (교체 임박)' : ''}`;

  /* LLM 시스템 프롬프트에 넣을 사실 요약. 모델이 숫자를 지어내지 않도록 값만 전달합니다. */
  function buildContext(analysis, sourceLabel) {
    const lines = [`데이터 출처: ${sourceLabel}`];
    if (analysis.empty) lines.push('주행 로그: 없음 (로그 앱에서 업로드 필요)');
    else {
      lines.push(
        `기간: ${kstDate(analysis.period.start)} ~ ${kstDate(analysis.period.end)} / 기록 ${analysis.sampleCount}건 / 주행 ${analysis.tripCount}회`,
        `추정 주행거리 ${analysis.distanceKm}km, 주행시간 ${analysis.drivingMin}분, 평균 ${analysis.avgSpeed}km/h, 최고 ${analysis.maxSpeed}km/h`,
        `급가속 ${analysis.harshAccel}회(기준 ${THRESHOLDS.harshAccel}m/s² 이상), 급제동 ${analysis.harshBrake}회(기준 ${THRESHOLDS.harshBrake}m/s² 이하)`,
        `과속(${THRESHOLDS.overspeedKmh}km/h 초과) 비율 ${round(analysis.overspeedRatio * 100)}%, 정차 비율 ${round(analysis.idleRatio * 100)}%, 야간 주행 비율 ${round(analysis.nightRatio * 100)}%`,
        `로그 등급: INFO ${analysis.levels.INFO}, WARNING ${analysis.levels.WARNING}, CRITICAL ${analysis.levels.CRITICAL}`,
        `이벤트: ${analysis.events.length ? analysis.events.map((e) => `${kstDate(e.t)} ${e.name}`).join(', ') : '없음'}`,
        `안전 운전 점수: ${analysis.score}점 (${analysis.grade})`,
      );
      if (analysis.missingSensorRatio > 0.05) lines.push(`센서 값 누락 비율 ${round(analysis.missingSensorRatio * 100)}% (분석 정확도에 영향)`);
    }
    if (analysis.vehicle) lines.push(`차량: ${analysis.vehicle.model}, 누적 주행거리 ${formatKm(analysis.vehicle.odometerKm)}`);
    if (analysis.consumables.length) lines.push('소모품:', ...analysis.consumables.map((item) => `- ${consumableLine(item)}`));
    return lines.join('\n');
  }

  /* API 키가 없거나 호출이 실패했을 때 쓰는 규칙 기반 응답. */
  function localAnswer(question, analysis) {
    const q = String(question ?? '');
    const consumableText = analysis.consumables.length
      ? analysis.consumables.filter((i) => i.status !== 'ok').concat(analysis.consumables.filter((i) => i.status === 'ok')).map(consumableLine).join('\n')
      : '차량 프로필이 없어 소모품 정보를 계산할 수 없습니다.';

    if (/소모품|교체|오일|타이어|패드|필터|배터리|점검|정비/.test(q)) return `소모품 상태를 확인했어요.\n${consumableText}`;
    if (analysis.empty) return '아직 분석할 주행 로그가 없어요. 로그 앱에서 주행 로그 파일을 업로드하면 습관 분석을 해 드릴게요.';
    if (/팁|개선|연비|절약|어떻게|조언/.test(q)) return `주행 기록을 바탕으로 한 개선 팁이에요.\n${analysis.tips.map((tip) => `- ${tip}`).join('\n')}`;
    if (/사고|충돌|이벤트|위험|경고|critical/i.test(q))
      return analysis.events.length
        ? `기록된 이벤트는 ${analysis.events.length}건이에요.\n${analysis.events.map((e) => `- ${kstDate(e.t)} ${e.name} (${e.level})`).join('\n')}\nWARNING ${analysis.levels.WARNING}건, CRITICAL ${analysis.levels.CRITICAL}건이 함께 기록되어 있어요.`
        : `충돌 같은 이벤트 기록은 없어요. WARNING ${analysis.levels.WARNING}건, CRITICAL ${analysis.levels.CRITICAL}건이 기록되어 있어요.`;
    return (
      `최근 주행 ${analysis.tripCount}회, 약 ${analysis.distanceKm}km를 분석했어요.\n` +
      `안전 운전 점수는 ${analysis.score}점(${analysis.grade})이에요. 급가속 ${analysis.harshAccel}회, 급제동 ${analysis.harshBrake}회, 과속 비율 ${round(analysis.overspeedRatio * 100)}%예요.\n` +
      `${analysis.tips[0]}`
    );
  }

  return { THRESHOLDS, parseSample, analyze, analyzeConsumables, buildContext, localAnswer, consumableLine };
});
