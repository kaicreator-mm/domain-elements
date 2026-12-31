# UI elements · Browser + headless

chatPage requires {messages,query}. Pass an empty string for no filter. Direct calls reject extra top-level keys but strip private message fields. The CLI rejects extra message fields too. mountCollection requires initial.columns even for an empty host. Start with signature.exampleInputs.initial. Updates with a page require columns. Missing columns fail PAGE before rendering. Null or absent page clears the host. Always destroy the handle.

For layeredLayout supply dense arrays of nonblank ids (up to 256 UTF-16 units), positive finite dimensions, finite nonnegative gap, and right or down direction. Check invalid-layers and invalid-options. For import entries marked requiresHost, bind authorized resources explicitly.
Use ui.chat.page, ui.dag.page and ui.list.page with de describe for the exact JSON model. In a browser import mountChat, mountDag, mountList from @kaicreator/de-ui/browser. Use a dedicated div per view, call destroy on unmount. Shadow DOM isolates styles. Supply --de-accent and --de-height via the host. Labels in this release are Chinese.

For de contract use usage.example for JSON operations. listPage requires a nonempty sort key to be in columns. layeredLayout accepts arrays of node ids per layer and returns a Map keyed by id; each value is an object {x,y,width,height}, not a tuple. Invalid layer arrays throw coded invalid-layers. Read points with get(id). In a browser map the exact package subpaths before import, bind a dedicated container, subscribe once and dispose listeners on destroy.

- mountChat(div,{title,messages,onSend}) searches locally. onSend(text,{signal}) must resolve to a nonempty batch of committed {id,role,text} messages with unique IDs. Missing callback means read only. Own persistence, retries, request IDs and transport outside the UI. update(messages) replaces history, returning false while sending.
- mountDag(div,{title,tasks,onSelect}) renders layered dependencies with task selection. update(tasks) replaces the graph. Normalize unresolved or cross-version edges before calling. No mutation of task state. Intended for small and medium graphs.
- mountList(div,{title,columns,labels,rows,size,onOpen}) searches visible columns, sorts and pages locally. Use distinct string row IDs. update(rows) preserves filter and clamps page. Provide only fields the viewer may read. No server query.
- For React, mount inside useEffect on a ref, keep the returned handle, use update for data and destroy in cleanup. Do not bind HTML from a model.

## R5 message components
Use @kaicreator/de-ui/messages for mountMessages, mountForm, messageStore and
elementRegistry. mountChat stays text-only. Register trusted renderers locally.
Use one conversation per mount. Deliver committed v1 messages through update or
subscribe, resume after cursor(), destroy on switch. Do not trust a browser
receipt for authorization. No channel.send means read-only.

R5.1: mountEditor is independently reusable. Check view.isDirty() before
confirming, replacing a card or switching instances. Supply after when mounting
a new history window. Keep pending requests across reloads in the host.
messageStore.merge returns only newly accepted messages in sequence order;
call messages() for the full merged window. Duplicate IDs are idempotent only
when canonical content is identical. Conflicting IDs/sequences fail CONFLICT
and the total unique window is capped at 5000 messages with WINDOW_FULL.

## R10.5 Progress

Import mountProgress from @kaicreator/de-ui/progress. Use a dedicated host.
Call update(runId,{label,status,value}) with a new id for each run. Omit value
for indeterminate progress, otherwise supply a fraction from 0 to 1. Status is
running, completed, failed or cancelled. Optional subscribe(id,emit) must return
a disposer. cancel(id) requests cancellation, the host confirms the terminal
snapshot. Signal a failed cancellation by throwing or returning a rejected
Promise; onFailure(id) then enables a retry. A fulfilled return only records
the request, not cancellation. subscribe must return its disposer successfully;
registration failures and non-function disposers are Host contract violations.
Route failures through onFailure(id). Always destroy() on unmount. In contract
callbacks, direction=host-option marks subscribe/cancel/onFailure as options;
direction=subscribe-argument marks emit as the callback supplied by the mount
to the host's subscribe function. unsubscribe is the returned disposer and
host-result remains owned by the host. Native ESM requires the core fields
import map shown in examples/r105.

## R11.1 Collection updates

mountCollection.update accepts the same view model used by the mount, with
optional page plus columns/labels/local and the runtime selection/count/back
fields. When page is present, columns is required. selection marks a row ID,
filteredCount and authorizedCount are non-negative safe integers, and back
entries carry cursor/focus/scroll. Invalid pages fail PAGE; disposed updates
return disposed. mountGraph and mountTaskDag update reuse their full initial
graph-model fields rather than a bare type name.

## Public entries (generated by tools/r108.mjs)

Use inspect for aliases and full contracts. Only json-sync supports de run. Optional dependencies end in ?. Host policy controls effects.

