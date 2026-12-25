# Model-backed document editors

Read this when an observed field exposes `editor_type`, or when the task requires headings, code blocks or tables instead of plain text.

## Select a supported route

Use the fresh element's `actions` and `editor.operations`; DOM appearance alone does not establish model support. `fill` always replaces text with the literal `value`, including JSON-looking text. Structured changes use `browser_action(operation: "edit", edit: {...})`, never commands embedded in `value`.

- CodeMirror 5 uses its bound document and backing-form synchronization.
- EditorKit-style block models, including the Feishu/Lark implementation, require a unique runtime binding between the observed block, record and editor zone. A matching CSS class alone is insufficient. These private interfaces can change; a refused binding is unsupported, not permission to use a page script or keyboard fallback.
- Generic contenteditable hosts provide `editable-dom` evidence only. Other model-owned proxies are refused without a validated adapter.

Keep document content, naming, formatting and table shape driven by the user's task and the existing document. The adapter does not prescribe a document template.

## Structured edits

The normal profile, tab, frame, document, observation and element identities are still required. Copy the block ID from `element.editor.block_id`. Obtain complete text or table cells with `browser_observe(max_value_length: ...)`; do not construct expectations from truncated data.

| `edit.operation` | Required data | Scope |
| --- | --- | --- |
| `replace_blocks` | `expected: {block_id, text}`, `blocks` | Replace one unannotated page-level leaf with the supplied blocks, preserving sibling order |
| `remove_block` | `expected: {block_id, text}` | Remove that exact page-level leaf |
| `update_table` | `expected: {block_id, cells}`, `cells` | Target the table itself; retain row count and update its text cells |

`blocks` accepts `text`, `heading1` through `heading9`, `code` and `table`. Text and heading blocks take `text`, with optional `inline_code`. Code takes `text`, optional `language` and `wrap`. Tables take a rectangular string matrix `cells`, with optional `header_row` and `header_column`. There is no fixed column count.

`style_from` is optional and must identify a same-type block in the same container. For code it copies language/wrap unless overridden; for tables it copies header flags and column widths, with matching column count. It does not copy arbitrary rich-text or cell formatting. Omit it to use the application's block defaults.

`update_table.columns` optionally keeps an ascending, zero-based subset of existing columns; its `cells` matrix must match those columns and the original row count. Omit it to retain all columns. Unchanged cell text retains its existing formatting; changed cells receive plain text. Merged cells, multiple blocks in a cell, non-text content, locks and annotations are outside the update route. Inspect supported application controls for those cases.

For example, an observed empty leaf may be replaced with ordinary content:

```json
{
  "operation": "replace_blocks",
  "expected": {"block_id": "<observed block ID>", "text": ""},
  "blocks": [
    {"type": "heading2", "text": "Inventory"},
    {"type": "table", "cells": [["Item", "Quantity"], ["Notebook", "12"]]}
  ]
}
```

The example is an `edit` value; target identities must come from observation, not placeholders. Only use replacement/removal when it matches the authorized document change.

## Evidence and limits

A verified result confirms the selected model's readback, not server persistence. Follow the application's save behavior and inspect a fresh or reopened document before claiming a saved result. Keep that verification separate from authored document content unless the user asks for it.

The adapter bounds one edit to 65536 serialized characters, 32 replacement blocks and 1024 cells per table. Observations probe at most 32 model targets and share the normal 65536-character value budget; check truncation flags. Larger or unsupported structures must not be reported as complete.

An expected-value mismatch refuses before mutation. `EDITOR_INPUT_UNKNOWN`, a timeout or a lost reply may follow a partial change: observe again and reconcile the current document, without automatically replaying the edit. Runtime contract fixtures cover these routes; broad compatibility with arbitrary editor versions is not implied.
