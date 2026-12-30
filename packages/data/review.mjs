// Synchronous, stateless kernels. Host policy owns queue order, rating and persistence.
export class PrioritySelectionElement {
  select(queues, eligible) {
    for (const queue of queues) {
      if (queue.enabled === false) continue
      for (const item of queue.items) {
        const accept = eligible(item)
        if (typeof accept !== 'boolean') throw new TypeError('SYNC_PREDICATE_REQUIRED')
        if (accept) return {reason: queue.reason, item}
      }
    }
    return undefined
  }
}

export class KnowledgeTracingElement {
  update(prior, correct, {slip, guess, learn}) {
    if (typeof correct !== 'boolean' || slip + guess >= 1 ||
        ![prior, slip, guess, learn].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
      throw new RangeError('INVALID_BKT_INPUT')
    }
    const known = prior * (correct ? 1 - slip : slip)
    const unknown = (1 - prior) * (correct ? guess : 1 - guess)
    if (known + unknown === 0) return prior
    const posterior = known / (known + unknown)
    return posterior + (1 - posterior) * learn
  }
}

export class ReviewIntervalElement {
  nextBox(box, advance, ceiling) {
    if (!Number.isSafeInteger(box) || box < 0 || !Number.isSafeInteger(ceiling) ||
        ceiling < 0 || typeof advance !== 'boolean') throw new RangeError('INVALID_BOX')
    return advance ? Math.min(box + 1, ceiling) : 0
  }

  retention(elapsed, stability) {
    if (!Number.isFinite(elapsed) || !Number.isFinite(stability)) throw new RangeError('INVALID_TIME')
    return elapsed <= 0 || stability <= 0 ? 1 : Math.exp(Math.log(0.9) * elapsed / stability)
  }

  days(stability, target, rounding = 'ratio-first') {
    if (!Number.isFinite(stability) || !Number.isFinite(target) || target <= 0 || target >= 1) {
      throw new RangeError('INVALID_RETENTION')
    }
    if (rounding !== 'ratio-first' && rounding !== 'legacy') throw new RangeError('INVALID_ROUNDING')
    const raw = rounding === 'legacy' ? stability * Math.log(target) / Math.log(0.9)
      : stability * (Math.log(target) / Math.log(0.9))
    return Math.max(1, Math.ceil(raw))
  }
}
