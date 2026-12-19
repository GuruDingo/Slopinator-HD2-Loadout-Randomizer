# Helldivers 2 Slopinator

A loadout randomizer fan project.

**Use it online: https://gurudingo.github.io/Slopinator-HD2-Loadout-Randomizer/**

## Preface: A Note from the "Author"

What was once an experimental attempt at learning how to use AI to utilize some small amount of Python coding in an otherwise low-coding work environment has now become an absolute failure on nearly all fronts. I learned no Python, my co-workers proved AI's applications elsewhere without my input, and this project ended up pivoting out of any professionally usable coding language entirely. 

...but hey, the tool ended up working.

**The Slopinator** is a vibe-coded nonsense project that creates customizable, randomized loadouts for Helldivers 2. It allows you to specify rules to create well rounded, effective loadouts, randomly generated based on your pool of unlocked weapons. It runs in a static website, entirely in the visitor's browser. No server, no accounts, nothing to host except the files in `docs/`.

Is it too good to be true? Hell no, I participated in the boiling of oceans and poisoning of communities in making this thing. It is our AI nightmares made true, regurgitating a half-baked vision into JavaScript nightmares. Its internal logic is barely known to me, its end result is hardly worth the trouble. By the time I had come to regret its creation, I had already gone too far to stop. The road to damnation is paved with good intentions, and while I stand by the idea I set out to make real, I feel shame at the road's end, for I earned my reward and learned nothing for it.

It deserves no praise or love, but may it amuse you, my fellow divers. May the fun it brings you make it worth it some day.

 - GuruDingo

## Feedback and contributing

