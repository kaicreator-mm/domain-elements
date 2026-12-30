// Build a complete index off to the side. Publication and status policy belong to the Host.
export class VersionRegistryElement {
  #scopes = new Map()
  constructor(entries) {
    if (!Array.isArray(entries)) throw new TypeError('EXPECTED_ENTRIES')
    for (const entry of entries) {
      const {scope, version, value} = entry ?? {}
      if (typeof scope !== 'string' || !scope.trim() ||
          typeof version !== 'string' || !version.trim() || value === undefined)
        throw new TypeError('INVALID_VERSION_ENTRY')
      const versions = this.#scopes.get(scope) ?? new Map()
      if (versions.has(version)) throw new TypeError('DUPLICATE_VERSION')
      versions.set(version, structuredClone(value))
      this.#scopes.set(scope, versions)
    }
  }
  versions(scope) {
    return Array.from(this.#scopes.get(scope)?.keys() ?? [])
  }
  get(scope, version) {
    return structuredClone(this.#scopes.get(scope)?.get(version))
  }
}
