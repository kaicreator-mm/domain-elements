// Framework-neutral projection for already paginated results. No cache or fetch.
function valid(scope,size) {
  if (typeof scope !== 'string' || !scope.trim() || !Number.isSafeInteger(size) ||
      size < 1 || size > 200) throw new RangeError('BAD_PAGE_SCOPE')
}
export class TablePageElement {
  change(scope, displayPage, size) {
    valid(scope,size)
    if (!Number.isSafeInteger(displayPage) || displayPage < 1) throw new RangeError('BAD_PAGE')
    return {scope,page:displayPage-1,size}
  }

  current(state,scope,size) {
    valid(scope,size)
    if (state == null || state.scope !== scope || state.size !== size) return 0
    if (!Number.isSafeInteger(state.page) || state.page < 0 ||
        state.page >= Number.MAX_SAFE_INTEGER) throw new RangeError('BAD_PAGE')
    return state.page
  }

  rows(rows,key) {
    if (!Array.isArray(rows) || typeof key !== 'function') throw new TypeError('BAD_ROWS')
    const seen = new Set()
    for (const row of rows) {
      const id = key(row)
      if (!(Number.isSafeInteger(id) || (typeof id === 'string' && id.trim())) ||
          seen.has(String(id))) throw new TypeError('BAD_ID')
      seen.add(String(id))
    }
    return rows
  }
}
