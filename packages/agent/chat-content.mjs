// Portable extraction shared by the network adapter and hosts that own fetch.
export class ChatContentElement {
  read(envelope, {limit = 65536, allowMissingMetadata = false} = {}) {
    function requireValue(ok, code = 'INVALID_RESPONSE') {
      if (!ok) throw Object.assign(new Error(code), {code})
    }
    requireValue(Number.isSafeInteger(limit) && limit > 0 && limit <= 65536, 'LIMIT')
    requireValue(Array.isArray(envelope?.choices) && envelope.choices.length === 1)
    const choice = envelope.choices[0]
    const omitted = (obj, key) => allowMissingMetadata === true && !Object.hasOwn(obj, key)
    requireValue(choice && typeof choice === 'object')
    requireValue(choice.finish_reason !== 'length', 'TRUNCATED')
    requireValue(choice.finish_reason === 'stop' || omitted(choice,'finish_reason'), 'INCOMPLETE')
    const msg = choice.message
    requireValue(msg && typeof msg === 'object' && (msg.role === 'assistant' || omitted(msg,'role')))
    requireValue((msg.tool_calls == null || (Array.isArray(msg.tool_calls) && !msg.tool_calls.length)) &&
      msg.function_call == null)
    requireValue(!msg.refusal, 'REFUSED')
    requireValue(typeof msg.content === 'string')
    requireValue(msg.content.length <= limit, 'LIMIT')
    return msg.content
  }
}
