// Only accept homogeneous text arrays. Never coerce records or mutate input.
export function validate(lines) {
  if (!Array.isArray(lines) || lines.length > 50000 ||
      Array.from(lines).some(line => typeof line !== 'string')) {
    throw new TypeError('EXPECTED_TEXT_ARRAY')
  }
  return lines
}
export function normalize(lines) {
  return validate(lines).map(line => line.normalize('NFC').trim())
}
export function deduplicate(lines) {
  return [...new Set(validate(lines))]
}
export function nonempty(lines) {
  return validate(lines).filter(line => line.trim().length > 0)
}
