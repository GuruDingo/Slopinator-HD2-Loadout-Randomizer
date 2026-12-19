/*
 * Helldivers 2 Slopinator - browser UI.
 * Reads the gear (gear-data.js), asks the engine (engine.js) for loadouts, and draws them.
 * Everything runs in the visitor's browser; nothing is sent anywhere.
 */
(function () {
  "use strict";

  var Engine = globalThis.HD2Engine;
  // Anything whose release date (in the CSVs) is after today stays out of the page until that day: it is cut from the data before the
  // rest of the page reads it, so My Gear, the totals, the rules and the rolls never see it. Today is the visitor's own calendar date;
  // `HD2_TODAY` (YYYY-MM-DD, set before this script runs) overrides it, which is how the tests pick a day.
  function todayText() {
    var o = globalThis.HD2_TODAY;
    if (typeof o === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o)) return o;
    var d = new Date(), p2 = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  }
  var DATA = Engine.releasedOnly(globalThis.HD2_DATA, todayText());
  globalThis.HD2_DATA = DATA;
  var engine = Engine.create(DATA);

  // ---------------------------------------------------------------------------
  // Display configuration (labels and colours)
  // ---------------------------------------------------------------------------
  var FACTION_NAMES = { bug: "Terminids", bot: "Automatons", squid: "Illuminate", any: "Any" };
  var FACTION_ADJECTIVE = { bug: "Terminid", bot: "Automaton", squid: "Illuminate" };
  var TYPE_LABELS = {
    support: "Support Weapon", backpack: "Backpack", vehicle: "Vehicle", eagle: "Eagle",
    orbital: "Orbital", sentry: "Sentry", defensive: "Defensive",
  };
  var WEAPON_CAT_LABELS = { primary: "Primary", secondary: "Secondary", throwable: "Throwable" };
  // Tag display titles, dropdown sections and pill colours come from hd2tags.csv (built into HD2_DATA.tags), not from this file.
  // A tag with a title is offered in the rule builder, under its group; one with a colour and a pill_order also gets a pill on
  // cards (left to right by pill_order). A tag with no row still works in the data and the rules, it just isn't offered.
  // (The three "crayon" pills follow the enemy-level colours: Chaff green, Medium blue, Anti-Tank red.)
  var TAG_NAMES = {}, TAG_COLORS = {}, TAG_DESC = {}, TAG_GROUPS = [], PILL_ORDER = [];
  (DATA.tags || []).forEach(function (t) {
    TAG_NAMES[t.tag] = t.title;
    TAG_DESC[t.tag] = t.description || "";
    var g = TAG_GROUPS.filter(function (x) { return x.name === t.group; })[0];
    if (!g) { g = { name: t.group, tags: [] }; TAG_GROUPS.push(g); }
    g.tags.push(t.tag);
    if (t.color && t.pillOrder) { TAG_COLORS[t.tag] = t.color; PILL_ORDER.push(t); }
  });
  PILL_ORDER.sort(function (a, b) { return a.pillOrder - b.pillOrder; });
  PILL_ORDER = PILL_ORDER.map(function (t) { return t.tag; });
  var TYPE_COLORS = {
    support: "#011419", backpack: "#011419", vehicle: "#011419",
    eagle: "#190301", orbital: "#190301", sentry: "#081901", defensive: "#081901",
  };
  // Accent colour per faction (the page's accent follows the selected faction; "any" is Super Credit Blue).
  var FACTION_COLORS = { any: "#70F5FF", bug: "#FF8D1F", bot: "#FF6161", squid: "#CD8AEA" };
  var MAX_COUNT = 20;
  var MAX_CUSTOM_RULES = 30;
  var MAX_WEIGHT_RULES = 10;
  var MAX_RULE_COUNT = 7;   // largest count a rule can ask for (a loadout has 7 slots)

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  function $(id) { return document.getElementById(id); }

  // h("div", {class: "x"}, child, "text") -> element. Text is always added as text (never HTML),
  // so item names from the CSV can't inject markup.
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.indexOf("on") === 0 && typeof v === "function") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(el, k); }); return; }
    el.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }

  // localStorage can be missing or blocked (private windows, strict settings): never let that break the page.
  var store = {
    get: function (key, fallback) {
      try { var v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set: function (key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ } },
    remove: function (key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } },
  };
  var SETTINGS_KEY = "hd2_settings";   // randomizer settings: { faction, disabledRules, requirements }
  // Saved per-item data is keyed by the item's permanent id (hd2gear.csv `id`), so renaming an item never loses it.
  // Older versions keyed it by name; those entries are still read (see itemFromKey) and rewritten with ids.
  var TRACKER_KEY = "hd2_tracker";     // items you own: { "12": true }. Missing key = new browser = own everything.
  var FACTIONS_KEY = "hd2_factions";   // your faction edits: { "12": ["bug","bot"] } (only items that differ from the CSV)
  var BLOCK_KEY = "hd2_blocked";       // items you have blocked: ["12", ...]
  // Names that were changed before ids were used for saving; a saved entry under the old name still finds its item.
  var LEGACY_NAMES = { "M-102 Fast Recon Vehicle": "M-102 Gunner FRV", "G/40-K Meltamine": "G/40-K Melta Mine" };

  var warbondName = {};
  DATA.warbonds.forEach(function (w) { warbondName[w.key] = w.name; });
  // Shorter label for the pill on a loadout card (the warbond lists and the tracker keep the full names).
  var warbondPillName = {
    req_p: "Requisition", req_o: "Requisition", req_h: "Requisition",
    req_b: "Requisition", req_e: "Requisition", req_r: "Requisition",
    super_citizen: "Event Reward"
  };
  // Items whose pill differs from the rest of their warbond: the MP-98 Knight was the Super Citizen Edition bonus.
  var itemPillName = { "MP-98 Knight": "Super Citizen Edition" };

  // ---------------------------------------------------------------------------
  // Tabs
  // ---------------------------------------------------------------------------
  function showView(name) {
    ["randomizer", "gear"].forEach(function (v) { $("view-" + v).hidden = v !== name; });
    document.querySelectorAll(".tab").forEach(function (t) {
      var on = t.getAttribute("data-view") === name;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () { showView(t.getAttribute("data-view")); });
  });

  // ---------------------------------------------------------------------------
  // Loadout cards
  // ---------------------------------------------------------------------------
  // Every picture goes through here: the saved copy in docs/img/ (listed in HD2_DATA.images by
  // tools/fetch_images.py + build_gear.py) when there is one, otherwise the wiki address it was given.
  function imgSrc(url) {
    var saved = globalThis.HD2_DATA && HD2_DATA.images;
    return (saved && saved[url]) || url;
  }

  function imageNode(item) {
    if (!item.imgUrl) return h("div", { class: "img-placeholder" }, "No image");
    var img = h("img", {
      src: imgSrc(item.imgUrl), alt: item.name, class: "item-img", loading: "lazy", referrerpolicy: "no-referrer",
    });
    img.addEventListener("error", function () { img.replaceWith(h("div", { class: "img-placeholder" }, "No image")); });
    return img;
  }

  // Small picture for a My Gear row: lazy-loaded (rows inside a closed warbond don't fetch anything), and a blank
  // square of the same size if there is no image or it can't load, so the names stay lined up.
  function gearThumb(item) {
    if (!item.imgUrl) return h("span", { class: "gear-thumb gear-thumb-blank", "aria-hidden": "true" });
    var img = h("img", { src: imgSrc(item.imgUrl), alt: "", class: "gear-thumb", loading: "lazy", referrerpolicy: "no-referrer" });
    img.addEventListener("error", function () { img.replaceWith(h("span", { class: "gear-thumb gear-thumb-blank", "aria-hidden": "true" })); });
    return img;
  }

  function tagPills(item) {
    return PILL_ORDER
      .filter(function (tag) { return Engine.has(item, tag); })
      .map(function (tag) {
        return h("span", { class: "tag-pill", style: "background:" + TAG_COLORS[tag] }, TAG_NAMES[tag] || tag.toUpperCase());
      });
  }

  // Armor penetration: the wiki's own icon for each level a weapon has, side by side when it has two (e.g. a
  // rifle and its underbarrel launcher). Linked from the wiki like the other images; if one can't load, the level's
  // name is shown as text instead.
  var AP_NAMES = {
    "-1": "No hitbox", 0: "Unarmored", 1: "Very light", 2: "Light", 3: "Medium", 4: "Heavy", 5: "Anti-tank I",
    6: "Anti-tank II", 7: "Anti-tank III", 8: "Anti-tank IV", 9: "Anti-tank V", 10: "Anti-tank VI", 11: "Indestructible",
  };
  function apIconUrl(n) { return "https://helldivers.wiki.gg/images/Armor_AP" + n + "_Icon.png"; }
  function apRow(item) {
    var levels = item.armorPen || [];
    if (!levels.length) return null;
    var row = h("div", { class: "ap-row", title: "Armor penetration: " + levels.map(function (n) { return AP_NAMES[n] || ("AP" + n); }).join(" / ") });
    levels.forEach(function (n, i) {
      var name = AP_NAMES[n] || ("AP" + n);
      if (i) row.appendChild(h("span", { class: "ap-sep", "aria-hidden": "true" }, "/"));
      var img = h("img", { src: imgSrc(apIconUrl(n)), alt: "Armor penetration: " + name, class: "ap-icon", loading: "lazy", referrerpolicy: "no-referrer" });
      img.addEventListener("error", function () { img.replaceWith(h("span", { class: "ap-text" }, name)); });
      row.appendChild(img);
    });
    return row;
  }

  function itemCard(item, slotLabel, opts) {
    var locked = opts.locked, suboptimal = opts.suboptimal;
    var cls = (opts.wide ? "item-card2" : "item-card") + (suboptimal ? " suboptimal" : "") + (locked ? " is-locked" : "") + (item.empty ? " is-empty" : "");
    var warbondRow = item.warbond !== "base"
      ? h("div", { class: "warbond-row" },
          h("span", { class: "tag-pill", style: "background:#2a2a2a;border:1px solid #555" }, itemPillName[item.name] || warbondPillName[item.warbond] || warbondName[item.warbond] || item.warbond))
      : null;
    // Lock and reroll controls only exist on cards that belong to a generated loadout (opts.onLock / opts.onReroll).
    var lockBtn = opts.onLock && !item.empty   // an empty slot has nothing to keep
      ? h("button", {
          type: "button", class: "slot-btn lock-btn", "aria-pressed": locked ? "true" : "false",
          title: locked ? "Unlock this slot" : "Lock this slot (kept when you reroll)",
          "aria-label": (locked ? "Unlock " : "Lock ") + slotLabel + ": " + item.name,
          onclick: opts.onLock,
        }, locked ? "\uD83D\uDD12" : "\uD83D\uDD13")
      : null;
    var rerollBtn = opts.onReroll
      ? h("button", {
          type: "button", class: "slot-btn reroll-btn", disabled: locked ? true : null,
          title: locked ? "Unlock this slot to reroll it" : "Reroll just this slot",
          "aria-label": "Reroll " + slotLabel + ": " + item.name,
          onclick: opts.onReroll,
        }, "\uD83C\uDFB2")
      : null;
    // Markers: gear you don't own (a shared loadout can have any item) or have blocked since it was rolled.
    var statusBadges = [];
    if (!item.empty && !isOwned(item)) statusBadges.push(h("span", { class: "status-badge not-owned", title: "You don't own this item (My Gear)" }, "NOT OWNED"));
    if (!item.empty && blocked[item.name]) statusBadges.push(h("span", { class: "status-badge is-blocked-badge", title: "You have blocked this item in My Gear" }, "BLOCKED"));
    var statusRow = statusBadges.length ? h("div", { class: "status-row" }, statusBadges) : null;
    // Block: marks the item blocked in My Gear (never rolled again) and rerolls this slot. Not on an empty slot, and not while locked.
    var blockBtn = opts.onBlock && !item.empty
      ? h("button", {
          type: "button", class: "slot-btn block-slot-btn", disabled: locked ? true : null,
          title: locked ? "Unlock this slot to block its item" : "Block this item in My Gear and reroll this slot",
          "aria-label": "Block " + slotLabel + ": " + item.name,
          onclick: opts.onBlock,
        }, "\uD83D\uDEAB")
      : null;
    return h("div", { class: cls },
      h("div", { class: "card-header", style: "background:" + (TYPE_COLORS[item.cat] || "#363426") },
        h("span", { class: "slot-label" }, slotLabel),
        suboptimal ? h("span", { class: "suboptimal-badge", title: "Not a good pick against " + (FACTION_NAMES[opts.faction] || "this faction") + " \u2014 it\u2019s meant for: " + factionsText(item) }, "\u26A0 OFF-FACTION") : null,
        h("span", { class: "slot-btns" }, rerollBtn, blockBtn, lockBtn)),
      item.empty ? h("div", { class: "empty-img" }, imageNode(item)) : imageNode(item),
      h("div", { class: "card-body" },
        h("div", { class: "name-row" }, h("div", { class: "item-name" }, item.name), apRow(item)),
        warbondRow,
        statusRow,
        h("div", { class: "tag-row" }, tagPills(item))));
  }

  // "Why" text for the results banners. Tier names come from the engine ("Overwrite", "Core", "Preferred").
  function tierText(u) {
    var names = Engine.TIER_NAMES || [];
    return names[u.tier] ? " [" + names[u.tier] + "]" : "";
  }
  // Which factions an item is meant for, in words (for the OFF-FACTION tooltip).
  function factionsText(item) {
    var f = item.factions || [];
    if (f.indexOf("none") !== -1) return "no faction (disabled)";
    if (f.length === 1 && f[0] === "any") return "any faction";
    return f.map(function (x) { return FACTION_NAMES[x] || x; }).join(", ");
  }

  // Plain-language text for a rule the engine reported as unmet.
  function ruleText(u) {
    if (u.id === "require") {
      return "Rule: " + u.how + " " + (TAG_NAMES[u.tag] || u.tag) + " (this build has " + u.actual + ")";
    }
    if (u.id === "custom") {
      return "Rule: " + describeRule(u.rule) + " (this build has " + u.actual + ")";
    }
    return u.label;
  }

  // ---- Generated results: each loadout keeps its own per-slot locks ----
  // lastRun = { faction, requirements, disabledRules, entries: [{ lo, locks, node }] }. Locks start as whatever was typed into the
  // Locks panel; lock/unlock on a card only affects that loadout. Rerolls reuse the faction and requirements the
  // loadouts were generated with, but read your gear pool (My Gear) as it is now.
  var SLOT_KEYS = ["primary", "secondary", "throwable", "strat1", "strat2", "strat3", "strat4"];
  var lastRun = null;

  function itemAt(lo, key) {
    if (key.indexOf("strat") === 0) return lo.strategems[parseInt(key.slice(5), 10) - 1];
    return lo[key];   // also "passive" and "booster"
  }
  // A loadout rolled with the armor passive / booster switch on also has a passive and a booster slot (each can be locked).
  function slotKeysFor(entry) {
    return entry.lo.passive || entry.lo.booster ? SLOT_KEYS.concat(["passive", "booster"]) : SLOT_KEYS;
  }

  function loadoutNode(entry, idx, total) {
    var lo = entry.lo, locks = entry.locks, faction = lastRun.faction;
    var label = FACTION_NAMES[faction] || faction;
    function isOff(item) { return lo.suboptimalNames.has(item.name); }
    function card(key, slotLabel, extra) {
      var item = itemAt(lo, key);
      var opts = { locked: !!locks[key], suboptimal: isOff(item), faction: faction, wide: !!(extra && extra.wide),
        onLock: function () { toggleLock(entry, key); },
        onReroll: function () { rerollSlot(entry, key); },
        onBlock: function () { blockSlot(entry, key); } };
      return itemCard(item, slotLabel, opts);
    }
    var unlockedCount = slotKeysFor(entry).filter(function (k) { return !locks[k]; }).length;

    var lockable = slotKeysFor(entry).filter(function (k) { var it = itemAt(entry.lo, k); return it && !it.empty; });
    var lockedCount = lockable.filter(function (k) { return locks[k]; }).length;
    var box = h("div", { class: "loadout", "data-idx": String(idx) });
    var title = total > 1 ? "Loadout " + (idx + 1) : "Loadout";
    box.appendChild(h("div", { class: "loadout-bar" },
      total > 1 ? h("h2", null, title) : h("span", { class: "loadout-bar-title" }, title),
      h("button", {
        type: "button", class: "ctrl-btn lock-all-btn", disabled: lockedCount < lockable.length ? null : true,
        title: "Lock every slot of this loadout",
        onclick: function () { lockAll(entry, true); },
      }, "\uD83D\uDD12 Lock all"),
      h("button", {
        type: "button", class: "ctrl-btn unlock-all-btn", disabled: lockedCount ? null : true,
        title: "Unlock every slot of this loadout",
        onclick: function () { lockAll(entry, false); },
      }, "\uD83D\uDD13 Unlock all"),
      h("button", {
        type: "button", class: "ctrl-btn reroll-all-btn", disabled: unlockedCount ? null : true,
        title: unlockedCount ? "Keep the locked slots, reroll all the others" : "Every slot is locked",
        onclick: function () { rerollUnlocked(entry); },
      }, "\uD83C\uDFB2 Reroll all unlocked (" + unlockedCount + ")"),
      h("button", {
        type: "button", class: "ctrl-btn share-btn", title: "Copy a link to this loadout",
        onclick: function () { shareLoadout(entry); },
      }, "\uD83D\uDD17 Share")));
    if (entry.shared) {
      box.appendChild(h("div", { class: "shared-banner" },
        "Shared loadout. It is shown as it was sent (Any faction, none of your rules applied). Items marked ",
        h("span", { class: "status-badge not-owned" }, "NOT OWNED"),
        " aren\u2019t in your gear; Generate makes a loadout of your own."));
    }
    var lockedKeys = SLOT_KEYS.filter(function (k) { return locks[k]; });
    function lockNote() {
      return lockedKeys.length
        ? h("p", { class: "why-line" }, "You have " + lockedKeys.length + " locked slot" + (lockedKeys.length === 1 ? "" : "s") +
            ". Locked items are never swapped out, so they can be what blocks a rule \u2014 try unlocking one.")
        : null;
    }
    if (lo.factionOverridden) {
      var strict = lo.strictUnmet;
      box.appendChild(h("div", { class: "faction-warning" },
        "\u26A0 Couldn\u2019t build a valid " + label + " loadout with the current warbonds/locks, so the faction " +
        "restriction was relaxed to fill this one out. Items marked ",
        h("span", { class: "suboptimal-badge" }, "\u26A0 OFF-FACTION"),
        " below aren\u2019t ideal picks against " + label + ".",
        h("details", { class: "why" },
          h("summary", null, "Why?"),
          strict && strict.length
            ? h("div", null,
                h("p", { class: "why-line" }, "The best " + label + "-only build still broke:"),
                h("ul", null, strict.map(function (u) { return h("li", null, ruleText(u) + tierText(u)); })),
                h("p", { class: "why-line" }, "Relaxing the faction let it follow every rule, so that\u2019s what you got."))
            : h("p", { class: "why-line" }, "There weren\u2019t enough " + label + "-eligible items among your owned warbonds, unlocked slots and never-roll choices to fill every slot."),
          lockNote())));
    }
    if (lo.unmet && lo.unmet.length) {
      box.appendChild(h("div", { class: "rules-warning" },
        "\u26A0 This loadout couldn\u2019t meet every guarantee with the current locks and filters, so it was completed " +
        "without these (everything else still applies):",
        h("ul", null, lo.unmet.map(function (u) { return h("li", null, ruleText(u) + tierText(u)); })),
        h("details", { class: "why" },
          h("summary", null, "Why?"),
          h("p", { class: "why-line" }, "The generator tries up to " + 1000 + " builds and keeps the one that breaks the least important rules " +
            "(your own rules first, then high, medium and low priority). None of them could follow everything at once."),
          (lo.emptySlots || lo.emptyWeapons)
            ? h("p", { class: "why-line" }, "You don\u2019t own enough gear to follow every rule: filling the slots took priority, and only the game\u2019s own limits " +
                "(one FRV, one tank, one exosuit, no stratagem twice) were kept. The rules above are the ones that gave way.")
            : null,
          lockNote(),
          h("p", { class: "why-line" }, "To fix it: loosen or remove a rule in Rules, tick more warbonds in My Gear, or unlock a slot."))));
    }
    box.appendChild(h("h3", { class: "section-title" }, "Weapons"));
    if (lo.emptyWeapons) {
      box.appendChild(h("p", { class: "hint empty-note" },
        lo.emptyWeapons + " weapon slot" + (lo.emptyWeapons === 1 ? " is" : "s are") + " empty: nothing you own (and have not blocked in My Gear) fits " +
        (lo.emptyWeapons === 1 ? "it." : "them.")));
    }
    box.appendChild(h("div", { class: "card-row" },
      card("primary", "Primary", { wide: true }),
      card("secondary", "Secondary"),
      card("throwable", "Throwable")));
    box.appendChild(h("h3", { class: "section-title" }, "Stratagems"));
    if (lo.emptySlots) {
      box.appendChild(h("p", { class: "hint empty-note" },
        lo.emptySlots + " stratagem slot" + (lo.emptySlots === 1 ? " is" : "s are") + " empty: you only have " + (4 - lo.emptySlots) +
        " stratagem" + (4 - lo.emptySlots === 1 ? "" : "s") + " to bring (owned and not blocked in My Gear). That is allowed in the game."));
    }
    box.appendChild(h("div", { class: "card-row" },
      lo.strategems.map(function (st, i) { return card("strat" + (i + 1), st.empty ? "Stratagem" : (TYPE_LABELS[st.cat] || st.cat)); })));
    if (lo.passive || lo.booster) {
      box.appendChild(h("h3", { class: "section-title" }, "Passives"));
      box.appendChild(h("div", { class: "card-row" }, passiveCard(entry), boosterCard(entry)));
    }
    box.appendChild(h("hr", { class: "divider" }));
    return box;
  }

  // ---- Armor passive and booster cards ----
  function extrasOn() { return !$("use-extras") || $("use-extras").checked; }
  function emptyExtra(kind) {
    return { kind: kind, empty: true, id: "empty", key: "", name: kind === "passive" ? "No armor passive" : "No booster", description: "", factions: ["any"], imgUrl: "" };
  }
  // Booster names squadmates (the other loadouts on screen) already carry: a roll avoids them when it can.
  function takenBoosters(entry) {
    var taken = new Set();
    if (lastRun) lastRun.entries.forEach(function (e) { if (e !== entry && e.lo.booster && !e.lo.booster.empty) taken.add(e.lo.booster.name); });
    return taken;
  }
  // The "At most 1 vehicle" rule also counts a booster tagged vehicle (FRV Support). It applies unless the rule was removed or replaced.
  // `disabled` = the rule ids removed for the run (the run on screen when left out).
  function vehicleCapOn(disabled) { return (disabled || (lastRun ? lastRun.disabledRules : []) || []).indexOf("capVehicle") === -1; }
  function isVehicleBooster(b) { return !!b && !b.empty && (b.tags || []).indexOf("vehicle") !== -1; }
  function pickX(kind, faction, o) {
    var list = (kind === "passive" ? PASSIVES : BOOSTERS).filter(xInPool);
    var r = engine.pickExtra(list, { faction: faction, avoid: o && o.avoid && !o.avoid.empty ? o.avoid.name : null, taken: o && o.taken, items: o && o.items, passive: o && o.passive,
      vehicleCap: kind === "booster" && vehicleCapOn(o && o.disabled) });
    return r ? r.item : emptyExtra(kind);
  }
  function loItems(lo) { return [lo.primary, lo.secondary, lo.throwable].concat(lo.strategems || []); }
  function attachExtras(lo, faction, taken, forced, disabled) {
    if (!extrasOn()) { lo.passive = null; lo.booster = null; return; }
    forced = forced || {};
    lo.passive = forced.passive || pickX("passive", faction, { items: loItems(lo) });
    lo.booster = forced.booster || pickX("booster", faction, { taken: taken, items: loItems(lo), passive: lo.passive, disabled: disabled });
    if (!lo.booster.empty) taken.add(lo.booster.name);
  }
  function xStatus(e) {
    var b = [];
    if (e.empty) return null;
    if (e.kind === "passive") {
      if (xBlocked[e.key]) b.push(h("span", { class: "status-badge is-blocked-badge", title: "You have blocked this passive in My Gear" }, "BLOCKED"));
      else if (!(ARMOR_OF[e.name] || []).some(xIsOwned)) b.push(h("span", { class: "status-badge not-owned", title: "You don't own any armor with this passive (My Gear)" }, "NO ARMOR OWNED"));
    } else {
      if (!xIsOwned(e)) b.push(h("span", { class: "status-badge not-owned", title: "You don't own this booster (My Gear)" }, "NOT OWNED"));
      if (xBlocked[e.key]) b.push(h("span", { class: "status-badge is-blocked-badge", title: "You have blocked this booster in My Gear" }, "BLOCKED"));
    }
    return b.length ? h("div", { class: "status-row" }, b) : null;
  }
  function xSlotBtns(entry, key, item, label) {
    var locked = !!entry.locks[key];
    var what = key === "passive" ? "armor passive" : "booster";
    var reroll = h("button", { type: "button", class: "slot-btn reroll-btn", disabled: locked ? true : null,
      title: locked ? "Unlock this slot to reroll it" : "Reroll just this " + what, "aria-label": "Reroll " + label + ": " + item.name,
      onclick: function () { rerollExtra(entry, key); } }, "\uD83C\uDFB2");
    if (item.empty) return h("span", { class: "slot-btns" }, reroll);
    var block = h("button", { type: "button", class: "slot-btn block-slot-btn", disabled: locked ? true : null,
      title: locked ? "Unlock this slot to block its " + what : "Block this " + what + " in My Gear and reroll this slot", "aria-label": "Block " + label + ": " + item.name,
      onclick: function () { blockExtra(entry, key); } }, "\uD83D\uDEAB");
    var lock = h("button", { type: "button", class: "slot-btn lock-btn", "aria-pressed": locked ? "true" : "false",
      title: locked ? "Unlock this slot" : "Lock this slot (kept when you reroll)", "aria-label": (locked ? "Unlock " : "Lock ") + label + ": " + item.name,
      onclick: function () { toggleLock(entry, key); } }, locked ? "\uD83D\uDD12" : "\uD83D\uDD13");
    return h("span", { class: "slot-btns" }, reroll, block, lock);
  }
  function xHeaderBar(entry, key, label, item) {
    var faction = lastRun.faction, off = !item.empty && faction !== "any" && !Engine.worksFor(item, faction);
    return h("div", { class: "card-header", style: "background:#3d3a5c" },
      h("span", { class: "slot-label" }, label),
      off ? h("span", { class: "suboptimal-badge", title: "Not a good pick against " + (FACTION_NAMES[faction] || "this faction") + " \u2014 it\u2019s meant for: " + factionsText(item) }, "\u26A0 OFF-FACTION") : null,
      xSlotBtns(entry, key, item, label));
  }
  function xArt(e, cls) {
    if (!e.imgUrl) return h("div", { class: cls + " x-art-blank" }, e.empty ? "" : "No image");
    var box = h("div", { class: cls });
    var img = h("img", { src: imgSrc(e.imgUrl), alt: e.name, loading: "lazy", referrerpolicy: "no-referrer" });
    img.addEventListener("error", function () { img.remove(); box.classList.add("x-art-blank"); box.textContent = "No image"; });
    box.appendChild(img);
    return box;
  }
  var ARMOR_WEIGHTS = ["light", "medium", "heavy"];
  function armorShown(a) { return xIsOwned(a) && !xBlocked[a.key]; }
  function armorTile(a) {
    var code = a.name.split(" ")[0], short = a.name.slice(code.length + 1);
    var art = h("div", { class: "x-tile-art" });
    if (a.imgUrl) {
      var img = h("img", { src: imgSrc(a.imgUrl), alt: "", loading: "lazy", referrerpolicy: "no-referrer" });
      img.addEventListener("error", function () { img.remove(); art.textContent = code; });
      art.appendChild(img);
    } else art.textContent = code;
    var blockBtn = h("button", { type: "button", class: "x-tile-block", title: "Block " + a.name + " in My Gear (just this armor)", "aria-label": "Block armor " + a.name }, "\uD83D\uDEAB");
    blockBtn.addEventListener("click", function (e) { e.stopPropagation(); xBlocked[a.key] = true; onGearChange(); });
    var tile = h("div", { class: "x-tile", title: a.name, tabindex: "0" }, art, h("div", { class: "x-tile-cap" }, short || code),
      h("span", { class: "x-tile-wb" }, warbondPillName[a.warbond] || warbondName[a.warbond] || a.warbond), blockBtn);
    tile.addEventListener("click", function () { tile.classList.toggle("open"); });   // a tap shows the block button (no hover on touch screens)
    return tile;
  }
  function weightSection(p, w) {
    var all = (ARMOR_OF[p.name] || []).filter(function (a) { return a.weight === w; });
    var shown = all.filter(armorShown);
    var label = h("div", { class: "x-wlab" }, WEIGHT_LABELS[w]);
    if (shown.length) return h("div", { class: "x-wsec", "data-weight": w }, label, h("div", { class: "x-tiles" }, shown.map(armorTile)));
    var msg;
    if (!all.length) msg = "No " + w + " armor has this passive";
    else if (all.every(function (a) { return xBlocked[a.key]; })) msg = all.length === 1 ? "The " + w + " armor is blocked" : "All " + all.length + " " + w + " armors blocked";
    else if (!all.some(xIsOwned)) msg = "None owned";
    else msg = "None available (blocked or not owned)";
    return h("div", { class: "x-wsec x-wsec-empty", "data-weight": w }, label, h("div", { class: "x-empty-line" }, msg));
  }
  function passiveCard(entry) {
    var p = entry.lo.passive;
    if (!p) return null;
    if (p.empty) {
      return h("div", { class: "x-card x-card-empty", style: "--w:376px" }, xHeaderBar(entry, "passive", "Armor", p),
        h("div", { class: "x-body" }, h("div", { class: "x-name" }, p.name),
          h("p", { class: "x-desc" }, "No armor passive is in your pool: own at least one armor (and don\u2019t block its passive) in My Gear.")));
    }
    var mx = 0;
    (ARMOR_OF[p.name] || []).forEach(function (a) { mx = Math.max(mx, (ARMOR_OF[p.name] || []).filter(function (b) { return b.weight === a.weight && armorShown(b); }).length); });
    var width = Math.min(564, Math.max(376, 184 + mx * 52 + Math.max(0, mx - 1) * 5));
    var cls = "x-card x-passive" + (entry.locks.passive ? " is-locked" : "");
    return h("div", { class: cls, style: "--w:" + width + "px" },
      xHeaderBar(entry, "passive", "Armor", p),
      h("div", { class: "x-body x-cols" },
        h("div", { class: "x-left" }, xArt(p, "x-art"), h("div", { class: "x-name" }, p.name), h("div", { class: "x-desc" }, p.description), xStatus(p)),
        h("div", { class: "x-right" }, ARMOR_WEIGHTS.map(function (w) { return weightSection(p, w); }))));
  }
  function boosterCard(entry) {
    var b = entry.lo.booster;
    if (!b) return null;
    var cls = "x-card x-booster" + (entry.locks.booster ? " is-locked" : "") + (b.empty ? " x-card-empty" : "");
    if (b.empty) {
      return h("div", { class: cls }, xHeaderBar(entry, "booster", "Booster", b),
        h("div", { class: "x-body" }, h("div", { class: "x-name" }, b.name), h("p", { class: "x-desc" }, "Own a booster in My Gear to roll one.")));
    }
    return h("div", { class: cls }, xHeaderBar(entry, "booster", "Booster", b), xArt(b, "x-art x-booster-art"),
      h("div", { class: "card-body" }, h("div", { class: "item-name" }, b.name), h("div", { class: "x-desc" }, b.description),
        h("div", { class: "warbond-row" }, h("span", { class: "tag-pill", style: "background:#2a2a2a;border:1px solid #555" }, warbondPillName[b.warbond] || warbondName[b.warbond] || b.warbond)),
        xStatus(b)));
  }
  function rerollExtra(entry, key) {
    if (entry.locks[key]) return;
    var cur = entry.lo[key];
    var next = pickX(key, lastRun.faction, { avoid: cur, taken: key === "booster" ? takenBoosters(entry) : null, items: loItems(entry.lo), passive: entry.lo.passive });
    var note = !next.empty && cur && !cur.empty && next.name === cur.name ? "There is no other " + (key === "passive" ? "armor passive" : "booster") + " in your pool." : null;
    entry.lo[key] = next;
    showMessages(note ? [note] : [], "info");
    redraw(entry);
  }
  // Block the passive / booster in this slot in My Gear (a blocked passive takes all its armor with it), then reroll the slot.
  function blockExtra(entry, key) {
    if (entry.locks[key]) return;
    var item = entry.lo[key];
    if (!item || item.empty) return;
    xBlocked[item.key] = true;
    saveGear();
    var others = 0, kept = 0;
    lastRun.entries.forEach(function (other) {
      if (other === entry) return;
      var it = other.lo[key];
      if (!it || it.key !== item.key) return;
      if (other.locks[key]) { kept++; return; }
      other.lo[key] = pickX(key, lastRun.faction, { avoid: it, taken: key === "booster" ? takenBoosters(other) : null, items: loItems(other.lo), passive: other.lo.passive });
      others++;
    });
    entry.lo[key] = pickX(key, lastRun.faction, { avoid: item, taken: key === "booster" ? takenBoosters(entry) : null, items: loItems(entry.lo), passive: entry.lo.passive });
    var msg = "Blocked " + item.name + " in My Gear" + (key === "passive" ? " (with all its armor)" : "") + ". Unblock it there to roll it again.";
    if (others) msg += " Also replaced in " + others + " other loadout" + (others === 1 ? "" : "s") + ".";
    if (kept) msg += " Kept in " + kept + " locked slot" + (kept === 1 ? "" : "s") + ".";
    refreshGear();                        // counts, lists and every loadout on screen follow
    showMessages([msg], "info");
  }

  function renderLoadouts(loadouts, faction, locks, requirements, disabledRules, customRules, weights, shared) {
    var results = $("results");
    results.textContent = "";
    // Results keep the colour of the faction they were generated for, even if you switch faction afterwards.
    results.style.setProperty("--accent", FACTION_COLORS[faction] || FACTION_COLORS.any);
    lastRun = { faction: faction, requirements: JSON.parse(JSON.stringify(requirements)), disabledRules: (disabledRules || []).slice(), customRules: JSON.parse(JSON.stringify(customRules || [])), weights: JSON.parse(JSON.stringify(weights || [])), entries: [] };
    if (loadouts.length > 1) {
      results.appendChild(h("div", { class: "results-bar" },
        h("button", { type: "button", class: "ctrl-btn reroll-every-btn", title: "Reroll every loadout, keeping each one's locked slots", onclick: rerollEveryLoadout },
          "\uD83C\uDFB2 Reroll all loadouts")));
    }
    loadouts.forEach(function (lo, idx) {
      var entry = { lo: lo, locks: Object.assign({}, locks), node: null, shared: !!shared };
      lastRun.entries.push(entry);
      entry.node = loadoutNode(entry, idx, loadouts.length);
      results.appendChild(entry.node);
    });
  }

  // Redraws one loadout in place (the page doesn't jump to the top).
  function redraw(entry) {
    var idx = lastRun.entries.indexOf(entry);
    var node = loadoutNode(entry, idx, lastRun.entries.length);
    entry.node.replaceWith(node);
    entry.node = node;
  }

  // Lock (or unlock) every slot of one loadout. Empty slots have nothing to lock.
  function lockAll(entry, on) {
    slotKeysFor(entry).forEach(function (k) {
      var it = itemAt(entry.lo, k);
      if (on) { if (it && !it.empty) entry.locks[k] = it; } else delete entry.locks[k];
    });
    redraw(entry);
  }
  // The "Reroll all loadouts" button above a batch: every loadout keeps its own locks and rebuilds the rest.
  function rerollEveryLoadout() {
    if (!lastRun) return;
    var open = lastRun.entries.filter(function (e) { return slotKeysFor(e).some(function (k) { return !e.locks[k]; }); });
    if (!open.length) { showMessages(["Every slot in every loadout is locked."], "info"); return; }
    open.forEach(rerollUnlocked);
    showMessages(["Rerolled " + open.length + " loadout" + (open.length === 1 ? "" : "s") + ". Locked slots were kept."], "info");
  }

  function toggleLock(entry, key) {
    if (entry.locks[key]) delete entry.locks[key]; else entry.locks[key] = itemAt(entry.lo, key);
    redraw(entry);
  }

  // `callLocks` = the slots to hold fixed for this one build; `avoid` = the item being replaced (so a reroll
  // actually changes it when another choice exists).
  function rebuild(entry, callLocks, avoid, what, firstNote, quiet) {
    var excluded = excludedNames();
    // Anything held fixed stays even if you blocked it since (it's already on screen).
    Object.keys(callLocks).forEach(function (k) { excluded.delete(callLocks[k].name); });
    var base = { faction: lastRun.faction, locks: callLocks, requirements: lastRun.requirements, disabledRules: lastRun.disabledRules, customRules: lastRun.customRules, weights: lastRun.weights,
      boosterVehicle: vehicleCapOn() && isVehicleBooster(entry.lo.booster) };   // the booster stays, so a vehicle one already is this build's vehicle
    var lo = null, note = null;
    try {
      var ex = new Set(excluded);
      if (avoid) ex.add(avoid.name);
      base.excluded = ex;
      lo = engine.generateLoadoutRelaxed(base);
      // Taking the item out must not leave the slot empty when it could have kept the old item.
      if (avoid && (lo.emptySlots || 0) + (lo.emptyWeapons || 0) > (entry.lo.emptySlots || 0) + (entry.lo.emptyWeapons || 0)) throw new Engine.GenerationError("no other item");
    } catch (e) {
      if (!(e instanceof Engine.GenerationError)) throw e;
      if (!avoid) { if (!quiet) showMessages([e.message]); return false; }
      try {
        base.excluded = excluded;
        lo = engine.generateLoadoutRelaxed(base);
        note = "There is no other " + what + " available with your current gear, locks and requirements.";
      } catch (e2) {
        if (!(e2 instanceof Engine.GenerationError)) throw e2;
        if (!quiet) showMessages([e2.message]);
        return false;
      }
    }
    lo.passive = entry.lo.passive; lo.booster = entry.lo.booster;   // the passive and booster don't depend on the weapons and stratagems
    entry.lo = lo;
    if (!quiet) showMessages([firstNote, note].filter(Boolean), "info");
    redraw(entry);
    return true;
  }

  function rerollSlot(entry, key) {
    if (entry.locks[key]) return;
    var callLocks = {};
    SLOT_KEYS.forEach(function (k) { if (k !== key) callLocks[k] = itemAt(entry.lo, k); });
    rebuild(entry, callLocks, itemAt(entry.lo, key), "item for this slot");
  }

  // Block the item in this slot in My Gear (the same as the Block button there), then reroll the slot.
  function blockSlot(entry, key) {
    if (entry.locks[key]) return;
    var item = itemAt(entry.lo, key);
    if (!item || item.empty) return;
    blocked[item.name] = true;
    onGearChange();
    // The same item in any other loadout on screen is replaced too (unless that slot is locked).
    var others = 0, kept = 0;
    lastRun.entries.forEach(function (other) {
      if (other === entry) return;
      SLOT_KEYS.forEach(function (k) {
        if ((itemAt(other.lo, k) || {}).name !== item.name) return;
        if (other.locks[k]) { kept++; return; }
        var cl = {};
        SLOT_KEYS.forEach(function (j) { if (j !== k) cl[j] = itemAt(other.lo, j); });
        if (rebuild(other, cl, item, "item for this slot", null, true)) others++;
      });
    });
    var cl = {};
    SLOT_KEYS.forEach(function (k) { if (k !== key) cl[k] = itemAt(entry.lo, k); });
    var msg = "Blocked " + item.name + " in My Gear. Unblock it there to roll it again.";
    if (others) msg += " Also replaced in " + others + " other loadout" + (others === 1 ? "" : "s") + ".";
    if (kept) msg += " Kept in " + kept + " locked slot" + (kept === 1 ? "" : "s") + ".";
    rebuild(entry, cl, item, "item for this slot", msg);
  }

  function rerollUnlocked(entry) {
    var keys = slotKeysFor(entry);
    if (keys.every(function (k) { return entry.locks[k]; })) return;
    var itemLocks = {};
    SLOT_KEYS.forEach(function (k) { if (entry.locks[k]) itemLocks[k] = entry.locks[k]; });
    ["passive", "booster"].forEach(function (k) {
      if (keys.indexOf(k) === -1 || entry.locks[k]) return;
      entry.lo[k] = pickX(k, lastRun.faction, { taken: k === "booster" ? takenBoosters(entry) : null, items: loItems(entry.lo), passive: entry.lo.passive });
    });
    if (Object.keys(itemLocks).length < SLOT_KEYS.length) rebuild(entry, itemLocks, null, "");
    else redraw(entry);   // only the passive / booster were free
  }

  // ---------------------------------------------------------------------------
  // Shared loadouts
  // ---------------------------------------------------------------------------
  // A link carries one loadout as its 7 permanent item ids in slot order (primary, secondary, throwable, four stratagems), 0 for an
  // empty slot: ".../#l1=6.21.50.12.30.41.77". "l1" is the format version. The part after # never reaches a server.
  // A loadout with an armor passive / booster adds their two ids ("l2", 9 numbers: the 7 items, the passive id, the booster id; 0 = none),
  // and the old 7-number "l1" links still open.
  var SHARE_KEY = "l1", SHARE_KEY2 = "l2";
  function shareHash(lo) {
    var items = [lo.primary, lo.secondary, lo.throwable].concat(lo.strategems);
    var ids = items.map(function (i) { return i.empty ? 0 : i.id; });
    if (!(lo.passive || lo.booster)) return "#" + SHARE_KEY + "=" + ids.join(".");
    ids.push(lo.passive && !lo.passive.empty ? lo.passive.id : 0, lo.booster && !lo.booster.empty ? lo.booster.id : 0);
    return "#" + SHARE_KEY2 + "=" + ids.join(".");
  }
  // The 7 slot items for a hash, or { error } when the link is damaged or names an item this version doesn't have.
  function parseShareHash(hash) {
    var m = /^#?(l1|l2)=([0-9.]*)$/.exec(String(hash || ""));
    if (!m) return null;                                   // not a share link at all
    var parts = m[2].split("."), want = m[1] === "l2" ? 9 : 7;
    if (parts.length !== want || parts.some(function (p) { return !/^\d{1,6}$/.test(p); })) return { error: "That shared link is damaged, so it can\u2019t be shown." };
    var extra = { passive: null, booster: null };
    if (want === 9) {
      var px = parts[7] === "0" ? null : X_BY_KEY["p" + parseInt(parts[7], 10)], bx = parts[8] === "0" ? null : X_BY_KEY["b" + parseInt(parts[8], 10)];
      if ((parts[7] !== "0" && !px) || (parts[8] !== "0" && !bx)) return { error: "That shared link has items this version doesn\u2019t know about, so it can\u2019t be shown." };
      extra = { passive: px, booster: bx };
      parts = parts.slice(0, 7);
    }
    var items = [], missing = false;
    parts.forEach(function (p, i) {
      if (p === "0") { items.push(makeEmptyFor(i)); return; }
      var it = ITEM_BY_ID[String(parseInt(p, 10))];
      if (!it) { missing = true; return; }
      items.push(it);
    });
    if (missing) return { error: "That shared link has items this version doesn\u2019t know about, so it can\u2019t be shown." };
    var cats = ["primary", "secondary", "throwable"];
    for (var k = 0; k < 7; k++) {
      var it2 = items[k];
      if (it2.empty) continue;
      if (k < 3 ? it2.cat !== cats[k] : (it2.cat === "primary" || it2.cat === "secondary" || it2.cat === "throwable")) {
        return { error: "That shared link has an item in the wrong slot, so it can\u2019t be shown." };
      }
    }
    return { items: items, passive: extra.passive, booster: extra.booster };
  }
  function makeEmptyFor(slot) { return Engine.makeEmptySlot(slot < 3 ? ["primary", "secondary", "throwable"][slot] : undefined); }

  function shareLoadout(entry) {
    var url = location.href.replace(/#.*$/, "") + shareHash(entry.lo);
    function manual() { showMessages(["Copy this link to share the loadout: " + url], "info"); }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { showMessages(["Link to this loadout copied."], "info"); }, manual);
        return;
      }
    } catch (e) { /* fall through */ }
    manual();
  }

  // Shows the loadout a share link describes (or says why it can't). Returns true when the hash was a share link.
  function showSharedFromHash() {
    var parsed = parseShareHash(location.hash);
    if (!parsed) return false;
    try { history.replaceState(null, "", location.href.replace(/#.*$/, "")); } catch (e) { /* ignore */ }
    if (parsed.error) { showMessages([parsed.error]); return true; }
    var it = parsed.items, locks = { primary: it[0], secondary: it[1], throwable: it[2], strat1: it[3], strat2: it[4], strat3: it[5], strat4: it[6] };
    var lo;
    try {
      // Every slot locked: the engine builds nothing, it only checks the loadout against the default rules.
      lo = engine.generateLoadoutRelaxed({ faction: "any", locks: locks, excluded: new Set(), requirements: {}, disabledRules: [], customRules: [], weights: [] });
    } catch (e) {
      if (!(e instanceof Engine.GenerationError)) throw e;
      showMessages([e.message]); return true;
    }
    lo.passive = parsed.passive; lo.booster = parsed.booster;
    showMessages([]);
    showView("randomizer");
    renderLoadouts([lo], "any", {}, {}, [], [], [], true);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Messages
  // ---------------------------------------------------------------------------
  function showMessages(list, kind) {
    var box = $("messages");
    box.textContent = "";
    list.forEach(function (text) { box.appendChild(h("div", { class: "msg " + (kind || "error") }, text)); });
  }

  // ---------------------------------------------------------------------------
  // Control panel state
  // ---------------------------------------------------------------------------
  var state = {
    requirements: {},    // tag -> { min?, max? }  (the player's plain tag counts, edited default rows included)
    disabledRules: {},   // default rule id -> true when removed from the rules list
    customRules: [],     // the player's own generic rules: scoped counts, categories, if/then (see Engine.normalizeRule)
    weights: [],         // the player's odds rules { sel, scope, factor } (see Engine.normalizeWeight); one that matches a default odds rule edits it
  };

  // ---- My Gear model: what you own (item level) and what you have blocked ----
  // The randomizer's pool = owned and not blocked. Base Game gear is always owned.
  var ALL_ITEMS = [].concat(engine.pools.primaries, engine.pools.secondaries, engine.pools.throwables, engine.pools.strategems)
    .filter(function (i) { return i.factions.indexOf("none") === -1; });
  var owned = {};   // name -> true (doesn't hold Base Game items; they are always owned)
  var blocked = {}; // name -> true: never rolled, even if owned
  var gearRows = {}; // item name -> its row in the My Gear list (filled by buildGear)
  var gearRowList = {}; // item name -> every row it has (a Superstore item can also be listed under the warbond it came with)

  // ---- Editable faction lists ----
  // Each item's CSV "factions" are the defaults. "Edit factions" (My Gear tab) lets you tick which of Terminid /
  // Automaton / Illuminate an item is recommended against. We write the result straight into item.factions, which
  // the engine reads live. All three ticked is stored as ["any"]; none ticked is [] (the item then only rolls when
  // the faction is Any). Only items that differ from the defaults are saved.
  var FAC_KEYS = ["bug", "bot", "squid"];
  var FAC_LETTER = { bug: "T", bot: "A", squid: "I" };
  // Faction emblems, linked from the Helldivers wiki like the item images (same hotlinking decision). If one
  // can't load (offline, blocked), the chip falls back to a letter and the faction button to plain text.
  var FAC_ICON_URL = {
    bug: "https://helldivers.wiki.gg/images/Terminid_Icon.svg",
    bot: "https://helldivers.wiki.gg/images/Automaton_Icon.svg",
    squid: "https://helldivers.wiki.gg/images/Illuminate_Icon.svg",
    any: "https://helldivers.wiki.gg/images/Super_Earth_Icon.svg",
  };
  // Small icons beside warbond titles in My Gear (hotlinked from the wiki). They keep their own colours, except
  // Base Game, which uses the Super Earth emblem drawn flat white. A warbond not listed here has no icon.
  var WIKI_IMG = "https://helldivers.wiki.gg/images/";
  var REQ_ICON = WIKI_IMG + "Requisition_Slip.svg";
  var WARBOND_ICONS = {
    base:          { url: WIKI_IMG + "Super_Earth_Icon.svg", white: true },
    super_citizen: { url: WIKI_IMG + "Super_Citizen_Title_Icon.svg" },
    req_p: { url: REQ_ICON }, req_o: { url: REQ_ICON }, req_h: { url: REQ_ICON },
    req_b: { url: REQ_ICON }, req_e: { url: REQ_ICON }, req_r: { url: REQ_ICON },
    superstore:    { url: WIKI_IMG + "Super_Credit.svg" },
    helldivers_mobilize:   { url: WIKI_IMG + "Level_50_Skull_Admiral_Rank_Icon.svg" },
    steeled_veterans:      { url: WIKI_IMG + "Level_70_Admirable_Admiral_Rank_Icon.svg" },
    cutting_edge:          { url: WIKI_IMG + "Level_90_Galactic_Commander_Rank_Icon.svg" },
    democratic_detonation: { url: WIKI_IMG + "Level_120_5-Star_General_Rank_Icon.svg" },
    polar_patriots:        { url: WIKI_IMG + "Level_150_Super_Private_Rank_Icon.svg" },
    viper_commandos:       { url: WIKI_IMG + "Viper_Commando_Title_Icon.svg" },
    freedoms_flame:        { url: WIKI_IMG + "Fire_Safety_Officer_Title_Icon.svg" },
    chemical_agents:       { url: WIKI_IMG + "Expert_Exterminator_Title_Icon.svg" },
    truth_enforcers:       { url: WIKI_IMG + "Free_of_Thought_Title_Icon.svg" },
    urban_legends:         { url: WIKI_IMG + "Super_Pedestrian_Title_Icon.svg" },
    servants_of_freedom:   { url: WIKI_IMG + "Servant_of_Freedom_Title_Icon.svg" },
    borderline_justice:    { url: WIKI_IMG + "Super_Sheriff_Title_Icon.svg" },
    masters_of_ceremony:   { url: WIKI_IMG + "Decorated_Hero_Title_Icon.svg" },
    force_of_law:          { url: WIKI_IMG + "Extra_Judicial_Title_Icon.svg" },
    control_group:         { url: WIKI_IMG + "Exemplary_Subject_Title_Icon.svg" },
    odst:                  { url: WIKI_IMG + "Rookie_Title_Icon.svg" },
    dust_devils:           { url: WIKI_IMG + "Burier_of_Heads_Title_Icon.svg" },
    python_commandos:      { url: WIKI_IMG + "Python_Commando_Title_Icon.svg" },
    redacted_regiment:     { url: WIKI_IMG + "Redacted_Title_Icon.svg" },
    siege_breakers:        { url: WIKI_IMG + "Bunker_Buster_Title_Icon.svg" },
    entrenched_division:   { url: WIKI_IMG + "Mudskipper_Title_Icon.svg" },
    exo_experts:           { url: WIKI_IMG + "Exosuit_Certified_Title_Icon.svg" },
    "40k":                 { url: WIKI_IMG + "Still_Standing_Title_Icon.png" },
    ironclad_democracy:    { url: WIKI_IMG + "Treadhead_Title_Icon.png" },
    scope_of_authority:    { url: WIKI_IMG + "thumb/Longshot_Title_Icon.png/600px-Longshot_Title_Icon.png" },
    helldrivers:           { url: WIKI_IMG + "Helldriver_Title_Icon.png" },
    dune:                  { url: WIKI_IMG + "Chosen_One_Title_Icon.png" },
    killzone:              { url: WIKI_IMG + "Assault_Infantry_Title_Icon.svg" }, // the Killzone collab warbond is the wiki's "Righteous Revenants"
  };
  function warbondIcon(key) {
    var def = WARBOND_ICONS[key];
    if (!def) return null;
    var img = h("img", { src: imgSrc(def.url), alt: "", class: "wb-icon" + (def.white ? " wb-icon-white" : ""), referrerpolicy: "no-referrer", "aria-hidden": "true" });
    img.addEventListener("error", function () { img.remove(); }); // can't load: the title is just its name
    return img;
  }
  function facIcon(f, fallbackText) {
    var img = h("img", { src: imgSrc(FAC_ICON_URL[f]), alt: "", class: "fac-icon", referrerpolicy: "no-referrer", "aria-hidden": "true" });
    img.addEventListener("error", function () {
      img.replaceWith(fallbackText ? h("span", { class: "fac-icon-fallback" }, fallbackText) : document.createTextNode(""));
    });
    return img;
  }
  var defaultFactions = {};  // name -> the CSV's factions list
  var facOverrides = {};     // name -> factions list that replaces the default
  // Saved key -> item. A key made only of digits is an id; anything else is an old name-keyed entry.
  var ITEM_BY_ID = {}, ITEM_BY_NAME = {};
  ALL_ITEMS.forEach(function (i) { ITEM_BY_ID[i.id] = i; ITEM_BY_NAME[i.name] = i; });
  function itemFromKey(key) {
    if (/^\d+$/.test(String(key))) return ITEM_BY_ID[String(key)] || null;
    return ITEM_BY_NAME[LEGACY_NAMES[key] || key] || null;
  }
  function isLegacyKey(key) { return !/^\d+$/.test(String(key)); }
  // Reads a saved { key: value } object into { itemName: value }; name-keyed entries first so an id-keyed one wins.
  // `legacy` reports whether any name-keyed entry was seen (so the caller can rewrite the save with ids).
  function savedByName(saved) {
    var out = { map: {}, legacy: false };
    var keys = Object.keys(saved);
    keys.filter(isLegacyKey).concat(keys.filter(function (k) { return !isLegacyKey(k); })).forEach(function (k) {
      var it = itemFromKey(k);
      if (isLegacyKey(k)) out.legacy = true;
      if (it) out.map[it.name] = saved[k];
    });
    return out;
  }
  function byId(mapByName) {
    var out = {};
    Object.keys(mapByName).forEach(function (n) { if (ITEM_BY_NAME[n]) out[ITEM_BY_NAME[n].id] = mapByName[n]; });
    return out;
  }
  ALL_ITEMS.forEach(function (i) { defaultFactions[i.name] = i.factions.slice(); });

  function facFlags(list) {  // [bug, bot, squid] booleans, same rule as Engine.worksFor
    if (list.length === 1 && list[0] === "any") return [true, true, true];
    return FAC_KEYS.map(function (f) { return list.indexOf(f) !== -1; });
  }
  function facList(flags) {
    return flags.every(Boolean) ? ["any"] : FAC_KEYS.filter(function (f, i) { return flags[i]; });
  }
  function isCustomised(item) { return Object.prototype.hasOwnProperty.call(facOverrides, item.name); }
  function customisedCount() { return ALL_ITEMS.filter(isCustomised).length; }
  function applyFactions() {
    ALL_ITEMS.forEach(function (i) {
      i.factions = isCustomised(i) ? facOverrides[i.name].slice() : defaultFactions[i.name].slice();
    });
  }
  function loadFactions() {
    facOverrides = {};
    var saved = store.get(FACTIONS_KEY, null);
    var legacy = false;
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      var r = savedByName(saved);
      legacy = r.legacy;
      ALL_ITEMS.forEach(function (i) {
        var v = r.map[i.name];
        if (Array.isArray(v) && v.every(function (f) { return f === "any" || FAC_KEYS.indexOf(f) !== -1; })) {
          facOverrides[i.name] = facList(facFlags(v));
        }
      });
    }
    applyFactions();
    if (legacy) saveFactions(); // rewrite the old name-keyed save with ids
  }
  function setItemFactions(item, flags) {
    var def = facFlags(defaultFactions[item.name]);
    if (flags.every(function (v, k) { return v === def[k]; })) delete facOverrides[item.name];
    else facOverrides[item.name] = facList(flags);
    applyFactions();
  }
  function saveFactions() { store.set(FACTIONS_KEY, byId(facOverrides)); }
  function onFactionEdit() { saveFactions(); refreshGear(); }
  // Back to the CSV defaults for items on screen (the search filter applies, like the other bulk buttons).
  function resetFactions(items) {
    shownOnly(items).forEach(function (i) { delete facOverrides[i.name]; });
    applyFactions();
    onFactionEdit();
  }

  // Base Game gear, plus the two base-game stratagems that sit in a requisition block (alwaysOwned), is always owned.
  function isBase(item) { return item.warbond === "base" || !!item.alwaysOwned; }
  function isOwned(item) { return isBase(item) || !!owned[item.name]; }
  function inPool(item) { return isOwned(item) && !blocked[item.name]; }

  function loadGear() {
    var saved = store.get(TRACKER_KEY, null);
    var legacy = false;
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      var r = savedByName(saved);
      legacy = r.legacy;
      owned = {};
      Object.keys(r.map).forEach(function (n) { if (r.map[n]) owned[n] = true; });
    } else {
      // First visit in this browser: start with everything owned (people untick what they lack).
      owned = {};
      ALL_ITEMS.forEach(function (i) { if (!isBase(i)) owned[i.name] = true; });
      store.set(TRACKER_KEY, byId(owned));
    }
    blocked = {};
    var n = store.get(BLOCK_KEY, []);
    if (Array.isArray(n)) n.forEach(function (key) {
      var it = itemFromKey(key);
      if (isLegacyKey(key)) legacy = true;
      if (it) blocked[it.name] = true;
    });
    loadExtras();
    if (legacy) saveGear(); // rewrite the old name-keyed save with ids
  }
  function saveGear() {
    store.set(TRACKER_KEY, byId(owned));
    store.set(BLOCK_KEY, Object.keys(byId(blocked)));
    saveExtras();
  }
  // Counts over the items valid for a faction (omit the faction to count every item).
  // The totals shown to the player: weapons and stratagems, plus armor and boosters (a Superstore item listed under a warbond too counts once).
  // Passives are left out, so "Rolling from" is the number of items you can picture. An armor whose passive is blocked counts as blocked here.
  function poolStats(faction) {
    var st = { total: 0, owned: 0, blocked: 0, pool: 0, gearPool: 0 };   // gearPool: weapons and stratagems only (what a build needs)
    ALL_ITEMS.forEach(function (i) {
      if (faction && !Engine.worksFor(i, faction)) return;
      st.total++;
      if (isOwned(i)) { st.owned++; if (blocked[i.name]) st.blocked++; }
      if (inPool(i)) { st.pool++; st.gearPool++; }
    });
    ARMOR.concat(BOOSTERS).forEach(function (e) {
      if (faction) {
        var p = e.kind === "armor" ? PASSIVE_BY_NAME[e.passive] : e;
        if (p && !Engine.worksFor(p, faction)) return;
      }
      st.total++;
      if (xIsOwned(e)) { st.owned++; if (xBlocked[e.key] || (e.kind === "armor" && xPassiveBlocked(e))) st.blocked++; }
      if (xInPool(e)) st.pool++;
    });
    return st;
  }
  // Names the engine must not roll: everything outside the pool.
  function excludedNames() {
    return new Set(ALL_ITEMS.filter(function (i) { return !inPool(i); }).map(function (i) { return i.name; }));
  }
  // The pool line on the Randomizer tab counts only what the selected faction can use
  // (items marked "any" included), so "of N" changes with the faction.
  function updatePoolLine() {
    var faction = selectedFaction();
    var st = poolStats(faction);
    var box = $("pool-text");
    box.textContent = "";
    box.appendChild(document.createTextNode("Rolling from "));
    box.appendChild(h("strong", null, String(st.pool)));
    box.appendChild(document.createTextNode(" of " + st.total + (faction === "any" ? "" : " " + FACTION_ADJECTIVE[faction] + "-compatible") + " items"));
    var bits = [];
    if (st.total - st.owned) bits.push((st.total - st.owned) + " not owned");
    if (st.blocked) bits.push(st.blocked + " blocked");
    if (bits.length) box.appendChild(document.createTextNode(" (" + bits.join(", ") + ")."));
    else box.appendChild(document.createTextNode("."));
    var custom = customisedCount();
    if (custom) box.appendChild(document.createTextNode(" Using your edited faction lists (" + custom + " item" + (custom === 1 ? "" : "s") + ")."));
  }

  // ---- Locks ----
  var LOCK_SLOTS = [
    { key: "primary", label: "Primary", list: "dl-primary", cats: ["primary"] },
    { key: "secondary", label: "Secondary", list: "dl-secondary", cats: ["secondary"] },
    { key: "throwable", label: "Throwable", list: "dl-throwable", cats: ["throwable"] },
    { key: "strat1", label: "Stratagem 1", list: "dl-strat", cats: Engine.STRATAGEM_CATEGORIES },
    { key: "strat2", label: "Stratagem 2", list: "dl-strat", cats: Engine.STRATAGEM_CATEGORIES },
    { key: "strat3", label: "Stratagem 3", list: "dl-strat", cats: Engine.STRATAGEM_CATEGORIES },
    { key: "strat4", label: "Stratagem 4", list: "dl-strat", cats: Engine.STRATAGEM_CATEGORIES },
    // Not engine slots: handled by readExtraLocks / attachExtras.
    { key: "xpassive", label: "Armor passive", list: "dl-passive", extra: "passive" },
    { key: "xbooster", label: "Booster", list: "dl-booster", extra: "booster" },
  ];

  // Suggestion lists show item NAMES only. (An earlier version added the category as an option
  // "label", which some browsers display instead of the name.)
  function fillDatalist(id, items) {
    var dl = $(id);
    dl.textContent = "";
    items.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (i) {
      if (i.factions.indexOf("none") !== -1) return; // disabled items can't be picked
      dl.appendChild(h("option", { value: i.name }));
    });
  }

  function buildLockGrid() {
    var grid = $("lock-grid");
    grid.textContent = "";
    LOCK_SLOTS.forEach(function (slot) {
      var input = h("input", { type: "text", id: "lock-" + slot.key, list: slot.list, placeholder: "Random", "aria-label": slot.label + " lock" });
      input.addEventListener("input", updateLockSummary);
      var clear = h("button", { type: "button", class: "ctrl-btn lock-clear", title: "Clear", "aria-label": "Clear " + slot.label },
        "×");
      clear.addEventListener("click", function () { input.value = ""; updateLockSummary(); });
      grid.appendChild(h("div", { class: "lock-cell" },
        h("label", { for: "lock-" + slot.key }, slot.label),
        h("div", { class: "lock-input" }, input, clear)));
    });
  }
  function updateLockSummary() {
    var n = LOCK_SLOTS.filter(function (s) { return $("lock-" + s.key).value.trim() !== ""; }).length;
    $("lock-summary").textContent = n ? "(" + n + " locked)" : "";
  }

  // ---- Requirements ----
  function reqText(r) {
    if (r.min !== undefined && r.min === r.max) return "= " + r.min;
    if (r.min !== undefined && r.max !== undefined) return r.min + "–" + r.max;
    return r.min !== undefined ? "≥ " + r.min : "≤ " + r.max;
  }
  function reqWords(r) {
    if (r.min !== undefined && r.min === r.max) return "exactly " + r.min;
    if (r.min !== undefined && r.max !== undefined) return "between " + r.min + " and " + r.max;
    return r.min !== undefined ? "at least " + r.min : "at most " + r.max;
  }
  // ---- The rules list ----
  // Every default rule is a row in the Rules list, none is a switch. Three kinds of row:
  //  - preset rows: the nine default rules that are a plain count of one tag (Engine.RULES entries with a `preset`: Anti-Tank >= 1,
  //    Vehicle <= 1, ...). A row still at its default is handed to the engine as the default rule (it keeps its priority tier and
  //    wording). Adding a rule for the same tag edits it: the row becomes one of the player's own requirements for that tag and the
  //    default is switched off for the engine.
  //  - generic default rows: the other default rules (Engine.RULES entries with `rules`: support, chaff in primary / secondary,
  //    shield, supply, ...). They can be removed (not edited in place: remove one and build your own).
  //  - the player's own rules: plain tag counts (state.requirements) and generic rules (state.customRules).
  // A removed default is state.disabledRules[id]; "Reset to system defaults" brings them all back.
  var PRESETS = Engine.RULES.filter(function (r) { return r.preset; });
  var PRESET_IDS = {};
  PRESETS.forEach(function (p) { PRESET_IDS[p.id] = true; });
  var DEFAULT_IDS = {};
  Engine.RULES.forEach(function (r) { DEFAULT_IDS[r.id] = true; });
  function presetForTag(tag) { return PRESETS.filter(function (p) { return p.preset.tag === tag; })[0] || null; }
  function presetDefault(p) {
    var d = {};
    if (p.preset.min !== undefined) d.min = p.preset.min;
    if (p.preset.max !== undefined) d.max = p.preset.max;
    return d;
  }
  function sameReq(a, b) { return a.min === b.min && a.max === b.max; }

  // -- Rules as sentences --
  var SCOPE_LABELS = {
    all: "whole loadout", ps: "primary + secondary", weapons: "all three weapons", strats: "stratagems",
    primary: "primary", secondary: "secondary", throwable: "throwable",
  };
  var CATEGORY_ORDER = ["primary", "secondary", "throwable", "support", "backpack", "vehicle", "eagle", "orbital", "sentry", "defensive"];
  function categoryLabel(c) { return WEAPON_CAT_LABELS[c] || TYPE_LABELS[c] || c; }
  var ITEM_BY_ID = {};
  DATA.items.forEach(function (i) { ITEM_BY_ID[i.id] = i; });
  function selectorLabel(id) {
    var one = /^item:(\d+)$/.exec(id);
    if (one) return ITEM_BY_ID[one[1]] ? '"' + ITEM_BY_ID[one[1]].name + '"' : "(removed item)";   // a specific item, in quotes
    // the support limits count support weapons only (a utility item is expendable or non-expendable too): they read as before
    if (id === "tag:nonexp&tag:support" || id === "tag:expendable&tag:support") return selectorLabel(id.split("&")[0]);
    if (id.indexOf("&") !== -1) return id.split("&").map(selectorLabel).join(" ");   // "tag:onehand&tag:melee" -> "One-Handed Melee"
    var m = /^(tag|cat):(.+)$/.exec(id);
    if (!m) return id;
    if (m[1] === "tag") return TAG_NAMES[m[2]] || m[2];
    return categoryLabel(m[2]);
  }
  // A scope label that says nothing new is left out: "(stratagems)" next to something only stratagems can be (a support weapon,
  // an Eagle, a hand-held shield, expendables, ...).
  var stratOnlyCache = {};
  function onlyStratagems(sel) {
    if (Object.prototype.hasOwnProperty.call(stratOnlyCache, sel)) return stratOnlyCache[sel];
    var pick = Engine.selector(sel), hit = false, only = true;
    if (pick) ALL_ITEMS.forEach(function (i) {
      if (!pick(i)) return;
      hit = true;
      if (Engine.STRATAGEM_CATEGORIES.indexOf(i.cat) === -1) only = false;
    });
    return (stratOnlyCache[sel] = !!pick && hit && only);
  }
  // One slot reads like a tag in front of the number ("One-Handed Primary = 1"); a group of slots stays in brackets after it
  // ("Base Breaker = 0 (all three weapons)"). Nothing is added when it would only repeat the item ("Primary" in the primary slot,
  // "(stratagems)" after something only stratagems can be).
  var SLOT_NAMES = { primary: "Primary", secondary: "Secondary", throwable: "Throwable" };
  function nameWithSlot(sel, scope) {
    var name = selectorLabel(sel);
    return SLOT_NAMES[scope] && SLOT_NAMES[scope] !== name ? name + " " + SLOT_NAMES[scope] : name;
  }
  function scopeText(sel, scope) {
    if (!scope || scope === "all" || SLOT_NAMES[scope] || (scope === "strats" && onlyStratagems(sel))) return "";
    return " (" + SCOPE_LABELS[scope] + ")";
  }
  function condText(c) {
    return nameWithSlot(c.sel, c.scope) + " " + reqText(c) + scopeText(c.sel, c.scope);
  }
  function describeRule(r) {
    var must = r.any ? "either " + r.any.map(condText).join(", or ") : condText(r.must);
    if (!r.when || !r.when.length) return r.any ? must.charAt(0).toUpperCase() + must.slice(1) : must;
    // an "if" entry that is itself an either / or reads "A or B" (in brackets when other conditions follow)
    var many = r.when.length > 1;
    var ifText = r.when.map(function (w) {
      if (!w.any) return condText(w);
      var t = w.any.map(condText).join(" or ");
      return many ? "(" + t + ")" : t;
    }).join(" and ");
    return "If " + ifText + ", then " + must;
  }

  // -- Odds rules --
  var DEFAULT_WEIGHTS = Engine.RULES.filter(function (r) { return r.weight; });
  function weightKey(w) { return w.sel + "|" + w.scope; }
  function defaultWeightFor(w) { return DEFAULT_WEIGHTS.filter(function (r) { return weightKey(r.weight) === weightKey(w); })[0] || null; }
  function factorText(f) { return "\u00D7" + String(Math.round(f * 100) / 100); }
  function describeWeight(w) {
    return nameWithSlot(w.sel, w.scope) + " " + factorText(w.factor) + " odds" + scopeText(w.sel, w.scope);
  }

  // The rows shown, in order: default rows (RULES order), the player's plain tag rules, the player's generic rules, the player's odds rules.
  function ruleRows() {
    var rows = [];
    // Default rows run from the highest priority tier to the lowest (Core, then Preferred).
    var byTier = Engine.RULES.map(function (r, i) { return { r: r, i: i, t: Engine.RULE_TIER.hasOwnProperty(r.id) ? Engine.RULE_TIER[r.id] : 9 }; })
      .sort(function (x, y) { return x.t - y.t || x.i - y.i; }).map(function (x) { return x.r; });
    byTier.forEach(function (r) {
      if (r.preset) {
        var tag = r.preset.tag;
        if (state.requirements[tag]) rows.push({ kind: "plain", tag: tag, req: state.requirements[tag], preset: r, pristine: false });
        else if (!state.disabledRules[r.id]) rows.push({ kind: "plain", tag: tag, req: presetDefault(r), preset: r, pristine: true });
      } else if (r.weight) {
        var mine = state.weights.filter(function (w) { return weightKey(w) === weightKey(r.weight); })[0];
        if (mine) rows.push({ kind: "weight", w: mine, overrides: r, pristine: false });
        else if (!state.disabledRules[r.id]) rows.push({ kind: "default", rule: r, text: describeWeight(r.weight), detail: r.label, pristine: true });
      } else if (r.calibrate) {
        // Not a row: it is the "Calibrate odds" switch under the list (state.disabledRules.evenOdds is its off state).
      } else if (!state.disabledRules[r.id]) {
        rows.push({ kind: "default", rule: r, text: describeRule(r.rules[0]), detail: r.label, pristine: true });
      }
    });
    Object.keys(state.requirements).forEach(function (tag) {
      if (!presetForTag(tag)) rows.push({ kind: "plain", tag: tag, req: state.requirements[tag], preset: null, pristine: false });
    });
    state.customRules.forEach(function (rule, i) { rows.push({ kind: "custom", rule: rule, index: i, text: describeRule(rule), pristine: false }); });
    state.weights.forEach(function (w) { if (!defaultWeightFor(w)) rows.push({ kind: "weight", w: w, overrides: null, pristine: false }); });
    return rows;
  }
  // Rules handed to the engine as switched off: the removed defaults, plus every preset replaced by an edited row.
  function disabledList() {
    var ids = Object.keys(state.disabledRules);
    PRESETS.forEach(function (p) {
      if (state.requirements[p.preset.tag] && ids.indexOf(p.id) === -1) ids.push(p.id);
    });
    return ids;
  }
  function defaultsChanged() {
    return Object.keys(state.disabledRules).length > 0 || PRESETS.some(function (p) { return state.requirements[p.preset.tag]; }) ||
      state.weights.some(defaultWeightFor);
  }
  function customWeights() { return state.weights.filter(function (w) { return !defaultWeightFor(w); }); }
  // Rules the player added themselves: plain rules for tags that have no default row, and generic rules.
  function customTags() {
    return Object.keys(state.requirements).filter(function (tag) { return !presetForTag(tag); });
  }
  function hasCustom() { return customTags().length > 0 || state.customRules.length > 0 || customWeights().length > 0; }
  function renderRulesSummary() {
    var added = state.customRules.length + customWeights().length, edited = state.weights.filter(defaultWeightFor).length, off = 0;
    Object.keys(state.requirements).forEach(function (tag) { if (presetForTag(tag)) edited++; else added++; });
    Object.keys(state.disabledRules).forEach(function (id) {
      var p = PRESET_IDS[id] ? Engine.RULES.filter(function (r) { return r.id === id; })[0] : null;
      if (!p || !state.requirements[p.preset.tag]) off++;   // a preset replaced by an edited row is counted as edited, not off
    });
    var parts = [];
    if (added) parts.push(added + " added");
    if (edited) parts.push(edited + " edited");
    if (off) parts.push(off + " off");
    $("rules-summary").textContent = parts.length ? "(" + parts.join(", ") + ")" : "";
  }
  function tierNote(id) {
    if (DEFAULT_WEIGHTS.some(function (r) { return r.id === id; })) return "odds";
    var t = Engine.RULE_TIER[id];
    return t !== undefined ? TIER_TITLES[t].toLowerCase() : "limit";
  }
  function renderRequireChips() {
    var box = $("require-chips");
    box.textContent = "";
    ruleRows().forEach(function (row) {
      var text, title, remove;
      if (row.kind === "plain") {
        var name = TAG_NAMES[row.tag] || row.tag;
        text = name + " " + reqText(row.req);
        title = row.pristine ? "Default rule (" + tierNote(row.preset.id) + "): " + reqWords(row.req) + " " + name : reqWords(row.req) + " " + name;
        remove = function () {
          delete state.requirements[row.tag];
          if (row.preset) state.disabledRules[row.preset.id] = true;   // a removed default stays removed until reset
        };
      } else if (row.kind === "default") {
        text = row.text;
        title = "Default rule (" + tierNote(row.rule.id) + "): " + row.detail;
        remove = function () { state.disabledRules[row.rule.id] = true; };
      } else if (row.kind === "weight") {
        text = describeWeight(row.w);
        title = row.overrides ? "Your odds rule (replaces the default: " + row.overrides.label + ")" : "Your odds rule: " + text + ". 1 = normal, below 1 = rarer, above 1 = more often.";
        remove = function () {
          state.weights = state.weights.filter(function (w) { return w !== row.w; });
          if (row.overrides) state.disabledRules[row.overrides.id] = true;   // a removed default stays removed until reset
        };
      } else {
        text = row.text;
        title = "Your rule: " + row.text;
        remove = function () { state.customRules.splice(row.index, 1); };
      }
      box.appendChild(h("span", { class: "chip" + (row.pristine ? " preset" : ""), "data-tag": row.tag || null, "data-rule": row.rule && row.rule.id || null, title: title }, text,
        h("button", { type: "button", "aria-label": "Remove rule: " + text, onclick: function () { remove(); onRulesChanged(); } }, "×")));
    });
    // Calibrate odds (state key evenOdds) is not a pass / fail rule but a full on / off switch (it is on by default; off = every item rolls at its raw odds).
    var evenOn = !state.disabledRules.evenOdds;
    $("even-odds").checked = evenOn;
    $("even-odds-row").classList.toggle("off", !evenOn);
    $("odds-note").textContent = evenOn
      ? "Items that cover several needs (chaff + base breaker, say) are rolled a bit less, and single-purpose items a bit more, so similar items come up about equally often."
      : "Off: items that cover several needs come up more often than similar single-purpose items.";
    $("presets-reset").hidden = !defaultsChanged();
    $("custom-clear").hidden = !hasCustom();
    renderRulesSummary();
  }
  function clearCustom() {
    customTags().forEach(function (tag) { delete state.requirements[tag]; });
    state.customRules = [];
    state.weights = state.weights.filter(defaultWeightFor);
    onRulesChanged();
  }
  function resetPresets() {
    state.disabledRules = {};
    PRESETS.forEach(function (p) { delete state.requirements[p.preset.tag]; });
    state.weights = customWeights();
    onRulesChanged();
  }
  // A plain "how many of this tag, in the whole loadout" rule. It builds on the row already shown for that tag (see below).
  function addRequirement(tag, op, n) {
    if (!tag) return;
    if (!(n >= 0 && n <= 7) || (op === "min" && n < 1)) {
      showMessages([op === "min" ? "‘At least’ needs a whole number from 1 to 7." : "The count must be a whole number from 0 to 7."]);
      return;
    }
    // A new rule builds on the row already shown for that tag (the player's own rule, or the default row if it is still there).
    var p = presetForTag(tag);
    var dflt = p ? presetDefault(p) : {};
    var cur = Object.assign({}, state.requirements[tag] || (p && !state.disabledRules[p.id] ? dflt : {}));
    if (op === "min") cur.min = n;
    else if (op === "max") cur.max = n;
    else { cur.min = n; cur.max = n; }
    if (cur.min !== undefined && cur.max !== undefined && cur.min > cur.max) {
      // If the clash is with a number that is still the DEFAULT's (Eagle "at least 3" against the default "at most 2"),
      // the player's rule wins and that side is dropped. A clash with the player's own earlier rule is refused.
      if (op === "min" && dflt.max !== undefined && (state.requirements[tag] ? state.requirements[tag].max : dflt.max) === dflt.max) delete cur.max;
      else if (op === "max" && dflt.min !== undefined && (state.requirements[tag] ? state.requirements[tag].min : dflt.min) === dflt.min) delete cur.min;
      else {
        showMessages(["‘At least " + cur.min + "’ and ‘at most " + cur.max + "’ can't both hold for " + (TAG_NAMES[tag] || tag) + ". Remove the existing rule first."]);
        return;
      }
    }
    showMessages([]);
    if (p && sameReq(cur, dflt)) { delete state.requirements[tag]; delete state.disabledRules[p.id]; }   // back to the default row
    else state.requirements[tag] = cur;
    onRulesChanged();
  }


  // ---- Rule builder: categories, slots, if / then ----
  // Builds Engine generic rules (see engine.js, "Generic rules") from drop-downs. Every rule goes through
  // Engine.normalizeRule, the same check the saved settings pass on load.
  var SCOPE_ORDER = ["all", "ps", "weapons", "strats", "primary", "secondary", "throwable"];
  // The titled tags that some item carries, in the sections hd2tags.csv puts them in (sections and the tags inside them in the file's order).
  function groupedTags() {
    var present = {};
    titledTags().forEach(function (t) { present[t] = true; });
    return TAG_GROUPS.map(function (g) {
      return { name: g.name, tags: g.tags.filter(function (t) { return present[t]; }) };
    }).filter(function (g) { return g.tags.length; });
  }
  function titledTags() {
    var tags = {};
    DATA.items.forEach(function (i) { i.tags.forEach(function (t) { tags[t] = true; }); });
    return Object.keys(tags).filter(function (t) { return TAG_NAMES[t]; }).sort(function (a, b) { return TAG_NAMES[a].localeCompare(TAG_NAMES[b]); });
  }
  function selectorSelect() {
    var sel = h("select", { class: "b-sel", "aria-label": "What to count" });
    groupedTags().forEach(function (g) {
      var og = h("optgroup", { label: g.name });
      g.tags.forEach(function (t) { og.appendChild(h("option", { value: "tag:" + t }, TAG_NAMES[t])); });
      sel.appendChild(og);
    });
    var g2 = h("optgroup", { label: "Categories" });
    CATEGORY_ORDER.forEach(function (c) { g2.appendChild(h("option", { value: "cat:" + c }, categoryLabel(c))); });
    sel.appendChild(g2);
    // One specific item ("SH-32 Shield Generator Pack"), by category, in name order.
    CATEGORY_ORDER.forEach(function (c) {
      var items = DATA.items.filter(function (i) { return i.cat === c && i.factions.indexOf("none") === -1; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (!items.length) return;
      var og = h("optgroup", { label: "Item: " + categoryLabel(c) });
      items.forEach(function (i) { og.appendChild(h("option", { value: "item:" + i.id }, i.name)); });
      sel.appendChild(og);
    });
    return sel;
  }
  // One selector drop-down, plus "+ and" to require another tag / category on the same item ("One-Handed" and "Melee" = a
  // one-handed melee weapon). `.value` is the selectors joined with & (repeats dropped), the same string the engine reads.
  var MAX_SELECTOR_PARTS = 3;
  function selectorPicker() {
    var wrap = h("span", { class: "b-selgroup" });
    var selects = [];
    var add = h("button", { type: "button", class: "b-and", title: "Also require another tag on the same item", "aria-label": "Also require another tag on the same item" }, "+ and");
    function changed() { wrap.dispatchEvent(new Event("change", { bubbles: true })); }
    function addSelect(extra) {
      var sel = selectorSelect();
      var box = h("span", { class: "b-selpart" }, extra ? h("span", { class: "b-prefix" }, "and") : null, sel);
      if (extra) box.appendChild(h("button", { type: "button", class: "chip-x", "aria-label": "Remove this tag", onclick: function () {
        selects.splice(selects.indexOf(sel), 1); box.remove(); add.hidden = false; changed();
      } }, "×"));
      selects.push(sel);
      wrap.insertBefore(box, add);
    }
    add.addEventListener("click", function () {
      if (selects.length >= MAX_SELECTOR_PARTS) return;
      addSelect(true); add.hidden = selects.length >= MAX_SELECTOR_PARTS; changed();
    });
    wrap.appendChild(add);
    addSelect(false);
    wrap.reset = function () {   // back to the single drop-down
      while (selects.length > 1) { var x = selects.pop(); x.parentNode.remove(); }
      add.hidden = false; changed();
    };
    Object.defineProperty(wrap, "value", { get: function () {
      return selects.map(function (x) { return x.value; }).filter(function (v, i, all) { return all.indexOf(v) === i; }).join("&");
    } });
    return wrap;
  }
  // The line under a rule-builder dropdown: what the picked tag / category is, how many items have it, and a few examples
  // (hover for all of them, or tap it to swap the line for the full list). Retired items (faction "none") are left out.
  var CATEGORY_DESC = {
    primary: "Primary weapons", secondary: "Secondary weapons (pistols and melee)", throwable: "Grenades and other throwables",
    support: "Support weapons", backpack: "Backpacks and Guard Dog Rovers", vehicle: "Vehicles, FRVs, tanks and exosuits",
    eagle: "Eagle air strikes", orbital: "Orbital strikes", sentry: "Sentries", defensive: "Mines, emplacements and the shield relay",
  };
  function itemsFor(selId) {
    var pick = Engine.selector(selId);
    if (!pick) return [];
    return DATA.items.filter(function (i) { return i.factions.indexOf("none") === -1 && pick(i); });
  }
  function hintFor(selId) {
    var m = /^(tag|cat):([^&]+)$/.exec(selId);   // (a combination of several has no description of its own)
    var items = itemsFor(selId);
    if (/^item:\d+$/.test(selId) && items.length === 1) {   // a specific item: what it is and its tags
      var one = items[0], tagList = one.tags.filter(function (t) { return TAG_NAMES[t]; }).map(function (t) { return TAG_NAMES[t]; });
      return h("div", { class: "b-hint" }, categoryLabel(one.cat) + (tagList.length ? " \u2014 " + tagList.join(", ") : ""));
    }
    var text = m ? (m[1] === "tag" ? TAG_DESC[m[2]] : CATEGORY_DESC[m[2]]) || "" : "";
    var names = items.map(function (i) { return i.name; });
    var eg = names.slice(0, 3).join(", ") + (names.length > 3 ? "\u2026" : "");
    var short = (text ? text + " \u2014 " : "") + names.length + " item" + (names.length === 1 ? "" : "s") + (names.length ? " (e.g. " + eg + ")" : "");
    var full = names.join(", ");
    // One small line. Hover it to see every item in a tooltip; tap or click it to swap the line for the full list (and back).
    var el = h("div", { class: "b-hint", title: full, tabindex: "0" }, short);
    function toggle() { var open = el.classList.toggle("open"); el.textContent = open ? (text ? text + ": " : "") + full : short; }
    if (names.length > 3) {
      el.addEventListener("click", toggle);
      el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    } else el.removeAttribute("tabindex");
    return el;
  }
  // One "count of X, in Y, at least / at most / exactly N" row. read() gives the condition, or null if the number is not allowed.
  function condRow(role, prefix, onRemove) {
    var sel = selectorPicker();
    var scope = h("select", { class: "b-scope", "aria-label": "Where to count" });
    SCOPE_ORDER.forEach(function (k) { scope.appendChild(h("option", { value: k }, k === "all" ? "in the whole loadout" : "in " + SCOPE_LABELS[k])); });
    var op = h("select", { class: "b-op", "aria-label": "Rule type" },
      h("option", { value: "min" }, "at least"), h("option", { value: "max" }, "at most"), h("option", { value: "eq" }, "exactly"));
    var n = h("input", { type: "number", class: "b-n", min: "0", max: String(MAX_RULE_COUNT), value: "1", "aria-label": "Count" });
    var label = h("span", { class: "b-prefix" }, prefix);
    var kids = [label, sel, scope, op, n];
    if (onRemove) kids.push(h("button", { type: "button", class: "chip-x", "aria-label": "Remove this condition", onclick: onRemove }, "×"));
    var hint = h("div", { class: "b-hint-slot" }, hintFor(sel.value));
    kids.push(hint);
    sel.addEventListener("change", function () { hint.textContent = ""; hint.appendChild(hintFor(sel.value)); });
    var el = h("div", { class: "b-row", "data-role": role }, kids);
    el.setPrefix = function (t) { label.textContent = t; };
    el.reset = function () { sel.reset(); };
    el.read = function () {
      var v = parseInt(n.value, 10);
      if (!(v >= 0 && v <= MAX_RULE_COUNT) || (op.value === "min" && v < 1)) return null;
      var c = { sel: sel.value, scope: scope.value };
      if (op.value === "min" || op.value === "eq") c.min = v;
      if (op.value === "max" || op.value === "eq") c.max = v;
      return c;
    };
    return el;
  }
  function initRuleBuilder() {
    var box = $("builder-body");
    box.textContent = "";
    var whenGroups = [];   // each "if": { row, alts: [rows for "or"], el, orBtn }
    var whenBox = h("div", { id: "b-when" });
    var mustRow = condRow("must", "Require");
    var altRows = [];
    var altBox = h("div", { id: "b-alts" });
    function relabel() {
      whenGroups.forEach(function (g, i) {
        g.row.setPrefix(i === 0 ? "If" : "and");
        g.alts.forEach(function (a) { a.setPrefix("or"); });
        g.orBtn.hidden = g.alts.length >= 2;
      });
      mustRow.setPrefix((whenGroups.length ? "then" : "Require") + (altRows.length ? " either" : ""));
      altRows.forEach(function (r) { r.setPrefix("or"); });
      $("b-add-if").hidden = whenGroups.length >= 2;
      $("b-add-or").hidden = altRows.length >= 2;
    }
    function addOr() {
      if (altRows.length >= 2) return;
      var row = condRow("alt", "or", function () { altRows.splice(altRows.indexOf(row), 1); row.remove(); relabel(); });
      altRows.push(row); altBox.appendChild(row); relabel();
    }
    function addIf() {
      if (whenGroups.length >= 2) return;
      var g = { alts: [], el: h("div", { class: "b-group" }) };
      g.row = condRow("when", "If", function () { var i = whenGroups.indexOf(g); if (i >= 0) whenGroups.splice(i, 1); g.el.remove(); relabel(); });
      // "+ or" inside an ‘if’: the condition holds when any one of them does
      g.orBtn = h("button", { type: "button", class: "b-or-btn", title: "The ‘if’ holds when this or the one above holds", onclick: function () {
        if (g.alts.length >= 2) return;
        var a = condRow("when-alt", "or", function () { var k = g.alts.indexOf(a); if (k >= 0) g.alts.splice(k, 1); a.remove(); relabel(); });
        g.alts.push(a); g.el.insertBefore(a, g.orBtn); relabel();
      } }, "+ or");
      g.el.appendChild(g.row); g.el.appendChild(g.orBtn);
      whenGroups.push(g); whenBox.appendChild(g.el); relabel();
    }
    box.appendChild(h("p", { class: "hint" }, "A count of what the selector picks, in the part of the loadout you choose. Add an ‘if’ and the rule only applies when that condition holds (for example: if Eagle at least 2, then Orbital at most 0). Add an ‘or’ to the ‘then’ and meeting any one of the alternatives is enough (for example: if Hand-Held Shield at least 1, then either One-Handed Melee at least 1, or One-Handed Primary exactly 1). ‘+ or’ under an ‘if’ makes that ‘if’ hold when either condition does (for example: if Eagle at least 2 or Orbital at least 2, then Sentry at most 0). ‘+ and’ next to a tag asks for several tags on the same item (One-Handed + Melee is a one-handed melee weapon). The ‘Item: …’ entries pick one specific item (for example: if Exosuit exactly 1, then SH-32 Shield Generator Pack exactly 1). A plain count of one tag in the whole loadout (say Anti-Tank at most 2) changes that tag’s row: it merges into a range like 1–2, replaces a default number, and “at most 0” bans the tag. Locks always win: a locked item is never swapped out, and a rule it breaks is reported above the loadout."));
    box.appendChild(whenBox);
    box.appendChild(mustRow);
    box.appendChild(altBox);
    box.appendChild(h("div", { class: "btn-row" },
      h("button", { type: "button", class: "ctrl-btn", id: "b-add-if", onclick: addIf }, "+ Add an ‘if’ condition"),
      h("button", { type: "button", class: "ctrl-btn", id: "b-add-or", onclick: addOr }, "+ Add an ‘or’ alternative"),
      h("button", { type: "button", class: "ctrl-btn", id: "b-add", onclick: function () {
        var when = whenGroups.map(function (g) {
          var c = g.row.read();
          if (!g.alts.length) return c;
          var alts = g.alts.map(function (a) { return a.read(); });
          return c && alts.every(Boolean) ? { any: [c].concat(alts) } : null;
        }), must = mustRow.read();
        var alts = altRows.map(function (r) { return r.read(); });
        if (!must || when.some(function (c) { return !c; }) || alts.some(function (c) { return !c; })) { showMessages(["Check the numbers: ‘at least’ needs 1 to " + MAX_RULE_COUNT + ", the others 0 to " + MAX_RULE_COUNT + "."]); return; }
        if (!when.length && !alts.length && must.scope === "all" && must.sel.indexOf("tag:") === 0 && must.sel.indexOf("&") === -1) {
          // A plain tag count over the whole loadout is the same as editing that tag's row: it merges ranges, replaces a default number and lifts a default cap.
          addRequirement(must.sel.slice(4), must.min !== undefined && must.max !== undefined ? "eq" : must.min !== undefined ? "min" : "max", must.min !== undefined ? must.min : must.max);
          return;
        }
        var rule = alts.length ? { any: [must].concat(alts) } : { must: must };
        if (when.length) rule.when = when;
        addCustomRule(rule);
        whenGroups.forEach(function (g) { g.el.remove(); }); whenGroups.length = 0;
        altRows.slice().forEach(function (r) { r.remove(); }); altRows.length = 0; mustRow.reset(); relabel();
      } }, "Add rule")));
    // odds
    box.appendChild(h("h4", { class: "rules-subtitle" }, "Odds"));
    box.appendChild(h("p", { class: "hint" }, "Make a kind of item more or less likely to be rolled, without requiring or banning it. 1 is normal, 0.5 is half as likely, 2 is twice as likely. Only the random rolls are affected: locks and the rules above still win."));
    var oddsSel = selectorPicker();
    var oddsScope = h("select", { class: "b-scope", "aria-label": "Where it is rolled" });
    SCOPE_ORDER.forEach(function (k) { oddsScope.appendChild(h("option", { value: k }, k === "all" ? "in every slot" : "in " + SCOPE_LABELS[k])); });
    var oddsN = h("input", { type: "number", class: "b-n", min: "0.05", max: "20", step: "0.05", value: "0.5", "aria-label": "Odds multiplier" });
    box.appendChild(h("div", { class: "b-row", "data-role": "odds" }, oddsSel, oddsScope, h("span", { class: "b-prefix" }, "odds \u00D7"), oddsN,
      h("button", { type: "button", class: "ctrl-btn", id: "odds-add", onclick: function () {
        addWeight({ sel: oddsSel.value, scope: oddsScope.value, factor: parseFloat(oddsN.value) });
      } }, "Add odds rule")));
    relabel();
  }
  // An odds rule. One per selector + scope: a new one replaces the old; one that matches a default odds rule edits it, and
  // giving it the default's own number puts the default row back.
  function addWeight(raw) {
    var w = Engine.normalizeWeight(raw);
    if (!w) { showMessages(["That odds rule can't be built. The multiplier must be from 0.05 to 20."]); return; }
    var dflt = defaultWeightFor(w);
    var others = state.weights.filter(function (x) { return weightKey(x) !== weightKey(w); });
    if (others.length >= MAX_WEIGHT_RULES) { showMessages(["That's the most odds rules there is room for (" + MAX_WEIGHT_RULES + ")."]); return; }
    showMessages([]);
    if (dflt && Math.abs(dflt.weight.factor - w.factor) < 0.005) { state.weights = others; delete state.disabledRules[dflt.id]; }   // back to the default row
    else { state.weights = others.concat([w]); if (dflt) delete state.disabledRules[dflt.id]; }
    onRulesChanged();
  }
  function addCustomRule(raw) {
    var rule = Engine.normalizeRule(raw);
    if (!rule) { showMessages(["That rule can't be built. Check the numbers."]); return; }
    if (state.customRules.some(function (r) { return JSON.stringify(r) === JSON.stringify(rule); })) { showMessages(["You already have that rule."]); return; }
    if (state.customRules.length >= MAX_CUSTOM_RULES) { showMessages(["That's the most custom rules there is room for (" + MAX_CUSTOM_RULES + ")."]); return; }
    showMessages([]);
    state.customRules.push(rule);
    onRulesChanged();
  }

  var TIER_TITLES = { 0: "Overwrite", 1: "Core", 2: "Preferred" };
  // Called after any change to the rules: redraws the rows and the summary and saves the settings.
  function onRulesChanged() {
    renderRequireChips();
    saveSettings();
  }

  // ---- Persistence (faction) ----
  function settingsObject() {
    var o = { faction: selectedFaction(), disabledRules: Object.keys(state.disabledRules), requirements: state.requirements, customRules: state.customRules, weights: state.weights };
    if (!extrasOn()) o.noExtras = true;   // on is the default, so only "off" is saved
    if (!dupesOn()) o.noDupes = true;
    return o;
  }
  function saveSettings() {
    store.set(SETTINGS_KEY, settingsObject());
    applyFactionTheme(); updatePoolLine();
  }
  function applyFactionTheme() { document.documentElement.setAttribute("data-faction", selectedFaction()); }
  function loadSettings() {
    var s = store.get(SETTINGS_KEY, null);
    if ($("use-extras")) $("use-extras").checked = !(s && typeof s === "object" && s.noExtras === true);
    if ($("show-dupes")) $("show-dupes").checked = !(s && typeof s === "object" && s.noDupes === true);
    if (!s || typeof s !== "object") return;
    if (s.faction && FACTION_NAMES[s.faction]) {
      var radio = document.querySelector('input[name="faction"][value="' + s.faction + '"]');
      if (radio) radio.checked = true;
    }
    if (Array.isArray(s.disabledRules)) {
      s.disabledRules.forEach(function (id) {
        if (DEFAULT_IDS[id]) state.disabledRules[id] = true;
        if (id === "capSupport") ["capRegular", "capExpend", "capMixed"].forEach(function (x) { state.disabledRules[x] = true; });   // the old single switch
      });
    }
    state.customRules = Engine.normalizeRules(s.customRules).slice(0, MAX_CUSTOM_RULES);
    state.weights = Engine.normalizeWeights(s.weights).slice(0, MAX_WEIGHT_RULES);
    // The player's own rules (and edited default rows). Anything that doesn't look right is skipped, not trusted.
    if (s.requirements && typeof s.requirements === "object") {
      var tagsInData = {};
      DATA.items.forEach(function (i) { i.tags.forEach(function (t) { tagsInData[t] = true; }); });
      var okNum = function (v) { return typeof v === "number" && v >= 0 && v <= MAX_RULE_COUNT && Math.floor(v) === v; };
      Object.keys(s.requirements).forEach(function (tag) {
        var v = s.requirements[tag], r = {};
        if (!tagsInData[tag] || !v || typeof v !== "object") return;
        if (okNum(v.min) && (v.min >= 1 || v.max === 0)) r.min = v.min;   // "at least 0" can only come from "exactly 0"
        if (okNum(v.max)) r.max = v.max;
        if (r.min === undefined && r.max === undefined) return;
        if (r.min !== undefined && r.max !== undefined && r.min > r.max) return;
        state.requirements[tag] = r;
      });
    }
  }
  function selectedFaction() {
    var r = document.querySelector('input[name="faction"]:checked');
    return r ? r.value : "any";
  }

  function resetAll() {
    document.querySelector('input[name="faction"][value="any"]').checked = true;
    $("count").value = 1;
    $("use-extras").checked = true;
    LOCK_SLOTS.forEach(function (s) { $("lock-" + s.key).value = ""; });
    state.requirements = {};
    state.disabledRules = {};
    state.customRules = [];
    state.weights = [];
    renderRequireChips(); updateLockSummary(); saveSettings();   // My Gear is left alone: it's your data, not an option
    showMessages([]);
    $("results").textContent = "";
  }

  // ---------------------------------------------------------------------------
  // Generate
  // ---------------------------------------------------------------------------
  function readLocks(errors) {
    var locks = {};
    LOCK_SLOTS.forEach(function (slot) {
      if (slot.extra) return;
      var text = $("lock-" + slot.key).value.trim();
      if (!text) return;
      var item = engine.resolve(text);
      if (!item) { errors.push(slot.label + ": unknown item ‘" + text + "’. Pick a name from the suggestions."); return; }
      if (item.factions.indexOf("none") !== -1) { errors.push(slot.label + ": ‘" + item.name + "’ is currently disabled."); return; }
      if (slot.cats.indexOf(item.cat) === -1) {
        errors.push(slot.label + ": ‘" + item.name + "’ is a " + (WEAPON_CAT_LABELS[item.cat] || TYPE_LABELS[item.cat] || item.cat).toLowerCase() +
          " and can't go in this slot.");
        return;
      }
      locks[slot.key] = item;
    });
    return locks;
  }

  // The Armor passive / Booster lock boxes. Returns { passive: entry, booster: entry } for the ones filled in (errors are pushed).
  function readExtraLocks(errors) {
    var out = {};
    LOCK_SLOTS.forEach(function (slot) {
      if (!slot.extra) return;
      var text = $("lock-" + slot.key).value.trim();
      if (!text) return;
      if (!extrasOn()) { errors.push(slot.label + ": turn on \u201CInclude armor passives and boosters\u201D in the options to lock one."); return; }
      var low = text.toLowerCase();
      var e = (slot.extra === "passive" ? PASSIVES : BOOSTERS).filter(function (x) { return x.name.toLowerCase() === low; })[0];
      if (!e) { errors.push(slot.label + ": unknown " + (slot.extra === "passive" ? "armor passive" : "booster") + " \u2018" + text + "\u2019. Pick a name from the suggestions."); return; }
      if (!xInPool(e)) {
        errors.push("\u2018" + e.name + "\u2019 isn't in your gear pool (" + (xBlocked[e.key] ? "blocked" : e.kind === "passive" ? "you own no armor with it" : "not owned") + "). Change it in My Gear, or lock something else.");
        return;
      }
      out[slot.extra] = e;
    });
    return out;
  }

  function onGenerate(evt) {
    if (evt) evt.preventDefault();
    var errors = [];
    var faction = selectedFaction();

    var count = parseInt($("count").value, 10);
    if (!(count >= 1 && count <= MAX_COUNT)) errors.push("Loadouts must be a whole number from 1 to " + MAX_COUNT + ".");

    var st = poolStats();
    if (!st.gearPool) errors.push("Your gear pool is empty. Tick some items in My Gear first.");

    var locks = readLocks(errors);
    var xLocks = readExtraLocks(errors);

    // The same stratagem can't sit in two slots (the game won't allow it). Locks override the
    // rules, but not this one.
    var seen = {}, dupes = {};
    ["strat1", "strat2", "strat3", "strat4"].forEach(function (k) {
      if (!locks[k]) return;
      if (seen[locks[k].name]) dupes[locks[k].name] = true;
      seen[locks[k].name] = true;
    });
    Object.keys(dupes).forEach(function (n) { errors.push("‘" + n + "’ can't be locked into more than one stratagem slot."); });

    // The game allows one FRV, one tank and one exosuit per loadout. Unlike the item caps, this is a hard
    // in-game limit, so locking two of the same kind is an error rather than something to override.
    [["frv", "FRV"], ["tank", "tank"], ["mech", "exosuit"]].forEach(function (kind) {
      var locked = ["strat1", "strat2", "strat3", "strat4"].filter(function (k) {
        return locks[k] && locks[k].tags.indexOf(kind[0]) !== -1;
      });
      if (locked.length > 1) errors.push("You can only bring one " + kind[1] + " in the game, but " + locked.length + " are locked.");
    });

    var excluded = excludedNames();
    Object.keys(locks).forEach(function (k) {
      if (excluded.has(locks[k].name)) {
        errors.push("‘" + locks[k].name + "’ isn't in your gear pool (" +
          (isOwned(locks[k]) ? "blocked" : "not owned") + "). Change it in My Gear, or lock something else.");
      }
    });

    if (errors.length) { showMessages(errors); return; }

    var loadouts = [], problems = [], takenB = new Set();
    for (var i = 0; i < count; i++) {
      try {
        var made = engine.generateLoadoutRelaxed({
          faction: faction, locks: locks,
          requirements: state.requirements, excluded: excluded, disabledRules: disabledList(), customRules: state.customRules, weights: state.weights,
          boosterVehicle: i === 0 && extrasOn() && vehicleCapOn(disabledList()) && isVehicleBooster(xLocks.booster),   // a locked vehicle booster is known first
        });
        attachExtras(made, faction, takenB, { passive: xLocks.passive, booster: i === 0 ? xLocks.booster : null }, disabledList());
        loadouts.push(made);
      } catch (e) {
        if (!(e instanceof Engine.GenerationError)) throw e;
        problems.push(e.message);
        break;
      }
    }
    showMessages(problems);
    if (loadouts.length) {
      renderLoadouts(loadouts, faction, locks, state.requirements, disabledList(), state.customRules, state.weights);
      lastRun.entries.forEach(function (en, ix) {
        if (xLocks.passive) en.locks.passive = en.lo.passive;
        if (xLocks.booster && ix === 0) en.locks.booster = en.lo.booster;
        if (en.locks.passive || en.locks.booster) redraw(en);
      });
      $("results").scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      $("results").textContent = "";
    }
  }

  // ---------------------------------------------------------------------------
  // Armor, armor passives and boosters (My Gear)
  // ---------------------------------------------------------------------------
  // They have their own permanent ids (hd2extras.lock.json), so a saved entry is "a12" (armor), "p3" (passive) or "b7" (booster).
  // Armor and boosters are owned or not owned. A passive is only ever blocked: it is in your pool when an armor you own, and
  // haven't blocked, carries it. Blocking a passive takes out the passive and every armor that carries it; blocking one armor
  // only takes out that armor.
  var XOWN_KEY = "hd2_x_owned";      // owned armor and boosters: { "a12": true }
  var XBLOCK_KEY = "hd2_x_blocked";  // blocked armor, passives and boosters: ["a5", "p7"]
  var WEIGHT_LABELS = { light: "Light", medium: "Medium", heavy: "Heavy" };
  function xTag(list, prefix, kind) { return (list || []).map(function (e) { e.kind = kind; e.key = prefix + e.id; return e; }); }
  var ARMOR = xTag(DATA.armor, "a", "armor"), PASSIVES = xTag(DATA.passives, "p", "passive"), BOOSTERS = xTag(DATA.boosters, "b", "booster");
  var X_BY_KEY = Object.create(null);
  ARMOR.concat(PASSIVES, BOOSTERS).forEach(function (e) { X_BY_KEY[e.key] = e; });
  var PASSIVE_BY_NAME = {}, ARMOR_OF = {};
  PASSIVES.forEach(function (p) { PASSIVE_BY_NAME[p.name] = p; ARMOR_OF[p.name] = []; });
  ARMOR.forEach(function (a) { (ARMOR_OF[a.passive] = ARMOR_OF[a.passive] || []).push(a); });
  var xOwned = {}, xBlocked = {}, xRows = {}, xRowList = {}, xCounters = [];
  // Where each armor, passive and booster is listed in My Gear (inside the warbond lists, beside the weapons):
  //  - armor and boosters sit in their own warbond
  //  - with "Superstore items in warbonds" on, a Superstore armor or weapon that came with a warbond (releaseWith) is also
  //    listed again after that warbond's own items (the same item: owning or blocking either row changes both), and a passive is
  //    listed in every warbond that has an armor carrying it (those duplicates included); the Superstore then lists only the
  //    passives that no other warbond has
  //  - with it off, everything is listed once, in its own warbond, and a passive under every warbond with its own armor
  function dupesOn() { return !$("show-dupes") || $("show-dupes").checked; }
  var xPlace = {};
  function tiedTo(i) { return i.warbond === "superstore" && i.releaseWith && i.releaseWith !== "superstore" && warbondName[i.releaseWith] ? i.releaseWith : ""; }
  function xPlacement() {
    var on = dupesOn(), cacheKey = on ? "on" : "off";
    if (xPlace[cacheKey]) return xPlace[cacheKey];
    var armorBy = {}, boosterBy = {}, dupeBy = {}, dupeItemBy = {}, passiveBy = {}, elsewhere = {}, superOnly = {};
    function add(map, k, v) { (map[k] = map[k] || []).push(v); }
    ARMOR.forEach(function (a) {
      a.tiedTo = tiedTo(a);
      add(armorBy, a.warbond, a);
      if (on && a.tiedTo) add(dupeBy, a.tiedTo, a);
      var where = on ? (a.tiedTo || (a.warbond !== "superstore" ? a.warbond : "")) : a.warbond;
      if (where) { elsewhere[a.passive] = true; passiveBy[where] = passiveBy[where] || {}; passiveBy[where][a.passive] = true; }
      else superOnly[a.passive] = true;
    });
    if (on) ALL_ITEMS.forEach(function (i) { var t = tiedTo(i); if (t) add(dupeItemBy, t, i); });
    BOOSTERS.forEach(function (b) { add(boosterBy, b.warbond, b); });
    Object.keys(superOnly).forEach(function (n) { if (!elsewhere[n]) { passiveBy.superstore = passiveBy.superstore || {}; passiveBy.superstore[n] = true; } });
    var passivesBy = {};
    Object.keys(passiveBy).forEach(function (k) { passivesBy[k] = PASSIVES.filter(function (p) { return passiveBy[k][p.name]; }); });
    xPlace[cacheKey] = { armor: armorBy, boosters: boosterBy, dupes: dupeBy, dupeItems: dupeItemBy, passives: passivesBy };
    return xPlace[cacheKey];
  }
  function hasExtras(wk) { var p = xPlacement(); return !!((p.armor[wk] || []).length || (p.boosters[wk] || []).length); }

  function xIsOwned(e) { return !!e.alwaysOwned || !!xOwned[e.key]; }   // armor and boosters
  function xPassiveBlocked(a) { var p = PASSIVE_BY_NAME[a.passive]; return !!(p && xBlocked[p.key]); }
  // In the pool: armor = owned, not blocked, passive not blocked; booster = owned and not blocked;
  // passive = not blocked, with at least one armor in the pool.
  function xInPool(e) {
    if (xBlocked[e.key]) return false;
    if (e.kind === "passive") return (ARMOR_OF[e.name] || []).some(xInPool);
    if (e.kind === "armor" && xPassiveBlocked(e)) return false;
    return xIsOwned(e);
  }
  // First visit with these lists (or a browser that saved before they existed): own the armor and boosters of every warbond you
  // own something from (Superstore and event items count as one warbond each), plus everything of a warbond with no weapons.
  function defaultExtraOwned() {
    var has = {}, got = {}, m = {};
    ALL_ITEMS.forEach(function (i) { if (isBase(i)) return; has[i.warbond] = true; if (owned[i.name]) got[i.warbond] = true; });
    ARMOR.concat(BOOSTERS).forEach(function (e) { if (!has[e.warbond] || got[e.warbond]) m[e.key] = true; });
    return m;
  }
  function loadExtras() {
    var o = store.get(XOWN_KEY, null);
    xOwned = {};
    if (o && typeof o === "object" && !Array.isArray(o)) Object.keys(o).forEach(function (k) { if (X_BY_KEY[k] && o[k]) xOwned[k] = true; });
    else { xOwned = defaultExtraOwned(); store.set(XOWN_KEY, xOwned); }
    xBlocked = {};
    var b = store.get(XBLOCK_KEY, []);
    if (Array.isArray(b)) b.forEach(function (k) { if (X_BY_KEY[k]) xBlocked[k] = true; });
  }
  function saveExtras() { store.set(XOWN_KEY, xOwned); store.set(XBLOCK_KEY, Object.keys(xBlocked)); }

  function xSub(e) {
    if (e.kind === "armor") return WEIGHT_LABELS[e.weight] + " · " + e.passive;
    if (e.kind === "booster") return "Booster";
    return "Armor passive";
  }
  // `o.warbond`: the warbond list this row sits in (its name is searchable). `o.dupe`: a Superstore armor listed again under the warbond
  // it came with; it gets the Super Credit icon and is not counted in that warbond's totals.
  function xRow(e, o) {
    o = o || {};
    var nv = h("button", { type: "button", class: "block-btn", "data-x-block": e.key, "aria-pressed": "false",
      title: e.kind === "passive" ? "Block: never roll this passive, or any armor that carries it" : "Block: never roll this " + e.kind }, "Block");
    nv.addEventListener("click", function () { if (xBlocked[e.key]) delete xBlocked[e.key]; else xBlocked[e.key] = true; onGearChange(); });
    var sub = h("span", { class: "tr-type" }, xSub(e)), main;
    var name = h("span", { class: "tr-name" }, e.name);
    if (o.dupe) name.appendChild(h("span", { class: "x-sc", title: "Also sold in the Superstore" }, warbondIcon("superstore")));
    if (e.kind === "passive") {
      main = h("div", { class: "gear-main x-static" }, gearThumb(e), name, sub);
    } else {
      var cb = h("input", { type: "checkbox", "data-x-item": e.key, "aria-label": "I own " + e.name });
      if (e.alwaysOwned) { cb.disabled = true; cb.title = "Starting armor is always owned"; }
      cb.addEventListener("change", function () { if (cb.checked) xOwned[e.key] = true; else delete xOwned[e.key]; onGearChange(); });
      main = h("label", { class: "gear-main" }, cb, gearThumb(e), name, sub);
    }
    var wb = o.warbond || e.warbond;
    var hay = [e.name, e.passive || "", e.kind === "passive" ? "armor passive" : e.kind, warbondName[wb] || "", wb || ""].join(" ").toLowerCase();
    var row = h("div", { class: "gear-row x-row" + (o.dupe ? " x-dupe" : ""), "data-search": hay, "data-x-key": e.key }, main, nv);
    (xRowList[e.key] = xRowList[e.key] || []).push(row);
    if (!o.dupe && !xRows[e.key]) xRows[e.key] = row;
    return row;
  }
  // Header with Own / Block buttons and the "in your pool / total" count. `o`: label, items, body, ownable, fixedText.
  function xHeader(o) {
    var items = o.items, tools = [];
    function toolBtn(label, attr, title, fn) {
      var attrs = { type: "button", class: "ctrl-btn", title: title };
      attrs[attr] = o.id;
      var btn = h("button", attrs, label);
      btn.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
      return btn;
    }
    if (o.ownable) tools.push(toolBtn("Own All", "data-x-all", "Own everything in this list", function () { setOwned(items, true, o.body); }),
      toolBtn("Own None", "data-x-none", "Own nothing in this list", function () { setOwned(items, false, o.body); }));
    else if (o.fixedText) tools.push(h("span", { class: "wb-fixed" }, o.fixedText));
    tools.push(toolBtn("Block All", "data-x-block-all", "Block everything in this list", function () { setBlocked(items, true, o.body); }),
      toolBtn("Block None", "data-x-block-none", "Unblock everything in this list", function () { setBlocked(items, false, o.body); }));
    var count = h("span", { class: "wb-count", "data-total": String(items.length) }, h("span", { class: "pool-count" }, "0"), " / " + items.length);
    var header = h("div", { class: "wb-header" }, h("span", { class: "wb-name" }, o.label), h("span", { class: "wb-tools" }, tools), count);
    header.addEventListener("click", function () { o.body.classList.toggle("open"); });
    xCounters.push(function () {
      var n = items.filter(xInPool).length;
      count.querySelector(".pool-count").textContent = n;
      count.title = n + " in your pool · " + items.length + " in this list";
    });
    return header;
  }
  // A collapsible sub-list inside a warbond's list (the Superstore's Light / Medium / Heavy armor menus).
  function xBlock(id, label, items, o) {
    var rows = items.map(function (e) { return xRow(e, { warbond: o.warbond }); });
    var body = h("div", { class: "wb-items wb-cols" + (o.open ? " open" : "") }, rows);
    return h("div", { class: "wb-block x-sub-block", "data-x-block-id": id },
      xHeader({ id: id, label: label, items: items, body: body, ownable: true }), body);
  }
  function xWeightMenus(wk, list) {
    return ["light", "medium", "heavy"].map(function (wt) {
      var part = list.filter(function (a) { return a.weight === wt; });
      return part.length ? xBlock("armor_" + wk + "_" + wt, WEIGHT_LABELS[wt] + " armor", part, { warbond: wk }) : null;
    }).filter(Boolean);
  }
  // The Superstore has so many armors that its list is split into collapsed Light / Medium / Heavy menus.
  var WEIGHT_SPLIT = { superstore: true };
  function refreshExtras() {
    Object.keys(xRowList).forEach(function (k) {
      var e = X_BY_KEY[k], isBl = !!xBlocked[k];
      xRowList[k].forEach(function (row) {
        row.classList.toggle("is-blocked", isBl);
        row.classList.toggle("passive-blocked", e.kind === "armor" && xPassiveBlocked(e));
        var cb = row.querySelector("input[data-x-item]");
        if (cb) cb.checked = xIsOwned(e);
        row.querySelector(".block-btn").setAttribute("aria-pressed", isBl ? "true" : "false");
        if (e.kind === "passive") {
          var arms = ARMOR_OF[e.name] || [];
          var n = arms.filter(xInPool).length;
          row.querySelector(".tr-type").textContent = n + " of " + arms.length + " armor in your pool";
          row.classList.toggle("passive-live", n > 0 && !isBl);   // green name while at least one owned, unblocked armor carries it
        }
      });
    });
    xCounters.forEach(function (fn) { fn(); });
  }

  // ---------------------------------------------------------------------------
  // My Gear tab
  // ---------------------------------------------------------------------------
  // Warbonds that are shown together under one collapsible header. The members keep their full names in the data
  // (so the Requisition pill, search and everything else are unchanged); only the My Gear titles drop the prefix.
  var WARBOND_GROUPS = [
    { name: "Requisition", iconKey: "req_p", keys: ["req_p", "req_o", "req_h", "req_b", "req_e", "req_r"], strip: /^Requisition:\s*/ },
  ];

  var facBulkRefreshers = [];   // one per header: redraws its three faction ticks
  function bulkFaction(items, f, on) {
    var k = FAC_KEYS.indexOf(f);
    shownOnly(items).forEach(function (i) { var flags = facFlags(i.factions); flags[k] = on; setItemFactions(i, flags); });
    onFactionEdit();
  }

  // A warbond's (or group's) header: title, bulk buttons, and the "pool / total" count. Clicking it opens or closes `body`.
  function makeHeader(o) {
    var items = o.items, tools = [];
    var gearItems = items.filter(function (i) { return !i.kind; });   // armor and boosters have no faction lists
    function toolBtn(label, attr, title, fn) {
      var attrs = { type: "button", class: "ctrl-btn", title: title };
      attrs[attr] = o.key;
      var btn = h("button", attrs, label);
      btn.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
      return btn;
    }
    if (o.fixedOwned) {
      tools.push(h("span", { class: "wb-fixed" }, "always owned"));
    } else {
      tools.push(
        toolBtn("Own All", "data-all", "Own every item in this " + o.noun, function () { setOwned(items, true, o.body); }),
        toolBtn("Own None", "data-none", "Own nothing in this " + o.noun, function () { setOwned(items, false, o.body); }));
    }
    tools.push(
      toolBtn("Block All", "data-block-all", "Block every item in this " + o.noun, function () { setBlocked(items, true, o.body); }),
      toolBtn("Block None", "data-block-none", "Unblock every item in this " + o.noun, function () { setBlocked(items, false, o.body); }));
    // Edit-factions ticks for the whole warbond (only visible while "Edit factions" is on): ticked = every item shown has that
    // faction, dash = some do. Clicking sets it for every item shown (the search filter applies, like the other bulk buttons).
    var bulkBoxes = FAC_KEYS.map(function (f) {
      var fb = h("input", { type: "checkbox", "data-fac-bulk": o.key + ":" + f, "aria-label": FACTION_ADJECTIVE[f] + ": every item shown in this " + o.noun });
      fb.addEventListener("click", function (e) { e.stopPropagation(); });
      fb.addEventListener("change", function () { bulkFaction(gearItems, f, fb.checked); });
      return fb;
    });
    var bulkSet = h("span", { class: "fac-set fac-bulk", title: "Edit factions for every item shown in this " + o.noun },
      FAC_KEYS.map(function (f, k) {
        var lab = h("label", { class: "fac-chk fac-" + f, title: FACTION_ADJECTIVE[f] + " for every item shown in this " + o.noun }, bulkBoxes[k], facIcon(f, FAC_LETTER[f]));
        lab.addEventListener("click", function (e) { e.stopPropagation(); });
        return lab;
      }));
    facBulkRefreshers.push(function () {
      var shown = shownOnly(gearItems);
      FAC_KEYS.forEach(function (f, k) {
        var n = shown.filter(function (i) { return facFlags(i.factions)[k]; }).length;
        bulkBoxes[k].disabled = shown.length === 0;
        bulkBoxes[k].checked = shown.length > 0 && n === shown.length;
        bulkBoxes[k].indeterminate = n > 0 && n < shown.length;
      });
    });
    var header = h("div", { class: "wb-header" },
      h("span", { class: "wb-name" }, o.icon, o.label),
      h("span", { class: "wb-tools" }, tools),
      bulkSet,
      // "pool / total", or "blocked / pool / total" once something owned is blocked
      h("span", { class: "wb-count", "data-total": String(items.length) },
        h("span", { class: "blocked-part", hidden: true }, h("span", { class: "blocked-count" }, "0"), " / "),
        h("span", { class: "pool-count" }, "0"), h("span", { class: "total-part" }, " / " + items.length)));
    header.addEventListener("click", function () { o.body.classList.toggle("open"); });
    return header;
  }

  // One weapon / stratagem row. `dupe`: a Superstore item listed again under the warbond it came with (same item, Super Credit icon).
  function gearRowFor(item, w, dupe, base) {
      var cb = h("input", { type: "checkbox", "data-item": item.name, "aria-label": "I own " + item.name });
      if (base || item.alwaysOwned) { cb.disabled = true; cb.title = "Base Game gear is always owned"; }
      cb.addEventListener("change", function () {
        if (cb.checked) owned[item.name] = true; else delete owned[item.name];
        onGearChange();
      });
      var nv = h("button", { type: "button", class: "block-btn", "data-block": item.name, "aria-pressed": "false",
        title: "Block: never roll this item" }, "Block");
      nv.addEventListener("click", function () {
        if (blocked[item.name]) delete blocked[item.name]; else blocked[item.name] = true;
        onGearChange();
      });
      // Edit-factions controls (only visible while "Edit factions" is on): T / A / I ticks and a revert button.
      var facBoxes = FAC_KEYS.map(function (f) {
        var fb = h("input", { type: "checkbox", "data-fac": f, "data-fac-item": item.name,
          "aria-label": FACTION_ADJECTIVE[f] + ": " + item.name });
        fb.addEventListener("change", function () {
          setItemFactions(item, facBoxes.map(function (b) { return b.checked; }));
          onFactionEdit();
        });
        return fb;
      });
      var revert = h("button", { type: "button", class: "fac-revert", "data-fac-revert": item.name, hidden: true,
        title: "Back to the default factions", "aria-label": "Reset factions for " + item.name }, "\u21BA");
      revert.addEventListener("click", function () { resetFactions([item]); });
      var facSet = h("span", { class: "fac-set" },
        FAC_KEYS.map(function (f, k) {
          return h("label", { class: "fac-chk fac-" + f, title: FACTION_ADJECTIVE[f] },
            facBoxes[k], facIcon(f, FAC_LETTER[f]));
        }), revert);
      var name = h("span", { class: "tr-name" }, item.name);
      if (dupe) name.appendChild(h("span", { class: "x-sc", title: "Also sold in the Superstore" }, warbondIcon("superstore")));
      var row = h("div", { class: "gear-row" + (dupe ? " x-dupe gear-dupe" : ""), "data-search": [item.name].concat(item.nicknames || [], [w.name, w.key]).join(" ").toLowerCase() },
        h("label", { class: "gear-main" }, cb, gearThumb(item),
          name,
          h("span", { class: "tr-type" }, TYPE_LABELS[item.cat] || WEAPON_CAT_LABELS[item.cat] || item.cat)),
        facSet, nv);
      (gearRowList[item.name] = gearRowList[item.name] || []).push(row);
      if (!dupe) gearRows[item.name] = row;
      return row;
  }

  function makeBlock(w, label, withIcon) {
    // Items with a menu_order come first, in that order (the game's own menu order); the rest keep file order.
    var items = ALL_ITEMS.filter(function (i) { return i.warbond === w.key; })
      .map(function (i, k) { return { i: i, k: k }; })
      .sort(function (x, y) {
        var a = x.i.menuOrder == null ? 1e9 : x.i.menuOrder, b = y.i.menuOrder == null ? 1e9 : y.i.menuOrder;
        return a - b || x.k - y.k;
      }).map(function (x) { return x.i; });
    var base = w.key === "base";
    var rows = items.map(function (item) { return gearRowFor(item, w, false, base); });
    // Armor, boosters and passives share the list (see xPlacement). The header's totals and bulk buttons cover the weapons, stratagems,
    // armor and boosters in this list, the Superstore armor listed here included, but never the passives.
    var place = xPlacement(), armor = place.armor[w.key] || [], boosters = place.boosters[w.key] || [];
    var extraRows = [];
    if (WEIGHT_SPLIT[w.key]) extraRows = extraRows.concat(xWeightMenus(w.key, armor));
    else extraRows = extraRows.concat(armor.map(function (a) { return xRow(a, { warbond: w.key }); }));
    var dupes = place.dupes[w.key] || [], dupeItems = place.dupeItems[w.key] || [];
    extraRows = extraRows.concat(boosters.map(function (b) { return xRow(b, { warbond: w.key }); }),
      dupeItems.map(function (i) { return gearRowFor(i, w, true, false); }),
      dupes.map(function (a) { return xRow(a, { warbond: w.key, dupe: true }); }),
      (place.passives[w.key] || []).map(function (p) { return xRow(p, { warbond: w.key }); }));
    // Order: weapons / stratagems, armor (the Superstore: its three menus), boosters, the Superstore weapons and armor that came with this warbond, then the passives.
    var body = h("div", { class: "wb-items wb-cols" }, rows.concat(extraRows));
    var header = makeHeader({ key: w.key, label: label, icon: withIcon ? warbondIcon(w.key) : null, items: items.concat(armor, boosters, dupeItems, dupes), body: body,
      fixedOwned: base, noun: "warbond" });
    return h("div", { class: "wb-block", "data-wb": w.key }, header, body);
  }

  // One header (with its own Own / Block buttons and count) over several warbond blocks.
  function makeGroup(g, members) {
    var items = ALL_ITEMS.filter(function (i) { return g.keys.indexOf(i.warbond) !== -1; });
    var body = h("div", { class: "wb-items wb-group-body" },
      members.map(function (w) { return makeBlock(w, w.name.replace(g.strip, ""), false); }));
    var header = makeHeader({ key: "group_" + g.name.toLowerCase(), label: g.name, icon: warbondIcon(g.iconKey), items: items, body: body,
      fixedOwned: false, noun: g.name + " group" });
    return h("div", { class: "wb-block wb-group" }, header, body);
  }

  function buildGear() {
    var list = $("gear-list");
    list.textContent = "";
    facBulkRefreshers = [];
    xRows = {}; xRowList = {}; xCounters = []; gearRows = {}; gearRowList = {};
    var done = {};
    function listed(k) { return ALL_ITEMS.some(function (i) { return i.warbond === k; }) || hasExtras(k); }
    DATA.warbonds.forEach(function (w) {
      if (!listed(w.key)) return;
      var g = WARBOND_GROUPS.filter(function (x) { return x.keys.indexOf(w.key) !== -1; })[0];
      if (!g) { list.appendChild(makeBlock(w, w.name, true)); return; }
      if (done[g.name]) return; // the group goes where its first member is
      done[g.name] = true;
      var members = DATA.warbonds.filter(function (x) {
        return g.keys.indexOf(x.key) !== -1 && listed(x.key);
      });
      list.appendChild(makeGroup(g, members));
    });
    refreshGear();
  }

  // While the search box is filtering, every bulk button (per warbond or global) only touches the rows on screen.
  // `scope` (a list's body): an item counts as shown when its row inside that list is, since a duplicated Superstore item has two rows.
  function shownOnly(items, scope) {
    return items.filter(function (i) {
      if (scope) return ((i.kind ? xRowList[i.key] : gearRowList[i.name]) || []).some(function (r) { return !r.hidden && scope.contains(r); });
      var r = i.kind ? xRows[i.key] : gearRows[i.name];
      return r && !r.hidden;
    });
  }
  function gearFiltered() { return $("gear-search").value.trim() !== ""; }
  function setOwned(items, on, scope) {
    shownOnly(items, scope).forEach(function (i) {
      if (i.kind) { if (i.kind === "passive" || i.alwaysOwned) return; if (on) xOwned[i.key] = true; else delete xOwned[i.key]; return; }
      if (isBase(i)) return;
      if (on) owned[i.name] = true; else delete owned[i.name];
    });
    onGearChange();
  }
  function setBlocked(items, on, scope) {
    shownOnly(items, scope).forEach(function (i) {
      var map = i.kind ? xBlocked : blocked, key = i.kind ? i.key : i.name;
      if (on) map[key] = true; else delete map[key];
    });
    onGearChange();
  }
  function onGearChange() { saveGear(); refreshGear(); }

  // The "Superstore items in warbonds" switch: lists are rebuilt (rows move), keeping the lists you had open and the search text.
  function rebuildGear() {
    var open = {};
    document.querySelectorAll("#gear-list .wb-block").forEach(function (b) {
      var body = b.querySelector(":scope > .wb-items");
      var key = b.getAttribute("data-wb") || b.getAttribute("data-x-block-id") || b.querySelector(":scope > .wb-header .wb-name").textContent;
      if (body && body.classList.contains("open")) open[key] = true;
    });
    buildGear();
    document.querySelectorAll("#gear-list .wb-block").forEach(function (b) {
      var body = b.querySelector(":scope > .wb-items");
      var key = b.getAttribute("data-wb") || b.getAttribute("data-x-block-id") || b.querySelector(":scope > .wb-header .wb-name").textContent;
      if (body) body.classList.toggle("open", !!open[key]);
    });
    filterGear();
    updateFacTools();
  }

  // The "Blocked items" list at the bottom of My Gear: every blocked item in one place, with an Unblock button. Hidden when empty.
  function updateBlockedSection() {
    var items = ALL_ITEMS.filter(function (i) { return blocked[i.name]; });
    var xs = ARMOR.concat(PASSIVES, BOOSTERS).filter(function (e) { return xBlocked[e.key]; });
    var sec = $("blocked-section");
    sec.hidden = items.length + xs.length === 0;
    $("blocked-count").textContent = items.length + xs.length ? "(" + (items.length + xs.length) + ")" : "";
    var list = $("blocked-list");
    list.textContent = "";
    // `own` = [checked, disabled, title, onchange]: owned / not owned can be changed here too (the same switch as the checkbox in the list above).
    function blockedRow(thumbFor, name, type, unblockAttr, onUnblock, isOwnedNow, locked, onOwn) {
      var btn = h("button", { type: "button", class: "block-btn unblock-btn", "aria-pressed": "true", title: "Unblock: allow this to roll again" }, "Unblock");
      btn.setAttribute(unblockAttr[0], unblockAttr[1]);
      btn.addEventListener("click", onUnblock);
      var own = h("input", { type: "checkbox", "aria-label": "I own " + name });
      own.checked = isOwnedNow;
      if (locked) { own.disabled = true; own.title = "Starting gear is always owned"; }
      own.addEventListener("change", function () { onOwn(own.checked); onGearChange(); });
      own.setAttribute(unblockAttr[0] === "data-unblock" ? "data-blocked-owned" : "data-x-blocked-owned", unblockAttr[1]);
      return h("div", { class: "blocked-row" },
        h("label", { class: "blocked-own", title: "Mark as owned or not owned" }, own, " Owned"),
        thumbFor, h("span", { class: "tr-name" }, name), h("span", { class: "tr-type" }, type), btn);
    }
    items.forEach(function (item) {
      list.appendChild(blockedRow(gearThumb(item), item.name, warbondName[item.warbond] || item.warbond, ["data-unblock", item.name],
        function () { delete blocked[item.name]; onGearChange(); }, isOwned(item), isBase(item),
        function (on) { if (on) owned[item.name] = true; else delete owned[item.name]; }));
    });
    xs.forEach(function (e) {
      var passive = e.kind === "passive";
      var row = blockedRow(gearThumb(e), e.name, xSub(e), ["data-x-unblock", e.key],
        function () { delete xBlocked[e.key]; onGearChange(); }, passive ? true : xIsOwned(e), passive || !!e.alwaysOwned,
        function (on) { if (on) xOwned[e.key] = true; else delete xOwned[e.key]; });
      if (passive) row.querySelector(".blocked-own").style.visibility = "hidden";
      list.appendChild(row);
    });
  }

  // Make the checkboxes, block buttons, counts and the randomizer's pool line match the model.
  function refreshGear() {
    facBulkRefreshers.forEach(function (fn) { fn(); });
    var byName = {};
    ALL_ITEMS.forEach(function (i) { byName[i.name] = i; });
    document.querySelectorAll("#gear-list .gear-row:not(.x-row)").forEach(function (row) {
      var cb = row.querySelector("input[data-item]");
      var item = byName[cb.getAttribute("data-item")];
      cb.checked = isOwned(item);
      var isBlocked = !!blocked[item.name];
      // Red strike-through only for gear you own but have blocked (an unowned item is out of the pool anyway).
      row.classList.toggle("is-blocked", isBlocked && isOwned(item));
      row.querySelector(".block-btn").setAttribute("aria-pressed", isBlocked ? "true" : "false");
      var flags = facFlags(item.factions);
      row.querySelectorAll("input[data-fac]").forEach(function (fb, k) { fb.checked = flags[k]; });
      row.classList.toggle("fac-custom", isCustomised(item));
      row.querySelector(".fac-revert").hidden = !isCustomised(item);
    });
    document.querySelectorAll("#gear-list .wb-block:not(.x-sub-block)").forEach(function (block) {
      var rows = Array.prototype.slice.call(block.querySelectorAll(".gear-row"));
      var pool = 0, lost = 0;
      rows.forEach(function (row) {
        if (row.classList.contains("x-row")) {   // armor and boosters count (a duplicated Superstore armor in both lists); passives never
          var e = X_BY_KEY[row.getAttribute("data-x-key")];
          if (e.kind === "passive") return;
          if (xInPool(e)) pool++; else if (xIsOwned(e) && xBlocked[e.key]) lost++;
          return;
        }
        var item = byName[row.querySelector("input[data-item]").getAttribute("data-item")];
        if (inPool(item)) pool++; else if (isOwned(item) && blocked[item.name]) lost++;
      });
      var count = block.querySelector(".wb-count");
      count.querySelector(".pool-count").textContent = pool;
      count.querySelector(".blocked-count").textContent = lost;
      count.querySelector(".blocked-part").hidden = lost === 0;
      count.title = lost + " blocked · " + pool + " in your pool · " + count.getAttribute("data-total") + " in this warbond";
    });
    var st = poolStats();
    $("grand-total").textContent = st.owned + " / " + st.total + " items owned";
    $("gear-detail").textContent = "Rolling from " + st.pool + (st.blocked ? " (" + st.blocked + " blocked)" : "");
    refreshExtras();
    updateFacTools();
    updateBlockedSection();
    updatePoolLine();
    if (lastRun) lastRun.entries.forEach(redraw);   // the NOT OWNED / BLOCKED markers follow My Gear
  }

  // ---- Edit factions: switch, count and the two bulk buttons ----
  // Both bulk buttons act on the items shown (the search filter applies, like the other bulk buttons) and need a
  // second click within 4 seconds, so a stray click can't overwrite your edits.
  var armed = null;   // { which: "reset" | "all", timer }
  function disarm() { if (armed) { clearTimeout(armed.timer); armed = null; } }
  function allTicked(item) { return facFlags(item.factions).every(Boolean); }
  function resetScope() { return shownOnly(ALL_ITEMS).filter(isCustomised); }
  function allScope() { return shownOnly(ALL_ITEMS).filter(function (i) { return !allTicked(i); }); }
  function updateFacTools() {
    var on = $("edit-factions").checked;
    $("view-gear").classList.toggle("edit-factions", on);
    $("fac-tools").hidden = !on;
    if (!on) { disarm(); return; }
    var total = customisedCount();
    var filtered = gearFiltered();
    $("fac-count").textContent = total ? total + " item" + (total === 1 ? "" : "s") + " edited" : "No edits: everything is on the default factions";
    function label(btn, which, scope, idle, idleShown) {
      btn.disabled = scope === 0;
      if (armed && armed.which === which) { btn.textContent = "Click again to " + (which === "reset" ? "reset " : "enable ") + scope; return; }
      btn.textContent = (filtered ? idleShown : idle) + (scope ? " (" + scope + ")" : "");
    }
    label($("fac-reset"), "reset", resetScope().length, "Reset to defaults", "Reset shown to defaults");
    label($("fac-all"), "all", allScope().length, "Enable for all factions", "Enable shown for all factions");
  }
  function onBulkFactionClick(which) {
    var scope = which === "reset" ? resetScope() : allScope();
    if (!scope.length) return;
    if (!armed || armed.which !== which) {
      disarm();
      armed = { which: which, timer: setTimeout(function () { armed = null; updateFacTools(); }, 4000) };
      updateFacTools();
      return;
    }
    disarm();
    if (which === "reset") { resetFactions(ALL_ITEMS); return; }
    scope.forEach(function (i) { setItemFactions(i, [true, true, true]); });
    onFactionEdit();
  }

  // Search: every word must appear in the item's name, a nickname, or its warbond's name/key
  // ("scope of authority" lists that whole warbond; "eagle hangar" lists the Hangar's Eagles).
  function filterGear() {
    var words = $("gear-search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    document.querySelectorAll("#gear-list .gear-row").forEach(function (row) {
      var hay = row.getAttribute("data-search");
      var match = words.every(function (w) { return hay.indexOf(w) !== -1; });
      row.hidden = !match;
      if (match) shown++;
    });
    // Blocks include the group blocks and the warbond blocks inside them: hide any with no visible row, and open
    // the ones that match while a search is active.
    document.querySelectorAll("#gear-list .wb-block").forEach(function (block) {
      var any = !!block.querySelector(".gear-row:not([hidden])");
      block.hidden = !any;
      if (words.length && any) block.querySelector(".wb-items").classList.add("open");
    });
    var note = $("gear-filter-note");
    note.hidden = !words.length;
    note.textContent = words.length
      ? "Search active: the Own / Block buttons only apply to the " + shown + " item" + (shown === 1 ? "" : "s") + " shown."
      : "";
  }

  // ---- Export / import of your data ----
  // One small JSON file with everything saved in this browser: owned and blocked items, faction edits (all by permanent item id) and
  // the randomizer settings (faction, rules, odds rules). Importing replaces what is saved here; anything in the file that
  // doesn't make sense (an unknown id, a rule that can't be built) is skipped by the same loaders the page uses on every visit.
  var EXPORT_APP = "hd2-slopinator", EXPORT_VERSION = 1, MAX_IMPORT_BYTES = 2000000;
  function dataMessage(text, bad) {
    var el = $("data-msg");
    el.textContent = text;
    el.classList.toggle("bad", !!bad);
  }
  function exportJson() {
    return JSON.stringify({
      app: EXPORT_APP, version: EXPORT_VERSION, exported: new Date().toISOString(),
      owned: byId(owned), blocked: Object.keys(byId(blocked)), factions: byId(facOverrides), settings: settingsObject(),
      extras: { owned: Object.keys(xOwned), blocked: Object.keys(xBlocked) },
    }, null, 1);
  }
  function exportData() {
    var url;
    try {
      url = URL.createObjectURL(new Blob([exportJson()], { type: "application/json" }));
      var a = h("a", { href: url, download: "hd2-slopinator-" + new Date().toISOString().slice(0, 10) + ".json" });
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 2000);
      dataMessage("Exported. Import the file on another browser or device to bring your gear, faction edits and rules with you.");
    } catch (e) {
      dataMessage("Couldn't create the file in this browser.", true);
    }
  }
  function plainObject(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function reloadSaved() {
    state.requirements = {}; state.disabledRules = {}; state.customRules = []; state.weights = [];
    loadSettings(); applyFactionTheme();
    loadGear(); loadFactions();
    renderRequireChips(); updateLockSummary(); buildGear(); filterGear(); updateFacTools(); updatePoolLine();
  }
  function importData(text) {
    var d;
    try { d = JSON.parse(text); } catch (e) { dataMessage("That file isn't valid JSON, so nothing was changed.", true); return; }
    if (!plainObject(d) || d.app !== EXPORT_APP) { dataMessage("That doesn't look like a file exported from this tool, so nothing was changed.", true); return; }
    if (typeof d.version !== "number" || d.version > EXPORT_VERSION) { dataMessage("That file is from a newer version of the tool. Nothing was changed.", true); return; }
    if (!confirm("Replace the gear, faction edits and rules saved in this browser with the ones in the file?")) { dataMessage("Import cancelled."); return; }
    if (plainObject(d.owned)) store.set(TRACKER_KEY, d.owned);
    if (Array.isArray(d.blocked)) store.set(BLOCK_KEY, d.blocked.filter(function (k) { return typeof k === "string" || typeof k === "number"; }).slice(0, 1000));
    if (plainObject(d.extras)) {
      if (Array.isArray(d.extras.owned)) {
        var om = {};
        d.extras.owned.forEach(function (k) { if (typeof k === "string" && X_BY_KEY[k]) om[k] = true; });
        store.set(XOWN_KEY, om);
      }
      if (Array.isArray(d.extras.blocked)) store.set(XBLOCK_KEY, d.extras.blocked.filter(function (k) { return typeof k === "string" && X_BY_KEY[k]; }).slice(0, 1000));
    } else { store.remove(XOWN_KEY); store.remove(XBLOCK_KEY); }   // an older file: work out the armor and boosters from the gear
    if (plainObject(d.factions)) store.set(FACTIONS_KEY, d.factions);
    if (plainObject(d.settings)) store.set(SETTINGS_KEY, d.settings);
    reloadSaved();
    var edits = Object.keys(facOverrides).length;
    dataMessage("Imported: " + Object.keys(owned).length + " owned items, " + Object.keys(blocked).length + " blocked, " + edits + " faction edit" + (edits === 1 ? "" : "s") +
      ", and your rules and faction.");
  }
  function readImportFile(file) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) { dataMessage("That file is too big to be one of ours, so nothing was changed.", true); return; }
    var reader = new FileReader();
    reader.onload = function () { importData(String(reader.result || "")); };
    reader.onerror = function () { dataMessage("Couldn't read that file.", true); };
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------------------
  // Wire everything up
  // ---------------------------------------------------------------------------
  function init() {
    fillDatalist("dl-primary", engine.pools.primaries);
    fillDatalist("dl-secondary", engine.pools.secondaries);
    fillDatalist("dl-throwable", engine.pools.throwables);
    fillDatalist("dl-strat", engine.pools.strategems);
    fillDatalist("dl-passive", PASSIVES.filter(function (x) { return x.factions.indexOf("none") === -1; }));
    fillDatalist("dl-booster", BOOSTERS.filter(function (x) { return x.factions.indexOf("none") === -1; }));

    buildLockGrid();
    loadSettings();
    applyFactionTheme();
    // Faction emblems on the faction buttons and in the Edit factions legend.
    FAC_KEYS.concat(["any"]).forEach(function (f) {
      var radio = document.querySelector('input[name="faction"][value="' + f + '"]');
      if (radio && radio.nextElementSibling) radio.nextElementSibling.insertBefore(facIcon(f), radio.nextElementSibling.firstChild);
    });
    document.querySelectorAll("#fac-tools [data-fac-legend]").forEach(function (el) {
      el.insertBefore(facIcon(el.getAttribute("data-fac-legend"), FAC_LETTER[el.getAttribute("data-fac-legend")]), el.firstChild);
    });
    loadGear();
    loadFactions();
    renderRequireChips();
    updateLockSummary();
    buildGear();

    $("controls").addEventListener("submit", onGenerate);
    window.addEventListener("hashchange", showSharedFromHash);
    showSharedFromHash();
    initRuleBuilder();
    $("presets-reset").addEventListener("click", resetPresets);
    $("use-extras").addEventListener("change", saveSettings);
    $("show-dupes").addEventListener("change", function () { saveSettings(); rebuildGear(); });
    $("even-odds").addEventListener("change", function () {
      if ($("even-odds").checked) delete state.disabledRules.evenOdds; else state.disabledRules.evenOdds = true;
      onRulesChanged();
    });
    $("custom-clear").addEventListener("click", clearCustom);
    $("reset-all").addEventListener("click", resetAll);
    $("pool-edit").addEventListener("click", function () { showView("gear"); });
    document.querySelectorAll('input[name="faction"]').forEach(function (r) { r.addEventListener("change", saveSettings); });

    $("data-export").addEventListener("click", exportData);
    $("data-import").addEventListener("click", function () { $("data-file").click(); });
    $("data-file").addEventListener("change", function () { readImportFile($("data-file").files[0]); $("data-file").value = ""; });
    $("gear-search").addEventListener("input", function () { filterGear(); updateFacTools(); facBulkRefreshers.forEach(function (fn) { fn(); }); });
    $("edit-factions").addEventListener("change", updateFacTools);
    $("fac-reset").addEventListener("click", function () { onBulkFactionClick("reset"); });
    $("fac-all").addEventListener("click", function () { onBulkFactionClick("all"); });
    $("gear-expand").addEventListener("click", function () {
      document.querySelectorAll("#gear-list .wb-items").forEach(function (el) { el.classList.add("open"); });
    });
    $("gear-collapse").addEventListener("click", function () {
      document.querySelectorAll("#gear-list .wb-items").forEach(function (el) { el.classList.remove("open"); });
    });
    $("gear-select-all").addEventListener("click", function () { setOwned(ALL_ITEMS.concat(ARMOR, BOOSTERS), true); });
    $("gear-unblock-all").addEventListener("click", function () { setBlocked(ALL_ITEMS.concat(ARMOR, PASSIVES, BOOSTERS), false); });
    $("gear-clear").addEventListener("click", function () {
      if (confirm("Mark " + (gearFiltered() ? "the items shown" : "everything except Base Game gear") + " as not owned?")) setOwned(ALL_ITEMS.concat(ARMOR, BOOSTERS), false);
    });
  }

  init();
})();
