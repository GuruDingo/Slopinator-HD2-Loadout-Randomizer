// ui_smoke.js - loads the bundled page (dist/hd2-randomizer.html) in a fake browser (jsdom) and clicks through the main features.
//
//   npm install jsdom          (once, from the repo root; not needed to run the site itself)
//   python tools/build_gear.py --bundle && node tests/ui_smoke.js
//
// Not a visual test: it checks that the page builds, buttons do what they should, errors show up
// for bad input, and My Gear saves its state.
const FREE_SOURCES = ["base","req_p","req_o","req_h","req_b","req_e","req_r","super_citizen"];
const path = require("path");
const fs = require("fs");
const { JSDOM } = require("jsdom");

// The single-file bundle has every script inlined, so jsdom needs no file loading. Build it first:
//   python tools/build_gear.py --bundle
const indexFile = path.resolve(__dirname, "..", "dist", "hd2-randomizer.html");
// Once images are saved (docs/img), the bundle embeds them and every src would be a data: address. Most checks are about
// which picture goes where, so they run on the bundle with that list emptied (every src is then the wiki address);
// the "Saved images" section below covers the saved-copy behaviour, and the real bundle is checked at the end of it.
const rawBundle = fs.readFileSync(indexFile, "utf8");
// The page hides anything dated after today (Engine.releasedOnly). These tests run on a day when everything is out (HD2_TODAY, set before
// the page's scripts); the section "Release dates" near the end tries other days.
const onDay = (html) => html.replace("<script>", '<script>globalThis.HD2_TODAY = "9999-12-31";</script>\n<script>');
const bundleHtml = onDay(rawBundle.replace(/"images": \{[\s\S]*?\n \}\n\};/, '"images": {}\n};'));
let failed = 0;
function check(label, cond, extra) {
  console.log((cond ? "  ok   " : "  FAIL ") + label + (cond || !extra ? "" : "  -> " + extra));
  if (!cond) failed++;
}

