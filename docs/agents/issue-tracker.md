# Issue tracker: Local Markdown

Issues and specs live as Markdown files under `.scratch/`.

## Conventions

- One directory per feature: `.scratch/<feature-slug>/`.
- Save the feature spec as `.scratch/<feature-slug>/spec.md`.
- Save each implementation ticket as `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`. Use one file per ticket.
- Record triage state on a `Status:` line near the top of each issue. Use the strings in [Triage labels](triage-labels.md).
- Append comments and conversation history under `## Comments` at the bottom of the issue file.

## When a skill says "publish to the issue tracker"

Write the spec or ticket at its path above. Create the containing directory if needed.

## When a skill says "fetch the relevant ticket"

Read the referenced file. Resolve a ticket number inside its feature directory; if multiple features match, ask which one.

## Wayfinding operations

`/wayfinder` uses one map file and one child file per ticket:

- Map: `.scratch/<effort>/map.md`, with Notes, Decisions-so-far, and Fog sections.
- Children: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body and `Type: research`, `prototype`, `grilling`, or `task` near the top.
- Blocking: record sibling ticket numbers as `Blocked by: NN, NN`. A ticket is unblocked when all listed blockers are resolved.
- Frontier: choose the lowest-numbered open, unblocked, unclaimed child.
- Claim: write `Status: claimed` before starting work.
- Resolve: append the answer under `## Answer`, set `Status: resolved`, and append a note with a link to the answer in the map's Decisions-so-far section.
