# Create your clock · implementation plan

## Available now

Open **More → Clock faces** or **Settings → Clock faces**. In Spanish, choose **Más → Esferas del reloj** or **Ajustes → Esferas del reloj**. Select a card and choose **Apply face**. The active label stays with the saved face until the change succeeds. Cancel returns to the previous panel.

Each card places the name under the same [ClockFace](../src/components/clock/clock.component.tsx) used on the desktop. Cards share a sample time of 10:08:36. Only the live clock calls `useClock`. Both use the saved time format, seconds, date, opacity and color choices. The window scale and compact size apply to the desktop. A thumbnail fills the space on its card.

| Built-in face | Dial | Type and palette |
| --- | --- | --- |
| Classic · Clásico | Original hour, minute and second markers | Montserrat Alternates and existing colors |
| Quiet · Calma | Fine circle, four cardinal dots and optional seconds dot | System sans, cream and gold |
| Terminal | Minute segments with five-minute marks | Monospace, mint and lime |
| Orbit · Órbita | Hour and minute arcs with an optional seconds arc | Montserrat Alternates, cyan and violet |

[designs.ts](../src/components/clock/designs.ts) defines version 1 of `FaceDesign`. Each entry has a stable ID, origin, name, dial, font, background and palette. [FaceLibrary](../src/components/clock/FaceLibrary.tsx) renders the collection. Settings persist `faceId` and `facePalettes` through the existing Rust settings and backup paths. Classic retains the original color fields. Missing IDs fall back to Classic. Personal designs and editing are the next milestone.

## 1. Add a personal library

- Store personal designs in a SQLite table with a unique ID, name, schema version, design JSON and modified time. Reserve built-in IDs. Use Rust-generated IDs independent of the name. Keep names as user text in either language.
- Implement list, save, rename, duplicate, activate and delete actions in Rust. Validate the model before saving or restoring. Reject unknown versions, unsupported parts, invalid colors and IDs, and empty or oversized names. Resolve the current limit of 100 palette overrides by storing personal colors on the design itself.
- Supply a single combined catalog to the library, clock and preferences. Load personal entries when opening the library and include only the active personal definition with the ordinary desktop snapshot. Do not add timers to thumbnails.
- Add **All**, **My designs** and **Favorites** filters. Confirm deletion. If deleting an active face, select Classic and clear stale overrides in the same transaction. Include designs and favorites in backup and restore, with migration tests for backups without these fields.

## 2. Build the first editor

Add **Create your clock** and **Customize a copy** in the library. Begin with the four existing dials and three font choices. Copy the resolved palette of the chosen starter. Keep a draft separate from the saved clock. Show one live preview using `ClockFace`. Offer **Undo**, **Redo**, **Reset section**, **Save as**, **Save and apply** and **Cancel**. Confirm discarding dirty edits. A successful save places the new card in My designs with its name below it. A failed save retains the draft and original active face.

## 3. Expand interchangeable pieces

| Editor section | Controls |
| --- | --- |
| Dial | None, ticks, dots, segmented ring or arcs. Adjust radius, thickness, spacing, inactive opacity and major markers. |
| Time display | Digital, analog or hybrid. Choose numerals, hand shapes, hand lengths and a dot, hand or hidden seconds indicator. |
| Typography | Bundled fonts, weight, scale, tracking and tabular digits. Preview the longest supported time before applying. |
| Palette | Separate hour, minute, second, text, date, muted marker and background colors. Offer linked accent colors and contrast warnings. |
| Background | Transparent, solid or radial gradient with opacity and optional border. |
| Information | Upper and lower slots for date, next alarm, focus time, second time zone or empty. Allow only slots supported by the selected layout. |

Add analog and hybrid displays in a later schema version. Keep existing designs visually unchanged when migrating. Bundle licensed local fonts with attribution. Accept only validated data and known rendering options. Exclude arbitrary CSS, scripts and remote assets.

## 4. Fit the editor to portrait displays

Place the preview above a scrollable list of sections in portrait windows. Collapse the preview to a small thumbnail on short windows and provide a full preview button. Use side-by-side editing only if the preview and form each have enough room. Keep Apply and Cancel accessible without covering the last field. Use the same rendering constraints in the library, editor and real clock. The normal window controls remain independent of design choices.

## 5. Verify and release

- Existing users keep their clock after migration. Draft edits, cancellation and failed imports leave the active design unchanged. Saved choices survive restart and backup restoration.
- Render every starter design in Spanish and English at 320×480, 390×844, 540×960, 720×1280, 1080×1920 and 800×600. Test 100%, 125%, 150% and 200% Windows scaling, including moving between displays with different scale factors.
- Check midnight, noon, 23:59:59, long alarm labels, an active Pomodoro, compact mode, hidden seconds and missing fonts. Hands, numerals and labels stay inside the dial. Keyboard focus and alerts stay visible.
- Verify the gallery adds no background timers, makes no network requests and leaves the Rust scheduler independent of the editor.

Use the [implementation prompt](create-your-clock-prompt.md) for the personal library and first editor.