(async function main() {
  const dom = new JSDOM(bundleHtml, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
  });
  await new Promise((resolve) => dom.window.addEventListener("load", resolve));
  const win = dom.window, doc = win.document;
  win.HTMLElement.prototype.scrollIntoView = function () {};
  win.confirm = () => true;
  const $ = (id) => doc.getElementById(id);
  const ACTIVE = win.HD2_DATA.items.filter((i) => i.factions.indexOf("none") === -1).length; // every item that can roll (the tests used to hard-code this number)
  // The totals count weapons and stratagems plus armor and boosters (never passives): TOT is what "items owned" shows when everything is owned.
  const XL = win.HD2_DATA.armor.concat(win.HD2_DATA.boosters), PASS_BY = {}; win.HD2_DATA.passives.forEach((p) => { PASS_BY[p.name] = p; });
  const TOT = ACTIVE + XL.length, BASE_X = XL.filter((e) => e.alwaysOwned).length;
  const xFactionOk = (e, f) => win.HD2Engine.worksFor(e.passive ? PASS_BY[e.passive] : e, f);
  const idOf = (name) => win.HD2_DATA.items.find((i) => i.name === name).id;
  const click = (el) => el.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
  const generate = () => $("controls").dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
  const setFaction = (v) => {
    doc.querySelector('input[name="faction"][value="' + v + '"]').checked = true;
    doc.querySelector('input[name="faction"][value="' + v + '"]').dispatchEvent(new win.Event("change", { bubbles: true }));
  };
  const change = () => new win.Event("change", { bubbles: true });
  const setExtras = (on) => { $("use-extras").checked = on; $("use-extras").dispatchEvent(new win.Event("change", { bubbles: true })); };
  const extrasDefaultOn = $("use-extras").checked;
  setExtras(false);   // the older tests below are about weapons and stratagems: they run with the armor passive / booster switch off
  const gearBox = (name) => doc.querySelector('#gear-list input[data-item="' + name + '"]');
  const blockBtn = (name) => doc.querySelector('#gear-list .block-btn[data-block="' + name + '"]');
  const rowOf = (name) => gearBox(name).closest(".gear-row");
  const nameStyle = (name) => win.getComputedStyle(rowOf(name).querySelector(".tr-name"));
  const blockBlock = (label) => Array.from(doc.querySelectorAll("#gear-list .wb-block")).find((b) => b.querySelector(".wb-name").textContent === label);
  // what a person sees: skips the red part while it is hidden
  const countText = (block) => Array.from(block.querySelector(".wb-count").childNodes)
    .filter((n) => !n.hidden).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim();
  const setOwnedItem = (name, on) => { const b = gearBox(name); b.checked = on; b.dispatchEvent(change()); };
  const poolText = () => $("pool-text").textContent;
  const ownOnly = (keys) => { click($("gear-clear")); keys.filter((k) => k !== "base").forEach((k) => click(doc.querySelector('[data-all="' + k + '"]'))); };
  const cards = () => doc.querySelectorAll("#results .item-card, #results .item-card2").length;
  const errors = () => Array.from(doc.querySelectorAll("#messages .msg.error")).map((e) => e.textContent);

  console.log("Page build");
  check("no script errors / HD2Engine loaded", typeof win.HD2Engine === "object");
  check("My Gear: 37 warbonds, the six Requisition shops grouped under one header (32 top-level blocks)", doc.querySelectorAll("#gear-list .wb-block:not(.wb-group):not(.x-sub-block)").length === 37 && doc.querySelectorAll("#gear-list .wb-group").length === 1 && doc.querySelectorAll("#gear-list > .wb-block").length === 32, doc.querySelectorAll("#gear-list .wb-block").length);
  check(ACTIVE + " gear rows (every active item)", doc.querySelectorAll("#gear-list .gear-row:not(.x-row):not(.x-dupe)").length === ACTIVE);
  // An item, armor or booster with no picture link yet (new, details still to come) shows a blank thumbnail instead.
  const NO_IMG = new Set(win.HD2_DATA.items.filter((i) => !i.imgUrl).map((i) => i.name));
  const NO_IMG_ALL = new Set(win.HD2_DATA.items.concat(win.HD2_DATA.armor, win.HD2_DATA.boosters, win.HD2_DATA.passives).filter((e) => !e.imgUrl).map((e) => e.name));
  const TODAY = new Date().toISOString().slice(0, 10);   // the real day: unreleased entries may still lack details
  check("every gear row has a lazy thumbnail from the item's image link (a blank one while it has none)", Array.from(doc.querySelectorAll("#gear-list .gear-row")).every((r) => {
    const i = r.querySelector("img.gear-thumb");
    if (i) return i.getAttribute("loading") === "lazy" && /^https:\/\//.test(i.getAttribute("src"));
    const name = (r.querySelector(".tr-name") || r.querySelector(".x-name") || {}).textContent;
    return !!r.querySelector(".gear-thumb-blank") && NO_IMG_ALL.has(name);
  }));
  { const t = rowOf("AR-23 Liberator").querySelector("img.gear-thumb"); t.dispatchEvent(new win.Event("error"));
    check("a thumbnail that can't load becomes a blank square of the same size", !rowOf("AR-23 Liberator").querySelector("img.gear-thumb") && !!rowOf("AR-23 Liberator").querySelector(".gear-thumb-blank")); }
  check("new browser starts with everything owned", $("grand-total").textContent === TOT + " / " + TOT + " items owned", $("grand-total").textContent);
  check("pool line on the Randomizer tab", new RegExp("Rolling from " + TOT + " of " + TOT + " items\\.").test(poolText()), poolText());
  check("old Warbonds / Exclude sections are gone", !$("warbond-grid") && !$("exclude-input"));
  check("Base Game rows: checked and locked", (() => { const b = Array.from(doc.querySelectorAll("#gear-list .wb-block")).find((x) => /Base Game/.test(x.textContent)); const boxes = Array.from(b.querySelectorAll("input[data-item]")); return boxes.length === 4 && boxes.every((c) => c.checked && c.disabled) && !b.querySelector("[data-all]"); })());
  const DEFAULTS = {}; win.HD2_DATA.items.forEach((i) => { DEFAULTS[i.name] = i.factions.join(","); });
  const defaultOf = (name) => DEFAULTS[name];
  const customCount = () => doc.querySelectorAll("#gear-list .gear-row.fac-custom").length;
  check("first visit wrote the owned list to localStorage", Object.keys(JSON.parse(win.localStorage.getItem("hd2_tracker"))).length === ACTIVE - win.HD2_DATA.items.filter((i) => (i.warbond === "base" || i.alwaysOwned) && i.factions.indexOf("none") === -1).length); // everything except the always-owned Base Game items
  check("9 lock inputs (7 slots, armor passive, booster)", doc.querySelectorAll("#lock-grid input").length === 9);
  check("datalists filled", $("dl-primary").children.length > 40 && $("dl-strat").children.length > 60);
  check("the rule builder lists the 45 titled tags, in sections from hd2tags.csv, in file order inside each", (() => {
    const tagGroups = Array.from(doc.querySelectorAll('#builder-body .b-row[data-role="must"] optgroup')).filter((g) => g.label !== "Categories" && !/^Item: /.test(g.label));
    const opts = tagGroups.flatMap((g) => Array.from(g.children));
    const t = opts.map((x) => x.textContent);
    const csv = win.HD2_DATA.tags;
    const expectedSections = []; csv.forEach((r) => { if (expectedSections.indexOf(r.group) === -1) expectedSections.push(r.group); });
    return opts.length === 45 && tagGroups.map((g) => g.label).join("|") === expectedSections.join("|")
      && tagGroups.every((g) => Array.from(g.children).every((o, k, a) => csv.find((r) => "tag:" + r.tag === o.value).group === g.label && (k === 0 || csv.findIndex((r) => "tag:" + r.tag === a[k - 1].value) < csv.findIndex((r) => "tag:" + r.tag === o.value))))
      && ["Team Assist", "Fire", "Laser", "Plasma", "Hand-Held Shield", "Explosive", "One-Handed", "Supply", "Support Weapon", "Cooldown", "Shotgun", "SMG", "Special", "Stun", "Smoke", "Jump", "Mech", "FRV", "Tank", "Rover", "Mortar", "Emplacement", "Impact", "No Ammo", "Non-Expendable Support"].every((n) => t.includes(n))
      && !opts.some((x) => ["tag:heal", "tag:taunt", "tag:beam"].includes(x.value)) && opts.some((x) => x.value === "tag:assist");
  })(), Array.from(doc.querySelectorAll('#builder-body .b-row[data-role="must"] optgroup')).map((g) => g.label + ": " + Array.from(g.children).map((x) => x.textContent).join(", ")).join(" | "));
  check("...Expendable and Non-Expendable Support come right after Support Weapon; Hand-Held Shield right after Shield; Charge is titled Cooldown", (() => {
    const t = Array.from(doc.querySelectorAll('#builder-body .b-row[data-role="must"] optgroup option')).map((o) => o.textContent);
    const at = (n) => t.indexOf(n);
    return at("Expendable") === at("Support Weapon") + 1 && at("Non-Expendable Support") === at("Expendable") + 1 && at("Hand-Held Shield") === at("Shield") + 1 && at("Cooldown") >= 0 && at("Charge") === -1;
  })(), "");
  check("autocomplete options carry names only (no category labels)",
    Array.from(doc.querySelectorAll("#dl-strat option")).every((o) => !o.hasAttribute("label")) &&
    $("dl-strat").querySelector("option[value='AC-8 Autocannon']") !== null);
  check("strike-through exists only on blocked rows", (doc.querySelector("style").textContent.match(/[^{}]+\{[^}]*line-through/g) || []).every((r) => /is-blocked/.test(r)));

  const css = doc.querySelector("style").textContent;
  check("tagline under the title", /A Loadout Randomizer Fan-Project/.test(doc.querySelector(".site-header .tagline").textContent));
  check("title is Helldiver Yellow; accent is Super Credit Blue", /color: #FFE900/i.test(css.match(/h1 \{[^}]*\}/)[0]) && /--accent: #70F5FF/.test(css));
  check("only the warning banner still uses the old yellow", (css.match(/[^{}]+\{[^}]*#f0c040/g) || []).every((r) => /rules-warning/.test(r)), (css.match(/[^{}]+\{[^}]*#f0c040/g) || []).join(" | "));
  check("faction colours defined", ["bug: #FF8D1F", "bot: #FF6161", "squid: #CD8AEA"].every((x) => new RegExp('data-faction="' + x.split(":")[0] + '"\\][^}]*' + x.split(" ")[1], "i").test(css)));
  check("My Gear view is always Helldiver Yellow, independent of faction", /#view-gear\s*\{[^}]*--accent:\s*#FFE900/i.test(css));
  check("Terminid Yellow is #FF8D1F", /data-faction="bug"\][^}]*#FF8D1F/i.test(css) && !/FFB901/i.test(css));
  check("theme starts at 'any'", doc.documentElement.getAttribute("data-faction") === "any");

  console.log("Generate");
  generate();
  check("default generate -> 7 cards", cards() === 7, cards());
  check("primary card is the wide one", doc.querySelectorAll("#results .item-card2").length === 1);
  check("no error banner", errors().length === 0, errors());
  $("count").value = "3"; generate();
  check("3 loadouts -> 21 cards + 3 headings", cards() === 21 && doc.querySelectorAll("#results h2").length === 3, cards());
  check("pills follow hd2tags.csv: titles from the CSV, left to right by pill_order", (() => {
    const order = win.HD2_DATA.tags.filter((t) => t.color && t.pillOrder).sort((x, y) => x.pillOrder - y.pillOrder).map((t) => t.title);
    return Array.from(doc.querySelectorAll("#results .tag-row")).every((row) => {
      const names = Array.from(row.querySelectorAll(".tag-pill")).map((p) => p.textContent);
      const idx = names.map((n) => order.indexOf(n));
      return idx.every((v, i) => v >= 0 && (i === 0 || idx[i - 1] < v));
    });
  })(), "");
  setFaction("bot"); $("count").value = "1"; generate();
  check("faction bot generates", cards() === 7);
  check("picking Automatons switches the page theme", doc.documentElement.getAttribute("data-faction") === "bot");
  check("results carry the faction's accent colour", $("results").style.getPropertyValue("--accent").toLowerCase() === "#ff6161", $("results").style.getPropertyValue("--accent"));
  setFaction("squid");
  check("switching faction later leaves existing results in their own colour", $("results").style.getPropertyValue("--accent").toLowerCase() === "#ff6161" && doc.documentElement.getAttribute("data-faction") === "squid");
  setFaction("any");

  console.log("Armor penetration icons");
  $("lock-primary").value = "SMG/FLAM-34 Stoker"; $("lock-strat1").value = "Eagle Airstrike"; $("lock-strat2").value = "AC-8 Autocannon";
  generate();
  const cardOf = (name) => Array.from(doc.querySelectorAll("#results .item-card, #results .item-card2")).find((c) => c.querySelector(".item-name").textContent === name);
  const apSrc = (name) => Array.from(cardOf(name).querySelectorAll(".ap-icon")).map((i) => i.getAttribute("src").replace(/^.*\//, ""));
  check("a two-mode weapon shows both icons, in order, with a separator", apSrc("SMG/FLAM-34 Stoker").join() === "Armor_AP2_Icon.png,Armor_AP4_Icon.png" && cardOf("SMG/FLAM-34 Stoker").querySelectorAll(".ap-sep").length === 1, apSrc("SMG/FLAM-34 Stoker").join());
  check("a single-mode weapon shows one icon (Autocannon = Heavy)", apSrc("AC-8 Autocannon").join() === "Armor_AP4_Icon.png" && cardOf("AC-8 Autocannon").querySelectorAll(".ap-sep").length === 0, apSrc("AC-8 Autocannon").join());
  check("icons come from the wiki and have a readable name", /^https:\/\/helldivers\.wiki\.gg\/images\/Armor_AP4_Icon\.png$/.test(cardOf("AC-8 Autocannon").querySelector(".ap-icon").getAttribute("src")) && /Heavy/.test(cardOf("AC-8 Autocannon").querySelector(".ap-icon").getAttribute("alt")));
  check("an attacking stratagem shows its icon too (Eagle Airstrike = Anti-Tank I)", apSrc("Eagle Airstrike").join() === "Armor_AP5_Icon.png");
  const ic = cardOf("SMG/FLAM-34 Stoker").querySelector(".ap-icon");
  ic.dispatchEvent(new win.Event("error"));
  check("an icon that fails to load is replaced by its name", cardOf("SMG/FLAM-34 Stoker").querySelector(".ap-text") && cardOf("SMG/FLAM-34 Stoker").querySelector(".ap-text").textContent === "Light", (cardOf("SMG/FLAM-34 Stoker").querySelector(".ap-row") || {}).textContent);
  // every weapon in the data produces an icon row on its card
  check("every weapon category has armor data to show", win.HD2_DATA.items.filter((i) => ["primary", "secondary", "throwable", "support"].includes(i.cat)).every((i) => i.armorPen.length >= 1 || (i.released && i.released > TODAY)));
  $("lock-primary").value = ""; $("lock-strat1").value = ""; $("lock-strat2").value = "";

  console.log("Pool line follows the faction");
  const validFor = (f) => win.HD2_DATA.items.filter((i) => win.HD2Engine.worksFor(i, f)).length + XL.filter((e) => xFactionOk(e, f)).length;
  check("any -> 'of N items' with N = every active item", new RegExp("of " + validFor("any") + " items").test(poolText()) && validFor("any") === TOT, poolText());
  for (const [f, adj] of [["bug", "Terminid"], ["bot", "Automaton"], ["squid", "Illuminate"]]) {
    setFaction(f);
    check(f + " -> denominator is the " + validFor(f) + " items valid for that faction", poolText().indexOf("of " + validFor(f) + " " + adj + "-compatible items") !== -1 && validFor(f) < TOT, poolText());
  }
  setFaction("bug");
  click(blockBtn(win.HD2_DATA.items.find((i) => win.HD2Engine.worksFor(i, "bug") && i.warbond !== "base").name));
  check("a blocked bug-valid item shows in the faction line", /1 blocked/.test(poolText()), poolText());
  click($("gear-unblock-all"));
  const botOnly = win.HD2_DATA.items.find((i) => !win.HD2Engine.worksFor(i, "bug") && win.HD2Engine.worksFor(i, "bot") && i.warbond !== "base").name;
  click(blockBtn(botOnly));
  check("blocking an item the faction can't use doesn't change that faction's line", !/blocked/.test(poolText()), poolText());
  click($("gear-unblock-all"));
  check("My Gear's own totals ignore the faction", $("grand-total").textContent === TOT + " / " + TOT + " items owned");
  setFaction("any");

  console.log("Validation");
  $("count").value = "0"; generate();
  check("count 0 -> error", errors().some((e) => /Loadouts must be/.test(e)), errors());
  $("count").value = "1";
  click($("gear-clear"));
  check("own nothing -> only the 6 Base Game items left in the pool", new RegExp("Rolling from " + (6 + BASE_X) + " of " + TOT).test(poolText()), poolText());
  generate();
  check("only the starting gear -> it still builds (two stratagems, two empty slots), no error", errors().length === 0 && cards() === 7 && doc.querySelectorAll("#results .is-empty").length === 2, errors());
  doc.querySelectorAll('#gear-list .gear-row:not(.x-row):not(.x-dupe)').forEach((row) => { if (row.querySelector("input").disabled) click(row.querySelector(".block-btn")); });
  generate();
  check("empty pool -> clear error", errors().some((e) => /gear pool is empty/.test(e)), errors());
  click($("gear-unblock-all")); click($("gear-select-all"));
  check("Unblock all + Own everything -> back to everything", new RegExp("Rolling from " + TOT + " of " + TOT).test(poolText()), poolText());
  $("lock-primary").value = "definitely not a gun"; generate();
  check("unknown lock -> error", errors().some((e) => /unknown item/.test(e)), errors());
  $("lock-primary").value = "AC-8 Autocannon"; generate();
  check("wrong-slot lock -> error", errors().some((e) => /can't go in this slot/.test(e)), errors());
  $("lock-primary").value = "";
  $("lock-strat1").value = "Eagle Airstrike"; $("lock-strat2").value = "eagle airstrike"; generate();
  check("duplicate strat lock -> error", errors().some((e) => /more than one stratagem slot/.test(e)), errors());
  $("lock-strat2").value = "";
  $("lock-strat1").value = "M-102 Gunner FRV"; $("lock-strat2").value = "M-103 Supply FRV"; generate();
  check("two locked FRVs -> in-game limit error", errors().some((e) => /only bring one FRV/.test(e)), errors());
  $("lock-strat1").value = "EXO-45 Patriot Exosuit"; $("lock-strat2").value = "EXO-55 Breakthrough Exosuit"; generate();
  check("two locked exosuits -> in-game limit error", errors().some((e) => /only bring one exosuit/.test(e)), errors());
  $("lock-strat1").value = "M-102 Gunner FRV"; $("lock-strat2").value = "EXO-45 Patriot Exosuit"; generate();
  check("one FRV + one exosuit lock is fine", !errors().some((e) => /only bring one/.test(e)), errors());
  $("lock-strat1").value = ""; $("lock-strat2").value = "";

  console.log("Locks, exclusions, requirements");
  $("lock-primary").value = "liberator"; // nickname, lower case
  $("lock-strat1").value = "AC-8 Autocannon";
  generate();
  const names = Array.from(doc.querySelectorAll("#results .item-name")).map((e) => e.textContent);
  check("nickname lock resolved to AR-23 Liberator", names[0] === "AR-23 Liberator", names[0]);
  check("strat 1 locked to Autocannon", names[3] === "AC-8 Autocannon", names[3]);
  check("two slots show as locked", doc.querySelectorAll("#results .lock-btn[aria-pressed=\"true\"]").length === 2);
  $("lock-primary").value = ""; $("lock-strat1").value = "";

  console.log("Slot locks and rerolls");
  const loadoutEls = () => Array.from(doc.querySelectorAll("#results .loadout"));
  const slotNames = (i) => Array.from(loadoutEls()[i].querySelectorAll(".item-name")).map((e) => e.textContent);
  const slotCard = (i, n) => loadoutEls()[i].querySelectorAll(".item-card, .item-card2")[n];
  const lockBtnAt = (i, n) => slotCard(i, n).querySelector(".lock-btn");
  const rerollBtnAt = (i, n) => slotCard(i, n).querySelector(".reroll-btn");
  const rerollAll = (i) => loadoutEls()[i].querySelector(".reroll-all-btn");
  check("form locks come through as locked cards", lockBtnAt(0, 0).getAttribute("aria-pressed") === "true" && lockBtnAt(0, 3).getAttribute("aria-pressed") === "true");
  check("a locked card's reroll button is disabled", rerollBtnAt(0, 0).disabled === true && rerollBtnAt(0, 1).disabled === false);
  check("reroll-unlocked button counts the 5 free slots", /\(5\)/.test(rerollAll(0).textContent), rerollAll(0).textContent);
  let before = slotNames(0);
  click(rerollBtnAt(0, 1)); // secondary
  let after = slotNames(0);
  check("rerolling one slot changes only that slot", after[1] !== before[1] && after.every((n, i) => i === 1 || n === before[i]), before.join("|") + " -> " + after.join("|"));
  check("rerolled slot keeps the locks", lockBtnAt(0, 0).getAttribute("aria-pressed") === "true" && after[0] === "AR-23 Liberator" && after[3] === "AC-8 Autocannon");
  let changedAlways = true;
  for (let n = 0; n < 15; n++) { const b = slotNames(0)[6]; click(rerollBtnAt(0, 6)); if (slotNames(0)[6] === b) changedAlways = false; }
  check("rerolling a slot always picks a different item when others exist (15 rerolls)", changedAlways);
  check("a single-slot reroll still gives 7 distinct slots", new Set(slotNames(0).slice(3)).size === 4 && cards() === 7);
  click(lockBtnAt(0, 2)); // lock the throwable
  check("clicking the lock locks the card", lockBtnAt(0, 2).getAttribute("aria-pressed") === "true" && rerollBtnAt(0, 2).disabled);
  check("...and the free count drops to 4", /\(4\)/.test(rerollAll(0).textContent), rerollAll(0).textContent);
  before = slotNames(0);
  let lockedStayed = true, somethingMoved = false;
  for (let n = 0; n < 10; n++) {
    click(rerollAll(0));
    const now = slotNames(0);
    if ([0, 2, 3].some((i) => now[i] !== before[i])) lockedStayed = false;
    if ([1, 4, 5, 6].some((i) => now[i] !== before[i])) somethingMoved = true;
    before = now;
  }
  check("reroll all unlocked keeps every locked slot (10 rerolls)", lockedStayed);
  check("...and does reroll the free ones", somethingMoved);
  click(lockBtnAt(0, 2));
  check("clicking again unlocks", lockBtnAt(0, 2).getAttribute("aria-pressed") === "false" && rerollBtnAt(0, 2).disabled === false);
  [1, 2, 4, 5, 6].forEach((n) => { if (lockBtnAt(0, n).getAttribute("aria-pressed") !== "true") click(lockBtnAt(0, n)); });
  check("all 7 locked -> reroll all unlocked is disabled", rerollAll(0).disabled === true && /\(0\)/.test(rerollAll(0).textContent));
  before = slotNames(0); click(rerollAll(0));
  check("...and does nothing when clicked", slotNames(0).join("|") === before.join("|"));
  $("lock-primary").value = ""; $("lock-strat1").value = "";
  $("count").value = "3"; generate();
  check("3 loadouts each get their own reroll button", doc.querySelectorAll("#results .reroll-all-btn").length === 3);
  const l1 = loadoutEls()[0], l3 = loadoutEls()[2], ra = slotNames(0), rb = slotNames(1), rc = slotNames(2);
  click(lockBtnAt(1, 0));
  for (let n = 0; n < 5; n++) click(rerollAll(1));
  check("rerolling loadout 2 leaves loadouts 1 and 3 alone", slotNames(0).join("|") === ra.join("|") && slotNames(2).join("|") === rc.join("|") && loadoutEls()[0] === l1 && loadoutEls()[2] === l3);
  check("...and keeps loadout 2's locked slot", slotNames(1)[0] === rb[0]);
  check("...and it moved something", slotNames(1).join("|") !== rb.join("|"));
  check("locks on one loadout don't appear on the others", lockBtnAt(0, 0).getAttribute("aria-pressed") === "false");
  {
    const lockBtns = (i, v) => loadoutEls()[i].querySelectorAll('.lock-btn[aria-pressed="' + v + '"]').length;
    const lockAllBtn = (i) => loadoutEls()[i].querySelector(".lock-all-btn"), unlockAllBtn = (i) => loadoutEls()[i].querySelector(".unlock-all-btn");
    check("with 3 loadouts there is one Reroll all loadouts button", doc.querySelectorAll("#results .reroll-every-btn").length === 1);
    click(lockAllBtn(2));
    check("Lock all locks every slot of that loadout only", lockBtns(2, "false") === 0 && lockBtns(2, "true") >= 7 && lockBtns(0, "true") === 0, lockBtns(2, "false") + " free");
    check("...Lock all is then disabled and Unlock all is enabled", lockAllBtn(2).disabled === true && unlockAllBtn(2).disabled === false);
    check("...and the other loadouts keep Unlock all disabled (nothing locked)", unlockAllBtn(0).disabled === true && lockAllBtn(0).disabled === false);
    const f0 = slotNames(0).join("|"), f2 = slotNames(2).join("|"); let moved0 = false, kept2 = true, keptLocks = true;
    for (let n = 0; n < 8; n++) {
      click(doc.querySelector("#results .reroll-every-btn"));
      if (slotNames(0).join("|") !== f0) moved0 = true;
      if (slotNames(2).join("|") !== f2) kept2 = false;
      if (lockBtns(2, "false") !== 0) keptLocks = false;
    }
    check("Reroll all loadouts rerolls the free loadouts (8 clicks)", moved0);
    check("...and leaves a fully locked loadout exactly as it was", kept2 && keptLocks);
    click(unlockAllBtn(2));
    check("Unlock all frees every slot", lockBtns(2, "true") === 0 && unlockAllBtn(2).disabled === true && lockAllBtn(2).disabled === false);
    click(lockAllBtn(0)); click(lockAllBtn(1)); click(lockAllBtn(2));
    click(doc.querySelector("#results .reroll-every-btn"));
    check("Reroll all loadouts with everything locked says so and changes nothing", /Every slot in every loadout is locked/.test($("messages").textContent));
    [0, 1, 2].forEach((i) => click(unlockAllBtn(i)));
  }
  $("count").value = "1"; generate();
  check("generating again starts with nothing locked", doc.querySelectorAll("#results .lock-btn[aria-pressed=\"true\"]").length === 0);
  check("a single loadout has no Reroll all loadouts button", doc.querySelectorAll("#results .reroll-every-btn").length === 0);
  // the faction a loadout was made for travels with its rerolls, even if you switch faction afterwards
  setFaction("bot"); generate();
  setFaction("squid");
  const botOk = (name) => win.HD2_DATA.items.find((i) => i.name === name).factions.some((f) => f === "bot" || f === "any");
  let allBot = true;
  for (let n = 0; n < 8; n++) { click(rerollAll(0)); click(rerollBtnAt(0, 4)); if (!slotNames(0).every(botOk)) allBot = false; }
  check("rerolls keep the faction the loadout was generated for", allBot);
  check("...and its colour", $("results").style.getPropertyValue("--accent").toLowerCase() === "#ff6161");
  setFaction("any");

  click(blockBtn("AR-23 Liberator"));
  check("Block button pressed", blockBtn("AR-23 Liberator").getAttribute("aria-pressed") === "true");
  check("pool line counts it", new RegExp("Rolling from " + (TOT - 1) + " of " + TOT + ".*1 blocked").test(poolText()), poolText());
  check("block saved (by the item's permanent id, not its name)", JSON.parse(win.localStorage.getItem("hd2_blocked")).includes(idOf("AR-23 Liberator")) && !JSON.parse(win.localStorage.getItem("hd2_blocked")).includes("AR-23 Liberator"));
  $("lock-primary").value = "AR-23 Liberator"; generate();
  check("locking a blocked item -> error", errors().some((e) => /isn't in your gear pool \(blocked\)/.test(e)), errors());
  $("lock-primary").value = "";
  let sawExcluded = false;
  for (let i = 0; i < 25; i++) {
    generate();
    if (Array.from(doc.querySelectorAll("#results .item-name")).some((e) => e.textContent === "AR-23 Liberator")) sawExcluded = true;
  }
  check("blocked item never rolls (25 tries)", !sawExcluded);
  click(blockBtn("AR-23 Liberator"));
  check("Block toggles back off", blockBtn("AR-23 Liberator").getAttribute("aria-pressed") === "false" && new RegExp("Rolling from " + TOT + " of " + TOT).test(poolText()));
  setOwnedItem("AC-8 Autocannon", false);
  $("lock-strat1").value = "AC-8 Autocannon"; generate();
  check("locking an item you don't own -> error", errors().some((e) => /not owned/.test(e)), errors());
  $("lock-strat1").value = "";
  setOwnedItem("AC-8 Autocannon", true);

  // A plain "tag, whole loadout, at least / at most / exactly N" rule through the builder (it edits the tag's row).
  const addRule = (tag, op, n) => {
    const m = doc.querySelector('#builder-body .b-row[data-role="must"]'), fire = (el) => el.dispatchEvent(new win.Event("change", { bubbles: true }));
    m.querySelector(".b-sel").value = "tag:" + tag; fire(m.querySelector(".b-sel"));
    m.querySelector(".b-scope").value = "all"; fire(m.querySelector(".b-scope"));
    m.querySelector(".b-op").value = op; fire(m.querySelector(".b-op"));
    m.querySelector(".b-n").value = String(n); click($("b-add"));
  };
  const chips = () => Array.from(doc.querySelectorAll("#require-chips .chip"));
  const chipTexts = () => chips().map((c) => c.firstChild.textContent);
  const chipFor = (tag) => doc.querySelector('#require-chips .chip[data-tag="' + tag + '"]');
  const removeChip = (tag) => click(chipFor(tag).querySelector("button"));
  // Every default rule is a row, listed from the highest priority tier to the lowest, the limits last.
  // Default rows are written the way the player's own rules are (tag, sign, number, scope); the plain-words wording is the tooltip.
  const DEFAULT_ROWS = ["Backpack = 1", "Support Weapon ≥ 1", "Anti-Tank ≥ 1", "Chaff Killer ≥ 1 (primary + secondary)", "Base Breaker ≥ 1",
    "If Non-Expendable Support ≥ 1, then Expendable ≤ 0",
    "Medium Killer ≥ 1", "Panic Weapon ≥ 1", "If Base Breaker = 0 (all three weapons), then Base Breaker ≥ 2 (stratagems)",
    "If Hand-Held Shield ≥ 1, then either One-Handed Melee ≥ 1, or One-Handed Primary = 1", "If No Ammo ≥ 2, then Supply ≤ 0",
    "Non-Expendable Support ≤ 1", "Expendable ≤ 2", "Utility ≤ 2", "Vehicle ≤ 1", "Eagle ≤ 2", "Mines ≤ 1",
    "Melee Secondary ×0.33 odds"];
  const ruleChip = (id) => doc.querySelector('#require-chips .chip[data-rule="' + id + '"]');
  check("every default rule starts as a dim row (no switches), highest priority first", chipTexts().join("|") === DEFAULT_ROWS.join("|") && chips().every((c) => c.classList.contains("preset")) && !doc.querySelector("#rules-default") && !doc.querySelector('#rules-section input[role="switch"]:not(#even-odds)'), chipTexts().join("|"));
  check("...with no reset buttons yet, and nothing counted in the summary", $("presets-reset").hidden && $("custom-clear").hidden && $("rules-summary").textContent === "");
  check("a default row's tooltip names its priority", /preferred/.test(ruleChip("shield").title) && /core/.test(chipFor("armor").title) && /preferred/.test(chipFor("vehicle").title), ruleChip("shield").title + " / " + chipFor("armor").title);
  addRule("demo", "min", 3);
  check("adding a rule for a default row's tag edits that row (not a second chip)", chips().length === DEFAULT_ROWS.length && chipTexts().includes("Base Breaker ≥ 3") && !chipFor("demo").classList.contains("preset"), chipTexts().join("|"));
  check("...shows the reset button and counts one edited rule", !$("presets-reset").hidden && /1 edited/.test($("rules-summary").textContent), $("rules-summary").textContent);
  $("count").value = "4"; generate();
  check("require demo>=3 still generates", cards() === 28, cards() + " " + errors());
  $("count").value = "1";
  addRule("vehicle", "min", 4); // only one FRV, tank and exosuit exist -> max 3
  generate();
  check("unmeetable requirement still builds 7 cards (no error)", cards() === 28 || cards() === 7, cards() + " " + errors());
  check("...and lists the unmet requirement in a banner", /Rule: at least 4 Vehicle/.test((doc.querySelector("#results .rules-warning") || {}).textContent || ""),
    (doc.querySelector("#results .rules-warning") || {}).textContent);
  check("...with a Why? detail and the rule's priority shown", !!doc.querySelector("#results .rules-warning details.why") && /\[Overwrite\]/.test((doc.querySelector("#results .rules-warning") || {}).textContent || ""), (doc.querySelector("#results .rules-warning") || {}).textContent);
  check("...with no red error message", errors().length === 0, errors());
  check("'at least 4 vehicles' replaced the default 'at most 1' (the default's side of the clash is dropped)", chipTexts().includes("Vehicle ≥ 4") && !chipTexts().includes("Vehicle ≤ 1"), chipTexts().join("|"));
  chips().forEach((c) => click(c.querySelector("button")));
  check("every row is removable, defaults included", chips().length === 0 && new RegExp(DEFAULT_ROWS.length + " off").test($("rules-summary").textContent), $("rules-summary").textContent);
  generate();
  check("with every rule removed a build still generates", cards() === 7 && errors().length === 0 && !doc.querySelector("#results .rules-warning"), cards() + " " + errors());
  click($("presets-reset"));
  check("'Reset to system defaults' brings every default row back", chipTexts().join("|") === DEFAULT_ROWS.join("|") && chips().every((c) => c.classList.contains("preset")) && $("presets-reset").hidden && $("rules-summary").textContent === "", chipTexts().join("|"));

  console.log("Rules panel");
  check("rules panel is one list: no 'Require tags', no separate default switches", !/Require tags/.test(doc.body.textContent) && /Rules/.test($("rules-section").textContent) && !/Additional rules/.test($("rules-section").textContent) && !doc.querySelector("#rules-default"));
  check("operator offers at least / at most / exactly", Array.from(doc.querySelectorAll('#builder-body .b-row[data-role="must"] .b-op option')).map((o) => o.textContent).join("|") === "at least|at most|exactly");
  check("in-game limits row is shown and has no switch", /1 FRV, 1 tank and 1 exosuit/.test($("rules-section").textContent) && doc.querySelectorAll("#rules-section .rule-row.locked input").length === 0);
  addRule("eagle", "max", 1); addRule("sentry", "eq", 0); addRule("chaff", "min", 2); addRule("chaff", "max", 3);
  check("chips: at most / exactly / range (Eagle edits its default row; the others are added after the defaults)", chipTexts().join("|") === DEFAULT_ROWS.join("|").replace("Eagle ≤ 2", "Eagle ≤ 1") + "|Sentry = 0|Chaff Killer 2–3", chipTexts().join("|"));
  check("summary counts added and edited rules", /2 added, 1 edited/.test($("rules-summary").textContent), $("rules-summary").textContent);
  addRule("chaff", "min", 5);
  check("a contradictory range is refused with a message", errors().some((e) => /can't both hold/.test(e)) && chipTexts().includes("Chaff Killer 2–3"), errors());
  addRule("chaff", "min", 0);
  check("'at least 0' is refused", errors().some((e) => /1 to 7/.test(e)), errors());
  addRule("chaff", "eq", 2);
  check("exactly replaces the range", chipTexts().includes("Chaff Killer = 2"), chipTexts().join("|"));
  $("count").value = "3"; generate();
  check("builds with added rules; no unmet rule banner for the ones that can be met", cards() === 21 && !/Rule: at most 1 Eagle|Rule: exactly 0 Sentry/.test((doc.querySelector("#results") || {}).textContent), cards() + " " + errors());
  $("count").value = "1";
  addRule("eagle", "min", 3);
  check("'at least 3' against the player's own 'at most 1' is refused (only a DEFAULT number gives way)", errors().some((e) => /can't both hold/.test(e)) && chipTexts().includes("Eagle ≤ 1"), errors().concat(chipTexts()).join("|"));
  addRule("eagle", "eq", 2); addRule("eagle", "max", 1);
  check("a clash with the player's own earlier rule is refused", errors().some((e) => /can't both hold/.test(e)) && chipTexts().includes("Eagle = 2"), errors().concat(chipTexts()).join("|"));
  addRule("armor", "max", 2);
  check("'at most 2' on a default 'at least 1' row makes the range 1–2", chipTexts().includes("Anti-Tank 1–2"), chipTexts().join("|"));
  addRule("vehicle", "max", 2); addRule("vehicle", "max", 1);
  check("editing a row back to its default makes it a dim default row again", chipFor("vehicle").classList.contains("preset") && chipTexts().includes("Vehicle ≤ 1"), chipTexts().join("|"));
  chips().forEach((c) => click(c.querySelector("button")));
  check("rule chips removable", chips().length === 0);
  addRule("armor", "min", 2); addRule("sentry", "min", 1);
  click($("presets-reset"));
  check("'Reset to system defaults' restores the defaults but keeps rules added for other tags", chipTexts().join("|") === DEFAULT_ROWS.join("|") + "|Sentry ≥ 1", chipTexts().join("|"));
  check("'Clear custom rules' shows once a rule is added for a tag with no default row", !$("custom-clear").hidden);
  addRule("armor", "min", 2); addRule("shield", "min", 1); addRule("laser", "max", 1);
  click($("custom-clear"));
  check("'Clear custom rules' removes only the added rules, not the default rows (edited ones included)", chipTexts().join("|") === DEFAULT_ROWS.join("|").replace("Anti-Tank ≥ 1", "Anti-Tank ≥ 2") && $("custom-clear").hidden && !$("presets-reset").hidden && /1 edited/.test($("rules-summary").textContent), chipTexts().join("|"));
  click($("presets-reset"));
  addRule("sentry", "min", 1);
  removeChip("sentry");
  check("...and removing the last extra rule leaves just the defaults, nothing counted", chipTexts().join("|") === DEFAULT_ROWS.join("|") && $("rules-summary").textContent === "");

  click(ruleChip("capMixed").querySelector("button"));
  check("removing a generic default row (never mix support types: the If Non-Expendable Support ≥ 1, then Expendable ≤ 0 row) drops it, shows reset and counts it as off", !ruleChip("capMixed") && chips().length === DEFAULT_ROWS.length - 1 && !$("presets-reset").hidden && /1 off/.test($("rules-summary").textContent), $("rules-summary").textContent);
  check("...and saves it", JSON.stringify(JSON.parse(win.localStorage.getItem("hd2_settings")).disabledRules) === '["capMixed"]', win.localStorage.getItem("hd2_settings"));
  click(ruleChip("demoEscalation").querySelector("button"));
  generate();
  check("builds still generate with rules removed", cards() === 7 && errors().length === 0, cards() + " " + errors());
  click($("presets-reset"));
  check("'Reset to system defaults' brings those back too, and saves that", chipTexts().join("|") === DEFAULT_ROWS.join("|") && $("rules-summary").textContent === "" && JSON.parse(win.localStorage.getItem("hd2_settings")).disabledRules.length === 0);

  console.log("Rule builder");
  const setv = (el, v) => { el.value = v; el.dispatchEvent(new win.Event("change", { bubbles: true })); };
  const bRow = (role) => doc.querySelector('#builder-body .b-row[data-role="' + role + '"]');
  check("each rule-builder row explains its pick: description, item count and a few examples", (() => {
    setv(bRow("must").querySelector(".b-sel"), "tag:fire");
    const t = bRow("must").querySelector(".b-hint").textContent;
    const n = win.HD2_DATA.items.filter((i) => i.factions.indexOf("none") === -1 && i.tags.indexOf("fire") !== -1).length;
    return t.indexOf("Sets enemies on fire") === 0 && t.indexOf(n + " items (e.g. ") !== -1;
  })(), bRow("must").querySelector(".b-hint").textContent);
  check("...hovering shows every item (tooltip); clicking swaps the line for the full list and back", (() => {
    const d = bRow("must").querySelector(".b-hint"); const short = d.textContent;
    const n = Number(/(\d+) items/.exec(short)[1]);
    if (d.title.split(", ").length !== n) return false;
    d.dispatchEvent(new win.Event("click", { bubbles: true }));
    const open = d.textContent.split(", ").length === n && d.classList.contains("open");
    d.dispatchEvent(new win.Event("click", { bubbles: true }));
    return open && d.textContent === short;
  })());
  check("...a category gets one too, and retired items are not counted", (() => {
    setv(bRow("must").querySelector(".b-sel"), "cat:vehicle");
    const t = bRow("must").querySelector(".b-hint").textContent;
    const n = win.HD2_DATA.items.filter((i) => i.factions.indexOf("none") === -1 && i.cat === "vehicle").length;
    return t.indexOf("Vehicles") === 0 && t.indexOf(" " + n + " items") !== -1;
  })(), bRow("must").querySelector(".b-hint").textContent);
  check("...every titled tag has a description in the data", win.HD2_DATA.tags.every((r) => r.description && r.description.length > 3));
  setv(bRow("must").querySelector(".b-sel"), bRow("must").querySelector(".b-sel").options[0].value);
  const build = (when, must) => {
    doc.querySelectorAll("#builder-body #b-when .chip-x").forEach((b) => click(b));
    when.forEach((w) => { click($("b-add-if")); const rows = doc.querySelectorAll('#builder-body .b-row[data-role="when"]'); const r = rows[rows.length - 1]; setv(r.querySelector(".b-sel"), w[0]); setv(r.querySelector(".b-scope"), w[1]); setv(r.querySelector(".b-op"), w[2]); r.querySelector(".b-n").value = String(w[3]); });
    const m = bRow("must"); setv(m.querySelector(".b-sel"), must[0]); setv(m.querySelector(".b-scope"), must[1]); setv(m.querySelector(".b-op"), must[2]); m.querySelector(".b-n").value = String(must[3]);
    click($("b-add"));
  };
  check("the builder offers tags and categories (no groups any more), and every scope", Array.from(bRow("must").querySelectorAll("optgroup")).map((g) => g.label).filter((l) => !/^Item: /.test(l)).join("|") === win.HD2_DATA.tags.map((r) => r.group).filter((g, k, a) => a.indexOf(g) === k).concat("Categories").join("|") && bRow("must").querySelectorAll(".b-scope option").length === 7 && !!bRow("must").querySelector('option[value="cat:orbital"]') && !bRow("must").querySelector('option[value^="grp:"]') && !!bRow("must").querySelector('option[value="tag:nonexp"]'));
  build([], ["cat:orbital", "all", "max", 0]);
  check("a category rule becomes a row (and 'Clear custom rules' appears)", chipTexts().includes("Orbital ≤ 0") && !$("custom-clear").hidden && /1 added/.test($("rules-summary").textContent), chipTexts().join("|"));
  check("...and is saved with the other settings", JSON.stringify(JSON.parse(win.localStorage.getItem("hd2_settings")).customRules) === '[{"must":{"sel":"cat:orbital","scope":"all","max":0}}]', win.localStorage.getItem("hd2_settings"));
  build([], ["cat:orbital", "all", "max", 0]);
  check("the same rule twice is refused", errors().some((e) => /already have that rule/.test(e)) && chipTexts().filter((t) => t === "Orbital ≤ 0").length === 1, errors());
  build([], ["tag:armor", "all", "min", 0]);
  check("'at least 0' is refused in the builder", errors().some((e) => /Check the numbers/.test(e)));
  build([["cat:eagle", "strats", "min", 2]], ["cat:sentry", "all", "max", 0]);
  check("an if / then rule reads as a sentence, and the ‘if’ rows clear after adding", chipTexts().includes("If Eagle ≥ 2, then Sentry ≤ 0") && doc.querySelectorAll('#builder-body .b-row[data-role="when"]').length === 0, chipTexts().join("|"));
  build([["cat:eagle", "all", "min", 1], ["cat:orbital", "all", "min", 1]], ["tag:supply", "strats", "max", 0]);
  check("two ‘if’ conditions are joined with 'and'", chipTexts().includes("If Eagle ≥ 1 and Orbital ≥ 1, then Supply ≤ 0"), chipTexts().join("|"));
  click($("b-add-if")); click($("b-add-if")); if (!$("b-add-if").hidden) click($("b-add-if"));
  check("at most two ‘if’ conditions can be added", doc.querySelectorAll('#builder-body .b-row[data-role="when"]').length === 2 && $("b-add-if").hidden);
  doc.querySelectorAll("#builder-body #b-when .chip-x").forEach((b) => click(b));
  check("...and each can be removed again", doc.querySelectorAll('#builder-body .b-row[data-role="when"]').length === 0 && !$("b-add-if").hidden);
  // a specific item
  const itemGroups = Array.from(bRow("must").querySelectorAll("optgroup")).filter((g) => /^Item: /.test(g.label));
  const itemOpts = itemGroups.flatMap((g) => Array.from(g.children));
  check("the builder also lists every active item by name, grouped by category", itemOpts.length === ACTIVE && itemOpts.every((o) => /^item:\d+$/.test(o.value)) && itemGroups.length === 10 && itemOpts.some((o) => o.textContent === "SH-32 Shield Generator Pack"), itemGroups.length + " groups, " + itemOpts.length);
  const shieldPack = itemOpts.find((o) => o.textContent === "SH-32 Shield Generator Pack").value;
  click($("b-add-if"));
  const itemIf = doc.querySelector('#builder-body .b-row[data-role="when"]');
  setv(itemIf.querySelector(".b-sel"), "cat:vehicle"); setv(itemIf.querySelector(".b-scope"), "all"); setv(itemIf.querySelector(".b-op"), "eq"); itemIf.querySelector(".b-n").value = "1";
  setv(bRow("must").querySelector(".b-sel"), shieldPack); setv(bRow("must").querySelector(".b-scope"), "all"); setv(bRow("must").querySelector(".b-op"), "eq"); bRow("must").querySelector(".b-n").value = "1";
  check("picking an item shows its category and tags under the drop-down", /Backpack/.test(bRow("must").querySelector(".b-hint").textContent), bRow("must").querySelector(".b-hint").textContent);
  click($("b-add"));
  check("a rule about one item reads with its name in quotes, and is saved with the item's id", chipTexts().includes('If Vehicle = 1, then "SH-32 Shield Generator Pack" = 1') && JSON.parse(win.localStorage.getItem("hd2_settings")).customRules.slice(-1)[0].must.sel === shieldPack, chipTexts().join("|"));
  // "+ or" inside an ‘if’
  click($("b-add-if"));
  const ifRow = doc.querySelector('#builder-body .b-row[data-role="when"]');
  const setAlt0 = (row, sel, scope, op, n) => { setv(row.querySelector(".b-sel"), sel); setv(row.querySelector(".b-scope"), scope); setv(row.querySelector(".b-op"), op); row.querySelector(".b-n").value = String(n); };
  setAlt0(ifRow, "cat:eagle", "strats", "min", 2);
  click(doc.querySelector("#builder-body .b-or-btn"));
  const ifAlts = () => doc.querySelectorAll('#builder-body .b-row[data-role="when-alt"]');
  setAlt0(ifAlts()[0], "cat:orbital", "strats", "min", 2);
  check("'+ or' under an ‘if’ adds an ‘or’ row to that ‘if’", ifAlts().length === 1 && ifAlts()[0].querySelector(".b-prefix").textContent === "or");
  click(doc.querySelector("#builder-body .b-or-btn")); click(doc.querySelector("#builder-body .b-or-btn"));
  check("...up to two extra alternatives", ifAlts().length === 2 && doc.querySelector("#builder-body .b-or-btn").hidden);
  click(ifAlts()[1].querySelector(":scope > .chip-x"));
  check("...and one can be removed again", ifAlts().length === 1 && !doc.querySelector("#builder-body .b-or-btn").hidden);
  setAlt0(bRow("must"), "cat:sentry", "all", "max", 0);
  click($("b-add"));
  check("an either / or ‘if’ reads 'A or B' and is saved as `when: [{ any }]`", chipTexts().includes("If Eagle ≥ 2 or Orbital ≥ 2, then Sentry ≤ 0") && (() => { const r = JSON.parse(win.localStorage.getItem("hd2_settings")).customRules.slice(-1)[0]; return r && r.when && r.when[0].any && r.when[0].any.length === 2; })(), chipTexts().join("|"));
  check("...and the ‘if’ rows clear after adding", doc.querySelectorAll('#builder-body .b-row[data-role="when"]').length === 0 && ifAlts().length === 0);
  // either / or alternatives and several tags on one item
  const setAlt = (row, sel, scope, op, n) => { setv(row.querySelector(".b-sel"), sel); setv(row.querySelector(".b-scope"), scope); setv(row.querySelector(".b-op"), op); row.querySelector(".b-n").value = String(n); };
  const altRows = () => doc.querySelectorAll('#builder-body .b-row[data-role="alt"]');
  click($("b-add-if")); setAlt(doc.querySelector('#builder-body .b-row[data-role="when"]'), "tag:handheld", "strats", "min", 1);
  setAlt(bRow("must"), "tag:onehand", "all", "min", 1);
  click(bRow("must").querySelector(".b-and"));
  const parts = bRow("must").querySelectorAll(".b-sel");
  check("'+ and' adds a second tag drop-down to the same row", parts.length === 2 && /^then/.test(bRow("must").querySelector(".b-prefix").textContent));
  setv(parts[1], "tag:melee");
  click($("b-add-or")); setAlt(altRows()[0], "tag:onehand", "primary", "eq", 1);
  check("'+ Add an or alternative' adds a row, and the first row reads 'then either'", altRows().length === 1 && /either/.test(bRow("must").querySelector(".b-prefix").textContent) && altRows()[0].querySelector(".b-prefix").textContent === "or");
  click($("b-add-or")); click($("b-add-or"));
  check("at most three alternatives (the first row and two more)", altRows().length === 2 && $("b-add-or").hidden);
  click(altRows()[1].querySelector(":scope > .chip-x"));
  check("...and an alternative can be removed again", altRows().length === 1 && !$("b-add-or").hidden);
  click($("b-add"));
  check("an either / or rule with two tags on one item reads as a sentence (like the default one, so twice)", chipTexts().filter((t) => t === "If Hand-Held Shield ≥ 1, then either One-Handed Melee ≥ 1, or One-Handed Primary = 1").length === 2, chipTexts().join("|"));
  check("...and is saved as `any`, with the tags joined by &", (() => { const r = JSON.parse(win.localStorage.getItem("hd2_settings")).customRules.slice(-1)[0]; return r && r.any && r.any.length === 2 && r.any[0].sel === "tag:onehand&tag:melee" && r.any[1].scope === "primary" && !r.must; })(), win.localStorage.getItem("hd2_settings"));
  check("...and the alternative rows clear after adding", altRows().length === 0 && bRow("must").querySelectorAll(".b-sel").length === 1, altRows().length + " " + bRow("must").querySelectorAll(".b-sel").length + " " + errors());
  // odds rules (start from the plain defaults)
  if (!$("custom-clear").hidden) click($("custom-clear"));
  if (!$("presets-reset").hidden) click($("presets-reset"));
  const oddsRow = () => bRow("odds");
  const addOdds = (sel, scope, n) => { setv(oddsRow().querySelector(".b-sel"), sel); setv(oddsRow().querySelector(".b-scope"), scope); oddsRow().querySelector(".b-n").value = String(n); click($("odds-add")); };
  check("the builder has an odds row (selector, where, multiplier)", !!oddsRow() && !!$("odds-add"));
  addOdds("tag:melee", "secondary", 3);
  check("an odds rule for the default melee rule edits that row: it becomes ×3 and the default text goes", chipTexts().includes("Melee Secondary ×3 odds") && !chipTexts().includes("Melee Secondary ×0.33 odds") && chips().length === DEFAULT_ROWS.length && /1 edited/.test($("rules-summary").textContent), chipTexts().join("|") + " " + $("rules-summary").textContent);
  check("...and it is saved", (JSON.parse(win.localStorage.getItem("hd2_settings")).weights || []).some((w) => w.sel === "tag:melee" && w.scope === "secondary" && w.factor === 3), win.localStorage.getItem("hd2_settings"));
  addOdds("tag:melee", "secondary", 0.333);
  check("giving it the default number again puts the default row back", chipTexts().includes("Melee Secondary ×0.33 odds") && !chipTexts().includes("Melee Secondary ×3 odds") && $("rules-summary").textContent === "", chipTexts().join("|"));
  addOdds("cat:eagle", "strats", 0.5);
  check("another odds rule is added as its own row", chipTexts().includes("Eagle ×0.5 odds") && chips().length === DEFAULT_ROWS.length + 1 && /1 added/.test($("rules-summary").textContent), chipTexts().join("|"));
  addOdds("cat:eagle", "strats", 2);
  check("one odds rule per selector and place: a second replaces the first", chipTexts().includes("Eagle ×2 odds") && !chipTexts().includes("Eagle ×0.5 odds") && chips().length === DEFAULT_ROWS.length + 1);
  $("count").value = "3"; generate();
  check("builds generate with odds rules in play", cards() === 21 && errors().length === 0, cards() + " " + errors());
  addOdds("tag:fire", "all", 99);
  check("an odds number outside 0.05 to 20 is refused", errors().some((e) => /odds rule can't be built/.test(e)) && chips().length === DEFAULT_ROWS.length + 1, errors());
  click(doc.querySelector('#require-chips .chip[title^="Your odds rule"] button'));
  check("an odds rule can be removed", chips().length === DEFAULT_ROWS.length, chipTexts().join("|"));
  click(ruleChip("meleeWeight").querySelector("button"));
  check("the default odds row can be removed and counts as off", !ruleChip("meleeWeight") && chips().length === DEFAULT_ROWS.length - 1 && /1 off/.test($("rules-summary").textContent), $("rules-summary").textContent);
  click($("presets-reset"));
  check("'Reset to system defaults' brings the odds row back", !!ruleChip("meleeWeight") && chips().length === DEFAULT_ROWS.length, chipTexts().join("|"));
  addOdds("cat:eagle", "strats", 2); click($("custom-clear"));
  check("'Clear custom rules' removes the added odds rules too", chips().length === DEFAULT_ROWS.length && !chipTexts().some((t) => /Eagle ×/.test(t)), chipTexts().join("|"));
  check("the locked game-rules row sits between the rule chips and the Calibrate odds switch", (() => {
    const chipsEl = $("require-chips"), locked = doc.querySelector("#rules-section .rule-row.locked"), odds = $("even-odds-row");
    const follows = (a, b) => !!(a.compareDocumentPosition(b) & win.Node.DOCUMENT_POSITION_FOLLOWING);
    return !!locked && follows(chipsEl, locked) && follows(locked, odds) && /^\s*Calibrate odds/.test(odds.textContent);
  })());
  const evenSwitch = () => $("even-odds");
  check("Calibrate odds is a real on / off switch under the list (on by default), not a removable row", !ruleChip("evenOdds") && evenSwitch().getAttribute("role") === "switch" && evenSwitch().checked && /rolled a bit less/.test($("odds-note").textContent), $("odds-note").textContent);
  click(evenSwitch());
  check("switching it off changes the note, is saved as a switched-off default and shows in the summary", !evenSwitch().checked && /^Off:/.test($("odds-note").textContent) && JSON.parse(win.localStorage.getItem("hd2_settings")).disabledRules.includes("evenOdds") && /1 off/.test($("rules-summary").textContent) && chips().length === DEFAULT_ROWS.length, $("odds-note").textContent + " " + $("rules-summary").textContent);
  click($("presets-reset"));
  check("'Reset to system defaults' switches it back on", evenSwitch().checked && /rolled a bit less/.test($("odds-note").textContent) && !JSON.parse(win.localStorage.getItem("hd2_settings")).disabledRules.includes("evenOdds"));
  click(evenSwitch()); click(evenSwitch());
  check("it can be switched off and on again", evenSwitch().checked && $("rules-summary").textContent === "", $("rules-summary").textContent);
  build([], ["cat:sentry", "all", "min", 7]);
  $("count").value = "2"; generate();
  check("custom rules are used when generating (no red error), builds still complete", cards() === 14 && errors().length === 0, cards() + " " + errors());
  check("...and a custom rule the build can't meet is listed by its sentence", /Rule: Sentry ≥ 7 \(this build has \d\)/.test((doc.querySelector("#results .rules-warning") || {}).textContent || ""), (doc.querySelector("#results .rules-warning") || {}).textContent);
  $("count").value = "1";
  click($("custom-clear"));
  check("'Clear custom rules' removes every custom rule, and saves that", chipTexts().join("|") === DEFAULT_ROWS.join("|") && JSON.parse(win.localStorage.getItem("hd2_settings")).customRules.length === 0 && $("custom-clear").hidden && $("rules-summary").textContent === "");
  removeChip("panic");   // the Panic Weapon default row is removed; it must be saved as a switched-off rule

  console.log("Locks that break rules");
  $("lock-strat1").value = "Eagle Airstrike"; $("lock-strat2").value = "Orbital Gas Strike";
  $("lock-strat3").value = "Orbital Smoke Strike"; $("lock-strat4").value = "Eagle Strafing Run";
  generate();
  check("all 4 stratagems locked, no backpack -> builds", cards() === 7 && errors().length === 0, cards() + " " + errors());
  check("...and the backpack rule is not flagged", !/backpack/i.test((doc.querySelector("#results .rules-warning") || {}).textContent || ""));
  ["strat1", "strat2", "strat3", "strat4"].forEach((k) => ($("lock-" + k).value = ""));

  console.log("Faction fallback");
  setFaction("bug");
  ownOnly(["base", "cutting_edge", "urban_legends"]);
  check("a small collection -> small pool, most warbonds not owned", (() => { const m = /Rolling from (\d+) of (\d+)/.exec(poolText()); return m && Number(m[1]) > 6 && Number(m[1]) < Number(m[2]) / 2; })(), poolText());
  generate();
  check("bug + a small collection with too little for bugs -> off-faction banner shown", !!doc.querySelector("#results .faction-warning"));
  check("...with a Why? detail that names the reason", /Why\?/.test((doc.querySelector("#results .faction-warning details.why") || {}).textContent || ""), (doc.querySelector("#results .faction-warning") || {}).textContent);
  check("...and each OFF-FACTION badge on a card explains itself", Array.from(doc.querySelectorAll("#results .item-card .suboptimal-badge, #results .item-card2 .suboptimal-badge")).every((b) => /meant for/.test(b.title)), "");

  console.log("Warbond pills");
  setFaction("any");
  $("count").value = "5"; generate();
  const pills = Array.from(doc.querySelectorAll("#results .warbond-row .tag-pill")).map((p) => p.textContent);
  check("Requisition sources show the short pill label", pills.length > 0 && pills.includes("Requisition") && pills.every((t) => !/^Requisition: /.test(t)), JSON.stringify(Array.from(new Set(pills))) + " errors=" + JSON.stringify(errors()) + " cards=" + cards());
  {
    // the merged Super Citizen/Event Rewards warbond keeps two pill labels: the MP-98 Knight is the Super Citizen Edition, the rest are Event Rewards
    click($("gear-select-all"));
    $("count").value = "1";
    $("lock-primary").value = "MP-98 Knight"; $("lock-strat1").value = "TD-110 Maelstrom";
    generate();
    const pillsOf = (card) => Array.from(card.querySelectorAll(".warbond-row .tag-pill")).map((p) => p.textContent);
    const cardNamed = (n) => Array.from(doc.querySelectorAll("#results .item-card, #results .item-card2")).find((c) => c.querySelector(".item-name").textContent === n);
    check("the MP-98 Knight's warbond pill says Super Citizen Edition", cardNamed("MP-98 Knight") && pillsOf(cardNamed("MP-98 Knight")).join() === "Super Citizen Edition", cardNamed("MP-98 Knight") && pillsOf(cardNamed("MP-98 Knight")).join());
    check("...and the other items of that warbond say Event Reward", cardNamed("TD-110 Maelstrom") && pillsOf(cardNamed("TD-110 Maelstrom")).join() === "Event Reward", cardNamed("TD-110 Maelstrom") && pillsOf(cardNamed("TD-110 Maelstrom")).join());
    $("lock-primary").value = ""; $("lock-strat1").value = "";
    ownOnly(["base", "cutting_edge", "urban_legends"]);
  }
  const reqGroup = doc.querySelector("#gear-list .wb-group");
  const reqSubNames = Array.from(reqGroup.querySelectorAll(".wb-group-body .wb-block .wb-name")).map((n) => n.textContent);
  check("the Requisition group lists the six shops by short name, in order", reqSubNames.join("|") === "Patriotic Administration Center|Orbital Cannons|Hangar|Bridge|Engineering Bay|Robotics Workshop", reqSubNames.join("|"));
  check("...and the group header is just 'Requisition'", reqGroup.querySelector(":scope > .wb-header .wb-name").textContent === "Requisition");
  check("...its count covers all the shops' items", (() => { const t = Number(reqGroup.querySelector(":scope > .wb-header .wb-count").getAttribute("data-total")); return t === reqGroup.querySelectorAll(".gear-row").length && t > 30; })());
  check("...the full 'Requisition: ...' names still drive search", Array.from(reqGroup.querySelectorAll(".gear-row")).every((r) => /requisition: /.test(r.getAttribute("data-search"))));
  const shopNames = (n) => Array.from(reqGroup.querySelectorAll(".wb-group-body .wb-block")[n].querySelectorAll(".tr-name")).map((x) => x.textContent);
  check("a requisition shop lists its items in the game's menu order (menu_order column)",
    shopNames(0).slice(0, 4).join("|") === "MG-43 Machine Gun|APW-1 Anti-Materiel Rifle|M-105 Stalwart|EAT-17 Expendable Anti-Tank" && shopNames(2)[4] === "LIFT-850 Jump Pack" && shopNames(3)[0] === "Orbital Precision Strike" && shopNames(5).join("|").startsWith("A/MG-43 Machine Gun Sentry|A/G-16 Gatling Sentry|A/M-12 Mortar Sentry|AX/AR-23 Guard Dog"), shopNames(0).join("|"));
  check("...the two base-game stratagems moved into shops are still always owned (checked and locked)",
    ["MG-43 Machine Gun", "Orbital Precision Strike"].every((n) => gearBox(n).checked && gearBox(n).disabled));
  $("count").value = "1";
  click($("gear-select-all"));
  setFaction("bug");

  console.log("Persistence");
  const saved = JSON.parse(win.localStorage.getItem("hd2_settings"));
  check("faction saved", saved && saved.faction === "bug", JSON.stringify(saved));
  check("a switched-off default rule is saved with the settings", saved && Array.isArray(saved.disabledRules) && saved.disabledRules.join() === "panic", JSON.stringify(saved));

  console.log("My Gear tab");
  click(doc.querySelector('.tab[data-view="gear"]'));
  check("gear view visible", !$("view-gear").hidden && $("view-randomizer").hidden);
  const firstBlock = blockBlock("Superstore");   // a plain warbond with owned / blocked buttons and only active items
  click(firstBlock.querySelector(".wb-header"));
  check("clicking a header opens that section", firstBlock.querySelector(".wb-items").classList.contains("open"));
  click($("gear-clear"));
  check("Own nothing -> the starting gear / everything (Base Game stays) and saves {}", $("grand-total").textContent === (6 + BASE_X) + " / " + TOT + " items owned" && win.localStorage.getItem("hd2_tracker") === "{}", $("grand-total").textContent + " " + win.localStorage.getItem("hd2_tracker"));
  const firstBox = firstBlock.querySelector("input[data-item]");
  firstBox.checked = true; firstBox.dispatchEvent(change());
  check("tick saves to localStorage", !!JSON.parse(win.localStorage.getItem("hd2_tracker"))[idOf(firstBox.getAttribute("data-item"))]);
  click(firstBlock.querySelector("[data-none]"));
  click(firstBlock.querySelector("[data-all]"));
  const n1 = Number(firstBlock.querySelector(".pool-count").textContent);
  const nW = firstBlock.querySelectorAll("input[data-item]").length, nX = firstBlock.querySelectorAll(".x-row input[data-x-item]").length;
  const uniq = (sel, attr) => new Set(Array.from(firstBlock.querySelectorAll(sel)).map((i) => i.getAttribute(attr))).size;   // a duplicated Superstore item is one item
  const nWu = uniq("input[data-item]", "data-item"), nXu = uniq(".x-row input[data-x-item]", "data-x-item");
  check("per-warbond All owns just that warbond (its weapons / stratagems, armor and boosters)", n1 === nW + nX && $("grand-total").textContent === (6 + BASE_X + nWu + nXu) + " / " + TOT + " items owned", n1 + " / " + nW + " / " + nX + " / " + $("grand-total").textContent);
  click(firstBlock.querySelector("[data-none]"));
  check("per-warbond None clears it", firstBlock.querySelector(".pool-count").textContent === "0" && $("grand-total").textContent === (6 + BASE_X) + " / " + TOT + " items owned");
  click($("gear-select-all"));
  check("Own everything -> all owned", $("grand-total").textContent === TOT + " / " + TOT + " items owned");
  click(blockBtn("AC-8 Autocannon"));
  check("blocked item shown in the summary", /1 blocked/.test($("gear-detail").textContent), $("gear-detail").textContent);
  // Blocked-but-owned styling and the per-warbond counts
  const baseBlock = blockBlock("Base Game");
  const baseX = win.HD2_DATA.armor.filter((a) => a.warbond === "base").length + win.HD2_DATA.boosters.filter((b) => b.warbond === "base").length, BT = 4 + baseX;   // Base Game: its 4 items plus its starting armor
  click(blockBtn("AC-8 Autocannon")); // unblock it again so counts start clean
  check("Base Game starts at " + BT + " / " + BT + " (no red number)", countText(baseBlock) === BT + " / " + BT && baseBlock.querySelector(".blocked-part").hidden, countText(baseBlock));
  const baseName = baseBlock.querySelector("input[data-item]").getAttribute("data-item");
  click(blockBtn(baseName));
  check("blocking one Base Game item -> 1 / " + (BT - 1) + " / " + BT + " with the red number", countText(baseBlock) === "1 / " + (BT - 1) + " / " + BT && !baseBlock.querySelector(".blocked-part").hidden, countText(baseBlock));
  check("...and the red number really is red", baseBlock.querySelector(".blocked-count").textContent === "1");
  check("blocked + owned row is red and struck through", rowOf(baseName).classList.contains("is-blocked") && /line-through/.test(nameStyle(baseName).textDecoration || nameStyle(baseName).getPropertyValue("text-decoration")) , nameStyle(baseName).textDecoration);
  const otherBase = baseBlock.querySelectorAll("input[data-item]")[1].getAttribute("data-item");
  check("owned, unblocked rows are not struck through", !/line-through/.test(nameStyle(otherBase).textDecoration || ""), nameStyle(otherBase).textDecoration);
  click(baseBlock.querySelector("[data-block-all]"));
  check("Block All on Base Game -> " + BT + " / 0 / " + BT, countText(baseBlock) === BT + " / 0 / " + BT, countText(baseBlock));
  click(baseBlock.querySelector("[data-block-none]"));
  check("Block None -> back to " + BT + " / " + BT, countText(baseBlock) === BT + " / " + BT, countText(baseBlock));
  check("Base Game has Block All/None but no Own All/None", !baseBlock.querySelector("[data-all]") && !baseBlock.querySelector("[data-none]"));
  check("buttons are labelled Own All / Own None / Block All / Block None", (() => { const l = Array.from(firstBlock.querySelector(".wb-tools").querySelectorAll("button")).map((b) => b.textContent); return l.join("|") === "Own All|Own None|Block All|Block None"; })(), Array.from(firstBlock.querySelector(".wb-tools").querySelectorAll("button")).map((b) => b.textContent).join("|"));
  // an unowned, blocked item: pressed button, but no red strike-through and not counted in the red number
  click(firstBlock.querySelector("[data-none]"));
  const fbItem = firstBlock.querySelector("input[data-item]").getAttribute("data-item");
  click(blockBtn(fbItem));
  check("unowned + blocked: no strike-through, no red number", !rowOf(fbItem).classList.contains("is-blocked") && firstBlock.querySelector(".blocked-part").hidden && blockBtn(fbItem).getAttribute("aria-pressed") === "true");
  click(firstBlock.querySelector("[data-all]"));
  check("owning it now shows 1 red / rest / total", /^1 \/ \d+ \/ \d+$/.test(countText(firstBlock)), countText(firstBlock));
  click(firstBlock.querySelector("[data-block-none]"));
  click(blockBtn("AC-8 Autocannon"));
  const search = (q) => { $("gear-search").value = q; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true })); };
  const shownNames = () => Array.from(doc.querySelectorAll("#gear-list .gear-row:not(.x-row):not(.x-dupe)")).filter((r) => !r.hidden).map((r) => r.querySelector("input[data-item]").getAttribute("data-item"));
  search("scope of authority");
  const soa = shownNames();
  check("searching a warbond name lists that warbond's items", soa.includes("R-40 Sightliner") && soa.includes("G-11 Caltrops") && soa.length === 5 && Array.from(doc.querySelectorAll("#gear-list .wb-block")).filter((b) => !b.hidden).length === 1, soa.join(", "));
  search("hangar eagle");
  check("words combine: 'hangar eagle' -> the Hangar's Eagles only", shownNames().length === 8 && shownNames().every((n) => /^Eagle/.test(n)), shownNames().join(", "));
  check("a filter note appears", !$("gear-filter-note").hidden && /8 items shown/.test($("gear-filter-note").textContent), $("gear-filter-note").textContent);
  search("eagle");
  const hangar = blockBlock("Hangar");
  click(hangar.querySelector("[data-block-all]"));
  check("Block All with a search active blocks only the shown Hangar items", blockBtn("Eagle Airstrike").getAttribute("aria-pressed") === "true" && blockBtn("LIFT-850 Jump Pack").getAttribute("aria-pressed") === "false" && blockBtn("M-102 Gunner FRV").getAttribute("aria-pressed") === "false");
  click(hangar.querySelector("[data-none]"));
  check("Own None with a search active unowns only the shown Hangar items", !gearBox("Eagle Airstrike").checked && gearBox("LIFT-850 Jump Pack").checked);
  click(hangar.querySelector("[data-all]"));
  click(blockBtn("LIFT-850 Jump Pack"));
  click($("gear-unblock-all"));
  check("Unblock all with a search active only clears the shown items", blockBtn("Eagle Airstrike").getAttribute("aria-pressed") === "false" && blockBtn("LIFT-850 Jump Pack").getAttribute("aria-pressed") === "true");
  click(blockBtn("LIFT-850 Jump Pack"));
  click($("gear-clear"));
  check("Own nothing with a search active only touches the shown items", !gearBox("Eagle Airstrike").checked && gearBox("LIFT-850 Jump Pack").checked);
  click($("gear-select-all"));
  search("");
  check("filter note hidden again when the search is cleared", $("gear-filter-note").hidden);
  click(hangar.querySelector("[data-block-all]"));
  check("Block All with no search blocks the whole warbond", hangar.querySelectorAll(".gear-row.is-blocked").length === 12);
  click(hangar.querySelector("[data-block-none]"));
  check("Block None with no search clears the whole warbond", hangar.querySelectorAll(".gear-row.is-blocked").length === 0);
  $("gear-search").value = "autocannon"; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true }));
  const shown = Array.from(doc.querySelectorAll("#gear-list .gear-row")).filter((r) => !r.hidden);
  check("search narrows to matching rows", shown.length >= 1 && shown.length < 10 && shown.every((r) => /autocannon/.test(r.getAttribute("data-search"))), shown.length);
  check("...and hides empty warbond blocks", Array.from(doc.querySelectorAll("#gear-list .wb-block")).filter((b) => !b.hidden).length < 5);
  $("gear-search").value = ""; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true }));
  check("clearing search shows everything again", doc.querySelectorAll("#gear-list .gear-row[hidden]").length === 0 && doc.querySelectorAll("#gear-list .wb-block[hidden]").length === 0);
  click(doc.querySelector('.tab[data-view="randomizer"]'));

  check("Super Citizen/Event Rewards: MP-98 first, then the Incinerator FRV in slot 2, then the event items in release order", (() => {
    const names = Array.from(blockBlock("Super Citizen/Event Rewards").querySelectorAll("input[data-item]")).map((i) => i.getAttribute("data-item"));
    return names.join("|") === "MP-98 Knight|M-104 Incinerator FRV|R-4 Hyena|TD-110 Maelstrom|AR-23L Liberator Legacy";
  })());
  check("the merged warbond sits directly below Superstore", (() => {
    const labels = Array.from(doc.querySelectorAll("#gear-list > .wb-block > .wb-header .wb-name")).map((e) => e.textContent);
    return labels[labels.indexOf("Superstore") + 1] === "Super Citizen/Event Rewards";
  })());
  console.log("Requisition group");
  click(doc.querySelector('.tab[data-view="gear"]'));
  const grp = () => doc.querySelector("#gear-list .wb-group");
  const grpBtn = (attr) => grp().querySelector(':scope > .wb-header [' + attr + ']');
  // "pool/total", or "blocked/pool/total" when the red part is showing (hidden text still counts in textContent, so skip it)
  const grpCount = () => { const c = grp().querySelector(":scope > .wb-header .wb-count"); const bp = c.querySelector(".blocked-part"); return (bp.hidden ? "" : c.querySelector(".blocked-count").textContent + "/") + c.querySelector(".pool-count").textContent + "/" + c.getAttribute("data-total"); };
  const subCount = (b) => { const c = b.querySelector(".wb-count"); return c.querySelector(".pool-count").textContent; };
  const acWasBlocked = blockBtn("AC-8 Autocannon").getAttribute("aria-pressed") === "true"; // it lives in a Requisition shop; put it back at the end
  // earlier sections leave things blocked and open: start from a known state
  click(grpBtn("data-block-none")); click(grpBtn("data-all")); // (group only: later tests rely on other blocks staying as they are)
  grp().querySelectorAll(".wb-items.open").forEach((el) => el.classList.remove("open")); grp().querySelector(":scope > .wb-items").classList.remove("open");
  const grpOwned = () => Array.from(grp().querySelectorAll(".gear-row input[data-item]")).filter((c) => c.checked).length;
  const grpTotal = grp().querySelectorAll(".gear-row").length;
  check("group starts closed and everything is owned", !grp().querySelector(":scope > .wb-items").classList.contains("open") && grpOwned() === grpTotal && grpCount() === grpTotal + "/" + grpTotal, grpCount());
  click(grp().querySelector(":scope > .wb-header"));
  check("clicking the group header opens it", grp().querySelector(":scope > .wb-items").classList.contains("open"));
  check("...and the shops inside open on their own", (() => { const sub = grp().querySelector(".wb-group-body .wb-block"); click(sub.querySelector(".wb-header")); return sub.querySelector(".wb-items").classList.contains("open"); })());
  click(grpBtn("data-none"));
  check("group Own None clears every Requisition shop except the two always-owned base-game stratagems", grpOwned() === 2 && grpCount() === "2/" + grpTotal, grpOwned() + " " + grpCount());
  check("...and each shop's own count follows (1 in the PAC and the Bridge, 0 elsewhere)", Array.from(grp().querySelectorAll(".wb-group-body .wb-block")).map(subCount).join("|") === "1|0|0|1|0|0");
  click(grpBtn("data-all"));
  check("group Own All owns them all again", grpOwned() === grpTotal && grpCount() === grpTotal + "/" + grpTotal);
  click(grpBtn("data-block-all"));
  check("group Block All blocks every item (red count shown)", grp().querySelectorAll(".gear-row.is-blocked").length === grpTotal && /^\d+\/0\/\d+$/.test(grpCount()), grpCount());
  click(grpBtn("data-block-none"));
  check("group Block None unblocks them", grp().querySelectorAll(".gear-row.is-blocked").length === 0);
  search("hangar eagle");
  check("with a search, the group shows only the matching rows", Array.from(grp().querySelectorAll(".gear-row:not([hidden])")).length > 0 && Array.from(grp().querySelectorAll(".gear-row:not([hidden])")).every((r) => /hangar/.test(r.getAttribute("data-search")) && /eagle/.test(r.getAttribute("data-search"))) && grp().hidden === false);
  check("...and opens itself", grp().querySelector(":scope > .wb-items").classList.contains("open"));
  const shownN = grp().querySelectorAll(".gear-row:not([hidden])").length;
  click(grpBtn("data-block-all"));
  check("group Block All with a search only blocks the rows shown", grp().querySelectorAll(".gear-row.is-blocked").length === shownN && shownN < grpTotal, grp().querySelectorAll(".gear-row.is-blocked").length + " of " + shownN);
  click(grpBtn("data-block-none"));
  search("scope of authority");
  check("a search with no Requisition match hides the whole group", grp().hidden === true);
  search("requisition");
  check("searching 'requisition' shows all the shops' items", grp().hidden === false && grp().querySelectorAll(".gear-row:not([hidden])").length === grpTotal);
  search("");
  check("clearing the search brings it all back", grp().hidden === false && grp().querySelectorAll(".gear-row[hidden]").length === 0);
  if (acWasBlocked && blockBtn("AC-8 Autocannon").getAttribute("aria-pressed") !== "true") click(blockBtn("AC-8 Autocannon"));
  click(doc.querySelector('.tab[data-view="randomizer"]'));

  console.log("Edit factions");
  const facBox = (name, f) => doc.querySelector('input[data-fac-item="' + name + '"][data-fac="' + f + '"]');
  const facTicks = (name) => ["bug", "bot", "squid"].filter((f) => facBox(name, f).checked).join(",");
  const itemFactions = (name) => win.HD2_DATA.items.find((i) => i.name === name).factions.join(",");
  const tick = (box, on) => { box.checked = on; box.dispatchEvent(new win.Event("change", { bubbles: true })); };
  const denom = (f) => { setFaction(f); return Number(/of (\d+)/.exec(poolText())[1]); };
  const LIB = "AR-23 Liberator", CONC = "AR-23C Liberator Concussive";
  click(doc.querySelector('.tab[data-view="gear"]'));
  check("Edit factions switch exists and starts off", $("edit-factions").checked === false && $("fac-tools").hidden === true && !$("view-gear").classList.contains("edit-factions"));
  $("edit-factions").checked = true; $("edit-factions").dispatchEvent(new win.Event("change", { bubbles: true }));
  check("switching it on shows the faction ticks and tools", $("view-gear").classList.contains("edit-factions") && $("fac-tools").hidden === false);
  check("an 'any' item starts with all three ticked", facTicks(LIB) === "bug,bot,squid", facTicks(LIB));
  check("a Terminid-only item starts with just Terminid", facTicks(CONC) === "bug", facTicks(CONC));
  check("nothing is edited yet: reset is disabled and says so", $("fac-reset").disabled === true && /No edits/.test($("fac-count").textContent), $("fac-count").textContent);
  check("no row is marked as edited", doc.querySelectorAll("#gear-list .gear-row.fac-custom").length === 0);
  const botBefore = denom("bot");
  tick(facBox(CONC, "bot"), true);
  check("ticking Automaton on the Concussive Liberator changes its factions", itemFactions(CONC) === "bug,bot", itemFactions(CONC));
  check("...the row is marked edited with a revert button", rowOf(CONC).classList.contains("fac-custom") && rowOf(CONC).querySelector(".fac-revert").hidden === false);
  check("...the count says 1 item edited", /^1 item edited/.test($("fac-count").textContent), $("fac-count").textContent);
  check("...the Automaton pool grew by one", denom("bot") === botBefore + 1, botBefore + " -> " + denom("bot"));
  check("...and the Randomizer line mentions the edits", /Using your edited faction lists \(1 item\)/.test(poolText()), poolText());
  check("the edit is saved to localStorage", JSON.stringify(JSON.parse(win.localStorage.getItem("hd2_factions"))[idOf(CONC)]) === '["bug","bot"]', win.localStorage.getItem("hd2_factions"));
  tick(facBox(CONC, "squid"), true);
  check("ticking all three stores 'any'", itemFactions(CONC) === "any" && rowOf(CONC).classList.contains("fac-custom"), itemFactions(CONC));
  tick(facBox(CONC, "bot"), false); tick(facBox(CONC, "squid"), false);
  check("ticking back to the defaults clears the edit", itemFactions(CONC) === "bug" && !rowOf(CONC).classList.contains("fac-custom") && win.localStorage.getItem("hd2_factions") === "{}", win.localStorage.getItem("hd2_factions"));
  check("...and the Randomizer line drops the note", !/edited faction/.test(poolText()));
  // unticking everything: the item only rolls when the faction is Any
  const anyBefore = denom("any"), botB2 = denom("bot");
  ["bug", "bot", "squid"].forEach((f) => tick(facBox(LIB, f), false));
  check("no ticks -> item has an empty faction list", itemFactions(LIB) === "", JSON.stringify(itemFactions(LIB)));
  check("...Any still counts every item, Automatons lose one", denom("any") === anyBefore && denom("bot") === botB2 - 1, anyBefore + " " + botB2);
  setFaction("bot"); $("count").value = "1";
  let libSeen = false;
  for (let n = 0; n < 40; n++) { generate(); if (Array.from(doc.querySelectorAll("#results .item-name")).some((e) => e.textContent === LIB)) libSeen = true; }
  check("...so it never rolls for Automatons (40 builds)", !libSeen);
  tick(facBox(LIB, "squid"), true);
  check("an item ticked for only one faction leaves the other pools", itemFactions(LIB) === "squid" && denom("bug") === Object.values(DEFAULTS).filter((f) => f !== "none" && (f === "any" || f.split(",").includes("bug"))).length + XL.filter((e) => xFactionOk(e, "bug")).length - 1);
  click(rowOf(LIB).querySelector(".fac-revert"));
  check("the per-item revert button restores the default", itemFactions(LIB) === "any" && facTicks(LIB) === "bug,bot,squid" && !rowOf(LIB).classList.contains("fac-custom"));
  setFaction("any");
  // reset, with the search filter limiting what it touches
  tick(facBox(LIB, "bug"), false); tick(facBox("Eagle Airstrike", "bot"), false);
  check("two edits counted", /^2 items edited/.test($("fac-count").textContent), $("fac-count").textContent);
  search("eagle airstrike");
  check("with a search active the button says 'shown' and counts only those", /Reset shown to defaults \(1\)/.test($("fac-reset").textContent), $("fac-reset").textContent);
  click($("fac-reset"));
  check("first click only asks for confirmation", /Click again to reset 1/.test($("fac-reset").textContent) && itemFactions("Eagle Airstrike") !== defaultOf("Eagle Airstrike"), $("fac-reset").textContent);
  click($("fac-reset"));
  check("second click resets only the item on screen", itemFactions("Eagle Airstrike") === defaultOf("Eagle Airstrike") && itemFactions(LIB) !== "any", itemFactions(LIB));
  search("");
  click($("fac-reset"));
  check("with no search the button resets everything", /Click again to reset 1/.test($("fac-reset").textContent), $("fac-reset").textContent);
  click($("fac-reset"));
  check("...and everything is back on the defaults", customCount() === 0 && /No edits/.test($("fac-count").textContent) && itemFactions(LIB) === "any", $("fac-count").textContent);
  // Bulk faction ticks on the warbond headers
  const ddBlock = blockBlock("Dust Devils");
  const bulkBox = (b, f) => b.querySelector(':scope > .wb-header input[data-fac-bulk$=":' + f + '"]');
  const ddNames = Array.from(ddBlock.querySelectorAll("input[data-item]")).map((c) => c.getAttribute("data-item"));
  check("every warbond header has three faction ticks (hidden unless Edit factions is on)", ["bug", "bot", "squid"].every((f) => !!bulkBox(ddBlock, f)) && doc.querySelectorAll("#gear-list .wb-block:not(.x-sub-block) > .wb-header .fac-bulk").length === doc.querySelectorAll("#gear-list .wb-block:not(.x-sub-block) > .wb-header").length);
  check("...and they start ticked / dashed to match the items", ["bug", "bot", "squid"].every((f, k) => { const n = ddNames.filter((nm) => itemFactions(nm) === "any" || itemFactions(nm).split(",").includes(f)).length; const b = bulkBox(ddBlock, f); return b.checked === (n === ddNames.length) && b.indeterminate === (n > 0 && n < ddNames.length); }));
  tick(bulkBox(ddBlock, "bug"), false);
  check("unticking Terminid on the header clears it for every item in the warbond", ddNames.every((nm) => !facTicks(nm).split(",").includes("bug")) && bulkBox(ddBlock, "bug").checked === false && bulkBox(ddBlock, "bug").indeterminate === false, ddNames.map(facTicks).join(" | "));
  check("...other warbonds are untouched", facTicks(LIB) === "bug,bot,squid");
  check("...it is saved as faction edits", Object.keys(JSON.parse(win.localStorage.getItem("hd2_factions"))).length > 0);
  tick(bulkBox(ddBlock, "bug"), true);
  check("ticking it again sets Terminid on every item in the warbond", ddNames.every((nm) => facTicks(nm).split(",").includes("bug")) && bulkBox(ddBlock, "bug").checked === true);
  click($("fac-reset")); click($("fac-reset"));
  search(ddNames[0].toLowerCase());
  tick(bulkBox(ddBlock, "squid"), true);
  check("with a search active it only touches the items shown", facTicks(ddNames[0]).split(",").includes("squid") && ddNames.slice(1).filter((nm) => itemFactions(nm) !== "any" && !itemFactions(nm).split(",").includes("squid")).every((nm) => !facTicks(nm).split(",").includes("squid")));
  search("");
  click($("fac-reset")); click($("fac-reset"));
  check("reset to defaults clears bulk edits too", customCount() === 0, customCount());
  // "Enable for all factions": all three ticked for the items on screen, with the same two-click guard
  const narrow = Object.keys(DEFAULTS).filter((n) => DEFAULTS[n] !== "any" && DEFAULTS[n] !== "none" && DEFAULTS[n] !== "");
  const NARROW = narrow[0], NARROW2 = narrow[1];
  check("test items exist that aren't already for every faction", !!NARROW && !!NARROW2 && rowOf(NARROW) && rowOf(NARROW2));
  const allCount = () => Object.keys(DEFAULTS).filter((n) => DEFAULTS[n] !== "none" && itemFactions(n) !== "any").length;
  check("'Enable for all factions' is shown next to reset, counts the items that aren't already all-factions", /^Enable for all factions \(\d+\)$/.test($("fac-all").textContent) && !$("fac-all").disabled && $("fac-all").textContent === "Enable for all factions (" + allCount() + ")", $("fac-all").textContent);
  search(NARROW.toLowerCase());
  check("with a search active it says 'shown'", /^Enable shown for all factions \(\d+\)$/.test($("fac-all").textContent), $("fac-all").textContent);
  click($("fac-all"));
  check("first click only asks for confirmation", /^Click again to enable \d+$/.test($("fac-all").textContent) && itemFactions(NARROW) === DEFAULTS[NARROW] && itemFactions(NARROW2) === DEFAULTS[NARROW2], $("fac-all").textContent);
  click($("fac-all"));
  check("second click ticks all three for the item shown only", itemFactions(NARROW) === "any" && facTicks(NARROW) === "bug,bot,squid" && rowOf(NARROW).classList.contains("fac-custom") && rowOf(NARROW2).hidden && itemFactions(NARROW2) === DEFAULTS[NARROW2], itemFactions(NARROW) + " / " + itemFactions(NARROW2) + " hidden=" + rowOf(NARROW2).hidden);
  check("...saved as an edit, and the edit survives a reload of the saved data", JSON.parse(win.localStorage.getItem("hd2_factions"))[idOf(NARROW)].join() === "any");
  check("...and the per-item revert puts it back", (click(rowOf(NARROW).querySelector(".fac-revert")), itemFactions(NARROW) === DEFAULTS[NARROW]));
  search("");
  click($("fac-all")); click($("fac-all"));
  check("with no search it enables every item", allCount() === 0 && $("fac-all").disabled && /^Enable for all factions$/.test($("fac-all").textContent), $("fac-all").textContent);
  check("...and every enabled item now counts as edited", customCount() > 0 && /items edited/.test($("fac-count").textContent), $("fac-count").textContent);
  click($("fac-reset"));
  check("reset to defaults still undoes it (after its own confirmation)", /Click again to reset/.test($("fac-reset").textContent));
  click($("fac-reset"));
  check("...everything back on the CSV defaults", customCount() === 0 && itemFactions(NARROW) === DEFAULTS[NARROW] && allCount() > 0, $("fac-count").textContent);
  tick(facBox(LIB, "bug"), false);   // gives Reset something to do
  click($("fac-all"));
  click($("fac-reset"));
  check("arming one button cancels the other's confirmation", /^Enable for all factions \(\d+\)$/.test($("fac-all").textContent) && /^Click again to reset 1$/.test($("fac-reset").textContent), $("fac-all").textContent + " | " + $("fac-reset").textContent);
  click($("fac-reset"));
  check("(cleanup) back on the defaults", customCount() === 0);
  check("faction emblems are tinted per faction (unselected buttons + ticks + legend), dark when selected", (() => {
    const c = css; return ["bug", "bot", "squid"].every((f) => new RegExp('input\\[value="' + f + '"\\]:not\\(:checked\\) \\+ span \\.fac-icon[^{]*\\.fac-' + f + ' \\.fac-icon\\s*\\{[^}]*hue-rotate').test(c)) && /input:checked \+ span \.fac-icon\s*\{\s*filter: brightness\(0\)/.test(c);
  })());
  // faction emblems (linked from the wiki), with a letter / plain-text fallback if one fails to load
  const ICON = { bug: "Terminid_Icon.svg", bot: "Automaton_Icon.svg", squid: "Illuminate_Icon.svg" };
  const btnSpan = (f) => doc.querySelector('input[name="faction"][value="' + f + '"]').nextElementSibling;
  check("Terminid / Automaton / Illuminate buttons show their emblems", ["bug", "bot", "squid"].every((f) => { const im = btnSpan(f).querySelector("img.fac-icon"); return im && im.getAttribute("src") === "https://helldivers.wiki.gg/images/" + ICON[f]; }));
  check("the Any button shows the Super Earth emblem and keeps its text", (() => { const im = btnSpan("any").querySelector("img.fac-icon"); return im && im.getAttribute("src") === "https://helldivers.wiki.gg/images/Super_Earth_Icon.svg" && btnSpan("any").textContent === "Any" && /Terminids/.test(btnSpan("bug").textContent); })());
  check("the Any emblem is plain white when unselected (no tint rule) and dark when selected", !/value="any"\]:not/.test(css) && /input:checked \+ span \.fac-icon\s*\{\s*filter: brightness\(0\)/.test(css));
  const IMG = "https://helldivers.wiki.gg/images/";
  const wbIcons = () => { const o = {}; doc.querySelectorAll("#gear-list .wb-block:not(.x-sub-block)").forEach((b) => { const im = b.querySelector(".wb-name img.wb-icon"); o[b.querySelector(".wb-name").textContent] = im ? im.getAttribute("src").replace(IMG, "") + (im.classList.contains("wb-icon-white") ? " (white)" : "") : null; }); return o; };
  const wi = wbIcons();
  check("Base Game gets the Super Earth emblem in white", wi["Base Game"] === "Super_Earth_Icon.svg (white)", wi["Base Game"]);
  check("the Requisition group header gets the Requisition Slip, in its own colours", wi["Requisition"] === "Requisition_Slip.svg", JSON.stringify(wi));
  check("...and the shops inside it carry no icon of their own", ["Patriotic Administration Center", "Orbital Cannons", "Hangar", "Bridge", "Engineering Bay", "Robotics Workshop"].every((n) => wi[n] === null), JSON.stringify(wi));
  check("Super Citizen/Event Rewards (one merged warbond) and Superstore get their icons", wi["Super Citizen/Event Rewards"] === "Super_Citizen_Title_Icon.svg" && wi["Superstore"] === "Super_Credit.svg" && wi["Super Citizen Edition"] === undefined && wi["Campaign/Event Rewards"] === undefined, JSON.stringify(wi));
  check("on phones the warbond header puts the title first and the buttons on their own line", /@media \(max-width: 640px\)[\s\S]*\.wb-header \.wb-tools\s*\{[^}]*grid-column:\s*1 \/ -1/.test(css));
  check("the first six premium warbonds get their rank / title icons", wi["Helldivers Mobilize"] === "Level_50_Skull_Admiral_Rank_Icon.svg" && wi["Steeled Veterans"] === "Level_70_Admirable_Admiral_Rank_Icon.svg" && wi["Cutting Edge"] === "Level_90_Galactic_Commander_Rank_Icon.svg" && wi["Democratic Detonation"] === "Level_120_5-Star_General_Rank_Icon.svg" && wi["Polar Patriots"] === "Level_150_Super_Private_Rank_Icon.svg" && wi["Viper Commandos"] === "Viper_Commando_Title_Icon.svg", JSON.stringify(wi));
  check("the shop titles inside Requisition are Super Credit Blue and the Requisition header stays yellow", /\.wb-group-body \.wb-header \.wb-name\s*\{[^}]*color:\s*#70F5FF/i.test(css) && !/\.wb-group > \.wb-header \.wb-name[^}]*#70F5FF/i.test(css));
  check("Freedom's Flame, Chemical Agents and Truth Enforcers get their title icons", wi["Freedom's Flame"] === "Fire_Safety_Officer_Title_Icon.svg" && wi["Chemical Agents"] === "Expert_Exterminator_Title_Icon.svg" && wi["Truth Enforcers"] === "Free_of_Thought_Title_Icon.svg", JSON.stringify(wi));
  check("the next ten warbonds get their title icons", (() => { const want = { "Urban Legends": "Super_Pedestrian", "Servants of Freedom": "Servant_of_Freedom", "Borderline Justice": "Super_Sheriff", "Masters of Ceremony": "Decorated_Hero", "Force of Law": "Extra_Judicial", "Control Group": "Exemplary_Subject", "Halo: ODST": "Rookie", "Dust Devils": "Burier_of_Heads", "Python Commandos": "Python_Commando", "Killzone": "Assault_Infantry" }; return Object.keys(want).every((n) => wi[n] === want[n] + "_Title_Icon.svg"); })(), JSON.stringify(wi));
  check("Redacted Regiment, Siege Breakers, Entrenched Division and Exo Experts get their title icons", wi["Redacted Regiment"] === "Redacted_Title_Icon.svg" && wi["Siege Breakers"] === "Bunker_Buster_Title_Icon.svg" && wi["Entrenched Division"] === "Mudskipper_Title_Icon.svg" && wi["Exo Experts"] === "Exosuit_Certified_Title_Icon.svg", JSON.stringify(wi));
  check("Warhammer 40k, Ironclad Democracy and Scope of Authority get their (PNG) title icons", wi["Warhammer 40k"] === "Still_Standing_Title_Icon.png" && wi["Ironclad Democracy"] === "Treadhead_Title_Icon.png" && wi["Scope of Authority"] === "thumb/Longshot_Title_Icon.png/600px-Longshot_Title_Icon.png", JSON.stringify(wi));
  check("Helldrivers and Dune get their (PNG) title icons", wi["Helldrivers"] === "Helldriver_Title_Icon.png" && wi["Dune"] === "Chosen_One_Title_Icon.png", JSON.stringify(wi));
  // a warbond that is announced but not out yet (everything in it dated after today) may still wait for its icon
  const wbPending = (key) => { const all = win.HD2_DATA.items.concat(win.HD2_DATA.armor, win.HD2_DATA.boosters).filter((e) => e.warbond === key); return all.length > 0 && all.every((e) => e.released && e.released > TODAY); };
  const wbNoIcon = Object.keys(wi).filter((n) => !wi[n] && !wbPending((win.HD2_DATA.warbonds.find((w) => w.name === n) || {}).key)).sort().join("|");
  check("every warbond (and the Requisition group) now has an icon; only the shops inside Requisition don't", wbNoIcon === "Bridge|Engineering Bay|Hangar|Orbital Cannons|Patriotic Administration Center|Robotics Workshop", wbNoIcon);
  check("PNG and SVG icons share one size rule (same height)", /\.wb-icon\s*\{[^}]*height:\s*1\.15em/.test(css));
  check("no other warbond has an icon", Object.keys(wi).filter((n) => wi[n] && !/^Requisition$|^Base Game$|^Super Citizen\/Event Rewards$|^Superstore$|^Helldivers Mobilize$|^Steeled Veterans$|^Cutting Edge$|^Democratic Detonation$|^Polar Patriots$|^Viper Commandos$|^Freedom's Flame$|^Chemical Agents$|^Truth Enforcers$|^Urban Legends$|^Servants of Freedom$|^Borderline Justice$|^Masters of Ceremony$|^Force of Law$|^Control Group$|^Halo: ODST$|^Dust Devils$|^Python Commandos$|^Killzone$|^Redacted Regiment$|^Siege Breakers$|^Entrenched Division$|^Exo Experts$|^Warhammer 40k$|^Ironclad Democracy$|^Scope of Authority$|^Helldrivers$|^Dune$/.test(n)).length === 0);
  check("...and only Base Game's icon is recoloured", Object.keys(wi).filter((n) => /\(white\)/.test(wi[n] || "")).join() === "Base Game");
  check("if an icon fails to load the title is just the name", (() => { const n = Array.from(doc.querySelectorAll("#gear-list .wb-name")).find((x) => x.textContent === "Superstore"); n.querySelector("img").dispatchEvent(new win.Event("error")); return !n.querySelector("img") && n.textContent === "Superstore"; })());
  check("every item's T/A/I ticks use the emblems", Array.from(doc.querySelectorAll("#gear-list .fac-chk")).every((c) => { const im = c.querySelector("img.fac-icon"); return im && im.getAttribute("src").endsWith(ICON[["bug", "bot", "squid"].find((f) => c.classList.contains("fac-" + f))]); }));
  check("the legend shows the emblems too", doc.querySelectorAll("#fac-tools .fac-legend img.fac-icon").length === 3);
  const chipImg = doc.querySelector("#gear-list .fac-chk.fac-bot img.fac-icon");
  const chipLabel = chipImg.closest(".fac-chk");
  chipImg.dispatchEvent(new win.Event("error"));
  check("if an emblem can't load, the tick falls back to its letter", chipLabel.textContent.trim() === "A" && !chipLabel.querySelector("img"), chipLabel.textContent);
  const btnImg = btnSpan("squid").querySelector("img.fac-icon");
  btnImg.dispatchEvent(new win.Event("error"));
  check("...and a faction button falls back to plain text", !btnSpan("squid").querySelector("img") && btnSpan("squid").textContent === "Illuminate", btnSpan("squid").textContent);
  check("the fallback doesn't break the checkbox", (() => { const b = chipLabel.querySelector("input"); const was = b.checked; tick(b, !was); const ok = b.checked === !was; tick(b, was); return ok; })());
  $("edit-factions").checked = false; $("edit-factions").dispatchEvent(new win.Event("change", { bubbles: true }));
  check("switching it off hides the tools again", $("fac-tools").hidden === true && !$("view-gear").classList.contains("edit-factions"));
  // edits survive a reload and are applied when the page starts
  const dom2 = new JSDOM(bundleHtml, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) { w.localStorage.setItem("hd2_factions", JSON.stringify({ [CONC]: ["bot"], [LIB]: [], "No Such Item": ["bug"], "Eagle Airstrike": ["nonsense"], "M-102 Fast Recon Vehicle": ["squid"] })); },
  });
  await new Promise((resolve) => dom2.window.addEventListener("load", resolve));
  const d2 = dom2.window.document, items2 = dom2.window.HD2_DATA.items;
  const f2 = (n) => items2.find((i) => i.name === n).factions.join(",");
  check("a reloaded page applies the saved edits", f2(CONC) === "bot" && f2(LIB) === "", f2(CONC) + " / " + f2(LIB));
  check("...ignores unknown items and invalid values", f2("Eagle Airstrike") === defaultOf("Eagle Airstrike"));
  check("...an entry saved under a name that has since changed still finds its item", f2("M-102 Gunner FRV") === "squid", f2("M-102 Gunner FRV"));
  const id2 = (n) => items2.find((i) => i.name === n).id;
  check("...and the old name-keyed save is rewritten with ids", (() => { const sv = JSON.parse(dom2.window.localStorage.getItem("hd2_factions")); return Object.keys(sv).every((k) => /^\d+$/.test(k)) && sv[id2(CONC)].join() === "bot" && sv[id2("M-102 Gunner FRV")].join() === "squid"; })(), dom2.window.localStorage.getItem("hd2_factions"));
  check("...and notes the 3 edits on the Randomizer tab", /edited faction lists \(3 items\)/.test(d2.getElementById("pool-text").textContent), d2.getElementById("pool-text").textContent);
  dom2.window.close();
  // an older save keyed by item names (owned + blocked) is read, then rewritten with ids
  const domM = new JSDOM(bundleHtml, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.localStorage.setItem("hd2_tracker", JSON.stringify({ "AR-23P Liberator Penetrator": true, "G-16 Impact": true, "M-102 Fast Recon Vehicle": true }));
      w.localStorage.setItem("hd2_blocked", JSON.stringify(["G-16 Impact"]));
    },
  });
  await new Promise((resolve) => domM.window.addEventListener("load", resolve));
  const idM = (n) => domM.window.HD2_DATA.items.find((i) => i.name === n).id;
  const trM = JSON.parse(domM.window.localStorage.getItem("hd2_tracker")), blM = JSON.parse(domM.window.localStorage.getItem("hd2_blocked"));
  check("an old name-keyed owned / blocked save is rewritten with ids", Object.keys(trM).every((k) => /^\d+$/.test(k)) && trM[idM("AR-23P Liberator Penetrator")] && trM[idM("G-16 Impact")] && trM[idM("M-102 Gunner FRV")] && blM.length === 1 && blM[0] === idM("G-16 Impact"), JSON.stringify(trM) + " " + JSON.stringify(blM));
  domM.window.close();
  // edited rules survive a reload too; damaged saved rules are skipped
  const dom4 = new JSDOM(bundleHtml, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.localStorage.setItem("hd2_settings", JSON.stringify({ faction: "any", disabledRules: ["capMine", "demoEscalation", "nonsense"],
        requirements: { eagle: { min: 3 }, sentry: { min: 0, max: 0 }, "no such tag": { min: 1 }, chaff: { min: 5, max: 2 }, med: { min: "x" }, armor: { min: 99 } } }));
    },
  });
  await new Promise((resolve) => dom4.window.addEventListener("load", resolve));
  const d4 = dom4.window.document;
  const texts4 = Array.from(d4.querySelectorAll("#require-chips .chip")).map((c) => c.firstChild.textContent);
  check("a reloaded page restores edited rows, the removed default and the added rules", texts4.join("|") === DEFAULT_ROWS.filter((t) => t !== "Mines ≤ 1" && t !== DEFAULT_ROWS[8]).map((t) => (t === "Eagle ≤ 2" ? "Eagle ≥ 3" : t)).concat("Sentry = 0").join("|"), texts4.join("|"));
  check("...and skips damaged saved rules (unknown tag, min above max, not a number, too big)", !texts4.some((t) => /no such|99/.test(t)) && texts4.filter((t) => /^Chaff Killer/.test(t)).length === 1 && texts4.filter((t) => /Medium/.test(t)).length === 1);
  check("...with the reset buttons and the summary showing what differs", !d4.getElementById("presets-reset").hidden && !d4.getElementById("custom-clear").hidden && /1 added, 1 edited, 2 off/.test(d4.getElementById("rules-summary").textContent), d4.getElementById("rules-summary").textContent);
  dom4.window.close();
  // custom rules survive a reload; a damaged one is skipped; the old combined support switch splits into its three rows
  const dom5 = new JSDOM(bundleHtml, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.localStorage.setItem("hd2_settings", JSON.stringify({ faction: "any", disabledRules: ["capSupport"],
        customRules: [{ must: { sel: "cat:orbital", scope: "all", max: 0 } }, { must: { sel: "cat:nonsense", scope: "all", max: 0 } }, { when: [{ sel: "cat:eagle", scope: "strats", min: 2 }], must: { sel: "cat:sentry", scope: "all", max: 0 } }, "junk"] }));
    },
  });
  await new Promise((resolve) => dom5.window.addEventListener("load", resolve));
  const d5 = dom5.window.document;
  const texts5 = Array.from(d5.querySelectorAll("#require-chips .chip")).map((c) => c.firstChild.textContent);
  check("a saved ‘capSupport’ switch-off removes the three support-limit rows", !texts5.some((t) => /Non-Expendable Support|Expendable ≤ 0/.test(t)) && !texts5.includes("Expendable ≤ 2") && texts5.filter((t) => t === "Vehicle ≤ 1").length === 1, texts5.join("|"));
  check("...and saved custom rules come back as rows, damaged ones skipped", texts5.includes("Orbital ≤ 0") && texts5.includes("If Eagle ≥ 2, then Sentry ≤ 0") && !texts5.some((t) => /nonsense|junk/.test(t)) && /2 added, 3 off/.test(d5.getElementById("rules-summary").textContent), texts5.join("|") + " :: " + d5.getElementById("rules-summary").textContent);
  dom5.window.close();
  click(doc.querySelector('.tab[data-view="randomizer"]'));

  console.log("Export / import");
  {
    let captured = null, downloads = 0;
    win.URL.createObjectURL = (blob) => { captured = blob; return "blob:test"; };
    win.URL.revokeObjectURL = () => {};
    win.HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute("download")) downloads++; };
    const readBlob = (blob) => new Promise((resolve) => { const r = new win.FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(blob); });
    const importText = async (text) => {
      const input = $("data-file");
      Object.defineProperty(input, "files", { configurable: true, value: [new win.File([text], "data.json")] });
      input.dispatchEvent(new win.Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
    };
    const AA = "AC-8 Autocannon";
    // make some data worth exporting: an unowned item, a blocked item, a faction edit, an odds rule
    if (gearBox("Eagle Airstrike").checked) click(gearBox("Eagle Airstrike"));
    if (!blockBtn(AA).getAttribute("aria-pressed") || blockBtn(AA).getAttribute("aria-pressed") === "false") click(blockBtn(AA));
    tick(facBox(CONC, "bot"), true);
    click(doc.querySelector('.tab[data-view="randomizer"]'));
    setv(bRow("odds").querySelector(".b-sel"), "cat:eagle"); setv(bRow("odds").querySelector(".b-scope"), "strats"); bRow("odds").querySelector(".b-n").value = "2"; click($("odds-add"));
    click(doc.querySelector('.tab[data-view="gear"]'));
    const xKey = (list, name) => ({ armor: "a", passives: "p", boosters: "b" })[list] + win.HD2_DATA[list].find((e) => e.name === name).id;
    const XA = xKey("armor", "CE-67 Titan"), XB = xKey("boosters", "Dead Sprint");
    click(doc.querySelector('#gear-list [data-x-block="' + XA + '"]'));
    click(doc.querySelector('#gear-list input[data-x-item="' + XB + '"]'));   // not owned
    click($("data-export"));
    check("Export my data makes a download", downloads === 1 && !!captured && /Exported/.test($("data-msg").textContent), $("data-msg").textContent);
    const text = await readBlob(captured);
    const data = JSON.parse(text);
    check("the file has the app marker, a version and the four sections", data.app === "hd2-slopinator" && data.version === 1 && !!data.owned && Array.isArray(data.blocked) && !!data.factions && !!data.settings, Object.keys(data).join());
    check("...items are saved by permanent id: the unowned item is missing, the blocked one is listed, the edit is there", !data.owned[idOf("Eagle Airstrike")] && data.owned[idOf("EAT-17 Expendable Anti-Tank")] === true && data.blocked.includes(idOf(AA)) && JSON.stringify(data.factions[idOf(CONC)]) === '["bug","bot"]', JSON.stringify(data.blocked) + JSON.stringify(data.factions));
    check("...and the rules (an odds rule here) travel with it", (data.settings.weights || []).some((w) => w.sel === "cat:eagle" && w.factor === 2), JSON.stringify(data.settings));
    check("...armor and boosters travel too: the blocked armor, and the booster that isn't owned", !!data.extras && data.extras.blocked.includes(XA) && !data.extras.owned.includes(XB) && data.extras.owned.length > 100, JSON.stringify(data.extras && data.extras.blocked));
    // change everything, then bring it back
    click(doc.querySelector('#gear-list [data-x-block="' + XA + '"]')); click(doc.querySelector('#gear-list input[data-x-item="' + XB + '"]'));
    click(gearBox("Eagle Airstrike")); click(blockBtn(AA)); click(rowOf(CONC).querySelector(".fac-revert"));
    click(doc.querySelector('.tab[data-view="randomizer"]')); click($("custom-clear")); click(doc.querySelector('.tab[data-view="gear"]'));
    check("(the data really was changed first)", gearBox("Eagle Airstrike").checked && itemFactions(CONC) === "bug" && !JSON.parse(win.localStorage.getItem("hd2_settings")).weights.length);
    await importText(text);
    check("importing the file restores owned, blocked, faction edit and rules", !gearBox("Eagle Airstrike").checked && blockBtn(AA).getAttribute("aria-pressed") === "true" && itemFactions(CONC) === "bug,bot" && chipTexts().includes("Eagle ×2 odds"), $("data-msg").textContent);
    check("...including the blocked armor and the unowned booster", doc.querySelector('#gear-list [data-x-block="' + XA + '"]').getAttribute("aria-pressed") === "true" && doc.querySelector('#gear-list input[data-x-item="' + XB + '"]').checked === false);
    click(doc.querySelector('#gear-list [data-x-block="' + XA + '"]')); click(doc.querySelector('#gear-list input[data-x-item="' + XB + '"]'));   // tidy up for the later tests
    check("...the page says what came in", /Imported: \d+ owned items, \d+ blocked, 1 faction edit/.test($("data-msg").textContent), $("data-msg").textContent);
    check("...and it is saved in this browser", JSON.parse(win.localStorage.getItem("hd2_blocked")).includes(idOf(AA)) && JSON.parse(win.localStorage.getItem("hd2_settings")).weights.length === 1);
    // bad files change nothing
    const before = win.localStorage.getItem("hd2_tracker") + win.localStorage.getItem("hd2_settings");
    await importText("not json at all");
    check("a file that is not JSON is refused with a message", /isn't valid JSON/.test($("data-msg").textContent) && $("data-msg").classList.contains("bad"));
    await importText(JSON.stringify({ app: "something-else", version: 1 }));
    check("a JSON file from something else is refused", /doesn't look like a file exported from this tool/.test($("data-msg").textContent));
    await importText(JSON.stringify({ app: "hd2-slopinator", version: 99 }));
    check("a file from a newer version is refused", /newer version/.test($("data-msg").textContent));
    check("...none of the refused files changed anything", win.localStorage.getItem("hd2_tracker") + win.localStorage.getItem("hd2_settings") === before);
    // junk inside a good file is skipped by the loaders
    await importText(JSON.stringify({ app: "hd2-slopinator", version: 1, owned: { "99999": true, [idOf(AA)]: true, "x": 5 }, blocked: [99999, "junk", {}], factions: { "99999": ["bug"], [idOf(CONC)]: ["nonsense"] },
      settings: { faction: "nope", disabledRules: ["nonsense"], requirements: { "no such tag": { min: 1 } }, customRules: [{ bad: true }], weights: [{ sel: "tag:x", factor: 0 }] } }));
    check("unknown ids, bad factions and malformed rules inside a good file are skipped", /Imported/.test($("data-msg").textContent) && itemFactions(CONC) === "bug" && doc.querySelectorAll("#require-chips .chip").length === DEFAULT_ROWS.length && errors().length === 0, $("data-msg").textContent + " " + doc.querySelectorAll("#require-chips .chip").length);
    // a file with only some sections changes only those
    await importText(JSON.stringify({ app: "hd2-slopinator", version: 1, blocked: [] }));
    check("a file with only some sections leaves the other parts alone (blocked cleared, owned list kept)", blockBtn(AA).getAttribute("aria-pressed") === "false" && gearBox(AA).checked && JSON.parse(win.localStorage.getItem("hd2_tracker"))[idOf(AA)] === true);
    // put the test state back the way the later tests expect it
    click($("gear-select-all"));
    if (blockBtn(AA).getAttribute("aria-pressed") !== "true") click(blockBtn(AA));
  }
  console.log("Empty stratagem slots");
  {
    // Owning only the starting gear leaves fewer than four stratagems to bring; the empty slots are allowed.
    click($("gear-clear"));
    setFaction("any");
    generate();
    const stratCards = () => Array.from(doc.querySelectorAll("#results .loadout .card-row")[1].querySelectorAll(".item-card, .item-card2"));
    const empties = () => stratCards().filter((c) => c.classList.contains("is-empty"));
    check("owning fewer than 4 stratagems builds a loadout (no error)", errors().length === 0 && cards() === 7, errors().join(" | ") + " cards=" + cards());
    check("...the slots it can't fill are Empty Slot cards", empties().length === 2 && empties().every((c) => c.querySelector(".item-name").textContent === "Empty Slot"), empties().length);
    check("...with no pills, no lock button and the Super Earth emblem", empties().every((c) => !c.querySelector(".tag-pill") && !c.querySelector(".lock-btn") && /Super_Earth_Icon/.test(c.querySelector("img.item-img").getAttribute("src"))));
    check("...and a note says why", /2 stratagem slots are empty: you only have 2 stratagems/.test(doc.querySelector("#results .empty-note").textContent), doc.querySelector("#results .empty-note") && doc.querySelector("#results .empty-note").textContent);
    // rerolling a real stratagem must not trade it for an empty slot
    const real = stratCards().filter((c) => !c.classList.contains("is-empty"));
    const realNames = real.map((c) => c.querySelector(".item-name").textContent).sort().join();
    click(real[0].querySelector(".reroll-btn"));
    const after = stratCards().filter((c) => !c.classList.contains("is-empty")).map((c) => c.querySelector(".item-name").textContent).sort().join();
    check("rerolling a stratagem with nothing else to roll keeps it (never swaps it for an empty slot)", after === realNames && empties().length === 2, realNames + " -> " + after);
    check("...and tells you there is no other item", /no other/i.test($("messages").textContent), $("messages").textContent);
    // owning four or more fills every slot again
    click($("gear-select-all"));
    if (blockBtn("AC-8 Autocannon").getAttribute("aria-pressed") !== "true") click(blockBtn("AC-8 Autocannon"));
    generate();
    check("owning plenty of stratagems never leaves an empty slot", doc.querySelectorAll("#results .is-empty").length === 0 && !doc.querySelector("#results .empty-note"));
    // a weapon slot with nothing left to roll is an Empty Slot too, with its own note
    win.HD2_DATA.items.filter((i) => i.cat === "secondary" && i.factions.indexOf("none") === -1).forEach((i) => {
      const b = blockBtn(i.name); if (b && b.getAttribute("aria-pressed") !== "true") click(b);
    });
    generate();
    const weaponRow = () => Array.from(doc.querySelectorAll("#results .loadout .card-row")[0].querySelectorAll(".item-card, .item-card2"));
    check("with every secondary blocked the build still succeeds and the secondary slot is empty",
      errors().length === 0 && weaponRow()[1].classList.contains("is-empty"), errors().join(" | "));
    check("...and a note says a weapon slot is empty", /1 weapon slot is empty/.test(doc.querySelector("#results .empty-note").textContent));
    win.HD2_DATA.items.filter((i) => i.cat === "secondary" && i.factions.indexOf("none") === -1).forEach((i) => {
      const b = blockBtn(i.name); if (b && b.getAttribute("aria-pressed") === "true") click(b);
    });
  }
  console.log("Block from the results");
  {
    click($("gear-select-all"));
    setFaction("any");
    $("count").value = "1";
    generate();
    const slotCard = (i) => Array.from(doc.querySelectorAll("#results .loadout .item-card, #results .loadout .item-card2"))[i];
    const nameAt = (i) => slotCard(i).querySelector(".item-name").textContent;
    const before = nameAt(1);   // the secondary
    check("every real card has a Block button", Array.from(doc.querySelectorAll("#results .loadout .item-card, #results .loadout .item-card2")).every((c) => c.querySelector(".block-slot-btn")));
    click(slotCard(1).querySelector(".block-slot-btn"));
    check("Block replaces the item in that slot", nameAt(1) !== before && errors().length === 0, before + " -> " + nameAt(1));
    check("...marks it blocked in My Gear", blockBtn(before).getAttribute("aria-pressed") === "true");
    check("...and says so", new RegExp("Blocked " + before.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + " in My Gear").test($("messages").textContent), $("messages").textContent);
    check("...and it is saved (survives in the stored block list)", JSON.parse(win.localStorage.getItem("hd2_blocked")).includes(String(idOf(before))) || JSON.parse(win.localStorage.getItem("hd2_blocked")).includes(idOf(before)));
    for (let i = 0; i < 40; i++) { click($("reroll-all") || doc.querySelector("#results .reroll-all-btn")); if (nameAt(1) === before) break; }
    check("the blocked item never comes back on later rerolls", nameAt(1) !== before);
    // a locked slot can't be blocked
    click(slotCard(0).querySelector(".lock-btn"));
    check("a locked slot's Block button is disabled", slotCard(0).querySelector(".block-slot-btn").disabled === true);
    click(slotCard(0).querySelector(".lock-btn"));
    click(blockBtn(before));   // unblock again for the later tests
    check("unblocking in My Gear works as before", blockBtn(before).getAttribute("aria-pressed") === "false");
  }
  console.log("Blocked items section, block across loadouts, contact links");
  {
    // the earlier tests left the AC-8 Autocannon blocked: the section lists exactly that
    const rows = () => Array.from(doc.querySelectorAll("#blocked-list .blocked-row")).map((r) => r.querySelector(".tr-name").textContent);
    check("the Blocked items section lists what is blocked (only the AC-8 so far)", !$("blocked-section").hidden && rows().join() === "AC-8 Autocannon" && /\(1\)/.test($("blocked-count").textContent), rows().join());
    click(doc.querySelector('#blocked-list [data-unblock="AC-8 Autocannon"]'));
    check("unblocking the last one hides the section", $("blocked-section").hidden === true && rows().length === 0);
    // owning only the starting gear: Orbital Precision Strike and the MG-43 are in every loadout
    click($("gear-clear"));
    setFaction("any");
    $("count").value = "3";
    generate();
    const loadouts = () => Array.from(doc.querySelectorAll("#results .loadout"));
    const hasItem = (lo, n) => Array.from(lo.querySelectorAll(".item-name")).some((e) => e.textContent === n);
    check("the same stratagem is in all three loadouts", loadouts().length === 3 && loadouts().every((l) => hasItem(l, "MG-43 Machine Gun")), loadouts().length);
    const mgCard = Array.from(loadouts()[0].querySelectorAll(".item-card, .item-card2")).find((c) => c.querySelector(".item-name").textContent === "MG-43 Machine Gun");
    click(mgCard.querySelector(".block-slot-btn"));
    check("blocking it from one loadout replaces it in the others too", loadouts().length === 3 && loadouts().every((l) => !hasItem(l, "MG-43 Machine Gun")), loadouts().map((l) => hasItem(l, "MG-43 Machine Gun")).join());
    check("...and the message says how many others changed", /Also replaced in 2 other loadouts/.test($("messages").textContent), $("messages").textContent);
    check("the Blocked items section appears with it listed once", !$("blocked-section").hidden && rows().join() === "MG-43 Machine Gun" && /\(1\)/.test($("blocked-count").textContent), rows().join());
    check("...and its rows are actually visible (not collapsed like a warbond body)", win.getComputedStyle($("blocked-list")).display !== "none");
    check("...it sits after the warbond list", $("gear-list").compareDocumentPosition($("blocked-section")) & 4);
    click(doc.querySelector('#blocked-list [data-unblock="MG-43 Machine Gun"]'));
    check("Unblock in the section unblocks it in the list and hides the section", blockBtn("MG-43 Machine Gun").getAttribute("aria-pressed") === "false" && $("blocked-section").hidden === true);
    const links = Array.from(doc.querySelectorAll("footer .feedback a"));
    check("the footer has the bug link and a Reddit message link to u/gurudingo", links.length === 2 && /gurudingo/.test(links[1].textContent) && /reddit\.com\/message\/compose\/\?to=gurudingo$/.test(links[1].getAttribute("href")), links.map((a) => a.href).join(" "));
    click($("gear-select-all"));
    click(blockBtn("AC-8 Autocannon"));   // back to the state the later tests expect
    {
      const ownBox = () => doc.querySelector('#blocked-list [data-blocked-owned="AC-8 Autocannon"]');
      const listBox = () => doc.querySelector('#gear-list input[data-item="AC-8 Autocannon"]');
      check("a blocked item shows an Owned checkbox in the Blocked items section, ticked when owned", !!ownBox() && ownBox().checked === true && !ownBox().disabled);
      ownBox().checked = false; ownBox().dispatchEvent(new win.Event("change", { bubbles: true }));
      check("unticking it there marks the item not owned in the list (and it stays blocked)", listBox().checked === false && blockBtn("AC-8 Autocannon").getAttribute("aria-pressed") === "true" && !!ownBox() && ownBox().checked === false);
      ownBox().checked = true; ownBox().dispatchEvent(new win.Event("change", { bubbles: true }));
      check("ticking it again marks it owned", listBox().checked === true && ownBox().checked === true);
    }
  }
  console.log("Shared loadouts and markers");
  setExtras(false);   // (the Reset options test earlier switched them back on)
  {
    let copied = null;
    Object.defineProperty(win.navigator, "clipboard", { configurable: true, value: { writeText: (t) => { copied = t; return Promise.resolve(); } } });
    click($("gear-select-all"));
    setFaction("bug");
    $("count").value = "2";
    generate();
    const loadoutNames = (n) => Array.from(doc.querySelectorAll("#results .loadout")[n].querySelectorAll(".item-name")).map((e) => e.textContent);
    const second = loadoutNames(1);
    click(doc.querySelectorAll("#results .loadout")[1].querySelector(".share-btn"));
    await new Promise((r) => setTimeout(r, 20));
    check("Share copies a link with this loadout's 7 item ids", /#l1=\d+(\.\d+){6}$/.test(copied || ""), copied);
    check("...and says it was copied", /copied/i.test($("messages").textContent), $("messages").textContent);
    const hash = copied.slice(copied.indexOf("#"));
    // open the link in "another visitor's" state: they own only the starting gear
    click($("gear-clear"));
    win.location.hash = hash.slice(1);
    await new Promise((r) => setTimeout(r, 50));
    check("opening the link shows that one loadout", doc.querySelectorAll("#results .loadout").length === 1 && loadoutNames(0).join("|") === second.join("|"), loadoutNames(0).join("|") + " vs " + second.join("|"));
    check("...with a Shared loadout banner and no error", !!doc.querySelector("#results .shared-banner") && errors().length === 0, errors().join(" | "));
    check("...and the link is cleared from the address bar", win.location.hash === "");
    const ownedLess = doc.querySelectorAll("#results .status-badge.not-owned").length;
    check("items the viewer doesn't own are marked NOT OWNED", ownedLess >= 1, ownedLess);
    check("...but the starting gear isn't", Array.from(doc.querySelectorAll("#results .item-card, #results .item-card2")).filter((c) => /^(MG-43 Machine Gun|Orbital Precision Strike)$/.test(c.querySelector(".item-name").textContent)).every((c) => !c.querySelector(".not-owned")));
    // a blocked marker follows My Gear
    click($("gear-select-all"));
    const someCard = doc.querySelector("#results .loadout .item-card");
    const someName = someCard.querySelector(".item-name").textContent;
    click(blockBtn(someName));
    const markedCard = () => Array.from(doc.querySelectorAll("#results .item-card, #results .item-card2")).find((c) => c.querySelector(".item-name").textContent === someName);
    check("blocking an item in My Gear marks it BLOCKED on the card", !!markedCard().querySelector(".is-blocked-badge"));
    click(blockBtn(someName));
    check("...and unblocking removes the marker", !markedCard().querySelector(".is-blocked-badge"));
    // rerolling a slot of a shared loadout still works
    click(doc.querySelector("#results .loadout .reroll-btn"));
    check("a shared loadout can be rerolled like any other", errors().length === 0 && doc.querySelectorAll("#results .loadout").length === 1);
    // damaged / unknown links
    win.location.hash = "l1=1.2.3";
    await new Promise((r) => setTimeout(r, 50));
    check("a damaged link says so", /damaged/.test($("messages").textContent), $("messages").textContent);
    win.location.hash = "l1=999999.2.3.4.5.6.7";
    await new Promise((r) => setTimeout(r, 50));
    check("a link with an unknown item says so", /doesn.t know about/.test($("messages").textContent), $("messages").textContent);
    win.location.hash = "l1=" + ["1", "1", "1", "1", "1", "1", "1"].join(".");
    await new Promise((r) => setTimeout(r, 50));
    check("a link with items in the wrong slots says so", /wrong slot/.test($("messages").textContent), $("messages").textContent);
    // a link with empty slots
    const base = win.HD2_DATA.items.filter((i) => i.warbond === "base" || i.alwaysOwned);
    const pri = base.find((i) => i.cat === "primary"), sec = base.find((i) => i.cat === "secondary"), thr = base.find((i) => i.cat === "throwable");
    win.location.hash = "l1=" + [pri.id, sec.id, thr.id, idOf("Orbital Precision Strike"), 0, 0, 0].join(".");
    await new Promise((r) => setTimeout(r, 50));
    check("a link with empty slots shows them as Empty Slot cards", doc.querySelectorAll("#results .is-empty").length === 3 && errors().length === 0, doc.querySelectorAll("#results .is-empty").length);
    generate();
    check("Generate afterwards makes a normal loadout again", !doc.querySelector("#results .shared-banner"));
  }
  console.log("Armor passive and booster in loadouts");
  {
    const D = win.HD2_DATA;
    const xkey = (list, name) => ({ armor: "a", passives: "p", boosters: "b" })[list] + D[list].find((e) => e.name === name).id;
    const los = () => Array.from(doc.querySelectorAll("#results .loadout"));
    const passiveName = (i) => los()[i].querySelector(".x-passive .x-name").textContent;
    const boosterName = (i) => los()[i].querySelector(".x-booster .item-name").textContent;
    const weapons = (i) => Array.from(los()[i].querySelectorAll(".item-card .item-name, .item-card2 .item-name")).map((e) => e.textContent).join("|");
    const pbtn = (i, cls) => los()[i].querySelector(".x-passive ." + cls);
    const bbtn = (i, cls) => los()[i].querySelector(".x-booster ." + cls);
    const stored = (k) => JSON.parse(win.localStorage.getItem(k));
    const free = (i) => Number(/\((\d+)\)/.exec(los()[i].querySelector(".reroll-all-btn").textContent)[1]);
    setFaction("any"); $("count").value = "1";
    click($("gear-select-all"));
    check("the armor passive & booster switch is on by default, and the page says what it does", extrasDefaultOn === true && /Armor passive/.test(doc.querySelector(".extras-switch").textContent));
    setExtras(false); generate();
    check("switched off: no Passives section and no extras on the loadout", !doc.querySelector("#results .x-card") && free(0) === 7);
    setExtras(true); generate();
    check("switched on: the loadout has an armor passive card and a booster card", !!doc.querySelector("#results .x-passive") && !!doc.querySelector("#results .x-booster") && /Passives/.test(los()[0].textContent));
    check("...the seven weapon / stratagem cards are unchanged", doc.querySelectorAll("#results .item-card, #results .item-card2").length === 7);
    check("...Reroll all counts nine free slots", free(0) === 9, free(0));
    check("...the setting is saved only when it is off", stored("hd2_settings").noExtras === undefined);
    // Lock slots panel
    const someP = D.passives[2].name, someB = D.boosters[3].name;
    $("count").value = "3";
    $("lock-xpassive").value = someP; $("lock-xbooster").value = someB; $("lock-xbooster").dispatchEvent(new win.Event("input", { bubbles: true })); generate();
    check("Lock slots: a locked passive is on every loadout, a locked booster on the first only", errors().length === 0 && [0, 1, 2].every((i) => passiveName(i) === someP) && boosterName(0) === someB && boosterName(1) !== someB && boosterName(2) !== someB, [0, 1, 2].map(passiveName).join() + " / " + [0, 1, 2].map(boosterName).join());
    check("...they show as locked on the card, and the summary counts them", pbtn(0, "lock-btn").getAttribute("aria-pressed") === "true" && bbtn(0, "lock-btn").getAttribute("aria-pressed") === "true" && bbtn(1, "lock-btn").getAttribute("aria-pressed") === "false" && /2 locked/.test($("lock-summary").textContent), [pbtn(0, "lock-btn").getAttribute("aria-pressed"), bbtn(0, "lock-btn").getAttribute("aria-pressed"), bbtn(1, "lock-btn").getAttribute("aria-pressed"), $("lock-summary").textContent].join());
    check("...and the seven weapon / stratagem cards are unaffected", doc.querySelectorAll("#results .item-card, #results .item-card2").length === 21);
    $("lock-xpassive").value = "No Such Passive"; generate();
    check("Lock slots: an unknown passive name is an error", errors().some((e) => /unknown armor passive/.test(e)), errors());
    $("lock-xpassive").value = ""; $("lock-xbooster").value = "Nope"; generate();
    check("...and so is an unknown booster", errors().some((e) => /unknown booster/.test(e)), errors());
    setExtras(false); $("lock-xbooster").value = someB; generate();
    check("Lock slots: with the switch off, a passive / booster lock says to turn it on", errors().some((e) => /turn on/.test(e)), errors());
    setExtras(true); $("lock-xbooster").value = ""; $("lock-xpassive").value = ""; $("count").value = "1"; generate();
    // armor shown on the card = owned, unblocked armor of that passive
    const cur = () => D.passives.find((p) => p.name === passiveName(0));
    const tilesNow = () => Array.from(los()[0].querySelectorAll(".x-passive .x-tile")).map((t) => t.getAttribute("title"));
    check("the card lists exactly the owned armor that carries the passive", (() => { const want = D.armor.filter((a) => a.passive === cur().name).map((a) => a.name).sort(); return want.join() === tilesNow().sort().join(); })(), tilesNow().join());
    check("...in Light / Medium / Heavy rows", los()[0].querySelectorAll(".x-passive .x-wsec").length === 3);
    // single rerolls
    let w0 = weapons(0), b0 = boosterName(0), always = true, only = true;
    for (let n = 0; n < 15; n++) { const before = passiveName(0); click(pbtn(0, "reroll-btn")); if (passiveName(0) === before) always = false; if (weapons(0) !== w0 || boosterName(0) !== b0) only = false; }
    check("rerolling the passive always gives a different one (15 rerolls)", always);
    check("...and changes nothing else on the loadout", only);
    always = true; only = true; let p0 = passiveName(0);
    for (let n = 0; n < 15; n++) { const before = boosterName(0); click(bbtn(0, "reroll-btn")); if (boosterName(0) === before) always = false; if (weapons(0) !== w0 || passiveName(0) !== p0) only = false; }
    check("rerolling the booster always gives a different one (15 rerolls)", always);
    check("...and changes nothing else on the loadout", only);
    // locks
    click(pbtn(0, "lock-btn"));
    check("locking the passive disables its reroll and drops the free count to 8", pbtn(0, "reroll-btn").disabled === true && free(0) === 8);
    p0 = passiveName(0); let kept = true, moved = false; const b1 = boosterName(0), w1 = weapons(0);
    for (let n = 0; n < 12; n++) { click(los()[0].querySelector(".reroll-all-btn")); if (passiveName(0) !== p0) kept = false; if (boosterName(0) !== b1 || weapons(0) !== w1) moved = true; }
    check("Reroll all unlocked keeps a locked passive (12 rerolls)", kept);
    check("...and does reroll the booster and the weapons", moved);
    click(pbtn(0, "lock-btn"));
    // blocking the passive on its card
    const blockedP = passiveName(0), pkey = xkey("passives", blockedP);
    click(pbtn(0, "block-slot-btn"));
    check("Block on the passive card blocks it in My Gear (saved by its own id)", stored("hd2_x_blocked").includes(pkey));
    check("...and rolls another passive", passiveName(0) !== blockedP);
    let back = false;
    for (let n = 0; n < 25; n++) { click(pbtn(0, "reroll-btn")); if (passiveName(0) === blockedP) back = true; }
    check("a blocked passive never comes back on later rerolls (25 rerolls)", !back);
    click(doc.querySelector('#blocked-list [data-x-unblock="' + pkey + '"]'));
    // blocking one armor tile
    click(pbtn(0, "lock-btn")); const keepP = passiveName(0);
    const tile = los()[0].querySelector(".x-passive .x-tile"), tileName = tile.getAttribute("title"), akey = xkey("armor", tileName);
    check("an armor tile has a block button", !!tile.querySelector(".x-tile-block"));
    click(tile); click(tile.querySelector(".x-tile-block"));
    check("blocking an armor tile blocks only that armor in My Gear", stored("hd2_x_blocked").includes(akey) && !stored("hd2_x_blocked").includes(xkey("passives", keepP)));
    check("...the tile is gone from the card but the passive stays", !tilesNow().includes(tileName) && passiveName(0) === keepP);
    click(doc.querySelector('#blocked-list [data-x-unblock="' + akey + '"]'));
    check("unblocking the armor puts the tile back", tilesNow().includes(tileName));
    click(pbtn(0, "lock-btn"));
    // the pool follows what you own
    click($("gear-clear")); click($("gear-select-all"));
    D.armor.forEach((a) => { const cb = doc.querySelector('#gear-list input[data-x-item="a' + a.id + '"]'); if (cb && !cb.disabled && cb.checked && a.warbond !== "polar_patriots") click(cb); });
    const allowed = new Set(D.armor.filter((a) => a.warbond === "polar_patriots" || a.warbond === "base").map((a) => a.passive));
    let seen = new Set(), outside = false;
    for (let n = 0; n < 40; n++) { generate(); const nm = passiveName(0); seen.add(nm); if (!allowed.has(nm)) outside = true; }
    check("only passives you own armor for are rolled (Polar Patriots + the starting armor)", !outside && seen.size > 1, Array.from(seen).join());
    click($("gear-select-all"));
    // several loadouts: squadmates carry different boosters
    $("count").value = "4"; let dup = false;
    for (let n = 0; n < 15; n++) { generate(); const names = los().map((l, i) => boosterName(i)); if (new Set(names).size !== names.length) dup = true; }
    check("four loadouts never share a booster when there are enough (15 runs)", !dup);
    // an empty pool
    $("count").value = "1";
    D.boosters.forEach((b) => click(doc.querySelector('#gear-list [data-x-block="b' + b.id + '"]'))); generate();
    check("no booster in the pool: the card says so instead of leaving a gap", !!los()[0].querySelector(".x-booster.x-card-empty"), los()[0].querySelector(".x-booster") && los()[0].querySelector(".x-booster").textContent);
    D.boosters.forEach((b) => click(doc.querySelector('#gear-list [data-x-block="b' + b.id + '"]')));
    // share link round trip
    let copied = null;
    Object.defineProperty(win.navigator, "clipboard", { configurable: true, value: { writeText: (t) => { copied = t; return Promise.resolve(); } } });
    generate();
    const sp = passiveName(0), sb = boosterName(0);
    click(los()[0].querySelector(".share-btn"));
    await new Promise((r) => setTimeout(r, 20));
    check("a loadout with a passive and booster shares as an l2 link (7 items + 2 ids)", /#l2=\d+(\.\d+){8}$/.test(copied || ""), copied);
    click($("gear-clear"));
    win.location.hash = copied.slice(copied.indexOf("#") + 1);
    await new Promise((r) => setTimeout(r, 50));
    check("opening it shows the same passive and booster", los().length === 1 && passiveName(0) === sp && boosterName(0) === sb, sp + " / " + sb);
    check("...with a NOT OWNED marker on the booster (the viewer owns only the starting gear)", !!los()[0].querySelector(".x-booster .not-owned"));
    win.location.hash = "l2=1.2.3";
    await new Promise((r) => setTimeout(r, 30));
    check("a damaged l2 link says so", /damaged/.test($("messages").textContent), $("messages").textContent);
    click($("gear-select-all"));
    setExtras(false);
  }

  console.log("Saved images");
  {
    // a page whose data lists saved copies: those are used for every kind of picture; anything not listed keeps its wiki link
    const WIKI = "https://helldivers.wiki.gg/images/";
    const libUrl = win.HD2_DATA.items.find((i) => i.name === "AR-23 Liberator").imgUrl;
    const map = { [libUrl]: "img/items/lib.webp", [WIKI + "Armor_AP2_Icon.png"]: "img/icons/Armor_AP2_Icon.png", [WIKI + "Terminid_Icon.svg"]: "img/icons/Terminid_Icon.svg", [WIKI + "Super_Earth_Icon.svg"]: "img/icons/Super_Earth_Icon.svg" };
    const html = bundleHtml;
    check("(the bundle has an empty image list to swap)", html.includes('"images": {}'));
    const dom3 = new JSDOM(html.replace('"images": {}', '"images": ' + JSON.stringify(map)), { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" });
    await new Promise((resolve) => dom3.window.addEventListener("load", resolve));
    const w3 = dom3.window, d3 = w3.document;
    w3.HTMLElement.prototype.scrollIntoView = function () {};
    const srcs = (sel) => Array.from(d3.querySelectorAll(sel)).map((i) => i.getAttribute("src"));
    check("My Gear thumbnails use the saved copy when there is one", d3.querySelector('#gear-list input[data-item="AR-23 Liberator"]').closest(".gear-row").querySelector("img.gear-thumb").getAttribute("src") === "img/items/lib.webp");
    check("...and keep the wiki link for an item that isn't saved", d3.querySelector('#gear-list input[data-item="AR-23P Liberator Penetrator"]').closest(".gear-row").querySelector("img.gear-thumb").getAttribute("src").startsWith(WIKI));
    check("faction emblems and the Base Game icon use the saved copies", srcs(".fac-icon").some((x) => x === "img/icons/Terminid_Icon.svg") && srcs(".wb-icon").some((x) => x === "img/icons/Super_Earth_Icon.svg"), srcs(".fac-icon").join());
    w3.document.querySelector("#lock-primary").value = "SMG/FLAM-34 Stoker";
    w3.document.getElementById("controls").dispatchEvent(new w3.Event("submit", { bubbles: true, cancelable: true }));
    check("loadout cards use the saved armor-penetration icon", srcs("#results .ap-icon").includes("img/icons/Armor_AP2_Icon.png") && srcs("#results .ap-icon").some((x) => x.startsWith(WIKI)), srcs("#results .ap-icon").join());
    dom3.window.close();
    // the real bundle (nothing swapped): if images are saved, it carries them inside the file
    if (/"images": \{\n/.test(rawBundle)) {
      const domR = new JSDOM(onDay(rawBundle), { runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" });
      await new Promise((resolve) => domR.window.addEventListener("load", resolve));
      const dr = domR.window.document;
      const thumbs = Array.from(dr.querySelectorAll("#gear-list .gear-row:not(.x-row):not(.x-dupe) img.gear-thumb")).map((i) => i.getAttribute("src"));
      const saved = Object.keys(domR.window.HD2_DATA.images).length;
      check("the single-file build shows every saved picture from inside the file (no network needed)", saved > 0 && thumbs.length === ACTIVE - NO_IMG.size && thumbs.filter((t) => t.startsWith("data:image/")).length >= 150, thumbs.filter((t) => t.startsWith("data:image/")).length + " of " + thumbs.length + " thumbnails are embedded");
      domR.window.close();
    }
  }

  console.log("Armor, armor passives and boosters in My Gear");
  {
    const D = win.HD2_DATA, nArmor = D.armor.length, nPass = D.passives.length, nBoost = D.boosters.length;
    const wbBlock = (key) => doc.querySelector('#gear-list .wb-block[data-wb="' + key + '"]');
    const xRowsIn = (el) => Array.from(el.querySelectorAll(".x-row"));
    const firstRow = (key) => doc.querySelector('#gear-list .x-row[data-x-key="' + key + '"]');
    const xrow = firstRow;
    const keyOf = (kind, name) => ({ armor: "a", passive: "p", booster: "b" })[kind] + D[{ armor: "armor", passive: "passives", booster: "boosters" }[kind]].find((e) => e.name === name).id;
    const xb = (key) => doc.querySelector('#gear-list [data-x-block="' + key + '"]');
    const xcb = (key) => doc.querySelector('#gear-list input[data-x-item="' + key + '"]');
    const stored = (k) => JSON.parse(win.localStorage.getItem(k));
    const xKeys = (letter) => Array.from(new Set(Array.from(doc.querySelectorAll("#gear-list .x-row")).map((r) => r.getAttribute("data-x-key")).filter((k) => k[0] === letter)));
    const inPoolRow = (key) => {
      const r = firstRow(key);
      if (r.classList.contains("is-blocked")) return false;
      if (key[0] === "p") return !/^0 of/.test(r.querySelector(".tr-type").textContent);
      return r.querySelector("input").checked && !r.classList.contains("passive-blocked");
    };
    const poolN = (letter) => xKeys(letter).filter(inPoolRow).length;
    const wbPool = (key) => Number(wbBlock(key).querySelector(":scope > .wb-header .pool-count").textContent);
    const subPool = (id) => Number(doc.querySelector('#gear-list [data-x-block-id="' + id + '"] > .wb-header .pool-count').textContent);
    const tied = (a) => a.warbond === "superstore" && a.releaseWith && a.releaseWith !== "superstore";
    const dupes = D.armor.filter(tied);

    // where everything is listed
    check("there is no separate armor / booster section any more", !$("extras-section") && !doc.getElementById("extras-list"));
    check("every armor, booster and passive has a row in its warbond's list (armor " + nArmor + " + " + dupes.length + " duplicates, boosters " + nBoost + ")",
      doc.querySelectorAll("#gear-list .x-row:not(.x-dupe) input[data-x-item]").length === nArmor + nBoost && doc.querySelectorAll("#gear-list .x-row.x-dupe").length === dupes.length && xKeys("p").length === nPass);
    check("none of them are counted in the weapon rows or the owned total", doc.querySelectorAll("#gear-list .gear-row:not(.x-row):not(.x-dupe)").length === ACTIVE && /items owned/.test($("grand-total").textContent));
    check("a first visit owns all armor and boosters (starting armor is locked on)", poolN("a") === nArmor && poolN("b") === nBoost && poolN("p") === nPass && xcb(keyOf("armor", "B-01 Tactical")).disabled === true);
    check("an armor sits in its own warbond's list (Polar Patriots' armor, flat, after the weapons)", (() => {
      const pb = wbBlock("polar_patriots"), rows = Array.from(pb.querySelectorAll(".gear-row")), firstX = rows.findIndex((r) => r.classList.contains("x-row"));
      const own = D.armor.filter((a) => a.warbond === "polar_patriots").map((a) => "a" + a.id);
      return firstX > 0 && rows.slice(firstX).every((r) => r.classList.contains("x-row")) && own.every((k) => rows.some((r) => r.getAttribute("data-x-key") === k)) && !pb.querySelector(".x-sub-block");
    })());
    check("the Superstore shows its weapons, then three armor menus, and no loose armor rows", (() => {
      const ss = wbBlock("superstore"), body = ss.querySelector(":scope > .wb-items");
      const kids = Array.from(body.children), looseArmor = kids.filter((k) => k.classList.contains("x-row") && k.getAttribute("data-x-key")[0] === "a");
      return kids.filter((k) => k.classList.contains("gear-row") && !k.classList.contains("x-row")).length === 8 && ss.querySelectorAll(":scope > .wb-items > .x-sub-block").length === 3 && looseArmor.length === 0;
    })());
    // Superstore weapons released with a warbond (the release_with column) are listed again in that warbond too
    const wDupes = D.items.filter((i) => i.active !== false && i.warbond === "superstore" && i.releaseWith && i.releaseWith !== "superstore");
    check("some Superstore weapons are tied to a warbond (" + wDupes.length + ")", wDupes.length >= 5, wDupes.length);
    check("each tied Superstore weapon has one duplicate row in its warbond, with the Super Credit icon, and one plain row in the Superstore", wDupes.every((i) => {
      const inWb = Array.from(wbBlock(i.releaseWith).querySelectorAll(".gear-dupe")).filter((r) => r.querySelector("input[data-item]").getAttribute("data-item") === i.name);
      const inSs = Array.from(wbBlock("superstore").querySelectorAll(".gear-row")).filter((r) => r.querySelector("input[data-item]") && r.querySelector("input[data-item]").getAttribute("data-item") === i.name);
      return inWb.length === 1 && !!inWb[0].querySelector(".x-sc img.wb-icon") && inSs.length === 1 && !inSs[0].querySelector(".x-sc");
    }));
    check("...after the warbond's own weapons, armor and boosters, and before its passives", wDupes.every((i) => {
      const rows = Array.from(wbBlock(i.releaseWith).querySelectorAll(":scope > .wb-items > .gear-row")), at = rows.findIndex((r) => r.classList.contains("gear-dupe"));
      return at > 0 && rows.slice(0, at).every((r) => !r.classList.contains("x-dupe")) && rows.slice(at).every((r) => r.classList.contains("x-dupe") || r.getAttribute("data-x-key")[0] === "p");
    }));
    const wDupe = wDupes[0], wDupeRow = () => Array.from(wbBlock(wDupe.releaseWith).querySelectorAll(".gear-dupe")).find((r) => r.querySelector("input[data-item]").getAttribute("data-item") === wDupe.name);
    wDupeRow().querySelector(".block-btn").dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
    check("blocking a Superstore weapon in its warbond blocks it everywhere", blockBtn(wDupe.name).getAttribute("aria-pressed") === "true" && wDupeRow().querySelector(".block-btn").getAttribute("aria-pressed") === "true");
    wDupeRow().querySelector(".block-btn").dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
    check("...and unblocking from either row undoes it", blockBtn(wDupe.name).getAttribute("aria-pressed") === "false");
    // Superstore armor released with a warbond: a duplicate row at the bottom of that warbond's list, with the Super Credit icon
    const titan = D.armor.find((a) => a.name === "CE-67 Titan"), titanKey = "a" + titan.id;
    check("a Superstore armor tied to a warbond is listed again after that warbond's own armor and boosters, with the Super Credit icon", (() => {
      const cut = wbBlock(titan.releaseWith), rows = Array.from(cut.querySelectorAll(".gear-row")), last = rows[rows.length - 1];
      const dupe = rows.filter((r) => r.getAttribute("data-x-key") === titanKey);
      return dupe.length === 1 && dupe[0].classList.contains("x-dupe") && !!dupe[0].querySelector(".x-sc img.wb-icon") && rows.slice(rows.indexOf(dupe[0])).every((r) => r.classList.contains("x-dupe") || r.getAttribute("data-x-key")[0] === "p") && !!last
        && wbBlock("superstore").querySelectorAll('.x-row[data-x-key="' + titanKey + '"]').length === 1 && !wbBlock("superstore").querySelector('.x-row[data-x-key="' + titanKey + '"] .x-sc');
    })());
    check("...and every tied armor has exactly one duplicate, in the right warbond", dupes.every((a) => Array.from(wbBlock(a.releaseWith).querySelectorAll(".x-dupe")).filter((r) => r.getAttribute("data-x-key") === "a" + a.id).length === 1));
    check("the passives come last in every warbond's list, below the Superstore armor", Array.from(doc.querySelectorAll("#gear-list .wb-block[data-wb]")).every((b) => { const k = Array.from(b.querySelectorAll(":scope > .wb-items > .gear-row")).map((r) => (r.getAttribute("data-x-key") || "w")[0]).join(""); return !/p[^p]/.test(k); }));
    check("...a warbond's total counts its weapons, armor, boosters and the Superstore armor listed in it (not passives)", Number(wbBlock(titan.releaseWith).querySelector(":scope > .wb-header .wb-count").getAttribute("data-total")) === D.items.filter((i) => i.warbond === titan.releaseWith).length + D.armor.filter((a) => a.warbond === titan.releaseWith).length + D.boosters.filter((b) => b.warbond === titan.releaseWith).length + dupes.filter((a) => a.releaseWith === titan.releaseWith).length + wDupes.filter((i) => i.releaseWith === titan.releaseWith).length);
    check("...Block All on a warbond blocks its Superstore armor (in both lists) but never a passive", (() => {
      click(wbBlock(titan.releaseWith).querySelector("[data-block-all]"));
      const ok = Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key="' + titanKey + '"]')).every((r) => r.classList.contains("is-blocked")) && !stored("hd2_x_blocked").some((k) => k[0] === "p");
      click(wbBlock(titan.releaseWith).querySelector("[data-block-none]"));
      return ok && !stored("hd2_x_blocked").includes(titanKey);
    })());
    // passives: under every warbond that has an armor with them; the Superstore only lists the ones no other warbond has
    const placeOf = (a) => (tied(a) ? a.releaseWith : a.warbond);
    const passiveWbs = (name) => new Set(D.armor.filter((a) => a.passive === name && placeOf(a) !== "superstore").map(placeOf));
    check("a passive is listed once under each warbond that has an armor carrying it (Engineering Kit)", (() => {
      const want = passiveWbs("Engineering Kit"), got = Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key="' + keyOf("passive", "Engineering Kit") + '"]')).map((r) => r.closest(".wb-block[data-wb]").getAttribute("data-wb"));
      return want.size >= 2 && got.length === new Set(got).size && got.filter((g) => g !== "superstore").sort().join() === Array.from(want).sort().join();
    })());
    check("the Superstore lists only passives no other warbond has", (() => {
      const ssPass = xRowsIn(wbBlock("superstore")).filter((r) => r.getAttribute("data-x-key")[0] === "p").map((r) => D.passives.find((p) => "p" + p.id === r.getAttribute("data-x-key")).name);
      const onlySuper = D.passives.filter((p) => D.armor.some((a) => a.passive === p.name) && passiveWbs(p.name).size === 0).map((p) => p.name);
      return ssPass.sort().join() === onlySuper.sort().join() && D.passives.every((p) => passiveWbs(p.name).size > 0 || onlySuper.includes(p.name));
    })(), "");
    check("the Superstore's header counts its weapons and armor (not the duplicates elsewhere)", Number(wbBlock("superstore").querySelector(":scope > .wb-header .wb-count").getAttribute("data-total")) === D.items.filter((i) => i.warbond === "superstore").length + D.armor.filter((a) => a.warbond === "superstore").length);
    check("lists use two columns on a wide screen (weapons, armor and boosters alike)", /\.wb-cols\.open\s*\{[^}]*grid-template-columns:\s*1fr 1fr/.test(css) && doc.querySelectorAll("#gear-list .wb-items.wb-cols").length > 30);
    // blocking one armor hides just that armor; both rows of a duplicated armor follow
    const ce67 = titanKey, ek = keyOf("passive", "Engineering Kit");
    const blockedBefore = doc.querySelectorAll("#blocked-list .blocked-row").length;   // items blocked by the earlier tests
    const armorWith = (name) => D.armor.filter((a) => a.passive === name).length;
    click(xb(ce67));
    check("blocking one armor takes just that armor out of the pool", poolN("a") === nArmor - 1 && poolN("p") === nPass && firstRow(ce67).classList.contains("is-blocked"));
    check("...both of its rows follow (the Superstore's and the duplicate)", Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key="' + ce67 + '"]')).length === 2 && Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key="' + ce67 + '"]')).every((r) => r.classList.contains("is-blocked") && r.querySelector(".block-btn").getAttribute("aria-pressed") === "true"));
    check("...and its passive stays in the pool with one fewer armor, in every row it appears in", Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key="' + ek + '"]')).every((r) => new RegExp("^" + (armorWith("Engineering Kit") - 1) + " of " + armorWith("Engineering Kit") + " armor").test(r.querySelector(".tr-type").textContent)), xrow(ek).querySelector(".tr-type").textContent);
    check("...the block is saved by the armor's own id", stored("hd2_x_blocked").includes(ce67));
    // blocking a passive takes its armor with it
    click(xb(ek));
    check("blocking a passive takes the passive and all its armor out of the pool", poolN("p") === nPass - 1 && poolN("a") === nArmor - armorWith("Engineering Kit") && /^0 of/.test(xrow(ek).querySelector(".tr-type").textContent), poolN("a"));
    // the totals count armor and boosters (not passives), and an armor lost to a blocked passive counts as blocked
    const nBW = doc.querySelectorAll("#gear-list .gear-row:not(.x-row):not(.x-dupe).is-blocked").length;   // weapons blocked earlier in this run
    const nEK = nBW + D.armor.filter((a) => a.passive === "Engineering Kit" || "a" + a.id === ce67).length;   // + the blocked passive's armor and the armor blocked by itself (counted once)
    check("My Gear's summary: owned counts armor and boosters (no passives); rolling and blocked follow the blocked passive's armor", $("grand-total").textContent === TOT + " / " + TOT + " items owned" && $("gear-detail").textContent === "Rolling from " + (TOT - nEK) + " (" + nEK + " blocked)", $("grand-total").textContent + " | " + $("gear-detail").textContent);
    check("...and so does the Randomizer's pool line", new RegExp("Rolling from " + (TOT - nEK) + " of " + TOT + " items \\(" + nEK + " blocked\\)").test(poolText()), poolText());
    check("a blocked passive's name is not green", !xrow(ek).classList.contains("passive-live"));
    check("...every other passive with an owned armor is green", doc.querySelectorAll("#gear-list .x-row.passive-live").length > 0 && Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key^="p"]')).every((r) => r.classList.contains("passive-live") === (r.getAttribute("data-x-key") !== ek && !/^0 of/.test(r.querySelector(".tr-type").textContent))));
    check("...its armor rows are dimmed, not struck through", xrow(keyOf("armor", "CE-74 Breaker")).classList.contains("passive-blocked") && !xrow(keyOf("armor", "CE-74 Breaker")).classList.contains("is-blocked"));
    check("the Blocked items section lists the armor and the passive once each", (() => { const t = Array.from(doc.querySelectorAll("#blocked-list .blocked-row .tr-name")).map((e) => e.textContent); return t.filter((n) => n === "CE-67 Titan").length === 1 && t.includes("Engineering Kit") && t.length === blockedBefore + 2 && $("blocked-count").textContent === "(" + (blockedBefore + 2) + ")"; })(), $("blocked-count").textContent);
    // owned / not owned from the Blocked items section
    const ownBox = () => doc.querySelector('#blocked-list [data-x-blocked-owned="' + ce67 + '"]');
    check("a blocked armor has an Owned checkbox there, ticked", ownBox() && ownBox().checked === true && !ownBox().disabled);
    ownBox().checked = false; ownBox().dispatchEvent(new win.Event("change", { bubbles: true }));
    check("unticking it marks the armor not owned in both rows too", Array.from(doc.querySelectorAll('#gear-list input[data-x-item="' + ce67 + '"]')).every((c) => c.checked === false) && !stored("hd2_x_owned")[ce67]);
    ownBox().checked = true; ownBox().dispatchEvent(new win.Event("change", { bubbles: true }));
    check("ticking it again owns it", xcb(ce67).checked === true);
    click(doc.querySelector('#blocked-list [data-x-unblock="' + ek + '"]'));
    click(doc.querySelector('#blocked-list [data-x-unblock="' + ce67 + '"]'));
    check("an unblocked passive with owned armor is green again", xrow(ek).classList.contains("passive-live"));
    check("Unblock in the section brings the passive and armor back", poolN("a") === nArmor && poolN("p") === nPass && doc.querySelectorAll("#blocked-list .blocked-row").length === blockedBefore);
    // ticking the duplicate row owns the Superstore's armor too
    const dupRow = doc.querySelector('#gear-list .x-dupe[data-x-key="' + ce67 + '"]');
    dupRow.querySelector("input").checked = false; dupRow.querySelector("input").dispatchEvent(new win.Event("change", { bubbles: true }));
    check("owning is shared between the two rows of a duplicated armor", doc.querySelector('#gear-list .x-row:not(.x-dupe)[data-x-key="' + ce67 + '"] input').checked === false && poolN("a") === nArmor - 1);
    dupRow.querySelector("input").checked = true; dupRow.querySelector("input").dispatchEvent(new win.Event("change", { bubbles: true }));
    // own none / own all for a warbond (its weapons, armor and boosters; never the duplicates or passives)
    const polar = wbBlock("polar_patriots"), polarDup = dupes.filter((a) => a.releaseWith === "polar_patriots").length, polarX = D.armor.filter((a) => a.warbond === "polar_patriots").length + D.boosters.filter((b) => b.warbond === "polar_patriots").length + polarDup;
    const polarW = D.items.filter((i) => i.warbond === "polar_patriots").length;
    click(polar.querySelector("[data-none]"));
    check("Own None on a warbond drops its armor and boosters out of the pool and keeps the others", wbPool("polar_patriots") === 0 && poolN("a") === nArmor - D.armor.filter((a) => a.warbond === "polar_patriots").length - polarDup);
    check("a passive with no owned armor left is not green (every passive follows its armor count)", Array.from(doc.querySelectorAll('#gear-list .x-row[data-x-key^="p"]')).every((r) => r.classList.contains("passive-live") === !/^0 of/.test(r.querySelector(".tr-type").textContent)));
    click(polar.querySelector("[data-all]"));
    check("Own All brings it back (" + (polarW + polarX) + " in its header)", poolN("a") === nArmor && wbPool("polar_patriots") === polarW + polarX, wbPool("polar_patriots"));
    // the Superstore's menus
    const isOpen = (id) => doc.querySelector('#gear-list [data-x-block-id="' + id + '"] > .wb-items').classList.contains("open");
    const ssSub = (wt) => doc.querySelector('#gear-list [data-x-block-id="armor_superstore_' + wt + '"]');
    const ssAll = D.armor.filter((a) => a.warbond === "superstore");
    check("the Superstore's Light / Medium / Heavy menus start collapsed", ["light", "medium", "heavy"].every((wt) => ssSub(wt) && !isOpen("armor_superstore_" + wt)));
    check("...each menu holds just its weight class, and together they hold every Superstore armor", ["light", "medium", "heavy"].every((wt) => ssSub(wt).querySelectorAll(".gear-row").length === ssAll.filter((a) => a.weight === wt).length));
    click(ssSub("light").querySelector("[data-x-none]"));
    check("Own None on the Light menu drops only the Light armor from the pool", subPool("armor_superstore_light") === 0 && subPool("armor_superstore_heavy") === ssAll.filter((a) => a.weight === "heavy").length && poolN("a") === nArmor - ssAll.filter((a) => a.weight === "light").length);
    click(ssSub("light").querySelector("[data-x-all]"));
    check("...and Own All brings it back", poolN("a") === nArmor);
    $("gear-search").value = "juggernaut"; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true }));
    check("searching opens the collapsed Superstore menu that holds the match", isOpen("armor_superstore_medium") && !ssSub("medium").hidden && ssSub("light").hidden);
    $("gear-search").value = ""; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true }));
    // the "Superstore items in warbonds" switch
    const sw = $("show-dupes"), totalOf = (key) => Number(wbBlock(key).querySelector(":scope > .wb-header .wb-count").getAttribute("data-total"));
    const wbKey = wDupe.releaseWith, beforeTotal = totalOf(wbKey), nDupeRows = doc.querySelectorAll("#gear-list .x-dupe").length;
    check("the switch starts on", sw.checked && nDupeRows === dupes.length + wDupes.length, nDupeRows);
    wbBlock(wbKey).querySelector(":scope > .wb-items").classList.add("open");
    sw.checked = false; sw.dispatchEvent(new win.Event("change", { bubbles: true }));
    check("switching it off removes every duplicate row (weapons and armor)", doc.querySelectorAll("#gear-list .x-dupe").length === 0 && doc.querySelectorAll("#gear-list .gear-dupe").length === 0);
    check("...the warbond totals shrink by what was duplicated into them", totalOf(wbKey) === beforeTotal - wDupes.filter((i) => i.releaseWith === wbKey).length - dupes.filter((a) => a.releaseWith === wbKey).length);
    check("...every weapon and armor still has its own row, and the lists you had open stay open", doc.querySelectorAll("#gear-list .gear-row:not(.x-row)").length === ACTIVE && doc.querySelectorAll("#gear-list .x-row input[data-x-item]").length === nArmor + nBoost && wbBlock(wbKey).querySelector(":scope > .wb-items").classList.contains("open"));
    check("...the choice is saved (only when off)", JSON.parse(win.localStorage.getItem("hd2_settings")).noDupes === true);
    check("...owned counts are unchanged", poolN("a") === nArmor && /items owned/.test($("grand-total").textContent));
    check("...a passive is listed under every warbond that has its armor, and the Superstore under its own armor's", xKeys("p").length === nPass);
    sw.checked = true; sw.dispatchEvent(new win.Event("change", { bubbles: true }));
    check("switching it on again brings the duplicates back and drops the saved flag", doc.querySelectorAll("#gear-list .x-dupe").length === nDupeRows && totalOf(wbKey) === beforeTotal && JSON.parse(win.localStorage.getItem("hd2_settings")).noDupes === undefined);
    // search finds armor, passives and boosters
    $("gear-search").value = "scout"; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true }));
    const found = Array.from(doc.querySelectorAll("#gear-list .gear-row")).filter((r) => !r.hidden).map((r) => r.querySelector(".tr-name").textContent);
    check("searching 'scout' finds the Scout passive and the armor that carries it", found.includes("Scout") && found.includes("SC-34 Infiltrator") && found.includes("CW-4 Arctic Ranger"), found.join(", "));
    $("gear-search").value = ""; $("gear-search").dispatchEvent(new win.Event("input", { bubbles: true }));
    // export carries them; an older file works out the rest from the gear
    click(xb(keyOf("booster", "Dead Sprint")));
    check("a booster can be blocked", poolN("b") === nBoost - 1);
    click(doc.querySelector('#blocked-list [data-x-unblock="' + keyOf("booster", "Dead Sprint") + '"]'));
    check("...and unblocked again", poolN("b") === nBoost);
  }

  console.log("Reset");
  click($("reset-all"));
  check("reset restores faction any + 1 loadout", doc.querySelector('input[name="faction"]:checked').value === "any" && $("count").value === "1");
  check("reset restores the default rows and clears added rules", chipTexts().join("|") === DEFAULT_ROWS.join("|") && JSON.parse(win.localStorage.getItem("hd2_settings")).disabledRules.length === 0);
  check("...but leaves My Gear alone", blockBtn("AC-8 Autocannon").getAttribute("aria-pressed") === "true" && $("grand-total").textContent === TOT + " / " + TOT + " items owned");

  // ---- Boosters tagged vehicle (FRV Support) count towards the one-vehicle limit ----
  {
    const vehNames = win.HD2_DATA.items.filter((i) => i.cat === "vehicle").map((i) => i.name);
    const vbNames = win.HD2_DATA.boosters.filter((b) => (b.tags || []).includes("vehicle")).map((b) => b.name);
    const roll = (n) => { const out = []; for (let k = 0; k < n; k++) { generate(); out.push($("results").textContent); } return out; };
    const mentions = (txt, names) => names.filter((n) => txt.includes(n));
    setExtras(true);
    $("count").value = 1;
    const plain = roll(120);
    check("a rolled loadout never carries a vehicle stratagem and a vehicle booster together", plain.every((t) => !(mentions(t, vehNames).length && mentions(t, vbNames).length)), plain.find((t) => mentions(t, vehNames).length && mentions(t, vbNames).length));
    check("...and vehicle boosters do roll, as do vehicle stratagems (the check above is not empty)", plain.some((t) => mentions(t, vbNames).length) && plain.some((t) => mentions(t, vehNames).length));
    $("lock-xbooster").value = vbNames[0];
    const locked = roll(40);
    check("a locked vehicle booster comes with no vehicle stratagem", locked.every((t) => t.includes(vbNames[0]) && !mentions(t, vehNames).length), locked.find((t) => mentions(t, vehNames).length));
    // single-slot rerolls keep to it too
    const reroll = (key) => click(doc.querySelector('#results [aria-label^="Reroll ' + key + '"]') || doc.querySelector("#results .reroll-btn"));
    let bad = 0;
    for (let k = 0; k < 40; k++) { generate(); doc.querySelectorAll("#results .card .reroll-btn:not([disabled])").forEach((b) => { click(b); if (mentions($("results").textContent, vehNames).length) bad++; }); }
    check("...and rerolling its stratagem slots never brings one in", bad === 0, bad);
    $("lock-xbooster").value = "";
  }

  // ---- Release dates: nothing dated after today shows up, then it all appears on the day ----
  {
    const D = win.HD2_DATA;                                   // this page ran on "everything is out"
    const hdItems = D.items.filter((i) => i.warbond === "helldrivers"), hdArmor = D.armor.filter((a) => a.warbond === "helldrivers"), hdBoost = D.boosters.filter((b) => b.warbond === "helldrivers");
    const dates = hdItems.concat(hdArmor, hdBoost).map((e) => e.released).filter(Boolean).sort();
    const prev = (d) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
    const first = dates[0], last = dates[dates.length - 1];
    const dayOn = async (day, saved, hash) => {
      const d = new JSDOM(bundleHtml.replace('"9999-12-31"', '"' + day + '"'), {
        runScripts: "dangerously", pretendToBeVisual: true, url: "http://localhost/" + (hash || ""),
        beforeParse(w) { Object.keys(saved || {}).forEach((k) => w.localStorage.setItem(k, JSON.stringify(saved[k]))); },
      });
      await new Promise((resolve) => d.window.addEventListener("load", resolve));
      d.window.HTMLElement.prototype.scrollIntoView = function () {};
      return d;
    };
    check("the Helldrivers warbond has gear, armor and boosters with release dates (what these checks hang on)", hdItems.length >= 2 && hdArmor.length >= 2 && hdBoost.length >= 3 && dates.length === hdItems.length + hdArmor.length + hdBoost.length && first < last, JSON.stringify(dates));
    const NAMES = hdItems.map((i) => i.name).concat(hdArmor.map((a) => a.name), hdBoost.map((b) => b.name));
    const before = await dayOn(prev(first), { hd2_tracker: { [hdItems[0].id]: true, "1": true }, hd2_blocked: [hdItems[1].id] }, "");
    const bw = before.window, bd = bw.document;
    check("the day before: none of its items, armor or boosters is in the data, and its warbond is gone",
      !bw.HD2_DATA.items.some((i) => i.warbond === "helldrivers") && !bw.HD2_DATA.armor.some((a) => a.warbond === "helldrivers") && !bw.HD2_DATA.boosters.some((b) => b.warbond === "helldrivers") && !bw.HD2_DATA.warbonds.some((w) => w.key === "helldrivers"));
    check("...an armor passive that other armor carries stays", bw.HD2_DATA.passives.length === D.passives.filter((p) => !D.armor.some((a) => a.passive === p.name) || D.armor.some((a) => a.passive === p.name && (!a.released || a.released <= prev(first)))).length);
    check("...My Gear lists nothing of it and has one warbond fewer",
      !NAMES.some((n) => bd.getElementById("gear-list").textContent.includes(n)) && bd.querySelectorAll("#gear-list .wb-block:not(.wb-group):not(.x-sub-block)").length === 35,
      bd.querySelectorAll("#gear-list .wb-block:not(.wb-group):not(.x-sub-block)").length);
    const total = (w) => w.document.getElementById("grand-total").textContent;
    check("...and the totals leave it out", total(bw).split(" / ")[1].split(" ")[0] === String(TOT - D.items.concat(D.armor, D.boosters).filter((e) => e.released && e.released > prev(first)).length), total(bw) + " vs " + TOT);
    bw.document.getElementById("use-extras").checked = true;
    let leaked = null;
    for (let k = 0; k < 25 && !leaked; k++) {
      bd.getElementById("controls").dispatchEvent(new bw.Event("submit", { bubbles: true, cancelable: true }));
      const txt = bd.getElementById("results").textContent;
      leaked = NAMES.find((n) => txt.includes(n)) || null;
    }
    check("...25 rolls never show any of it", leaked === null, leaked);
    bw.close();
    const shared = await dayOn(prev(first), {}, "#l1=" + [hdItems[0].id, 0, 0, 0, 0, 0, 0].join("."));
    check("a shared link naming an item that is not out yet says so instead of breaking", /doesn.t know about|damaged/.test(shared.window.document.getElementById("messages").textContent), shared.window.document.getElementById("messages").textContent);
    shared.window.close();
    // the middle day: the first boosters are out, the last one is not
    const mid = await dayOn(last, {}, "");
    const mw = mid.window, md = mid.window.document;
    const lastBoost = hdBoost.filter((b) => b.released === last).map((b) => b.name), earlyBoost = hdBoost.filter((b) => b.released < last).map((b) => b.name);
    check("a booster dated after the day stays out while the rest of the warbond is in",
      hdItems.concat(hdArmor).every((e) => mw.HD2_DATA.items.concat(mw.HD2_DATA.armor).some((x) => x.name === e.name)) && earlyBoost.every((n) => mw.HD2_DATA.boosters.some((b) => b.name === n)) && mw.HD2_DATA.warbonds.some((w) => w.key === "helldrivers"));
    check("...on the last release day everything is there", lastBoost.every((n) => mw.HD2_DATA.boosters.some((b) => b.name === n)) && md.querySelectorAll("#gear-list .wb-block:not(.wb-group):not(.x-sub-block)").length === 36);
    mw.close();
    if (hdBoost.some((b) => b.released < last)) {
      const part = await dayOn(hdBoost.map((b) => b.released).sort()[0], {}, "");
      check("one day in, only the boosters dated that day or earlier are out", part.window.HD2_DATA.boosters.filter((b) => b.warbond === "helldrivers").every((b) => b.released <= hdBoost.map((x) => x.released).sort()[0]));
      part.window.close();
    }
  }

  console.log(failed ? "\n" + failed + " check(s) FAILED" : "\nAll UI checks passed");
  process.exit(failed ? 1 : 0);
})();
