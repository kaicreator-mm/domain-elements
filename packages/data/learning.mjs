// Portable leaf. No Node imports, scheduling, storage, or learner state.
function canonical(text, caseSensitive) {
  if (typeof text !== 'string' || typeof caseSensitive !== 'boolean') {
    throw new TypeError('INVALID_EXACT_ANSWER')
  }
  const trimmed = text.trim().normalize('NFKC')
  return caseSensitive ? trimmed : trimmed.toLocaleLowerCase('en-US')
}

export class ExactAnswerElement {
  matches(answer, expected, caseSensitive) {
    return canonical(answer, caseSensitive) === canonical(expected, caseSensitive)
  }
}

export class ChoiceSetElement {
  resolve(options, key, caseSensitive = false) {
    if (!Array.isArray(options) || options.length < 2 || !Number.isInteger(key) ||
        key < 0 || key >= options.length) throw new TypeError('INVALID_CHOICE_SET')
    const seen = new Set()
    for (const option of options) {
      if (typeof option !== 'string') throw new TypeError('INVALID_CHOICE_SET')
      const value = canonical(option, caseSensitive)
      if (!value || seen.has(value)) throw new TypeError('INVALID_CHOICE_SET')
      seen.add(value)
    }
    return options[key]
  }
}
