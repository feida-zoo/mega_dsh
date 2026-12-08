/**
 * Source of every Mega-internal steering message. DSH classifies non-user
 * sources as injected context; the native notice form keeps the raw model
 * instruction auditable but collapsed behind a short status.
 */
export function megaSupervisionSource() {
  return { kind: 'mega', form: 'notice', summary: 'Mega 正在处理任务状态' }
}
