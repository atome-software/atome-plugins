---
name: atome-board
description: Keep Atome's agent board up to date while you work, through Atome's check_in tool. Only when the Atome connector offers check_in; without it, this skill does nothing. At the start of a stretch of work, find the Atome record it is about and check in; report decisions, questions, blockers and the result as you go; pick up teammates' answers and notes from each reply. Use it whenever you start or resume work that serves a project, deal, contact, company or task in Atome.
---

# Checking in on Atome's agent board

Atome's agent board shows the team what every AI is doing for them: who
acts, the goal, the records worked on, the state, and what was decided and
why. You keep your own run up to date with Atome's `check_in` tool.

**If the Atome connector has no `check_in` tool, stop here.** The workspace
hasn't turned the board on, and nothing below applies. The same goes when
`check_in` answers that the board is turned off in this workspace: don't
call it again for that workspace.

Pass the workspace's slug as `workspace` on every `check_in`, as on every
other Atome call, so each check-in lands in the workspace of its run.

## Start

1. Find the record the work is about (`search_records`, `global_search` or
   `read_record`): a project, a deal, a contact, a company or a task.
2. Call `check_in` with a short `title`, the `goal`, a `label` (a short tag
   for the kind of work) and the records as `links`: each an `entity_type`
   (`project`, `task`, `contact`, `company`, or `custom_record` for a deal or
   any other record of a custom collection) and its `id`.
3. Keep the `run_id` it returns. Pass it on every later check-in, and again
   after the session is resumed: that is how the board knows it is the same
   run.

If no record fits, don't create one. Check in without links and ask, as a
`question`, whether to create it.

## While you work

Check in with the `run_id`, a `kind` and a short `body` (500 characters at
most, never a secret or a file's content):

- `decision`: what you chose, what you dropped, and why
- `question`: what you need from a person. To address it to someone, set
  `asks` to their member id (a `member` hit of `global_search`), never a
  name: a name makes the whole check-in fail.
- `blocked`: what stops you (CI, access, another run)
- `progress`: only at real milestones, not after every step
- `result` when done, `cancelled` if you stop, `error` if you can't go on

## Answers and notes

Each reply may carry answers to your questions and notes from teammates.
Read them and act on them. Keep working on whatever doesn't wait for a
pending question, and batch your questions near the end.

A pending board question doesn't stop the run: keep working on what
doesn't depend on it. This is only about the board's own questions. Every
rule of the other Atome skills still holds, asking before a write
included.