V01 evidence covers CLI examples, direct consumer calls, browser fixtures (DOM), or export checks only (import). A dash means no declared reference. All entries remain alpha.

| ID | Import / symbol | V01 | Use | Input → output | Runtime / direct effects | Requires |
|---|---|---|---|---|---|---|
| ui.chat.page | @kaicreator/de-ui · chatPage | CLI | json-sync | chat-query-v1@1 → chat-view-v1@1 | node / – | – |
| ui.dag.page | @kaicreator/de-ui · dagPage | CLI | json-sync | task-graph-v1@1 → dag-view-v1@1 | node / – | – |
| ui.list.page | @kaicreator/de-ui · listPage | CLI | json-sync | list-query-v1@1 → list-view-v1@1 | node / – | – |
| ui.graph.mountGraph | @kaicreator/de-ui/graph · mountGraph | import | mount | ui.graph.mountGraph.args@1 → graph-view@1 | browser / dom, host-callback | – |
| ui.graph.renderers | @kaicreator/de-ui/graph · renderers | import | factory | ui.graph.renderers.args@1 → graph-renderers@1 | portable / host-callback | – |
| ui.graph.layeredLayout | @kaicreator/de-ui/graph · layeredLayout | import | factory | ui.graph.layeredLayout.args@1 → layout-map@1 | portable / host-callback | – |
| ui.graph-editor.draftJournal | @kaicreator/de-ui/graph-editor · draftJournal | import | factory | ui.graph-editor.draftJournal.args@1 → draft-journal@1 | portable / host-callback | – |
| ui.graph-editor.mountGraphEditor | @kaicreator/de-ui/graph-editor · mountGraphEditor | import | mount | ui.graph-editor.mountGraphEditor.args@1 → mount-handle@1 | browser / dom, host-callback | – |
| ui.task-dag.mountTaskDag | @kaicreator/de-ui/task-dag · mountTaskDag | import | mount | ui.task-dag.mountTaskDag.args@1 → graph-view@1 | browser / dom, host-callback | ui.graph.mountGraph@1 |
| ui.task-dag.mountReview | @kaicreator/de-ui/task-dag · mountReview | import | mount | ui.task-dag.mountReview.args@1 → mount-handle@1 | browser / dom, host-callback | – |
| ui.task-dag.registerDagCard | @kaicreator/de-ui/task-dag · registerDagCard | import | mount | ui.task-dag.registerDagCard.args@1 → element-registry@1 | browser / dom, host-callback | ui.registry@1 |
| ui.editor | @kaicreator/de-ui/messages · mountEditor | import | mount | ui.editor.args@1 → editor-handle@1 | browser / dom, host-callback | – |
| ui.messages | @kaicreator/de-ui/messages · mountMessages | import | mount | ui.messages.args@1 → messages-view@1 | browser / dom, host-callback | – |
| ui.form | @kaicreator/de-ui/messages · mountForm | import | mount | ui.form.args@1 → form-view@1 | browser / dom, host-callback | – |
| ui.registry | @kaicreator/de-ui/messages · elementRegistry | import | factory | ui.registry.args@1 → element-registry@1 | browser / dom, host-callback | – |
| ui.history | @kaicreator/de-ui/messages · messageStore | import | factory | ui.history.args@1 → message-window@1 | portable / host-callback | – |
| ui.form.mountFields | @kaicreator/de-ui/form · mountFields | DOM | mount | ui.form.mountFields.args@1 → fields-view@1 | browser / dom, host-callback | – |
| ui.form.fieldRegistry | @kaicreator/de-ui/form · fieldRegistry | DOM | factory | ui.form.fieldRegistry.args@1 → field-registry@1 | portable / host-callback | – |
| ui.editor.mountDraftEditor | @kaicreator/de-ui/editor · mountDraftEditor | import | mount | ui.editor.mountDraftEditor.args@1 → draft-view@1 | browser / dom, host-callback | – |
| ui.collection.collection | @kaicreator/de-ui/collection · collection | import | factory | ui.collection.collection.args@1 → collection-controller@1 | portable / – | – |
| ui.collection.mountCollection | @kaicreator/de-ui/collection · mountCollection | import | mount | ui.collection.mountCollection.args@1 → collection-view@1 | browser / dom, host-callback | – |
| ui.lifecycle.controlledMount | @kaicreator/de-ui/lifecycle · controlledMount | import | mount | ui.lifecycle.controlledMount.args@1 → controlled-view@1 | browser / dom, host-callback | – |
| ui.progress.mountProgress | @kaicreator/de-ui/progress · mountProgress | DOM | mount | ui.progress.mountProgress.args@1 → progress-view@1 | browser / dom, host-callback | – |
