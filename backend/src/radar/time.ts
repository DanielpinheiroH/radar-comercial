import { Temporal } from '@js-temporal/polyfill';
import { HttpError } from '../validation.js';

export function isoWeek(reference: string) {
  try {
    const date = Temporal.PlainDate.from(reference);
    const monday = date.subtract({ days: date.dayOfWeek - 1 });
    return { ano_iso: monday.yearOfWeek!, semana_iso: monday.weekOfYear!, data_inicio: monday.toString(), data_fim: monday.add({ days: 4 }).toString() };
  } catch { throw new HttpError(400, 'Data de referência inválida.'); }
}
export function localInstant(local: string, timezone: string) {
  try { return Temporal.PlainDateTime.from(local).toZonedDateTime(timezone, { disambiguation: 'reject' }).toInstant().toString(); }
  catch { throw new HttpError(400, 'Data, horário ou fuso inválido. Revise horários ambíguos de horário de verão.'); }
}
export function defaultSchedule(reference: string, config: { dia_envio: number; horario_envio: string; horario_encerramento: string; timezone: string }) {
  const week = isoWeek(reference);
  const day = Temporal.PlainDate.from(week.data_inicio).add({ days: (config.dia_envio + 6) % 7 }).toString();
  // Upgrade only the former standard. Explicit nonstandard schedules retain their meaning.
  if(config.dia_envio===5&&config.horario_envio.slice(0,5)==='09:00'&&['23:59','14:00'].includes(config.horario_encerramento.slice(0,5))) {
    const saturday=Temporal.PlainDate.from(week.data_fim).add({days:1}).toString();
    return {...week,timezone:config.timezone,abertura_em:localInstant(`${day}T09:00`,config.timezone),encerramento_em:localInstant(`${saturday}T14:00`,config.timezone)};
  }
  return { ...week, timezone: config.timezone, abertura_em: localInstant(`${day}T${config.horario_envio}`, config.timezone), encerramento_em: localInstant(`${day}T${config.horario_encerramento}`, config.timezone) };
}
