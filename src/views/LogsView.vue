<script setup>
import { computed, onUnmounted, reactive, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import TelemetryChart from '../components/TelemetryChart.vue';
import { filterLogs, summarize, chartSeries } from '../services/telemetry.js';
import { parseUpload } from '../services/logSource.js';
import { useTelemetry, selectDemo, selectLocal, connectCloud, setCloudFilters, uploadRecords } from '../composables/telemetry.js';
import { notify } from '../composables/ui.js';

const state = useTelemetry();
const { logs, knownUsers, mode, label, connection, error, updatedAt, skipped, excluded, ready, thresholds } = state;
const filters = reactive({ start: '', end: '', level: '', user: '', keyword: '' });
const page = ref(1);
const pageSize = 20;
const invalidDates = computed(() => filters.start && filters.end && filters.start > filters.end);
const filtered = computed(() => filterLogs(logs.value, filters));
const statistics = computed(() => summarize(filtered.value, thresholds));
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
const rows = computed(() => [...filtered.value].reverse().slice((page.value - 1) * pageSize, page.value * pageSize));
const speedData = computed(() => chartSeries(filtered.value, 'speed'));
const temperatureData = computed(() => chartSeries(filtered.value, 'temperature'));
const accelData = computed(() => {
  const users = [...new Set(filtered.value.map((record) => record.user))].sort();
  return { labels: users, datasets: [{ label: '평균 가속도', data: users.map((user) => summarize(filtered.value.filter((record) => record.user === user), thresholds).avgAcceleration), backgroundColor: '#a994ef', borderRadius: 5, maxBarThickness: 35 }] };
});
const levelData = computed(() => ({ labels: ['INFO', 'WARN', 'ERROR'], datasets: [{ label: '로그 수', data: ['INFO', 'WARN', 'ERROR'].map((level) => statistics.value.levels[level]), backgroundColor: ['#60b9e8', '#edb764', '#f08282'], borderRadius: 5, maxBarThickness: 35 }] }));
const connectionDialog = ref(null);
const detailDialog = ref(null);
const fileInput = ref(null);
const detail = ref(null);
const connecting = ref(false);
const connectionError = ref('');
const conn = reactive({ config: JSON.stringify(window.APP_CONFIG?.FIREBASE_CONFIG || {}, null, 2), email: '', password: '' });
const uploadBusy = ref(false);
const uploadStatus = ref('');
const uploadProgress = ref(0);
let selectedRecords;
const draftThresholds = reactive({ ...thresholds });
const thresholdError = ref('');
const metric = (value, digits = 1) => value === null || !Number.isFinite(value) ? '—' : Number(value).toLocaleString('ko-KR', { maximumFractionDigits: digits });
const time = (timestamp) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(timestamp);
watch(() => [filters.start, filters.end, filters.user, mode.value], () => { setCloudFilters(filters); }, { immediate: true });
watch(filters, () => { page.value = 1; });
watch(pageCount, (count) => { page.value = Math.min(page.value, count); });

function reset() { Object.assign(filters, { start: '', end: '', level: '', user: '', keyword: '' }); }
function changeSource(event) {
  reset();
  uploadStatus.value = '';
  if (event.target.value === 'cloud') connectionDialog.value.showModal();
  else if (event.target.value === 'local') selectLocal();
  else selectDemo(event.target.value === 'sample' ? 'pjt4' : 'pjt5');
}
async function connect(useCurrent = false) {
  connecting.value = true;
  connectionError.value = '';
  try {
    await connectCloud({ config: useCurrent ? null : JSON.parse(conn.config), email: conn.email, password: conn.password, useCurrent });
    reset();
    conn.password = '';
    connectionDialog.value.close();
    notify('Firebase 연결 완료. 실시간 주행 로그를 구독합니다.');
  } catch (failure) { connectionError.value = failure.message; }
  finally { connecting.value = false; }
}
async function chooseFile(event) {
  const file = event.target.files?.[0];
  selectedRecords = null;
  uploadProgress.value = 0;
  if (!file) return;
  try {
    if (!/\.(txt|log|jsonl|ndjson)$/i.test(file.name)) throw Error('.txt, .log, .jsonl 파일을 선택하세요.');
    if (file.size > 20 * 1024 * 1024) throw Error('20 MB 이하의 파일을 선택하세요.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    selectedRecords = parseUpload(text, file.name);
    uploadStatus.value = `${file.name} · ${selectedRecords.length.toLocaleString()}행 검사 완료. 아래 저장 버튼을 눌러 주세요.`;
  } catch (failure) { uploadStatus.value = failure.message; }
  event.target.value = '';
}
async function saveUpload() {
  if (!selectedRecords || uploadBusy.value) return;
  uploadBusy.value = true;
  try {
    const total = selectedRecords.length;
    await uploadRecords(selectedRecords, (done, count) => { uploadProgress.value = done / count * 100; uploadStatus.value = `${done.toLocaleString()} / ${count.toLocaleString()}행 저장 중`; });
    uploadStatus.value = mode.value === 'cloud' ? `${total.toLocaleString()}행 원문 저장 완료. Functions 정제 결과가 필터 조건에 따라 자동 반영됩니다.` : `${total.toLocaleString()}행 로컬 저장·정제 완료`;
    selectedRecords = null;
    notify(uploadStatus.value);
  } catch (failure) { uploadStatus.value = `${failure.message} 같은 파일의 저장 버튼을 다시 누르면 저장된 원문 ID를 확인하여 재시도합니다.`; }
  finally { uploadBusy.value = false; }
}
const canSave = computed(() => Boolean(uploadStatus.value.includes('검사 완료') || uploadStatus.value.includes('재시도합니다')));
function openDetail(log) { detail.value = log; detailDialog.value.showModal(); }
function applyThresholds() {
  if (![draftThresholds.speed, draftThresholds.temperature, draftThresholds.acceleration, draftThresholds.braking].every((value) => typeof value === 'number' && Number.isFinite(value)) || draftThresholds.speed < 0 || draftThresholds.temperature < 0 || draftThresholds.acceleration <= 0 || draftThresholds.braking >= 0) {
    thresholdError.value = '유효한 수치를 입력하세요. 급가속은 양수, 급제동은 음수여야 합니다.';
    return;
  }
  Object.assign(thresholds, draftThresholds);
  thresholdError.value = '';
  notify('이상치 분석 기준을 적용했습니다.');
}
onUnmounted(() => { conn.password = ''; });
</script>

<template>
  <section class="page telemetry-page" aria-label="주행 데이터 시각화">
    <div class="page-title"><div><div class="eyebrow">TELEMETRY / LIVE INSIGHTS</div><h1>주행 데이터 시각화 <span class="live-badge" :class="{ active: connection === 'LIVE' }"><i></i>{{ connection }}</span></h1><p>주행의 흐름을 읽고, 작은 이상 신호도 놓치지 마세요.</p></div><button class="button primary" :disabled="uploadBusy" @click="fileInput.click()"><AppIcon name="upload" />로그 업로드</button><input ref="fileInput" class="hidden-input" type="file" accept=".txt,.log,.jsonl,.ndjson" aria-label="주행 로그 파일" @change="chooseFile" /></div>
    <div class="data-source"><span class="source-label"><AppIcon name="bolt" />{{ label }}</span><div class="source-controls"><select :value="mode" aria-label="데이터 소스" :disabled="uploadBusy" @change="changeSource"><option value="demo">PJT5 합성 시연</option><option value="sample">PJT4 원본 샘플</option><option value="local">로컬 업로드</option><option value="cloud">Firebase 실시간</option></select><button class="link-button" :disabled="uploadBusy" @click="connectionDialog.showModal()">연결 설정</button></div></div>
    <p v-if="mode === 'demo'" class="demo-note">기능 검증용 합성 자료입니다. 실제 차량·팀원의 주행 기록이 아닙니다.</p>
    <p v-if="mode === 'sample'" class="demo-note">PJT4에서 제공된 원본 샘플입니다. 온도·연비 측정값은 포함되어 있지 않습니다.</p>
    <p v-if="error" class="notice error-text" role="alert">{{ error }}</p>
    <p v-if="connection === '캐시'" class="notice">서버 연결 전 캐시 데이터입니다. 연결되면 최신 기록이 자동 반영됩니다.</p>
    <div v-if="uploadStatus" class="upload-feedback notice" role="status"><span>{{ uploadStatus }}</span><button v-if="canSave" class="button primary" :disabled="uploadBusy || (mode === 'cloud' && !ready)" @click="saveUpload">{{ uploadBusy ? '저장 중…' : '검사한 로그 저장' }}</button><progress v-if="uploadBusy || uploadProgress" :value="uploadProgress" max="100"></progress></div>
    <form class="filter-panel" @submit.prevent><label class="field">시작일<input v-model="filters.start" type="date" aria-label="시작일" /></label><label class="field">종료일<input v-model="filters.end" type="date" aria-label="종료일" /></label><label class="field">로그 레벨<select v-model="filters.level" aria-label="로그 레벨"><option value="">전체 레벨</option><option>INFO</option><option>WARN</option><option>ERROR</option></select></label><label class="field">사용자<select v-model="filters.user" aria-label="사용자"><option value="">전체 사용자</option><option v-for="user in knownUsers" :key="user" :value="user">{{ user }}</option></select></label><label class="field filter-search">메시지 검색<input v-model="filters.keyword" type="search" placeholder="Speed, Brake…" aria-label="메시지 검색" /></label><button class="reset-button" type="button" aria-label="필터 초기화" @click="reset">초기화</button></form>
    <p v-if="invalidDates" class="error-text filter-error" role="alert">종료일은 시작일보다 빠를 수 없습니다.</p>
    <div class="result-caption"><span>조회 <strong>{{ statistics.count.toLocaleString() }}</strong>건 <i>·</i> 사용자 {{ statistics.users }}명 <i>·</i> KST 기준</span><span>{{ updatedAt ? `최근 갱신 ${time(updatedAt).slice(11)}` : '기록을 기다리는 중' }}</span></div>
    <div class="metric-grid">
      <article class="metric-card card"><div><span>최고 속도</span><AppIcon name="navigation" /></div><strong>{{ metric(statistics.maxSpeed, 0) }}<small v-if="statistics.maxSpeed !== null">km/h</small></strong><p>{{ statistics.maxSpeed === null ? '데이터 없음' : `평균 ${metric(statistics.avgSpeed)} km/h` }}</p><span class="metric-line teal"></span></article>
      <article class="metric-card card"><div><span>최고 엔진 온도</span><AppIcon name="temperature" /></div><strong>{{ metric(statistics.maxTemperature, 0) }}<small v-if="statistics.maxTemperature !== null">°C</small></strong><p>{{ statistics.maxTemperature === null ? '데이터 없음' : `평균 ${metric(statistics.avgTemperature)} °C` }}</p><span class="metric-line orange"></span></article>
      <article class="metric-card card"><div><span>평균 가속도</span><AppIcon name="bolt" /></div><strong>{{ metric(statistics.avgAcceleration, 2) }}<small v-if="statistics.avgAcceleration !== null">m/s²</small></strong><p>{{ statistics.avgAcceleration === null ? '데이터 없음' : '측정된 가속도의 산술 평균' }}</p><span class="metric-line purple"></span></article>
      <article class="metric-card card"><div><span>평균 연비</span><AppIcon name="report" /></div><strong>{{ metric(statistics.avgFuelEconomy) }}<small v-if="statistics.avgFuelEconomy !== null">km/L</small></strong><p>{{ statistics.avgFuelEconomy === null ? '데이터 없음' : '연비 측정값 기준' }}</p><span class="metric-line blue"></span></article>
    </div>
    <div class="chart-grid">
      <article class="chart-card card"><div class="chart-heading"><div><h2>속도 변화</h2><p>사용자별 주행 흐름 · km/h</p></div><span class="chart-tag teal">SPEED</span></div><TelemetryChart :data="speedData" unit="km/h" title="사용자별 속도 변화" /></article>
      <article class="chart-card card"><div class="chart-heading"><div><h2>엔진 온도</h2><p>온도 측정 흐름 · °C</p></div><span class="chart-tag orange">ENGINE</span></div><TelemetryChart :data="temperatureData" unit="°C" title="사용자별 엔진 온도" /></article>
      <article class="chart-card card"><div class="chart-heading"><div><h2>사용자별 평균 가속도</h2><p>음수는 감속 · m/s²</p></div><span class="chart-tag purple">ACCELERATION</span></div><TelemetryChart type="bar" :data="accelData" unit="m/s²" title="사용자별 평균 가속도" /></article>
      <article class="chart-card card"><div class="chart-heading"><div><h2>로그 레벨 분포</h2><p>INFO · WARN · ERROR</p></div><span class="chart-tag blue">LEVEL</span></div><TelemetryChart type="bar" :data="levelData" unit="건" title="등급별 로그 수" /></article>
    </div>
    <section class="analysis-card card" aria-label="이상치 감지"><div class="chart-heading"><div><h2><AppIcon name="warn" /> 이상치 감지 <span class="alert-count">{{ statistics.alerts.length }}건</span></h2><p>현재 조회 조건과 분석 기준에 해당하는 기록입니다.</p></div><span v-if="statistics.alerts.length" class="badge WARN">확인 필요</span><span v-else class="badge">기준 초과 없음</span></div><ul v-if="statistics.alerts.length" class="alert-list"><li v-for="alert in statistics.alerts.slice(0, 8)" :key="alert.id"><span class="alert-symbol">!</span><div><strong>{{ alert.message }}</strong><small>{{ alert.user }} · {{ time(alert.timestamp) }}</small></div><span class="badge" :class="alert.type === 'temperature' ? 'ERROR' : 'WARN'">{{ metric(alert.value, 2) }}</span></li></ul><div v-else class="analysis-empty">선택한 기록에서 설정 기준을 초과한 수치가 없습니다.</div><p v-if="statistics.alerts.length > 8" class="muted small">처음 8건을 표시합니다. 날짜·사용자 필터로 범위를 좁혀 확인할 수 있습니다.</p><details class="threshold-details"><summary>분석 기준 설정</summary><form class="threshold-form" @submit.prevent="applyThresholds"><label class="field">과속 초과 (km/h)<input v-model.number="draftThresholds.speed" type="number" min="0" step="1" required /></label><label class="field">온도 초과 (°C)<input v-model.number="draftThresholds.temperature" type="number" min="0" step="1" required /></label><label class="field">급가속 이상 (m/s²)<input v-model.number="draftThresholds.acceleration" type="number" min="0.1" step="0.1" required /></label><label class="field">급제동 이하 (m/s²)<input v-model.number="draftThresholds.braking" type="number" max="-0.1" step="0.1" required /></label><button class="button secondary">적용</button></form><p v-if="thresholdError" class="error-text">{{ thresholdError }}</p><p class="muted small">기본 시연 기준: 속도 100km/h, 온도 110°C, 가속도 3 / -3.5m/s².</p></details></section>
    <section class="log-list card"><div class="chart-heading"><div><h2>주행 기록</h2><p>원문 보존 · 최신 기록부터 표시</p></div><span class="muted small">{{ filtered.length.toLocaleString() }}건</span></div><div class="table-wrap"><table><thead><tr><th>시각 · KST</th><th>레벨</th><th>사용자</th><th>속도</th><th>온도</th><th>가속도</th><th>상세</th></tr></thead><tbody><tr v-for="log in rows" :key="log.id"><td>{{ time(log.timestamp) }}</td><td><span class="badge" :class="log.level">{{ log.level }}</span></td><td>{{ log.user }}</td><td>{{ metric(log.speed) }}</td><td>{{ metric(log.temperature) }}</td><td>{{ metric(log.acceleration, 2) }}</td><td><button class="detail-button" :aria-label="`${log.user} ${time(log.timestamp)} 원문 상세`" @click="openDetail(log)">↗</button></td></tr></tbody></table><div v-if="!rows.length" class="empty-state">{{ logs.length ? '조회 조건에 맞는 로그가 없습니다.' : '아직 저장된 로그가 없습니다. 로그를 업로드하거나 데이터 소스를 선택하세요.' }}</div></div><div class="pagination"><span>{{ page }} / {{ pageCount }} 페이지</span><div><button class="button secondary" :disabled="page <= 1" aria-label="이전 페이지" @click="page--">←</button><button class="button secondary" :disabled="page >= pageCount" aria-label="다음 페이지" @click="page++">→</button></div></div><p class="muted small">— 는 측정값이 없는 기록입니다. WARNING → WARN, CRITICAL → ERROR로 묶어 표시하며 원본 등급은 상세에서 확인합니다.<span v-if="skipped"> 정규화할 수 없는 기록 {{ skipped }}건은 제외했습니다.</span></p></section>
    <details v-if="excluded.length" class="excluded-records card"><summary>분석에서 제외한 기록 {{ excluded.length }}건 · 사유와 원문</summary><p class="muted small">원본 시각·로그 등급 오류가 있는 기록은 지표와 차트에서 제외합니다. 업로드한 원문은 저장소에 남습니다.</p><article v-for="item in excluded.slice(0, 10)" :key="item.id"><strong>{{ item.reason }}</strong><pre>{{ item.raw }}</pre></article><p v-if="excluded.length > 10" class="muted small">첫 10건을 표시합니다.</p></details>
    <dialog ref="connectionDialog" class="connection-dialog"><form @submit.prevent="connect(false)"><div class="dialog-title"><h2>Firebase 연결</h2><button class="icon-button" type="button" aria-label="연결 설정 닫기" :disabled="connecting" @click="conn.password = ''; connectionDialog.close()"><AppIcon name="close" /></button></div><p class="muted small">주행 로그 운영자 권한을 가진 계정으로 연결합니다. 메인 앱의 프로필 로그인과 별도로 유지됩니다.</p><label class="field">Firebase 공개 웹 앱 설정 (JSON)<textarea v-model="conn.config" rows="6" spellcheck="false" required /></label><div class="form-grid"><label class="field">운영자 이메일<input v-model="conn.email" type="email" autocomplete="username" required /></label><label class="field">비밀번호<input v-model="conn.password" type="password" autocomplete="current-password" required /></label></div><p v-if="connectionError" class="error-text" role="alert">{{ connectionError }}</p><div class="dialog-actions"><button class="button secondary" type="button" :disabled="connecting" @click="connect(true)">현재 계정으로 연결</button><button class="button primary" :disabled="connecting">{{ connecting ? '연결 중…' : '운영자 로그인·연결' }}</button></div><p class="muted small">operators/{UID}의 enabled: true 권한이 필요합니다. 비밀번호는 저장하지 않습니다.</p></form></dialog>
    <dialog ref="detailDialog" class="detail-dialog"><div class="dialog-title"><h2>로그 원문 상세</h2><button class="icon-button" aria-label="로그 상세 닫기" @click="detailDialog.close()"><AppIcon name="close" /></button></div><template v-if="detail"><dl><dt>시각</dt><dd>{{ time(detail.timestamp) }} (KST)</dd><dt>사용자</dt><dd>{{ detail.user }}</dd><dt>원본 레벨</dt><dd>{{ detail.originalLevel }} → {{ detail.level }}</dd><dt>문서 ID</dt><dd>{{ detail.id }}</dd><dt>원본 파일</dt><dd>{{ detail.sourceFile || '정보 없음' }}</dd><dt>행 번호</dt><dd>{{ detail.lineNumber || '정보 없음' }}</dd><dt>정제 참고</dt><dd>{{ detail.issues?.join(' / ') || '없음' }}</dd></dl><h3>메시지</h3><pre>{{ detail.message }}</pre><h3>보존된 원문</h3><pre>{{ detail.raw || '구조화된 문서로 저장된 로그입니다.' }}</pre></template></dialog>
  </section>
</template>

<style scoped>
.excluded-records{margin-top:16px}.excluded-records summary{cursor:pointer;font-size:12px;color:var(--muted)}.excluded-records p{margin:14px 0}.excluded-records strong{font-size:11px;color:#edb764}.excluded-records pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:10px;line-height:1.8;max-height:150px;overflow:auto;padding:12px;background:var(--soft);border-radius:8px}.telemetry-page{padding-top:25px}.live-badge{font-size:9px;font-weight:500;letter-spacing:.4px;background:var(--soft);color:var(--muted);padding:5px 8px;border-radius:5px;vertical-align:middle;margin-left:8px}.live-badge i{display:inline-block;width:4px;height:4px;background:#edb764;margin-right:5px;border-radius:50%}.live-badge.active{color:var(--accent)}.live-badge.active i{background:var(--accent)}.hidden-input{display:none}.data-source{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:10px}.source-label{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--muted)}.source-label svg{width:14px;height:14px;color:var(--accent)}.source-controls{display:flex;gap:12px;align-items:center}.source-controls select{font-size:10px;padding:6px 8px}.source-controls .link-button{font-size:10px}.demo-note{font-size:10px;color:var(--muted);margin-bottom:15px}.filter-panel{padding:15px;background:var(--soft);border:1px solid var(--border);border-radius:12px;display:grid;grid-template-columns:1fr 1fr .8fr 1fr 1.2fr auto;gap:10px;align-items:end}.filter-panel .field{font-size:10px;gap:7px}.filter-panel input,.filter-panel select{padding:9px 8px;font-size:11px;width:100%}.reset-button{background:none;border:0;color:var(--muted);font-size:10px;padding:12px 0}.filter-error{margin-top:10px}.result-caption{display:flex;justify-content:space-between;margin:15px 0;font-size:10px;color:var(--muted)}.result-caption strong{color:var(--text);font-weight:600}.result-caption i{font-style:normal;padding:0 7px;opacity:.5}.metric-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}.metric-card{padding:17px 17px 19px;position:relative;overflow:hidden}.metric-card>div{display:flex;align-items:center;justify-content:space-between;color:var(--muted);font-size:10px}.metric-card svg{width:15px;height:15px;opacity:.6}.metric-card strong{display:block;font-size:30px;font-weight:600;letter-spacing:-1px;margin:11px 0 5px;line-height:1.1}.metric-card small{font-size:10px;color:var(--muted);font-weight:400;margin-left:5px;letter-spacing:0}.metric-card p{font-size:9px;color:var(--muted)}.metric-line{position:absolute;bottom:0;left:18px;width:27px;height:2px}.teal{color:#42e3ad}.orange{color:#edb764}.purple{color:#a994ef}.blue{color:#60b9e8}.metric-line.teal{background:#42e3ad}.metric-line.orange{background:#edb764}.metric-line.purple{background:#a994ef}.metric-line.blue{background:#60b9e8}.chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:15px;margin-bottom:16px}.chart-card{padding:20px 18px 12px;min-width:0;--telemetry-chart-height:210px}.chart-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:17px}.chart-heading h2{font-size:13px;font-weight:600;display:flex;align-items:center;gap:7px}.chart-heading h2 svg{width:16px;height:16px;color:#edb764}.chart-heading p{font-size:9px;color:var(--muted);margin-top:5px;line-height:1.6}.chart-tag{font-size:7px;letter-spacing:1px;background:var(--soft);padding:6px 8px;border-radius:5px}.analysis-card{margin-bottom:16px}.alert-count{font-size:10px;color:#edb764;font-weight:400;margin-left:5px}.alert-list{padding:0;margin:0;list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:10px}.alert-list li{display:flex;align-items:center;gap:10px;background:var(--soft);border:1px solid var(--border);border-radius:9px;padding:10px 12px;min-width:0}.alert-symbol{color:#edb764;font-size:11px;background:#edb76412;border:1px solid #edb76433;border-radius:50%;width:23px;height:23px;display:grid;place-items:center;flex-shrink:0}.alert-list li>div{flex:1;min-width:0}.alert-list strong{font-size:10px;font-weight:500;display:block}.alert-list small{font-size:8px;color:var(--muted);display:block;margin-top:5px}.analysis-empty{padding:8px 0 12px;color:var(--muted);font-size:11px}.threshold-details{margin-top:17px;border-top:1px solid var(--border);padding-top:12px}.threshold-details summary{color:var(--muted);font-size:10px;cursor:pointer}.threshold-form{display:grid;grid-template-columns:repeat(4,minmax(0,1fr)) auto;gap:10px;align-items:end;margin:14px 0}.threshold-form .field{font-size:9px}.threshold-form input{width:100%;padding:8px;font-size:11px}.threshold-details p{font-size:9px;margin-top:8px}.table-wrap{overflow:auto;scrollbar-width:thin}.log-list table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:10px}.log-list th{text-align:left;font-weight:400;color:var(--muted);border-bottom:1px solid var(--border);padding:10px 8px}.log-list td{padding:10px 8px;border-bottom:1px solid var(--border)}.log-list td:first-child{font-size:9px;color:var(--muted)}.log-list .badge{font-size:8px;padding:4px 6px}.detail-button{border:0;background:var(--soft);color:var(--muted);border-radius:5px;width:22px;height:22px}.pagination{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font-size:10px;padding:12px 0}.pagination>div{display:flex;gap:8px}.pagination .button{padding:5px 11px;font-size:11px}.log-list>.muted{font-size:9px}.upload-feedback{display:flex;flex-wrap:wrap;align-items:center;gap:15px;margin-bottom:15px}.upload-feedback span{flex:1;min-width:200px}.upload-feedback progress{width:100%;height:4px;accent-color:var(--accent)}dialog{width:min(560px,calc(100vw - 40px));background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:17px;padding:26px;box-shadow:0 20px 90px #0008;max-height:85dvh;overflow:auto}dialog::backdrop{background:#0009;backdrop-filter:blur(4px)}.dialog-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.dialog-title h2{font-size:18px}.connection-dialog .field{margin-top:16px}.connection-dialog .form-grid{gap:13px}.connection-dialog>.muted,.connection-dialog form>p{margin-top:12px;font-size:11px}.detail-dialog dl{display:grid;grid-template-columns:80px 1fr;gap:10px;font-size:11px;margin:20px 0}.detail-dialog dt{color:var(--muted)}.detail-dialog dd{margin:0;word-break:break-all}.detail-dialog h3{font-size:12px;color:var(--muted);margin-bottom:10px}.detail-dialog pre{white-space:pre-wrap;word-break:break-word;background:var(--soft);border:1px solid var(--border);padding:14px;border-radius:9px;font-size:11px;line-height:1.8;max-height:220px;overflow:auto;margin:0 0 20px}
@media(max-width:1100px){.filter-panel{grid-template-columns:1fr 1fr 1fr 1fr}.filter-search{grid-column:span 3}.reset-button{grid-column:4}.metric-card strong{font-size:25px}.metric-card{padding:15px 12px}.chart-card{padding:16px 13px 10px}.chart-tag{display:none}.alert-list{grid-template-columns:1fr}.threshold-form{grid-template-columns:1fr 1fr}.threshold-form .button{grid-column:span 2}.result-caption>span:last-child{font-size:8px}}@media(max-width:760px){.telemetry-page{padding-top:20px}.page-title .live-badge{display:inline-block;font-size:7px;margin-left:5px}.page-title .button svg{display:none}.page-title h1{font-size:17px}.data-source{align-items:flex-start;flex-direction:column;gap:10px}.source-controls{width:100%;justify-content:space-between}.demo-note{line-height:1.6;margin-top:6px;font-size:9px}.filter-panel{grid-template-columns:1fr 1fr;padding:12px;gap:11px}.filter-search{grid-column:span 1}.reset-button{grid-column:auto}.metric-grid{grid-template-columns:1fr 1fr;gap:10px}.metric-card strong{font-size:28px}.metric-card p{font-size:8px}.chart-grid{grid-template-columns:1fr;gap:12px}.chart-card{--telemetry-chart-height:210px}.result-caption{font-size:9px;flex-wrap:wrap;gap:7px}.analysis-card{padding:15px}.chart-heading h2{font-size:12px}.alert-list li{padding:10px;gap:8px}.alert-list strong{font-size:9px}.alert-list small{font-size:8px}.alert-list .badge{font-size:8px}.threshold-form .field{font-size:9px}.connection-dialog,.detail-dialog{padding:20px}.connection-dialog .form-grid{grid-template-columns:1fr}}
</style>
