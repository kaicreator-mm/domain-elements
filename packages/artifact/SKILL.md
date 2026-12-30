---
name: de-artifact
description: Pin and check versioned artifacts using R4 manifests and R8 file providers.
---

Discover with de inspect artifact. Import create, inspect, resolve and verify from @kaicreator/de-artifact.
Bind host = {endpoints,endpoint,lookup,limits}. The lookup function takes a canonical SHA-256 and returns a v1 or v2 manifest or null.
Create with {header,files:[{path,kind}]}. Default header is the existing R4 exchange header with source repository, commit and tree.
Persist the returned manifest and pin its ref separately. Inspect checks metadata only. Resolve requires an exact ref.
Verify with {manifest,ref} reads all listed files. Check verified before consuming. A digest from an untrusted manifest alone cannot authorize delivery.

For non-Git files, use explicit schema domain-artifact/v2. Keep packageId,
direction, peer and handoffId. Use scope {projectId,versionId} and source
{kind,id,version}. Kinds are file, document, dataset and media. Pin the ref
outside the manifest. Do not send v2 to R4 exchange or infer it from missing
Git fields. Source metadata is provided by the Host, not an attestation.
