# FaceAttend: Project Guide (Viva / Interview Preparation)

This folder explains the FaceAttend project in simple English so you can present it and answer questions confidently. Everything here is based on the **real code** in this repository. Where the code differs from the original design document, the guide describes the code.

## Files in this folder

| File | What it gives you | Time to read |
|---|---|---|
| `01-project-overview.md` | What the project is, problem, goals, users, features, tech stack and why, architecture, data flow, folders | 15 min |
| `02-build-journey.md` | How it was built step by step, challenges, limitations, future roadmap | 15 min |
| `03-how-it-works.md` | Deep explanation: face pipeline, liveness, attendance rules, database, security, backup, reports, AI assistant, packaging | 30 min |
| `04-setup-and-demo.md` | How to run, build, a 2-minute demo script, troubleshooting | 10 min |
| `05-interview-questions.md` | 120+ questions with short answers, basic to advanced, topic-wise | 45 min |
| `06-quick-revision-cheatsheet.md` | One page of numbers, terms and one-liners for the last hour | 5 min |

## Suggested preparation plan (one day)

1. **Hour 1:** read `01` fully. Be able to draw the architecture diagram from memory.
2. **Hour 2:** read `02`. Learn the story: start, stack, API first, parallel frontend, backend, AI team, testing, packaging.
3. **Hours 3 to 4:** read `03` slowly, topic by topic. Focus on the face pipeline and attendance rules because most questions come from there.
4. **Hour 5:** run the demo from `04` at least twice. Practise saying the 2-minute script aloud.
5. **Hours 6 to 7:** go through `05`. Cover the answers and try to answer each question in your own words first.
6. **Last hour:** read only `06`.

## Honest points to remember

The examiner respects honesty. These are the project's real limits, and you should say them yourself before being asked:

- Liveness is a **heuristic** (texture, moire, saturation, micro-motion). A good photo or video may fool it.
- The database is **MongoDB** (the design document said SQLite).
- The frontend is **plain JSX** (the design document said TypeScript).
- The browser captures the camera and sends frames to the backend over a WebSocket. The backend never opens the camera.
- Thresholds are starting values. They must be calibrated on your own people.
- The installer is **not code-signed**, so Windows SmartScreen shows a warning.

## One-sentence pitch

"FaceAttend is an offline desktop attendance system. A person looks at the webcam, a local OpenCV pipeline (YuNet + SFace) recognises them in under a second, rules decide present, late or half day, and everything is stored encrypted on the same PC, with reports, backup and a built-in AI assistant."
