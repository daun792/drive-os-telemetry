export function analysisRecords(logs) {
  return logs.map((log) => {
    const brake = /Brake\s*=\s*(ON|OFF)/i.exec(log.message)?.[1] || 'OFF';
    const event = /Event\s*=\s*([^\s|,;]+)/i.exec(log.message)?.[1];
    return { ...log, level: log.level === 'WARN' ? 'WARNING' : log.level === 'ERROR' ? 'CRITICAL' : 'INFO', message: `Speed=${log.speed ?? ''} km/h Accel=${log.acceleration ?? ''} m/s² Brake=${brake}${event ? ` Event=${event}` : ''}` };
  });
}
