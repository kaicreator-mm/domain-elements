# Agent functions
The root entry @kaicreator/de-agent provides pure functions. Inspect examples through de describe.
- agent.llm.route selects the first usable profile in supplied preference order. Never falls back from a pin. Pass only public profile facts, no credentials. Recheck policy in the Host before any request.
- agent.llm.fields parses an exact flat string record, optionally in a JSON fence. Reject duplicates and extra fields. No tool execution or nested objects.
- agent.context.window keeps a suffix of complete turns. Supply measured costs including delimiters. Reserve tokens for the system prompt, current input and output. It is not a tokenizer.

## R10.7 Model

Import generate from @kaicreator/de-agent/model. The optional peer
@kaicreator/de-net must be installed by the Host for actual calls. Bind
{model,net,path} in trusted code with a POST-enabled Net origin, timeout,
byte limit and credential headers. Call generate(host,{prompt,schema},signal).
Use one non-null object schema in the core fields dialect. The compatible
Chat Completions endpoint must support non-streaming JSON object responses.
Only a single stopped assistant response without tools or refusal can yield a
validated value. An empty tool_calls list is inert; a non-empty list or
function_call is rejected. Missing Net binding reports NET_UNAVAILABLE, and
invalid non-cloneable input fails INVALID_REQUEST before any request. Duplicate
names are rejected after escape decoding in both the envelope and JSON content.
Never turn a rejection into a completed workflow result.
No model selection, retry or credential loading is performed by this adapter.
HTTP error bodies and responses cancelled after their headers are explicitly
closed without aggregation, so an oversized or slow error body cannot hide the
HTTP status and a cancelled response does not retain its reader. Successful
bodies remain bounded.
