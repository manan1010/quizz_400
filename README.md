# VoltPrep — GPSSB AAE Electrical 2026 Prediction Test

A premium, self-contained quiz web app for GPSSB AAE Electrical exam preparation. Pure HTML/CSS/JavaScript — no build step, no backend, no dependencies. Open `index.html` in any modern browser and it runs.

## Files

| File | Purpose |
|---|---|
| `index.html` | App structure — home/config screen, quiz screen, results screen |
| `style.css` | Full design system — dark/light themes, responsive layout, animations |
| `script.js` | All app logic — state, timer, scoring, palette, charts, gamification, export |
| `questions.js` | Question bank — 400 questions as a plain JS array (`QUESTIONS`) |
| `README.md` | This file |

## Features implemented

- **Home dashboard**: animated hero stats, streak/XP/level strip, resume-last-test
- **Test builder**: Practice vs Exam mode, Sequential vs Random order, full/50/100/20-question sets, bookmarked/wrong/unattempted filters, timer on/off, negative marking on/off, per-topic checkboxes across all 18 subjects
- **Quiz screen**: question card with topic + difficulty badges, 4-option grid with hover/click animations, keyboard shortcuts (A–D to answer, ←/→ to navigate, Enter to advance, M to mark for review, K to bookmark), countdown timer with color-coded warnings at 10/5/1 minute and auto-submit, pause/resume, live score (practice mode), question palette with government-exam-style color coding and search/jump
- **Practice mode**: instant right/wrong feedback with explanation text per question
- **Exam mode**: answers hidden until submission
- **Results dashboard**: animated accuracy ring, pass/fail badge, stat grid (correct/wrong/skipped/score/time/avg time/XP), donut chart + topic-wise bar chart, auto-generated performance insights (weak/strong topics), full question-by-question review with filters, retake (full/wrong/bookmarked), export wrong questions (.txt) and print-to-PDF
- **Persistence** (localStorage): theme, sound preference, bookmarks, wrong-answer set, in-progress session (resumable), score history, XP/level/streak
- **Gamification**: streak counter, XP + leveling, confetti at ≥85% accuracy
- **Accessibility**: full keyboard navigation, visible focus states, settings panel for reduced-motion and font size

## A note on the source data

This app is built from a 400-question PDF you supplied. Two things in the source material are worth knowing about:

1. **Question 140 is missing from the source PDF.** The document jumps from Q139 (Probability) straight to the "Reasoning (Q141–Q160)" section header — Q140 was never in the file. Rather than inventing a question that wasn't in your material, it's flagged internally and excluded from every quiz mode, so live tests run on the 399 real questions. If you have the original source for Q140, send it and it can be added.
2. **Question 260's answer line was missing** from the source (the question and all 4 options were present, but no "✅ Answer:" line followed). The answer key fills in **B. Buchholz Relay**, since that's the standard, unambiguous correct answer for "which protection is used only for oil-immersed transformers" — this is a well-established electrical engineering fact, not a guess, but it's worth double-checking against your answer key if you have one.

Everything else — including the Gujarati-language grammar questions (Q61–Q90, Q165–Q168), which needed to be re-transcribed by hand from the page images because the PDF's Gujarati font had a broken character map that scrambled text extraction — has been verified against the original document.

## Customizing further

- To add/edit/remove questions, edit the `QUESTIONS` array in `questions.js`. Each entry needs `id`, `question`, `options` (A–D), `answer` (letter), `topic`, `subtopic`, `difficulty`, and `explanation` (optional).
- Topic-to-question-range assignment lives in `build` tooling that generated this file; for hand-edits, just changing the `topic` field per question is enough — the home screen's topic chips and stats are all derived from the data at runtime.
