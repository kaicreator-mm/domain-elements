# Agent functions
Import from @kaicreator/de-agent. Inspect examples through de describe. Pure functions only.
- agent.llm.route selects the first usable profile in supplied preference order. Never falls back from a pin. Pass only public profile facts, no credentials. Recheck policy in the Host before any request.
- agent.llm.fields parses an exact flat string record, optionally in a JSON fence. Reject duplicates and extra fields. No tool execution or nested objects.
- agent.context.window keeps a suffix of complete turns. Supply measured costs including delimiters. Reserve tokens for the system prompt, current input and output. It is not a tokenizer.
