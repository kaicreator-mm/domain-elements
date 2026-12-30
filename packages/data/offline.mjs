// Portable composition helpers. The Host supplies all effects and business rules.
function tuple(parts) {
  if (!Array.isArray(parts) || !parts.length ||
      !Array.from(parts).every(x => Number.isSafeInteger(x) || (typeof x === 'string' && x.trim())))
    throw new TypeError('INVALID_KEY')
  return JSON.stringify(parts)
}

export class RecordIndexElement {
  #rows = new Map()
  constructor(rows, key) {
    for (const row of rows) {
      const id = tuple(key(row))
      if (this.#rows.has(id)) throw new Error('DUPLICATE_KEY')
      this.#rows.set(id, row)
    }
  }
  require(parts) {
    const id = tuple(parts)
    if (!this.#rows.has(id)) throw new Error('MISSING_REFERENCE')
    return this.#rows.get(id)
  }
}

export class StagedActivationElement {
  async run(commit, activate) {
    const staged = await commit()
    try {
      return await activate(staged)
    } catch (error) {
      try { await staged.remove() }
      catch (cleanup) { throw new AggregateError([error, cleanup], 'ACTIVATION_CLEANUP_FAILED') }
      throw error
    }
  }
}

export class SingleFlightElement {
  #pending = new Map()
  run(key, work) {
    const pending = this.#pending.get(key)
    if (pending) return pending
    const result = Promise.resolve().then(work).finally(() => this.#pending.delete(key))
    this.#pending.set(key, result)
    return result
  }
}

export class PrerequisiteElement {
  met(required, scores, threshold) {
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1)
      throw new RangeError('prerequisite mastery threshold must be between 0 and 1')
    return required.every(id => (scores.get(id) ?? 0) >= threshold)
  }
}
