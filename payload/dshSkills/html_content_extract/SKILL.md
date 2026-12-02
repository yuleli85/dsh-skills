---
name: html-content-extract
description: Extract selected chapters from an HTML document into a new file that preserves the original HTML format and styling, with optional chapter and subsection renumbering. Use when the user gives an episode HTML document and asks to keep only certain chapters, extract a chapter range, or renumber chapters before making a video.
---

# HTML Content Extract

Extract selected chapters from an HTML document and deliver a new file that keeps the original HTML format, styling and layout.

## Inspect before extracting

- Parse the source HTML first and list its chapter structure: in the user's episode-spec files each chapter is a `<section>` whose `<h2>` reads like `04 · 算法内核`, preceded by a cover block (eyebrow, `<h1>` title, intro, meta, main hook).

- The script accepts **both** heading styles: `04 · 算法内核` and `第 4 章 · 算法内核`. If a document uses some third layout, the script hard-errors with `Unparseable chapter heading` — that is the signal to inspect and extend `CHAPTER_RE`, not to guess.

- Map the user's chapter numbers to the printed numbers in the headings: "1, 4, 9" means the sections printed `01`, `04`, `09`, not the 1st, 4th and 9th sections by position.

- If the document does not use `<section>` chapters, stop and re-inspect its real structure (heading levels, container divs) and adapt the extraction to it instead of forcing this script.

- Never assume one `<section>` per chapter: a chapter may span several sections (第05期's chapter 04 is three sections — 算法内核 / 算法内核（续） / 实现）. Group sections by their printed chapter number and keep or delete the whole group together; the script does this and hard-errors on any section whose heading it cannot parse, which is the signal to re-inspect rather than guess.

## Extract by editing the original HTML

- Run `scripts/extract_chapters.py --src <source.html> --keep <n,n,n> --out <new.html>`, adding `--renumber` only when the user asks for reordering or new numbering.

- Edit the original document's DOM and delete the unwanted sections; never rebuild the content in another format unless the user explicitly asks for one. Converting these files to Word destroyed the original layout and the user rejected it as too messy.

- Never overwrite the source file. Write the result to `~/workspace/your_files/` with a name that states the source and the kept chapters.

- Keep the cover block by default; it carries the document title and episode info. If a cover meta line still mentions a removed chapter's name, say so plainly when delivering instead of silently leaving or silently deleting it.

## Renumber both levels

- With `--renumber`, kept chapters become `第 1 章 · 标题`, `第 2 章 · 标题`, … in the order the user listed them, and second-level subsection numbers are remapped to match (old chapter 4 becoming chapter 2 turns 4.1–4.10 into 2.1–2.10).

- Check subsection numbers in nested elements, not only in the heading's direct text: in these files the number sits in its own element such as `<span class="num">4.1</span>` inside the `<h3>`, and a check of the heading text alone silently changes nothing. The user caught exactly this miss once; the script's full-text match on every descendant element exists because of it.

## Verify before delivering

- Re-parse the output file and list every kept chapter heading plus every subsection heading, and confirm each removed chapter is gone as a section (a title surviving inside cover metadata text is not a kept chapter).

- Report the kept chapters with their new numbers, the subsection range after remapping, and anything left over from removed chapters that the user may want cleaned.
