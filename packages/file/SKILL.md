---
name: de-file
description: Read, create, copy and verify binary files across local and rclone endpoints.
---

Discover with de inspect file. Import local, rclone, stat, list, read, write, copy, hash or verify from @kaicreator/de-file.
Pass the Host's Map of providers and {endpoint,path}. Use relative paths. Only list accepts the empty root.
Read returns an async byte iterable. Write adds data (Uint8Array or async byte iterable). Create only, no overwrite.
Copy takes {source,target} references, streams files and verifies destination bytes. Hash returns hex SHA-256. Verify adds sha256 and returns boolean.
Use trusted stable local directories with existing parents. Host binds the absolute rclone executable and a scoped alias of at least two characters (one-letter names are drive-ambiguous on Windows). Relative paths reject Windows-invalid characters, controls, reserved names and overlong segments; missing local reads/lists and missing write parents use NOT_FOUND.
Rclone stages privately, defaults to 100 MiB per file and 100 list entries. Timeout/cancel allows up to one second for child settlement before staging cleanup. Errors after upload require checking the destination before retrying.
The optional workflow export needs DomainHarness 0.11.11. Supply consume for stream reads.
