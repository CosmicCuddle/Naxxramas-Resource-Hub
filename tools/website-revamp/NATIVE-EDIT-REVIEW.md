# Native website edits — controlled Easy Save review

**Development procedure; not yet authorised for live editing.** The optimised
site and its journal are currently accepted at the sequence-two baseline.
Do not push the old Easy Save package directly to main.

## Owner workflow after the review tooling has passed validation

1. Open Admin from the Resource Hub home page. Make the agreed ordinary
   native website data edit and use Easy Save to download its existing ZIP.
2. Keep the original ZIP privately. Do not extract it over the public
   repository, follow its old direct-push instructions, or publish it.
3. Supply the unchanged ZIP for private review. If the attachment size
   is unsupported, use an agreed private transfer route instead.
4. Review the exact proposed native and optimised changes before approving
   a separate publication. No change is published merely by saving a ZIP.

The initial supported scope is ordinary main Admin data changes with their
required source mirrors. Direct Patch Notes changes, Optional Patches,
guide markup edits and arbitrary infrastructure changes are separate review
types, not automatically accepted by this intake. Keep other drafts
intact if the intake refuses them.

## Maintenance review

Use the existing clean pinned v1, v3 and v4 checkouts and a private restored
journal snapshot, with the trusted head, snapshot digest and source revision
obtained independently from the active publication record. Run Node 22:

```text
node tools/naxx-patch-manager/native-zip-review.cjs "<absolute ZIP>" "<private journal directory>" "<trusted journal head>" "<trusted snapshot SHA256>" "<trusted source commit>" "<pinned v1 root>" "<pinned v3 root>" "<pinned v4 root>"
```

The CLI emits a digest-bound review summary only. The programmatic
`reviewZip` result contains the exact candidate payloads in memory for a
separately authorised private retention step. Never log or publish these
raw payloads; the original legacy native source has client-side editor
credentials. This is not a credential rotation or authentication upgrade.

The ZIP reader accepts the existing Easy Save ZIP32 format (stored or
DEFLATE), allows only the three ordinary source HTML files and the exact
generated instructions, verifies original Git blob fingerprints, checks
bounds, paths, headers, lengths and CRCs, and passes the result to the
existing native ownership and replay checks. The instructions are data,
not commands. No ZIP extraction, network access, source write or event
append is performed by review. The journal snapshot read may take its
normal transient local lock.

Before any actual publication, recheck the current main ref, retained
candidate bytes, exact owner approval, rollback requirements and trusted
journal head. Verify the actual deployed direct successor and live bytes
before retaining a native-source-sync event. Preserve previous events,
published versions and rollback information. No Discord announcement is
generated for ordinary native editing.

The live editor still contains its legacy direct-push wording. This
document supersedes that wording for the controlled workflow; the live
editor itself is unchanged. Do not lift the editing freeze until validation
and the owner-approved private intake procedure are ready.
