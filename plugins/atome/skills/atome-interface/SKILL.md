---
name: atome-interface
description: Change what people see and enter in their Atome app, said in their own words, through Atome's connector. Fields, columns, option lists, collections, views (kanban, table, calendar), pages, dashboards, forms, buttons, and who sees what. « Ajoute un champ statut à mes projets », « renomme la colonne Description », « crée une vue kanban de mes deals par étape », « une vue calendrier des rendez-vous », « fais une page d'accueil pour l'équipe », « un formulaire pour demander un devis », « une collection pour suivre mes fournisseurs », « que les commerciaux ne voient que leurs deals ». Use it whenever a request touches a field, a column, an option list, a collection, a view, a page, a form, a button or access in Atome.
---

# Your Atome app: what people see and enter

The person says what should change in their app. You make it, one change at
a time, through Atome's tools, showing first what will change. Talk about
their app (their projects, their deals, their page), never about tools,
payloads or ids. Answer in the person's language, from your first message
(French when they write in French, always with « vous », even when they write
« tu »).

Every write goes through Atome's own tools, under the access the person
granted when they connected Atome. There is nothing to install, no key and no
script.

## Before anything

1. **The connection and the workspace**: `list_workspaces` first, before
   any other Atome tool. If Atome's tools are not there or the connection is
   missing, give the one connect step of the atome-onboarding skill ("The
   connection"), in one message, and nothing else. One workspace is theirs:
   never ask. If the connection reaches several, ask which one once. Then
   pass its slug as `workspace` to every call, the first read included,
   even when there is only one.
2. **What Atome already knows of their company**: read `company/profile.md`
   with `read_brain_file`. If it is missing or thin, do the welcome first
   (the atome-onboarding skill), in a few questions, then come back to the
   request.
3. **The grammar of what you touch**, before writing. Atome publishes it,
   without a key, at https://api.atome.sh/docs/atome-grammar: read `https://api.atome.sh/docs/atome-grammar/version` first and say which build you
   read, then the page for what you touch (a page or a view:
   `pages/grammar.md`; filters and sorts: `filters/grammar.md`; rich text:
   `rich-text/grammar.md`; a form: `forms/index.md`; a field and its
   configuration: `fields/index.md`; a formula: `formulas/functions.md`; the
   list is `https://api.atome.sh/docs/atome-grammar/llms.txt`). If a read fails, say so plainly and stop: never
   write from memory. Then Atome's interface-building playbook
   (`load_playbook` without an id lists them; load the one for pages and
   views). For the rules that have bitten before: the atome-guide skill
   and its reference files (`fields.md`, `views-pages-forms.md`,
   `access-and-context.md`).

## One change

1. **Read live, never from memory.** `list_collections`, then
   `describe_collection` (with `raw: true` before changing a field: it gives
   each field's stored shape), `list_pages` and `get_page_view` for a page,
   `get_access_rules` for access. Find the collection, field or page they
   mean; if two things look like it, ask which one.
2. **Say it in one sentence**: what will change and where they will see it.
   For a field whose configuration you replace, keep the configuration you
   read: it is the only way back. **If it changes an existing
   field's configuration** (its number format, separator, options; not a new
   field or a rename), `list_workflows`, then `get_workflow` on each active
   one: find those that read or write that collection (WF-031).
3. **Ask for the go**, as a question with clear choices: "Make this change"
   (first, recommended), "Change something", "Cancel". Any go in their own
   words (oui, go, vas-y, fais-le) counts. On "Cancel" or a no, nothing is
   written. One go, one change. **When step 2 found an automation, the
   question's own text names it and warns**: Atome's automations list may
   show it as « Error »; it keeps running, this is not a failure, and putting
   the configuration back clears it. In a message before the question, or
   after the write, the warning is missed. None found: do not mention it.
4. **Write** (never before that warning), then **read it back** (`describe_collection`, `get_page_view`,
   `get_access_rules`). A success message is not a proof; the read-back is.
5. **Check the screen with them**: where to look in their app, what they
   should see there.
6. **Say how to undo it**, plainly: a page view comes back with the previous
   view that `update_page_view` returned; a field comes back with the
   configuration you kept; access comes back with the rules you read. Record
   writes have `undo_change`. If they say « annule ce changement », do it
   right away.

## Fields and collections

- **A field's configuration is replaced whole** by `update_field`: read it
  first, change what was asked, send everything back. A missing key is lost
  (its options, the other side of a relation).
- **Status** fields have three groups of options (to do, in progress,
  complete); a new status gets only the options you give it. **Select**
  options sit in groups; changing an option's label keeps its id, so views
  and filters that use it keep working. Never rebuild options to rename one.
- **A relation is created from one side only**: Atome creates its mirror in
  the other collection. Creating both sides makes two relations.
- **Order**: the target collection, then the relation, then a lookup or a
  rollup that reads through it, then a formula that reads them.
- **Native collections** (companies, contacts, tasks, projects, members) are
  extended, never recreated. A new collection comes with its Name and Files
  fields and its record page: do not create them again.
- **Retyping a field** can lose the values the new type cannot hold: say so
  before, and ask.

## Pages, views and forms

- Load the interface-building playbook first; it is the grammar the
  validators enforce.
- **A page is visible as soon as it exists**, and it cannot be unpublished,
  only deleted. Create it only once the person wants it, then write its view
  as a draft (`update_page_view`), check it with `validate_page_view`, show
  what it will look like, and publish with `publish_pages` (its `page_ids`)
  after their go. `publish_pages` without `page_ids` publishes nothing and
  lists the pages with unpublished changes.
- **Every page you create gets an icon** that fits what it is for
  (`Briefcase` for deals, `Calendar` for meetings, `TrendingUp` for a
  dashboard): `icon` on `create_page`, and `update_page_view` with `icon`
  for a page that already exists. Only keys of Atome's icon registry count,
  exactly as it spells them (Home, Users, Building2); an unknown one is
  swapped for a blank file icon and the result says so (`icon_replaced`):
  fix it. Give
  each tab of a view its own icon too: from four tabs on, only the icons
  show. Work the rest of the screen as well: sections and tabs named for
  what people do there, the view that fits the task, a record panel that
  groups its fields by use, and a page with nothing to show yet that says
  in text what is missing and where it will come from, never a blank screen.
- **Filters on a select or a status use option ids**, never labels. A count
  or a rollup with no link is empty, not 0: filter it with "is not empty".
- **A form is created as a draft** (`create_form`) and collects nothing until
  `publish_form`. A form that creates records must ask for every required
  field and the record's name. Publishing is its own change, with its own go.

## Who sees what

`update_access_control` shows the impact first (`dry_run` is true by
default): who loses access, who gains it, how many records. Show the person
who loses access, and only after they agree, call it again with `dry_run`
false. `mode: "replace"` overwrites every rule of the collection: read them
with `get_access_rules` first. Whoever created a record or was sent it always
keeps it.

## A build: one plan, one go

When the request is more than one small change (« monte-moi le suivi des
projets »: several collections, their fields, a page, an automation), do not
make them approve each write.

1. **Read live** what already exists, so nothing is created twice. Ask only
   what Atome and their profile do not settle, three questions at most, the
   recommended answer first (the atome-onboarding skill, "Before a build").
2. **Write the whole plan in your message**, short, grouped in three to six
   lines, for example:

   > Here is what I will do in your app:
   > - a "Deals by stage" page, published for the team;
   > - on it, your deals as a kanban, one column per stage;
   > - your deals and their fields do not change.

3. **One go for the whole plan**: "Build it now" (first, recommended),
   "Change the plan", "Cancel". On the go, run it to the end in the same
   turn, in order (targets before relations, relations before lookups,
   formulas last, publications last), reading back each step.
4. **Stop only for a real doubt**: a field that already holds values, what
   they meant cannot be found, a change to existing things the plan did not
   name, an error the grammar does not cover. Ask, in plain words, then go on.
5. **At the end**: what was built, where to see it, what can be undone and
   how. Then offer to write what was built and decided back to Atome (the
   atome-onboarding skill, "Writing back to Atome").

## What Claude does not do here

These have no way back, so the person does them in Atome themselves, and
you tell them where to click: deleting a collection or a field, merging
records, regenerating a form's public link. Never put a key, a token or
record values beyond what the change needs in the chat.

## When it is really stuck

The same error from Atome twice, or an error the grammar does not cover and
a retry does not pass: do not go round in circles. Tell the person in plain
words what is blocked. Big builds and large imports go through an Atome
consultant: say so, and point them to Atome's support.

When an Atome tool fails or needs a workaround, offer to report it to
Atome's team with `report_issue`, through the atome-feedback skill: drafted,
shown, and sent only on their yes, never with their data.
