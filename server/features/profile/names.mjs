export function profileNameParts(data) {
  if (data.firstName === undefined && data.lastName === undefined) return null;
  const firstName = typeof data.firstName === 'string' ? data.firstName.trim() : '';
  const lastName = typeof data.lastName === 'string' ? data.lastName.trim() : '';
  const name = [firstName, lastName].filter(Boolean).join(' ');
  if (!firstName || (data.lastName !== undefined && typeof data.lastName !== 'string') || name.length > 50) {
    throw Object.assign(new Error('Enter a first name and keep your full name to 50 characters.'), {status:400,code:'invalid_name'});
  }
  return {firstName,lastName,name};
}
