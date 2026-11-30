import { intlLocale } from '../features/i18n/runtime.ts';
export function formatMatchDate(date: string, timeZone = 'Europe/Madrid'): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    dateStyle: 'long', timeStyle: 'short', timeZone,
  }).format(new Date(date));
}


export function formatCallUpStart(date: string, timeZone: string): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone,
  }).format(new Date(date));
}

export function formatCallUpDay(day: string): string {
  return new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
}
