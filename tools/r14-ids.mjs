// Explicit R14 additive descriptors. Historical R10-R12 counts and hashes are
// checked after removing exactly this set; no legacy ID is rewritten.
export const R14_IDS=Object.freeze([
  'core.router.planRoutes',
  'core.task-policy.guardTransition',
  'core.proposal.reduceProposal',
  'core.task-memory.planMemory',
  'core.task-template.validateTemplate',
  'data.task-view.assessData'
])
export const R14_ID_SET=new Set(R14_IDS)
