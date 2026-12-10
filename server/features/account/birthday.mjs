export const defaultMinimumAge=13;

export function checkBirthday(value, now = new Date(), minimumAge=defaultMinimumAge) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return 'invalid';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value || date > now) return 'invalid';
  const age = now.getUTCFullYear() - date.getUTCFullYear();
  const birthdayReached = now.toISOString().slice(5, 10) >= value.slice(5);
  return age > minimumAge || (age === minimumAge && birthdayReached) ? 'eligible' : 'underage';
}
