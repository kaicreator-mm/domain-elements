# UI elements · Browser + headless
Use ui.chat.page, ui.dag.page and ui.list.page with de describe for the exact JSON model. In a browser import mountChat, mountDag, mountList from @kaicreator/de-ui/browser. Use a dedicated div per view, call destroy on unmount. Shadow DOM isolates styles. Supply --de-accent and --de-height via the host. Labels in this release are Chinese.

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
Route failures through onFailure(id). Always destroy() on unmount.
Native ESM requires the core fields import map shown in examples/r105.
