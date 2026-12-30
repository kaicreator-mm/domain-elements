export declare class VersionRegistryElement<T> {
  constructor(entries: readonly {scope: string; version: string; value: T}[])
  versions(scope: string): string[]
  get(scope: string, version: string): T | undefined
}
