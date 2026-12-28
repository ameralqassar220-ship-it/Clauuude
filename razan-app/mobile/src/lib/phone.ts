/** The server normalises numbers properly; this only catches obvious mistakes while typing. */
export function looksLikePhone(value: string) {
  const digits = value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').replace(/^00/, '');
  return /^0?5\d{8}$/.test(digits) || /^0\d{8}$/.test(digits) || (digits.length >= 10 && digits.length <= 15 && !digits.startsWith('0'));
}
export const digitsOnly = (value: string) => value.replace(/\D/g, '');
