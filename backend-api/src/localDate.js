// Data de azi la Boston (fusul orar al firmei), nu cea a serverului / bazei de date, care pot fi pe UTC.
// Fără asta, după ~7–8 PM „azi” ar deveni deja ziua de mâine.
export const COMPANY_TZ = 'America/New_York';

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: COMPANY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD la Boston pentru momentul dat (implicit acum). */
export const localYmd = (d = new Date()) => fmt.format(d instanceof Date ? d : new Date(d));

/** Expresia SQL pentru ziua de azi la Boston, ex. DATE('2026-12-23') (în loc de CURDATE()). */
export const sqlToday = () => `DATE('${localYmd()}')`;
