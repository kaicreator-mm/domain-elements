---
name: de-net
description: Make bounded HTTP requests or stream bytes from a single Host-bound origin.
---

Use de inspect net.http. Import request and stream from @kaicreator/de-net.
Pass host = {origin,methods,headers,maxBytes,timeoutMs} and {path,method,body}, then optional AbortSignal.
Use a trusted origin without a path. GET only by default. Host controls methods and headers. Restrict authorized paths and credentials in the Host.
Check status and ok even for a resolved call. No redirect following or retries. Response headers can be sensitive.
Request returns Buffer body. Consume stream.body exactly once or call cancel before consumption. Treat partial reads and network failures as inconclusive.
