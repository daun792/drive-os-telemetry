export const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());

export function signupIssues(form, emailState = 'available', limits = { NICKNAME_MAX: 16, PASSWORD_MIN: 6 }) {
  const issues = {};
  const nickname = form.nickname.trim();
  if (!nickname || nickname.length > limits.NICKNAME_MAX) issues.nickname = `닉네임은 1~${limits.NICKNAME_MAX}자로 입력하세요.`;
  if (!validEmail(form.email)) issues.email = '이메일 형식이 올바르지 않습니다.';
  else if (emailState === 'taken') issues.email = '이미 가입된 이메일입니다.';
  else if (!['available', 'unknown'].includes(emailState)) issues.email = '이메일 가입 여부를 확인 중입니다.';
  if (form.password.length < limits.PASSWORD_MIN) issues.password = `비밀번호는 ${limits.PASSWORD_MIN}자 이상이어야 합니다.`;
  if (form.password !== form.confirmation) issues.confirmation = '두 비밀번호가 일치하지 않습니다.';
  return issues;
}

export function passwordIssues(current, next, confirmation, minimum = 6) {
  if (!current || !next) return '현재 비밀번호와 새 비밀번호를 모두 입력하세요.';
  if (next.length < minimum) return `새 비밀번호는 ${minimum}자 이상이어야 합니다.`;
  if (next !== confirmation) return '새 비밀번호가 일치하지 않습니다.';
  if (current === next) return '현재 비밀번호와 다른 비밀번호를 입력하세요.';
  return '';
}
