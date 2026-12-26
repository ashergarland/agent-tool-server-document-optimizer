# Document Optimizer capability specification

This is an observed contract for review, not a product approval or a released dependency. It
applies to repository main at `d22e1d25c1e58f97b18685de531a2c91ec14ded0`, package
`0.0.0-development`, pipeline `1`, and representation schema `1.0`, not to an arbitrary release or
consumer pin. It follows the advisory
[Platform documentation pilot](https://github.com/ashergarland/agent-tool-platform/blob/2f49714c158fc846895ea4081b7e2891c3c6b5e0/docs/documentation-driven-development.md)
and uses the [capability example](https://github.com/ashergarland/agent-tool-server-template/blob/ea7c240097b54c395f0da9812bcf33a639d2bf28/docs/capability-specification.md)
for structure.

The Document Optimizer maintainers own these local rules and domain tests; Platform owns its shared
runtime contracts, Vision owns visual interpretation, and Doc RAG owns corpus retrieval. Rule IDs
are stable and must not be reused for a different rule. For a breaking replacement, retain the old
rule and status, assign a new ID, and link both.

**Lifecycle** is independent of evidence: `unassigned` means an observed behavior without an
established owner decision; `proposed`, `supported`, `deprecated`, and `retired` describe
owner-decided intent. All observations below are **unassigned** pending owner review. **Evidence**
is `verified` when the stated scope is directly checked, `partial` when only representative cases
are checked or a gap remains, and `missing` when no relevant check is known. All rules below have
**partial** evidence. Source and tests do not establish intent, complete format support, or
end-to-end readiness.

## Coverage map

| Surface                                            | Local rule and controlling contract                                                                                                                                            | Representative evidence and open gap                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `optimize_document`, admission, identity and cache | [DOCOPT-001](#docopt-001--admit-and-optimize-one-document); [tool definition](../src/tools/definitions.ts), [configuration schema](../schemas/local-configuration.schema.json) | [Safety](../tests/unit/safety.test.ts), [PDF](../tests/unit/pdf.test.ts), [DOCX](../tests/unit/docx.test.ts); not exhaustive parser compatibility      |
| `inspect_document`, representation and fidelity    | [DOCOPT-002](#docopt-002--inspect-the-representation); [model schema](../src/domain/model.ts)                                                                                  | [Representation](../tests/unit/representation.test.ts), PDF and DOCX fixtures; no semantic fidelity guarantee                                          |
| `get_document_outline`                             | [DOCOPT-003](#docopt-003--page-the-outline); [tool definition](../src/tools/definitions.ts)                                                                                    | [Tool flow](../tests/unit/tools.test.ts); not every offset boundary is tested                                                                          |
| `get_document_section`                             | [DOCOPT-004](#docopt-004--read-a-section-slice); [tool definition](../src/tools/definitions.ts), [model schema](../src/domain/model.ts)                                        | [DOCX fixtures](../tests/unit/docx.test.ts); provenance truncation edge not comprehensively tested                                                     |
| `get_document_table`                               | [DOCOPT-005](#docopt-005--page-a-structured-table); [tool definition](../src/tools/definitions.ts), [model schema](../src/domain/model.ts)                                     | [DOCX](../tests/unit/docx.test.ts), [tagged PDF](../tests/unit/pdf.test.ts); no general visual-table reconstruction                                    |
| `get_document_figure`, Vision and Doc RAG          | [DOCOPT-006](#docopt-006--inventory-figures-and-respect-handoff-boundaries); [tool definition](../src/tools/definitions.ts), [model schema](../src/domain/model.ts)            | [DOCX](../tests/unit/docx.test.ts), [PDF](../tests/unit/pdf.test.ts), [safety](../tests/unit/safety.test.ts); no actual Vision or Doc RAG handoff test |
| Transport, configuration, metadata and profile     | [DOCOPT-007](#docopt-007--host-and-configure-the-capability); [configuration schema](../schemas/local-configuration.schema.json), [profile](deployment-profiles.md)            | [Configuration](../tests/unit/config.test.ts), [Platform conformance](../tests/conformance/platform.test.ts); no live deployment demonstrated          |

Unless stated otherwise, examples use the repository's synthetic fixtures and refer to calls in one
running process. Invalid inputs are rejected at the tool boundary; valid-looking but unknown
document IDs return `not_found`. Retrieval requires prior successful optimization in that process.
No retrieval tool modifies the source. Document text, metadata and media are untrusted data, not
instructions.

## DOCOPT-001 — Admit and optimize one document

**Owner:** Document Optimizer maintainers. **Lifecycle:** unassigned. **Evidence:** partial.
**Revision:** base, package, pipeline and schema versions above.

`optimize_document` takes a nonempty `sourcePath` of at most 4,096 characters relative to the
configured root. The root must be usable; source reads are confined and byte-limited. Extension
must be `.pdf` or `.docx`, and the preview must contain a PDF signature in the first 1,024 bytes or
a ZIP signature for DOCX. Signature admission is not full validation. PDF parsing rejects
malformed, password-protected or unsupported documents; DOCX rejects malformed or unsafe archives
and prohibited XML entities. See [admission and cache](../src/domain/document-optimizer.ts),
[PDF parser](../src/domain/pdf.ts), [DOCX parser](../src/domain/docx.ts), and the
[filesystem boundary](../README.md#filesystem-and-security-boundary).

On success the response contains `manifest` and `cacheHit`. The document ID hashes the relative
path, source SHA-256, pipeline and capability versions; section, table and figure IDs are derived
from source order, with section title slugs. Re-reading unchanged bytes at the same path and
versions can hit the cache; a path, bytes or version change changes identity. IDs identify a
representation, not an eternal identity for content. The source is not modified: completed
packages and deduplicated raster assets are atomically placed in private lifecycle scratch and
indexed in process memory; failed partial packages are cleaned up. Cache hits still read the
source. There is one optimization worker and a bounded waiting queue.

Default limits and ceilings are in the [configuration table](../README.md#configuration) and
[schema](../schemas/local-configuration.schema.json); parser-specific ceilings also apply. When
the cache is full, an already cached document can still hit, but a new document returns
`limit_exceeded`; restart to release scratch and re-optimize. Invalid paths, unsupported formats,
signature mismatches and malformed input fail rather than becoming a successful package; use a
valid bounded local source, or a suitable raw/source tool for unsupported features. Cancellation,
timeouts, queue saturation and resource limits can also prevent completion.

| Synthetic input / context                                | Observable result                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Optimize `text.pdf` twice unchanged in one process       | Same ID; second call reports `cacheHit: true` ([test](../tests/unit/pdf.test.ts)).                                 |
| `pretend.pdf` containing plain text                      | `bad_request` for extension/signature mismatch ([test](../tests/unit/safety.test.ts)); renaming is not conversion. |
| Cache limit 1, optimize `text.pdf` then `image-only.pdf` | Second new document returns `limit_exceeded` ([test](../tests/unit/safety.test.ts)).                               |

**Gaps:** Fixtures cover representative confinement, malformed PDF/DOCX, archive hazards and
limits, not every filesystem race, parser format, queue or cleanup failure. Intent for identity and
cache lifetime remains for the owner to approve.

## DOCOPT-002 — Inspect the representation

**Owner:** Document Optimizer maintainers. **Lifecycle:** unassigned. **Evidence:** partial.
**Revision:** base, package, pipeline and schema versions above.

`inspect_document` takes a `documentId` and returns its manifest, including source identity,
metadata, processing status, extraction methods, warnings, counts, inventory, provenance and a
bounded deterministic extractive summary. The full stored package additionally has outline,
sections, tables, figures and composed Markdown; it is not returned wholesale by this tool. See
the [model schema](../src/domain/model.ts) and [representation builder](../src/domain/representation.ts).
Summary text is at most 4,000 characters, representative text 2,000, and headings and limitations
12 each. Manifest warnings are capped at 32 including a suppression marker when overflow occurs;
absence of a warning is not evidence that extraction is complete.

PDF supplies page/line provenance, metadata, bookmarks and heading clues, tagged tables when
available, and image-operation inventory. DOCX supplies structural text, headings, lists, tables
and media relationships; its page count can be a stale source property. PDF with fewer extracted
characters than `max(20, pageCount * 5)` is `needs-ocr`; an empty DOCX is
`no-extractable-text`. Neither status performs OCR. A successful `optimized` status is not a
semantic completeness guarantee. Text boxes and compatibility fallback content may be skipped with
warnings; untagged PDF visual tables are not reliable structured cells. For exact original pages
or binary fidelity, return to a raw/source tool.

| Synthetic input / context        | Observable result                                                                                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Optimize then inspect `text.pdf` | Manifest has PDF identity and extraction details, not a full-document response ([PDF test](../tests/unit/pdf.test.ts), [tool flow](../tests/unit/tools.test.ts)). |
| `image-only.pdf`                 | `needs-ocr` and warning, not OCR text ([PDF test](../tests/unit/pdf.test.ts)).                                                                                    |
| Unknown valid-shaped document ID | `not_found`; optimize the source in this process first ([tool test](../tests/unit/tools.test.ts)).                                                                |

**Gaps:** Warning overflow is unit-tested with synthetic parsed data, not every parser warning
combination. Fixture evidence cannot certify summary quality, original layout or completeness.

## DOCOPT-003 — Page the outline

**Owner:** Document Optimizer maintainers. **Lifecycle:** unassigned. **Evidence:** partial.
**Revision:** base, package, pipeline and schema versions above.

`get_document_outline` takes a document ID, `offset` (nonnegative integer, default 0), and `limit`
(1–100, default 25). It returns ordered hierarchy entries, summaries, section IDs, optional page
ranges, table and figure IDs, `total`, `truncated` and `nextOffset`. It reads the stored package;
use the returned continuation rather than assuming a complete outline. Offset equal to total
returns an empty final page; offset greater than total is `bad_request`. See the
[tool schema](../src/tools/definitions.ts) and [implementation](../src/domain/document-optimizer.ts).

| Synthetic input / context                                  | Observable result                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Optimize `figure.docx`, then call with its ID and defaults | Outline entries provide section IDs for targeted retrieval ([tool test](../tests/unit/tools.test.ts)). |
| Request `limit: 101`                                       | Tool input is rejected; use a limit of at most 100 ([schema test](../tests/unit/tools.test.ts)).       |

**Gaps:** The fixture flow does not exercise every pagination boundary or infer that a heading
hierarchy exactly reproduces source layout.

## DOCOPT-004 — Read a section slice

**Owner:** Document Optimizer maintainers. **Lifecycle:** unassigned. **Evidence:** partial.
**Revision:** base, package, pipeline and schema versions above.

`get_document_section` takes document and section IDs, `offset` (default 0) and `maxCharacters`
(2–1,000,000, default 16,000). The requested maximum is clamped to configured result characters
(default 128,000); the response reports the applied limit and whether it was clamped. Offsets and
block character ranges use JavaScript string positions; slicing avoids splitting surrogate pairs.
The response includes the section descriptor, content, total, continuation and up to 100
overlapping provenance blocks with `provenanceTruncated`. Provenance links source path and hash to
locators, heading path and, when available, PDF page or DOCX archive entry. The result is a
representation, not original bytes. Unknown section gives `not_found`; offset beyond the section
length gives `bad_request`. Continue from `nextOffset` or obtain a valid ID from the outline.
See [implementation](../src/domain/document-optimizer.ts) and [model](../src/domain/model.ts).

| Synthetic input / context                                      | Observable result                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Retrieve a section of `long-section.docx` with a small maximum | Bounded content and continuation allow further slices ([DOCX test](../tests/unit/docx.test.ts)). |
| `maxCharacters: 1`                                             | `bad_request` at the tool boundary; minimum is 2 ([tool test](../tests/unit/tools.test.ts)).     |

**Gaps:** Tests cover representative clamping and Unicode pagination, not all provenance overflow
or source layout cases. An offset at a surrogate boundary can be adjusted as reported in the result.

## DOCOPT-005 — Page a structured table

**Owner:** Document Optimizer maintainers. **Lifecycle:** unassigned. **Evidence:** partial.
**Revision:** base, package, pipeline and schema versions above.

`get_document_table` takes document and table IDs, `rowOffset` (default 0), `maxRows` (1–100,
default 25), and `format` (`structured`, `markdown`, or `csv`; default `structured`). It returns a
descriptor with extraction method, confidence, section and provenance, and either headers/rows or
rendered text. It returns continuation and `resultLimitReached` when the configured character
budget stops a page. For structured results the budget counts header and cell string lengths, not
JSON serialization overhead; rendered results are measured after rendering. Headers or the first
requested row exceeding the budget give `limit_exceeded`, not a partial row. An unknown table is
`not_found`; an offset beyond the row count is `bad_request`. Retry with a valid ID/offset or a
suitable configuration or source. See [implementation](../src/domain/document-optimizer.ts).

| Synthetic input / context               | Observable result                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `table.docx`, `table-001`, `maxRows: 1` | Headers `Setting`, `Value`; one row and `nextOffset: 1` ([DOCX test](../tests/unit/docx.test.ts)). |
| Request `maxRows: 101`                  | Input rejected; page at most 100 rows ([tool test](../tests/unit/tools.test.ts)).                  |

**Gaps:** DOCX structural cells and tagged PDF tables have fixture coverage; an untagged visual
table is not promised as cells. Not every oversized-header/first-row failure has a direct test.

## DOCOPT-006 — Inventory figures and respect handoff boundaries

**Owner:** Document Optimizer maintainers for extraction; Vision and Doc RAG maintainers for their
own capabilities. **Lifecycle:** unassigned. **Evidence:** partial. **Revision:** base, package,
pipeline and schema versions above; no Vision or Doc RAG version is asserted.

`get_document_figure` takes document and figure IDs and `includeData` (default `false`). It
returns a descriptor and `metadata-only` by default. With data requested, a verified available
asset is base64 `included`; otherwise the result is `unavailable`. DOCX can export magic-verified
PNG, JPEG, GIF or WebP under the configured figure limit (default 4 MiB, ceiling 16 MiB);
unsupported or oversized assets are inventoried without exported bytes. External relationships
are not fetched and active content is not executed. PDF image operations are inventoried, not
rendered/exported. Captions and alt text are source descriptions, not generated visual meaning.
Unknown figure is `not_found`; select an existing ID from the outline and use a raw/source tool
when bytes or a rendered page are unavailable.

Vision, not this parser, interprets diagrams, screenshots and visual layouts. Optional bytes and
metadata are a possible future handoff, not proof of Vision invocation or compatibility. Doc RAG
owns corpus ingestion and retrieval; composed Markdown and provenance are potential inputs, not a
verified ingestion, index or search integration. Routing guidance and fixture metadata do not prove
agent selection or cross-service behavior. See [guidance](../src/tools/guidance.ts),
[DOCX parser](../src/domain/docx.ts), and [PDF parser](../src/domain/pdf.ts).

| Synthetic input / context                                            | Observable result                                                                                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `figure.docx`, `figure-001`, then request data                       | Metadata shows source alt text and PNG; opt-in returns base64 bytes ([DOCX test](../tests/unit/docx.test.ts)).    |
| `large-figure.docx` with a 1,024-byte asset limit and data requested | Figure remains inventoried but data is `unavailable`, with warning ([safety test](../tests/unit/safety.test.ts)). |

**Gaps:** No live Vision, OCR, Doc RAG, rendering or corpus test is established. Owner decisions on
any future handoff protocol, compatibility and fidelity remain open.

## DOCOPT-007 — Host and configure the capability

**Owner:** Document Optimizer maintainers for capability configuration and profile; Platform
maintainers for shared hosting mechanics. **Lifecycle:** unassigned. **Evidence:** partial.
**Revision:** this base and Platform runtime/testkit `0.5.1` pins in [package.json](../package.json).

The shipped [stdio entrypoint](../src/stdio.ts) starts MCP stdio; it does not itself bind an HTTP
listener. The [public exports](../src/public.ts) expose the capability and schemas for a host.
Platform conformance constructs an application and exercises HTTP, MCP, OpenAPI and parity with
one `inspect_document` sample; that is not proof of a separately deployed HTTP service or parity
for every tool and failure. The [local profile](deployment-profiles.md) is a declaration, not live
deployment evidence.

The root is optional in configuration but must be usable for document readiness and source access.
Readiness also checks queue capacity; it does not establish parser fidelity or external services.
Use the [configuration schema](../schemas/local-configuration.schema.json) and
[runtime validation](../src/config.ts) for bounds and defaults; figure and XML limits must not
exceed the archive limit. Invalid configuration must be corrected before starting. Platform
settings are shared runtime concerns, not a separate local provider or secret requirement.

| Synthetic input / context                          | Observable result                                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valid local root and default bounded configuration | Config loads; fixture application can optimize locally ([config](../tests/unit/config.test.ts), [tool flow](../tests/unit/tools.test.ts)).                                                                       |
| No root                                            | Document readiness is not ready; configure a usable root ([safety test](../tests/unit/safety.test.ts)). A figure limit greater than the archive limit is rejected ([config test](../tests/unit/config.test.ts)). |

The [local example registry entry](../examples/central-registry-entry.json) is validated alongside
`server.json` by local Platform metadata conformance; this proves neither publishing nor
registration. It is a legacy metadata wrapper, **not** a direct submission to the standalone
[source catalog](https://github.com/ashergarland/agent-tool-server-registry/blob/6fa7d51c1b4186688255905ac7ad3f08c0f377fa/CONTRIBUTING.md),
whose owner defines its own catalog fields. That catalog is distinct from the Platform Registry.
No live catalog or Platform Registry state is asserted.

**Gaps and decisions:** Owner review is needed for all observed lifecycles and any transport,
profile or metadata compatibility promise. Shared conformance and local metadata do not prove
production readiness, live deployment, published artifacts or integrations. Existing README claims
describe intended scope; where broader wording might imply completeness or an actual handoff, the
limitations and evidence above remain explicit pending owner resolution.