Found a bug or wrong data? Use the **Report a bug / wrong data** link at the bottom of the page, or open an issue in this repository (a GitHub account is needed; please don't include personal information). Without a GitHub account you can message u/gurudingo on Reddit; the page has a link for that next to the bug link. This is a personal fan project: the code and data are maintained by the repository owner, and pull requests are not being accepted. Suggestions are welcome as issues.

## Layout

```
hd2gear.csv            gear database - you edit this (Excel is fine)
hd2warbonds.csv        warbond keys + display names, in display order
hd2tags.csv            tag display titles, short descriptions, rule-builder sections (group) + pill colours and order
hd2armor.csv, hd2passives.csv, hd2boosters.csv   armor, armor passives and boosters (checked and id-locked by the build, ids in hd2extras.lock.json)
hd2ids.lock.json       every item id that has shipped (kept by the build; see "Permanent ids")
odds_calibration.json  per-faction odds multipliers that even out how often items are rolled (made by tools/calibrate_odds.js; see "Calibrate odds")
tools/build_gear.py    validates both CSVs and writes docs/gear-data.js
tools/fetch_images.py  saves the wiki images into docs/img/ (see "Saved images")
tools/calibrate_odds.js  works out odds_calibration.json (about 5 minutes; see "Calibrate odds")
docs/                  the website (this folder is what gets published)
  index.html  style.css  app.js        page + UI
  engine.js                            generation rules
  gear-data.js                         GENERATED - don't edit by hand
  img/                                 saved copies of the wiki images + manifest.json (made by fetch_images.py)
tests/                 rule tests, seeded regression test, UI smoke test (run_all.js runs them all)
```

## Updating the gear (new content from the wiki)

**Game version note.** The line under the page title ("Updated for Helldivers 2 version ...") is the `game-version` paragraph in `docs/index.html`. Change its text by hand whenever the gear is brought up to date with a new game patch (the wiki's Game Version page lists the current number). The "Last updated" date after it is set automatically by `node tools/presend.js` (the day a pull request goes out); it is the `last-updated` span in the same paragraph.

Do this when a release adds weapons, stratagems or a warbond. The wiki's page for each item has what you need.

1. **Collect the data for each new item**: name, category (`primary`, `secondary`, `throwable`, `support`, `backpack`, `vehicle`, `eagle`, `orbital`, `sentry`, `defensive`), the warbond it belongs to, its picture address (the weapon's "Render" image, or the stratagem icon image), and its armor penetration (below).
2. **Add a row to `hd2gear.csv`** (Excel is fine; keep the file's line endings). Columns: `id` (permanent: the highest id so far + 1, see "Permanent ids"), `category`, `name`, `nicknames` (lower case, comma separated, each unique across the game), `tags`, `factions` (`any`, or a list of `bug`, `bot`, `squid`), `warbond` (a key from `hd2warbonds.csv`, or `base`), `img_url` (the wiki address), `armor_pen`, `release_date` (YYYY-MM-DD, the day it was added to the game; **a date in the future keeps the item out of the page until that day**, see "Release dates" below), `menu_order` (optional: the item's place inside its warbond block on the My Gear list, 1, 2, 3..., unique per warbond; blank items follow in file order; filled in for the six Requisition shops, in the game's own menu order, and for Super Citizen/Event Rewards; a retired item keeps its slot, so it returns to the same place if it comes back) and `always_owned` (`yes` or blank: counts as owned whatever the warbond, used for MG-43 and Orbital Precision Strike, which sit in the Patriotic Administration Center and Bridge shops but are free from the start) and `release_with` (optional, Superstore items only: the key of the warbond it came with, so My Gear can list it there too; filled in for the Superstore weapons whose warbond is known). Tags and factions are judgment calls; copy a similar item. A new item gets the next free id (highest + 1) and can go anywhere in the file (the end is easiest); the order of the rows doesn't matter, because release order is the `release_date` column.
   - `armor_pen` is the main attack's armor-penetration icon number (-1 no hitbox, 0 unarmored, 2 light, 3 medium, 4 heavy, 5-10 anti-tank I-VI, 11 indestructible), two numbers joined by `/` for a two-mode weapon (`2/4`), blank for something that does no damage. For stratagems, use the AP icon the wiki page leads with, not the structure's own armor (`AV`) icons.
3. **If there is a new warbond**: add a row to `hd2warbonds.csv` (key, display name; the key is what the items' `warbond` column uses), and add its title icon to `WARBOND_ICONS` in `docs/app.js`. Only a new Requisition shop needs more: add its key to `warbondPillName` and `WARBOND_GROUPS` in `docs/app.js` (follow the existing entries as a pattern). The UI tests work out the item count from the data, but they still hard-code the number of warbonds (37) and top-level My Gear blocks (32), so those two numbers need updating when a warbond is added.
4. **Rebuild**: `python tools/build_gear.py`. It checks for typos (unknown category or warbond, duplicate names or nicknames, bad `armor_pen`) and rebuilds `docs/gear-data.js`; it writes nothing if it finds an error. Warnings about a missing picture or `armor_pen` are only reminders.
5. **Save the new pictures**: GitHub's Actions tab -> "Fetch images" -> Run workflow (or `python tools/fetch_images.py`), then merge the `images-fetched` branch it creates. Only missing files are downloaded. Until that is done the new items show their wiki pictures, so nothing breaks. See "Saved images".
6. **Redo the odds calibration** (when items were added or tags changed): `node tools/calibrate_odds.js --write`, then rebuild (step 4). This is slow (about 6 minutes), so it is done once before a pull request is sent, not after every small change; `node tools/presend.js` does it (see "Tests"). Until then a new item simply rolls at normal odds and `tests/odds_calibration.js` will say the tables are out of date. See "Even odds".
7. **Check the tags** (this is a manual step, not part of the build): run `python tools/tag_checks.py`. It flags missing implied tags and tags used by fewer than three items; nothing is changed automatically.
   - A new **meme tag** (an elemental or themed build tag such as fire, arc, gas, stealth, explosive, laser or plasma) also needs a row in `hd2tags.csv` with a `group` (the section it sits under in the rule builder's dropdowns, e.g. Damage type), a title, a one-line `description` (shown under the dropdown with the item count and a few examples), a `pill_color` (like `#c8541a`) and a `pill_order` (the next free number; the lowest is leftmost on a card); all meme tags get pills. Any other new tag only needs a row with a group, a title and a description (leave `pill_color` and `pill_order` blank for no pill) if it should appear in the Rules dropdown. Sections appear in the order they first show up in the file, and tags appear in file order inside each section (so you decide the order). The build checks for duplicate tags, missing titles, descriptions or groups, malformed colours and clashing pill orders.
7. **Re-save the odds baseline and run every test**: `node tests/regression.js --update-baseline`, then `node tests/run_all.js`. New items change the odds, so the regression test's baseline needs refreshing after an intentional change like this.
8. **Publish**: commit the CSVs, `docs/gear-data.js`, `docs/img/` and `tests/baseline.json` on a branch, open a pull request (the test run attaches a downloadable build so you can try it first), merge it, and hard-refresh the live site.

Renaming an item changes the name your saved My Gear ticks and faction edits are keyed by, so those items will show as new (unticked) in a browser that had saved settings.

## Trying it locally

Open `docs/index.html` in a browser (double-click works - no server needed), or run
`python tools/build_gear.py --bundle` to get one self-contained file, `dist/hd2-randomizer.html`,
that you can send to a friend as-is.

## Release dates (announced items stay hidden)

An item, armor or booster whose `release_date` is **after today** is cut from the data when the page starts, so My Gear, the totals, the rule builder, shared links and every roll behave as if it did not exist yet; on its release day it simply appears (reload the page). A warbond is hidden while none of its entries is out, and an armor passive is hidden while none of its armor is. Entries with no date are always shown. "Today" is the visitor's own calendar date (so a release appears at local midnight); the logic is `releasedOnly` in `docs/engine.js`, applied at the top of `docs/app.js`. Nothing is removed from the CSVs, the permanent ids or the odds calibration (`tools/calibrate_odds.js` uses all items), so an announced item can be added early with whatever is known and its blank details (`img_url`, `armor_pen`) filled in later; the tests only insist on those details once the release day has come. Saved My Gear ticks for an item that is not out yet simply wait: a browser that saved its gear before the release sees the new items as not owned (like any new item). The UI tests pin the day with `globalThis.HD2_TODAY` (YYYY-MM-DD, set before the scripts run), which overrides the clock.

## My Gear: warbond groups

The six Requisition shops are shown under one collapsible **Requisition** header (with the Requisition Slip icon and its own Own / Block buttons and count), and inside it each shop appears by its short name (Hangar, Bridge, ...). The data is unchanged: the CSV still calls them `Requisition: Hangar` etc., which is what search and the loadout-card pill use, so typing "requisition" still finds all of them. Which warbonds group together is the `WARBOND_GROUPS` list in `docs/app.js`. At the bottom of the list, a **Blocked items** section appears whenever at least one item is blocked and lists every blocked item in one place, each with an Unblock button. The merged Super Citizen/Event Rewards warbond has two pill labels: the MP-98 Knight reads **Super Citizen Edition** and the other items read **Event Reward** (`itemPillName` and `warbondPillName` in `docs/app.js`).

## What the page stores

Everything stays in the visitor's browser (localStorage): `hd2_tracker` (items owned), `hd2_blocked` (items you have
blocked), `hd2_factions` (your edits to which factions each item is recommended against; only items that differ from the CSV) and `hd2_settings` (faction, removed default rows, edited rows, your own rules and odds rules). The randomizer rolls from owned items that are not blocked.
Base Game gear is always owned. A browser with no saved data starts with everything owned.

**Export / import.** On the My Gear tab, **Export my data** downloads one JSON file (`hd2-slopinator-YYYY-MM-DD.json`) with the owned and blocked items, faction edits and the Rules settings. **Import my data** reads such a file back (after a confirmation, since it replaces what is saved here), so you can move to another browser or share a setup. It only replaces the sections that are in the file, everything is keyed by permanent item id, and files over 2 MB or from a newer format version are refused.

## Publishing on GitHub Pages

Repository -> Settings -> Pages -> Source: "Deploy from a branch" -> Branch `main`, folder `/docs` -> Save.
The site appears at `https://<your-user>.github.io/<repo-name>/` after a minute or so.

## Saved images

The page shows pictures from the Helldivers wiki: item art (about 200), the armor pictures (about 110), the armor passive and booster icons, the faction emblems, the warbond title icons, the Requisition slip and the 13 armor-penetration icons. `tools/fetch_images.py` saves them all into `docs/img/` so the published site serves its own copies and keeps working if the wiki changes a file or blocks hotlinking.

```
pip install pillow                       # once, for resizing
python tools/fetch_images.py             # download what is missing (about 400 files, a few minutes; polite rate limit)
python tools/build_gear.py               # copies the list into docs/gear-data.js
python tools/fetch_images.py --list      # what is saved / still missing, no downloading
python tools/fetch_images.py --from-dir D   # use pictures you downloaded yourself into folder D (by wiki file name)
```

- The wiki address stays in the CSVs as the source. The fetch writes `docs/img/manifest.json` (wiki address -> saved file); the build copies it into `docs/gear-data.js` as `HD2_DATA.images`, and the page uses the saved copy of any picture that has one, otherwise the wiki link. So a half-finished run never breaks the site.
- Item art is shrunk (320 px longest side) and saved as WebP; SVGs (all the stratagem icons) and the small icons are kept as they are. Files that already exist are skipped (`--force` redoes them).
- If a download fails (the script says which), the site keeps using that wiki link; run it again later.
- **No computer needed:** Actions tab -> "Fetch images" -> Run workflow. It runs the same script on GitHub, saves the pictures to a branch called `images-fetched` and attaches them to the run as a download; then open a pull request from that branch.
- The single-file build (`dist/hd2-randomizer.html`) embeds the saved pictures, so it works offline (several MB).
- When you add an item with a new `img_url`, or a new wiki image in `app.js`, run the fetch again.
- The pictures belong to Arrowhead Game Studios and come from the community-run [Helldivers Wiki](https://helldivers.wiki.gg/); this is an unofficial fan project.

## Tests

```
npm install jsdom                 # once, for the UI test (not needed to run the site)
node tests/run_all.js --quick     # everything except the slow odds-calibration check: use this between changes
node tests/run_all.js             # rebuild + every test, about 2.5 minutes (what CI runs)
node tools/presend.js             # once, before a pull request is marked ready: quick tests, re-calibrate the odds,
                                  # rebuild, refresh the baseline, full tests, and check that nothing private is in the repo
```

`run_all.js` runs, in order: the build (`tools/build_gear.py --bundle`), `fetch_images_test.py` (the image tool, offline; needs Pillow, skipped without it), `engine_rules.js` (best-effort builds, lock
exemptions, flagged rules), `odds_calibration.js` (the even-odds multipliers still keep items about equally likely), `regression.js` and `ui_smoke.js` (clicks through the page in jsdom).

`regression.js` draws 2000 seeded builds for each scenario in `tests/scenarios.json` and checks (1) invariants on
every build (4 distinct stratagems, locks kept, exclusions and unticked warbonds respected, no unmet rules on
plain unlocked builds, every scenario still feasible) and (2) per-item appearance rates against
`tests/baseline.json`. It catches rule-sized changes (loosening one rule moved some items by |z| ~ 15) but not
tiny tilts of a couple of percent. **After an intentional rule change, or after editing the CSVs**, re-save the baseline:
`node tests/regression.js --update-baseline` (if the CSVs changed the odds check is skipped with a notice until you do).


## Editing faction recommendations

On the My Gear tab, the **Edit factions** switch (top right) shows three ticks on every item: **T**erminid, **A**utomaton, **I**lluminate. They show the faction emblems (the same emblems are on the faction buttons on the Randomizer tab; Any uses the Super Earth emblem, white) and start from the CSV's `factions` column (`any` = all three ticked). The emblems are linked from the Helldivers wiki like the item images and are flattened and tinted with CSS filters in the faction colours (dark on the selected faction button) - if you ever change a faction colour, regenerate its filter in `style.css`; if one can't load, the tick shows T / A / I and the button just shows its name. Change them and the randomizer, the pool counts and the Randomizer-tab pool line use your version. Details:
- All three ticked is the same as `any`. With none ticked an item only rolls when the faction is Any.
- Edited items get a coloured edge and a ↺ button that puts that one item back; **Reset to defaults** (only shown in this mode) resets everything, needs a second click to confirm, and while the search box is filtering it only resets the items shown.
- Each warbond header has its own three ticks (shown in this mode): ticking one sets that faction for every item of the warbond (respecting the search box, so "tick Automaton for everything shown" works too). A tick shows as partly filled when only some of the items have it.
- **Enable for all factions** (next to Reset) ticks all three for every item that isn't already for all factions, with the same second-click confirmation and the same "shown only" behaviour while searching. It counts as an edit for any item whose CSV default was narrower, and Reset to defaults undoes it.
- Only differences from the CSV are saved (`hd2_factions`), so when the CSV changes its defaults, items you haven't edited follow the new CSV. Edits are keyed by the item's permanent id, so renaming an item keeps its edit (older saves keyed by name are converted the first time the page loads).
- Results already on screen are not changed; the next Generate or reroll uses the new lists.

## Locking and rerolling slots in the results

Each card in a generated loadout has a lock toggle (🔒/🔓), a reroll button (🎲) and a block button (🚫); each loadout has **Lock all**, **Unlock all** and **Reroll all unlocked** buttons (Lock all skips Empty Slot cards). With more than one loadout a **Reroll all loadouts** button above the first one rerolls the unlocked slots of every loadout and leaves the locked ones alone.
- Locked slots are kept; the Locks panel's entries start out locked.
- 🎲 rerolls just that slot (always a different item when another choice exists) and keeps the other six exactly as they are, so the other six slots count as locked for that build. The usual rules still apply as far as the slot allows, and anything it can't meet is flagged.
- 🚫 blocks that item in My Gear (the same as the Block button there, so it is saved and never rolled again) and rerolls the slot. If the same item is in other loadouts on screen it is replaced there too (a locked slot keeps it, and the message says so). Unblock it in My Gear to bring it back. It is disabled on a locked slot and absent on an empty one.
- **Reroll all unlocked** keeps the locked slots and rebuilds the rest as a whole, so the rules can be met again.
- Locks on cards belong to that loadout only (they are not copied into the Locks panel, and Generate starts fresh). Rerolls use the faction, rules (default rows, edits and your own) the loadout was generated with, but your current My Gear pool.

## Armor passives and boosters

Every diver's loadout also gets one **armor passive** (the "Armor" card, listing the armors that carry it by Light / Medium / Heavy) and one **booster**, shown under the stratagems in a Passives row. The **Include armor passives and boosters** switch in the options turns them off (on by default). Both cards can be rerolled, locked and blocked like any slot; squadmates avoid sharing a booster when the pool allows it (a duplicate can simply be rerolled).

**My Gear** lists them inside each warbond's own list, in two columns on a wide screen, after that warbond's weapons and stratagems: armor (own / block), the boosters (own / block) and the armor passives that warbond's armor carries (block only: a passive can roll when at least one owned, unblocked armor carries it, so it is listed under every warbond that has such an armor). The Superstore shows its own weapons, then its armor in collapsed Light / Medium / Heavy menus, and only the passives no other warbond has (with the switch off: the passives of its own armor). A Superstore weapon or armor that came with a warbond (`release_with` in `hd2gear.csv` / `hd2armor.csv`) is listed again at the bottom of that warbond's list (weapons first, then armor) with the Super Credit icon; it is the same item, so owning or blocking either row changes both. The switch **Superstore items in warbonds** at the top of My Gear (next to Edit factions, on by default, saved as `noDupes` in the settings only when off) turns these duplicates off, which also puts each passive only under the warbonds that have its own armor. A warbond's totals and Own / Block buttons cover its weapons, stratagems, armor and boosters and the Superstore armor listed in it, but never the passives. The summary line ("items owned", "Rolling from", "blocked") and the pool line on the Randomizer tab count weapons, stratagems, armor and boosters, each item once (a Superstore item listed under a warbond too is still one item); passives are not counted, and an armor taken out by a blocked passive counts as blocked. The passives come last in each list, below the Superstore armor. Blocking a passive removes it and all its armors; blocking one armor only hides it on the card. Capes and helmets are not included. The data is `hd2armor.csv`, `hd2passives.csv` and `hd2boosters.csv`; their ids are locked in `hd2extras.lock.json` and `tools/build_gear.py` checks them like the gear (a passive with no armor is an error). Owned armor and boosters are saved as `hd2_x_owned` and `hd2_x_blocked`.

**Odds.** A passive or booster has no fixed chance: its weight comes from its `role` and its `tags` (tags live on the passive, so every armor carrying it follows) against the rolled weapons and stratagems (primary, secondary, throwable and the four stratagems). Let m be the number of those items sharing at least one of the entry's tags (an item counts once, however many tags match). An entry with no tags weighs 2 whatever its role. Otherwise: `general` (blank counts as general) weighs 1 + m; `niche` weighs 3 x m, so it shows up more but only in builds it fits; `bad` (boosters that tend to lose games) weighs the general weight divided by 3; `firebomb` (the Firebomb Hellpods) is niche, except that it weighs a flat 5 while the worn armor passive carries the `self_fire` tag. Special rule: when the loadout holds an item tagged `suicide` or `heal`, every passive or booster tagged `suicide` or `heal` weighs a flat 5 instead of its normal weight. A weight of 0 is never rolled while any other entry has odds; if every entry you own weighs 0 they are rolled equally, so the slot is never left empty. The booster squadmates already carry and the one being rerolled are avoided when another entry has odds. A passive or booster whose `factions` doesn't fit the chosen faction is only used when nothing fits, and then shows the OFF-FACTION marker. Tags and roles are set in `hd2passives.csv` and `hd2boosters.csv` (columns `tags` and `role`); `build_gear.py` rejects an unknown role.

## Sharing a loadout

Each loadout has a **🔗 Share** button that copies a link to that one loadout. The link carries only the seven items (as their permanent ids, in slot order, `0` for an empty slot), for example `.../#l1=6.21.50.12.30.41.77`; `l1` is the format version (links that also carry the armor passive and booster use `l2`, with two more ids on the end; `l1` links still open). It holds no faction, rules or gear, and the part after `#` is never sent to a server. Anyone who opens it sees that loadout with a **Shared loadout** banner, shown as it was sent (Any faction, only the default rules checked), and can reroll, lock or block slots like in any other loadout. A damaged link, one with an item this version doesn't know, or one with an item in the wrong slot shows a short message instead. Because item ids never change, old links keep working.

Cards carry two markers: **NOT OWNED** for an item that isn't in your My Gear (typical on a shared loadout) and **BLOCKED** for an item you have blocked, including one you blocked after it was rolled. They follow My Gear as you change it.

## Rules panel

The **Rules** section of the randomizer page is one list. Every rule the engine checks is a row, and you can add your own.

**Default rows.** All 18 default rows start as dim rows (17 rules plus one odds row, below), written the same way as your own rules (a tag or category, a sign, a number and, where it adds something, a scope such as `(primary + secondary)`; a scope that only repeats what the item already says, like `(stratagems)` after a support weapon or an Eagle, is left out, e.g. `Support Weapon ≥ 1` or `If Base Breaker = 0 (all three weapons), then Base Breaker ≥ 2 (stratagems)`); the plain-words wording shows when you hover a row. The hand-held shield row is the one "either/or" rule: `If Hand-Held Shield ≥ 1, then either One-Handed Melee ≥ 1, or One-Handed Primary = 1` (a one-handed melee support weapon, the One True Flag, counts too; a pistol does not). They are listed by priority tier (the same ranking used when a build can't meet everything). **Core**: backpack, support weapon, anti-tank, chaff killer, base breaker, never a regular and an expendable support weapon together. **Preferred**: medium killer, panic weapon, two base breakers, the hand-held shield rule, no supply pack with 2+ no-ammo items, at most one regular support weapon, expendable support weapons at most 2, Vehicle <= 1, Eagle <= 2, Mines <= 1. **Odds** (listed last): melee secondaries at a third of the usual odds. Under the list sits the **Calibrate odds** switch (see "Calibrate odds"), which is not a row. The list comes from `Engine.RULES`, so the panel can't drift from the engine. The **in-game limits** (one FRV, one tank, one exosuit) are shown with a lock between the rows and the Calibrate odds switch, and can't be removed.

Nine of the rows are plain tag counts (`Anti-Tank >= 1`, `Vehicle <= 1`, ...; the `Engine.RULES` entries with a `preset`). Those can be **edited in place**: add a rule for the same tag with the same form and it builds on the row, so "at most 2" on `Anti-Tank >= 1` gives `Anti-Tank 1-2`, and "at most 2" on `Vehicle <= 1` makes `Vehicle <= 2`. A clash with a default number (Eagle "at least 3" against the default "at most 2") makes the default give way; a clash with your own earlier rule is refused. An edited row counts as one of your own requirements (Overwrite, the top tier) and editing it back to the default number makes it a default row again. The other eight rows (shield, supply, chaff in primary / secondary, support weapon, two base breakers, and the three support limits) can be removed but not edited; to change one, remove it and build your own version in Add your own rule.

The **x** on a row removes it (a removed default stays removed). **Reset to system defaults** (shown once a default row was changed or removed) puts every default row back; rules you added stay. **Clear custom rules** (shown while you have added rules) does the opposite: it removes everything you added and leaves the default rows as they are, edited or not. The summary line counts what differs ("2 added, 1 edited, 3 off").

**Your own rules** all come from one form, the collapsible **Add your own rule** at the top of the panel, above the rows. Pick what to count (a tag, a category or a group), where (the whole loadout or a slot), and **at least**, **at most** or **exactly** N (0 to 7; "at least 0" is refused). A plain count of one tag over the whole loadout (say Anti-Tank at most 2) edits that tag's row instead of adding a separate rule: "at least" and "at most" on the same tag make a range (`Chaff Killer 2-3`), a default row's number is replaced (and its cap lifted when you ask for more), and "exactly 0" bans the tag - for the backpack tag it also replaces "exactly one backpack". Everything else becomes a rule of its own:

- A **selector** says what is counted: a tag, a category (primary, secondary, throwable, support, backpack, vehicle, eagle, orbital, sentry, defensive). **+ and** next to a selector asks for several on the same item (up to 3): One-Handed + Melee is a one-handed melee weapon, Support + Explosive an explosive support weapon (tags and categories can be mixed). The **Item: ...** entries at the end of the drop-down pick one specific item (shown in quotes, e.g. `If Vehicle = 1, then "SH-32 Shield Generator Pack" = 1`); in saved settings and code that is `item:<permanent id>`. An item rule works like any other: an item you don't own or have blocked can't be rolled, so a rule that needs it is reported as unmet. In saved settings and code the parts are joined with `&` (`tag:onehand&tag:melee`); there are no named groups, only tags: `noammo` (charge or expendable primaries, secondaries, support weapons and Rovers) and `nonexp` ("Non-Expendable Support": support weapons that aren't expendable, no pill). The tag check makes sure every support weapon has exactly one of `expendable` / `nonexp`.
- A **scope** says where: the whole loadout, weapons, primary + secondary, stratagems, or one weapon slot.
- A rule is a count that must hold (at least / at most / exactly), optionally preceded by up to two **if** conditions ("if Eagle >= 2, then Sentry <= 0"). If the "if" part doesn't hold, the rule isn't checked. **+ Add an 'or' alternative** turns the "then" part into an either/or: with up to three alternatives, meeting any one of them is enough ("if Hand-Held Shield >= 1, then either One-Handed Melee >= 1, or One-Handed Primary = 1"). When none can be met, the banner reports the alternative that came closest. In code that is `{ when: [...], any: [cond, cond] }` instead of `must`. **+ or** under an **if** works the same way for the condition: that "if" holds when any of up to three conditions does ("if Eagle >= 2 or Orbital >= 2, then Sentry <= 0"; several "if" conditions are still joined with "and", with brackets around an either/or one). In code that is an entry `{ any: [cond, cond] }` inside `when`.
- A single weapon slot is written like a tag in a rule's text (`One-Handed Primary = 1`, `Melee Secondary ×0.33 odds`); a group of slots stays in brackets after it (`Chaff Killer ≥ 1 (primary + secondary)`).

**Locks win.** A locked item is never swapped out for a rule. Default rows the locks break stay silent (a hand-held shield locked with no one-handed primary or melee weapon is not nagged about; locking an all-stratagem build waives the support rule). A rule of your own that the locks make impossible is built as well as possible and listed in the banner above the loadout ("Rule: Anti-Tank >= 7 (this build has 2)"). Rules that can't all hold are treated the same way.

Rows, edits, removals and your own rules are saved in this browser in `hd2_settings` (`disabledRules`, `requirements`, `customRules` and `weights`, validated on load; damaged entries are skipped) and cleared by Reset options. Rerolls use the rules the loadout was generated with. In code: `generateLoadout(..., { disabledRules, requirements, customRules, weights })`.

## Armor penetration (`armor_pen` column)

`hd2gear.csv` has an `armor_pen` column for every weapon (primaries, secondaries, throwables and support weapons) and for every stratagem that attacks (sentries, Eagles, orbitals, vehicles, mines, emplacements, the Hellbomb and the attacking Guard Dogs); stratagems that do no damage (smoke strikes, shields, supply, jump, hover and warp packs) are blank. It holds the main attack's armor-penetration level as the wiki's icons number it, and an item with two attacks lists both, e.g. `2/4`. For stratagems the value is the AP icon the wiki's page leads with (the strike's main projectile or the mounted weapon's direct hit), not the separate explosion or fire entries, and never the structure's own armor value (the wiki's `AV` icons). Where a strike's projectile and its explosion differ, the value follows what matters in play. Explosion-based strikes use the explosion's core AP (Eagle Airstrike 5, not the projectile's 7; Orbital EMS Strike 6, its EMS effect); the projectile-based ones keep the projectile (Eagle 110mm Rocket Pods 7, Orbital Precision Strike 8, Orbital Railcannon Strike 7), and a few items list two (Maelstrom `4/5`, EMS Mortar Sentry `3/6`). Exosuits and vehicles with two weapons list both (Patriot `3/6`, Lumberer `4/6`, Bastion `4/8`). On the card the icons sit at the right of the item name. `tools/build_gear.py` checks the format (whole numbers from -1 to 11 joined by `/`), warns about a weapon with no value, and writes it to `docs/gear-data.js` as `armorPen: [n, ...]`. Each weapon card on the Randomizer tab shows the icon for each level, side by side with a `/` between them for a two-mode weapon (hover for the name). If an icon can't load, the level's name is shown as text instead.

Values came from the wiki's Weapons page (primaries, secondaries, throwables) and each support weapon's own page, with a few single-attack support weapons taken from the wiki's Damage Comparison table (MGX-42, MG-206, LAS-98, CQC-1, TX-41, B/MD C4, CQC-9, B/FLAM-80, AMW-20). Where a weapon has several attacks (a rocket plus its explosion, a rifle plus an underbarrel launcher) the value is the weapon's main/highest attack as the wiki lists it, so a few explosive weapons are rated by the explosion. The three support weapons the wiki's Weapons page shows with two icons were set by hand from it: Recoilless Rifle `5/6`, Epoch `4/5` and Defoliation Tool `3/5`. Re-check a number against the wiki whenever it looks wrong; the game changes these in patches.

Icons come from the wiki (saved locally once `tools/fetch_images.py` has been run; see "Saved images"):

| n | Name | Icon |
|---|---|---|
| -1 | No Hitbox | `https://helldivers.wiki.gg/images/Armor_AP-1_Icon.png` |
| 0 | Unarmored | `https://helldivers.wiki.gg/images/Armor_AP0_Icon.png` |
| 1 | Very Light | `https://helldivers.wiki.gg/images/Armor_AP1_Icon.png` |
| 2 | Light | `https://helldivers.wiki.gg/images/Armor_AP2_Icon.png` |
| 3 | Medium | `https://helldivers.wiki.gg/images/Armor_AP3_Icon.png` |
| 4 | Heavy | `https://helldivers.wiki.gg/images/Armor_AP4_Icon.png` |
| 5 | Anti-Tank I | `https://helldivers.wiki.gg/images/Armor_AP5_Icon.png` |
| 6 | Anti-Tank II | `https://helldivers.wiki.gg/images/Armor_AP6_Icon.png` |
| 7 | Anti-Tank III | `https://helldivers.wiki.gg/images/Armor_AP7_Icon.png` |
| 8 | Anti-Tank IV | `https://helldivers.wiki.gg/images/Armor_AP8_Icon.png` |
| 9 | Anti-Tank V | `https://helldivers.wiki.gg/images/Armor_AP9_Icon.png` |
| 10 | Anti-Tank VI | `https://helldivers.wiki.gg/images/Armor_AP10_Icon.png` |
| 11 | Indestructible | `https://helldivers.wiki.gg/images/Armor_AP11_Icon.png` |

## Item caps and in-game limits

While filling stratagem slots the engine keeps a few item caps: one non-expendable support weapon, two expendable ones (never mixed with a regular one), two **utility** items, one backpack-slot item, one vehicle, two Eagles, one mine. **Utility items** (tag `utility`: Solo Silo, C4 Pack, Stone Burner) occupy a stratagem slot but are not support weapons: they never count towards the support limits, so a utility item and a support weapon can be carried together, and they are tagged `utility` instead of `support` in `hd2gear.csv`. A **booster tagged `vehicle`** (the FRV Support boosters) counts as the build's vehicle: a loadout that already has a vehicle stratagem doesn't roll one, and a loadout with a vehicle booster doesn't roll a vehicle stratagem (a locked one stays, the rule can be removed in the Rules panel, and requiring vehicles overrides it). A **required tag overrides the cap for its own tag** - e.g. `Eagle 3` allows three Eagles, `mines 2` allows two mines, `vehicle 3` allows several vehicles. Requiring one tag never loosens a different cap, and locks still bypass the caps.

The exception is the **in-game limits**: only one FRV, one tank and one exosuit can be brought, and the same stratagem can never sit in two slots. These always win, so `vehicle 4` is unmeetable (it is built as well as possible and flagged), and locking two FRVs/tanks/exosuits (or the same stratagem twice) is rejected with an error. Note that `backpack 2` also relaxes the backpack cap (it is not treated as an in-game limit), which can give a build the game would not allow; it is flagged as an unmet backpack rule.

## Tag consistency checks

Not part of the build. Run `python tools/tag_checks.py` after you change `hd2gear.csv`; it only flags problems and never edits the CSV. See `tools/tag_checks.py` and `tools/tag_rules.json`.

## When the rules can't all be met

**Empty slots and best-effort builds.** The generator always gives you the best loadout it can from what you own, and tells you which rules it could not follow, rather than refusing. Only the game's own limits are never broken: one FRV, one tank, one exosuit, and no stratagem twice. Everything else (the default support-weapon and vehicle limits, your own Rules) gives way when you do not own enough gear, and the rules that gave way are listed in the warning above the loadout. A player who owns (and hasn't blocked) fewer than four stratagems can still bring a loadout in the game, so a slot that cannot be filled shows an **Empty Slot** card (a grey Super Earth emblem, no pills, no lock); the same goes for a weapon slot with nothing owned for it. A stratagem that is merely off-faction is still used (the faction is relaxed first), and rerolling never swaps an item for an empty slot.

Locks, warbond choices, exclusions or requirements can make some guarantees impossible. The engine then
tries, in order: (1) a build that follows every rule, (2) the same with the faction relaxed to "any"
(off-faction picks are flagged), (3) the build that misses the least important rules (priority tiers: **Overwrite** - your own rules > **Core** - one backpack, a support weapon, anti-tank, chaff, base breaker, never mixing regular and expendable supports > **Preferred** - medium killer, panic weapon, two base breakers, the hand-held shield rule, no supply with 2+ no-ammo, the item limits), fewer misses breaking ties. Case 3 is completed anyway and
the missed rules are listed above the loadout. Locking all four stratagem slots waives the "exactly one
backpack" and "at least one support weapon" rules. Only a build with *no* eligible items for a slot is an error.

**Calibrate odds.** The generator re-rolls until a build follows the rules, so an item that covers several needs (the AR/GL-21 One-Two is a chaff killer *and* a base breaker) passes more often than a single-purpose one and would be rolled about 1.4 times as often as its peers. To correct that, every item has an odds multiplier (below 1 for the favoured ones, above 1 for the others) in `odds_calibration.json`, one table per faction, stored in `gear-data.js` as `calibration`. `tools/calibrate_odds.js` makes them: it rolls tens of thousands of builds with a fixed random seed, compares how often each item came up with the other items of its group (`Engine.oddsClass`: primaries, secondaries, melee secondaries, throwables, regular and expendable support weapons, backpacks, and each other stratagem category), and nudges each multiplier against the difference, round after round (`--write` saves the result). Groups keep whatever share of the rolls the limits give them (for example, one regular support weapon per loadout); only the differences inside a group are evened out. The multipliers multiply with any odds rules. **Even odds** is a full on / off switch under the Rules list (on by default, with a one-line description beside it): switch it off and every item rolls at its raw odds. Unlike the default rows it is not removed with a × but toggled, and "Reset to system defaults" turns it back on (in the engine it is the `evenOdds` entry of `Engine.RULES`, switched off through `disabledRules`). The tables fit the default rules, so rules you add will shift the picture again. `tests/odds_calibration.js` rolls 20,000 seeded builds per faction and fails if items drift more than about ±20% from their group, which is the sign to run the tool again.

**Odds rules.** Besides pass / fail rules there are odds rules (Rules > Add your own rule > Odds): pick a tag or category, where it is rolled (every slot, or one slot / group of slots) and a multiplier from 0.05 to 20. 1 is normal, 0.5 is half as likely, 2 is twice as likely. They only change the random rolls (locks, requirements and the repair step ignore them), and there is one per selector and place (a new one replaces the old). The default odds row, **melee secondaries at a third of the usual odds** (`meleeWeight`, `x0.333`), is an ordinary row: remove it for normal odds, or add an odds rule for Melee in Secondary to change the number (giving it 0.333 again puts the default row back). Odds rules are not ranked in the priority tiers. In the engine they are `Engine.RULES` entries with `kind: "weight"` and the `weights` option.

**Repair step.** Before falling back to 2 or 3, a build that failed all 1000 random attempts is *repaired*: the engine takes the best attempt and tries every other eligible item in each slot you have not locked, keeps the single swap that helps most, and repeats (up to 12 rounds) until every rule holds or no swap helps. Swapped-in stratagems still obey the item caps and the in-game limits, locked slots are never touched, and it only runs when random rolling has already failed. This is what makes requests like "Fire = 4 stratagems" work: they are nearly impossible to roll but take a handful of swaps to fix. `generateLoadoutRelaxed({ repair: false })` turns it off (the parity test does that).

## Permanent ids

Every item's `id` in `hd2gear.csv` is permanent (2026-10-31). Players' browsers save their owned / blocked items and faction edits by id (`hd2_tracker`, `hd2_blocked`, `hd2_factions`), so an id must never be renumbered, reused or deleted; renaming an item is fine and keeps everyone's settings. The rules:

- A new item gets the next free number (highest id + 1). Row order is free; release order is the `release_date` column.
- To retire an item, set its `factions` to `none` rather than deleting the row.
- `tools/build_gear.py` keeps `hd2ids.lock.json` (every id that has shipped, with the item's name and category) and refuses to build if an id disappears, changes category (a sign the rows were renumbered), is duplicated, or a new id is not above the highest one that has shipped. It prints a note when an item was renamed. Commit the lock file with the CSV.
- Two names that were changed before ids existed (M-102 Fast Recon Vehicle -> Gunner FRV, G/40-K Meltamine -> Melta Mine) are mapped in `LEGACY_NAMES` in `docs/app.js` so old saves still find them.
