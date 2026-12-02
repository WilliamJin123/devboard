---
title: "Content-addressed media: sha256 of the encoded mp4 names it; a source-hash alias skips re-encodes"
covers: [app/src/server/media.ts, app/frontend/src/Media.tsx]
verified: b73c19f
---
## In one line

An upload streams to disk while hashed. ffmpeg encodes it with fixed flags; the output's sha256 names the file. A board element links `/media/<sha>.mp4`; the bytes stay out of the scene.

## The pattern

Content-addressable storage: the name is the hash of the bytes, so a name never changes meaning and caches forever. Reference: [Git, objects](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects).

## How it works here

1. **Upload.** `POST /api/media`, raw body ≤1 GB. Streamed to `.tmp-<uuid>.in` and hashed on the way; never held in memory.
2. **Alias.** `src/<source sha>` holds the output sha. A hit returns the known entry; no encode.
3. **Queue.** `serial()` chains jobs on one promise: one ffmpeg at a time.
4. **Encode.** H.264 `-preset slow -crf 26`, width ≤720 px, AAC 96k, `-map_metadata -1`, `+bitexact`, `+faststart` (moov atom first, so play starts before the download ends). Same source and same ffmpeg → same bytes.
5. **Name.** sha256 of the output → `<sha>.mp4`. Poster = a frame 0.3 s from the end, `<sha>.jpg`. ffprobe gives size and length.
6. **Commit.** `<sha>.json` is written last; its presence marks a complete entry. Then the alias.
7. **Serve.** `express.static` on `/media`: Range requests, `immutable`, max-age 365 days.
8. **Play.** The element is an `embeddable` with `link: /media/<sha>.mp4`. `preload="none"`, muted, `playsInline`. It plays only while on screen.
9. **On screen.** Computed from Excalidraw's `scrollX`, `scrollY` and `zoom`: IntersectionObserver never fires inside its transformed layer on iPad.

## Edge cases

- **Two sources, one output.** The second finds `<sha>.json`, drops its temp file and only adds an alias.
- **Crash mid-encode.** No `.json`, so no entry; the temp file is removed in `finally`.
- **ffmpeg upgrade.** New bytes, new sha; the old alias still points at the old file.
- **Low Power Mode.** iOS blocks autoplay; the poster shows until a tap.
- **Headless render.** Exports draw each video as its poster image.

## Used by

<!-- used-by: made by record.mjs --write; do not edit -->
- [Videos: content-addressed media store, linked from an embeddable](../decisions/2026-11-02-content-addressed-media.md)
<!-- /used-by -->
