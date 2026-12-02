# Pen notes and e-ink in Noteriv

**Design proposal · December 2026**

Noteriv should open to a page the user can write on immediately. The handwriting is the note. Recognition can make it searchable later, and the user can deliberately bring a sentence into Markdown when they need editable text. A notebook, a daily Markdown note and a sketch from a meeting should all be findable in the same vault.

[Open the interaction prototype](./prototype.html). Download the HTML and open it in a browser. Try **Quick pen note**, **Write with pen** in the daily note and **Convert selection** in the pen note. The prototype accepts pointer strokes and uses example text for recognition. Drafts live in the browser tab for the current session.

## What to take from the alternatives

This review uses published product documentation and examples. Features and terminology vary with device and firmware.

| Reference | Documented workflow | Design implication for Noteriv |
| --- | --- | --- |
| BOOX Notes | A dockable toolbar serves pen tools, lasso, layers and templates. A page can link to another note or page. The app offers handwriting search, conversion and a manual display refresh. | Use a full page for long sessions. Give links and page navigation first-class controls, and put the toolbar opposite the writing hand. Keep templates and layers behind secondary controls. [BOOX Handwritten Notes](https://help.boox.com/653d4/52c63/6ee8e) |
| BOOX Notes | A lasso selection can become a tag. Recognition can suggest the tag name, which takes the reader back to the marked content. | Store an anchor for the selected passage. Use it for search results and backlinks, even when recognition is unavailable. [BOOX Tag System](https://help.boox.com/fa5fa/4d151/26d8e) |
| Samsung Notes and Samsung Keyboard | Samsung Notes lets the user choose which handwriting to convert or copy. Samsung Keyboard also has a lower-screen writing panel that shows the converted text above it. | Give a notebook its own canvas. Use a dock in place of the keyboard for short insertions into an existing document. [Samsung handwriting controls](https://www.samsung.com/us/support/answer/ANS10003634/) · [Samsung Notes productivity guide](https://insights.samsung.com/2025/03/27/10-tips-for-increased-productivity-with-samsung-notes/) |
| Samsung Notes | Screen off memo starts capture from the pen on supported Galaxy hardware. Samsung Notes can also annotate and export imported PDFs. | Put **Quick pen note** one action away. Use system shortcuts where available, and give PDF markup its own entry point using the same pen tools. [Samsung Screen off memo](https://www.samsung.com/us/support/answer/ANS10002955/) · [Samsung PDF workflow](https://www.samsung.com/us/support/answer/ANS10002404/) |
| Supernote | Handwritten passages can be promoted to headings, keywords or starred entries used for navigation. | Let the user turn a lasso selection into a named section, link or follow-up. Organisation should work offline without a transcript. [Supernote headings, keywords and stars](https://support.supernote.com/1759244-using-titles-keywords-and-stars) |

A transcription-first design suits a sentence and interrupts a meeting. A notebook-only design makes a quick Markdown insertion awkward. Freeform infinite canvases suit large diagrams. A paged default offers a stable place to resume writing, a page to link to and a predictable PDF export. Use two writing surfaces with one document model. Consider an infinite canvas as a separate template after page-based writing is reliable.

## 1. Capture before choosing a folder

1. **Quick pen note** opens a blank page from Home, the command palette or an OS shortcut where supported. The first stroke creates a draft. The first page uses the last-used pen and template, with a ruled page as the initial default.
2. Save strokes continuously to the last unlocked vault’s **Inbox**. If no vault is available, keep the draft on the device and ask where to file it later.
3. **Done** returns to the previous context. **File…** lets the user name, move or link the note to today’s daily note. The untitled draft remains findable by date, page preview and later by recognized words.
4. Device-specific pen shortcuts are accelerators. A lock-screen entry requires platform support and opt-in. Locked-vault content stays hidden. Require an unlocked session before filing into that vault.

## 2. Write a full pen note

- **Write** is the default for a new pen note. The page fills the space. A compact edge rail shows **Pen**, **Highlighter**, **Eraser**, **Lasso** and **Undo**. Tap the selected pen for width and colour. Use touch targets of at least 48 dp and visible selected states in grayscale. Let the user dock the rail on either side.
- The stylus writes. A single finger scrolls, and two fingers pan or zoom. Suppress navigation and mode-changing gestures during a live stroke. Lasso is an explicit tool. Automatic shape cleanup and scribble-to-erase are opt-in and reversible.
- **Pages** opens thumbnails on demand. New pages inherit the template. Reordering or moving a page preserves its ID and all links to it.
- **Read** mode lets the user tap links and marked regions once to open them. In **Write**, a long press on a link offers **Open link** without changing the drawing tool. In Markdown Live Preview, a tap on a rendered link navigates while a tap on surrounding text edits.
- Lasso a region and choose **Convert selection**. Show the original ink and editable candidate text together. The user can **Copy**, **Insert in Markdown** or make the selection a **Heading**, **Link** or **Task**. Preserve the source strokes, and make the resulting action undoable. Search hits and backlinks land on the exact area.
- Imported PDF pages use the same pen rail. Keep annotations in an editable layer tied to the original page. Export a flattened PDF on request. Share pen notes as PDF or page images, or archive editable ink with the Markdown companion.

## 3. Use the pen instead of the keyboard

In a Markdown note, place the cursor or select text and tap **Write with pen**. Dismiss the keyboard and show the note above a steady writing dock, roughly half of the available height on a portrait tablet. Scroll the insertion position into view once. Give phones a larger share of the viewport when needed. Let users expand the dock. In landscape it can sit beside the note.

| State | What the user sees and can do |
| --- | --- |
| Writing | A ruled area, Undo, Clear and **Recognize**. The insertion cursor or selection remains visible above. Keep the writing area stationary during a stroke. |
| Reviewing | The candidate replaces the lower controls or appears beside the ink on a wide display. **Insert** or **Replace selection** commits one undoable edit. **Back to ink** restores the same strokes. |
| Sketching | **Keep as ink** adds a linked, editable sketch block at the saved target. This works offline without a model. |
| Missing model or recognition failure | Preserve the ink. Offer **Retry**, a language picker and **Keep as ink**. **Close** parks the draft for that note. |
| Note changes while writing | Relocate the target with its block and surrounding text if the match is unambiguous. Otherwise keep the draft and offer **Choose insertion point** or **Save as pen note**. |

Default to explicit recognition and insertion. Optional continuous recognition can suggest draft text during pauses. Start with Bokmål, Nynorsk and English in the language picker, with a per-note override. Keep recognition local by default and let users download language support ahead of an offline session.

## 4. Make ink useful in the vault

A pen note has a readable Markdown companion with a title when available, human-authored text and links to pages. Store versioned vector strokes with stable IDs, page coordinates, timestamps and available pressure or tilt. Generate a static preview ordinary Markdown readers can show. Keep original PDFs and images immutable. Share the page model between notebooks, inline sketches and PDF annotation layers.

Search indexes the whole vault. Results show the note title, page, recognized snippet or manually named section, and a crop of the original ink where possible. Opening a result jumps to the original ink. Automatic transcripts are a derived index keyed to page revision and language. Never overwrite user-corrected text on reindex. Links target page and region IDs, with a path fallback. Desktop should support reading, linking, copying a transcript and filing pen notes.

Persist strokes in local checkpoints with atomic publication of valid page revisions. Sync runs outside the writing path. Changes on different pages can merge. If two versions of a page cannot merge without losing edits or erasures, keep both revisions and surface the conflict in the vault Inbox. After a crash, reopen the last active page with its saved strokes.

## How to make it feel native on e-ink

| Interaction | Display policy |
| --- | --- |
| Pen down and moving | Present the active stroke in a native layer with minimal buffering. Restrict refresh to the ink region. Defer layout, OCR, sync, thumbnails and full refresh. |
| Pen up | Commit measured samples to the page. Reconcile the fast preview with the durable renderer without a flash or duplicate stroke. |
| Page turn, idle reading or settled scroll | Use a text-quality refresh where supported. In e-ink mode, prefer discrete page turns, solid surfaces, sharp outlines and immediate toolbar states. |
| Accumulated ghosting | Offer **Full display refresh** in the tool overflow and command palette. Schedule automatic full refresh only with the pen up. |
| Other Android tablets | Use Android’s low-latency drawing path where supported. Fall back to incremental native rendering and keep the same document model. |

Test a scoped BOOX TouchHelper region with hardware ink rendering. Validate that it presents ink with the pen still down before promoting it to the default. Compare it with regional native rendering on the same device and choose the measured winner per firmware. The native layer owns sampling, transient strokes, pressure, erasing and palm rejection. Only one input stream supplies each stroke. If the SDK stalls, preserve confirmed ink and switch to ordinary Android input at a stroke boundary where possible. Show the active path in diagnostics. Keep predicted points in the transient preview, and reconcile them with measured points before persisting. [Onyx Pen SDK](https://github.com/onyx-intl/OnyxAndroidDemo/blob/master/doc/Onyx-Pen-SDK.md) · [Onyx display modes](https://github.com/onyx-intl/OnyxAndroidDemo/blob/master/doc/EPD-Screen-Update.md) · [Android stylus rendering](https://developer.android.com/codelabs/large-screens/advanced-stylus-support) · [Android palm rejection](https://developer.android.com/develop/adaptive-apps/cookbook/stylus-palm-rejection)

## Acceptance and build order

1. **Prove the pen on hardware.** Compare BOOX Notes and Noteriv on the same Tab Ultra C with the same firmware, pen, app refresh profile and line width. Use high-speed video at 240 fps or higher. Measure contact to first visible ink and how far ink trails the tip during repeatable strokes. Report P50/P95 and missed or duplicated strokes over at least 30 strokes per mode. Proposed release gate is median latency within 15 ms and P95 within 25 ms of BOOX Notes, with zero missed or duplicated strokes in the comparison run. Run a separate long handwriting test with the palm resting, and repeat after rotation and sleep. Check Android fallback on an S Pen-capable device.
2. **Deliver capture and persistence.** Ship a locally saved pen note, Inbox, pages, the minimal toolbar and recovery. Quick capture reaches a writable surface in one action, with a proposed warm-launch P95 under one second. Test offline capture, force-stop after pen-up and returning to the same page.
3. **Connect it to the vault.** Deliver the Markdown dock, editable inline ink, section anchors, search and explicit conversion. Test opening a wiki-link in Live Preview without editing, confirming an insertion after a sync, and jumping from a search result to the matching strokes.
4. **Expand document workflows.** Add PDF markup, import/export and cross-device editing once recovery and conflict handling pass on real vaults.

Review a two-minute sketch, a ten-minute handwritten meeting note and a mixed Markdown note. Have a user capture each, find it again without knowing the file name, and turn one selected handwritten action into a linked Markdown task without disturbing the page.
