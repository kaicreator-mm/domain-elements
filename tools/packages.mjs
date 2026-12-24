// Explicit build-time package sources. No catalog or search result can choose a
// module path: bindings remain handwritten and this list is edited deliberately.
export const PACKAGE_SOURCES = [
  {
    directory:'data',
    package:'@kaicreator/de-data',
    domain:'data',
    manifest:'elements.json',
    exports:['deduplicate','nonempty','normalize','deduplicatePairs']
  },
  {
    directory:'engineering',
    package:'@kaicreator/de-engineering',
    domain:'engineering',
    manifest:'elements.json',
    exports:['selectCounterexamples','selectBoundaries']
  }
]
