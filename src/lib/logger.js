const ts = () => new Date().toISOString();
export const log = {
  info: (...a) => console.log(ts(), 'INFO', ...a),
  warn: (...a) => console.warn(ts(), 'WARN', ...a),
  error: (where, e) => console.error(ts(), 'ERROR', where, e?.stack || e),
};
