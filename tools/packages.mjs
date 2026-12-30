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
  },
  {"directory":"ui","package":"@kaicreator/de-ui","domain":"ui","manifest":"elements.json","exports":["chatPage","dagPage","listPage"]},
  {"directory":"core","package":"@kaicreator/de-core","domain":"core","manifest":"elements.json","exports":["canonicalRowJson","reconcileDraft"]},
  {"directory":"agent","package":"@kaicreator/de-agent","domain":"agent","manifest":"elements.json","exports":["selectModel","parseReply","fitHistory"]},
  {"directory":"exchange","package":"@kaicreator/de-exchange","domain":"exchange","domains":["storage","artifact","agent"],"manifest":"elements.json","exports":["rclone","manifest","exchange","handoffPackage"]}
]

// Optional Node adapters ship in the offline suite, outside the CLI execution whitelist.
export const HOST_SOURCES=['executor','file','artifact','git','net','job'].map(directory=>({
  directory,package:'@kaicreator/de-'+directory
}))
