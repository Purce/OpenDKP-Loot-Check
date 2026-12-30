# OpenDKP Loot Check

Shows, right on the OpenDKP bidding page, how good an auctioned item is for **your** classes:
its RaidLoot stats, its rank for your class/slot/expansion ("#2 · R4" = 2nd best, from a Raid Tier 4
event), whether your class can use it at all, the best HoT armor Remnant per slot with its tier
("★ Wrist R3/4"), and which spell level a Dream Fragment is for ("L88 Rk3"). Saves the copy-paste
between OpenDKP and RaidLoot.

It's about 600 lines of plain, readable JavaScript in one file: no frameworks, no minifying,
no tracking. You can read all of it before you install it.

## What it does and doesn't do

**Does**
- On `*.opendkp.com` pages, reads auction item names already shown on the page and adds a
  🔍 button and a side panel.
- Looks those names up on **raidloot.com** (normal page requests, the same ones your browser makes
  when you search there). Item icons load from `cdn.raidloot.com`.
- Follows OpenDKP's *Character* dropdown so rankings use the class of the character you're bidding as.
  It learns each of **your** characters' classes when you open their OpenDKP character page (or you pick
  it in the panel). Names and classes are saved only in your browser.
- Ranks an item that fits several slots (e.g. Ear and Fingers) in each slot; the badge shows the best one.
- Finds items RaidLoot spells slightly differently ("Mask of Judgment" / "Mask of Judgement"), marked **≈** with the
  matched name in the tooltip and panel.
- Keeps characters, classes, sorts and era **separately for each OpenDKP site** (`<guild>.opendkp.com`), so you can
  raid with the same character name on two servers in different eras. On a guild's site for the first time, pick the
  **Era** (and class) at the top of the panel, or click **Save** if they're already right.
- Saves your panel settings (character classes, sort order per class, expansion) and the last 3 days of item
  verdicts (rank / can't use, per class) in the browser's local storage, so reloads don't re-query RaidLoot.

**Doesn't**
- Read or send your OpenDKP login, cookies, DKP, characters or bids. It never talks to the OpenDKP server.
- Send anything anywhere except raidloot.com. The only thing it sends there is the
  item name and your class/slot/expansion filter, inside the RaidLoot search URL.
- Send cookies to RaidLoot (`credentials: 'omit'`), run remote code, or update itself
  from anywhere other than Firefox's normal add-on updates.

**Where to check this in the code**
- `background.js` (20 lines): the only code that makes network requests; it refuses anything that isn't `https://raidloot.com`.
- `opendkp-raidloot-rank.user.js`: everything else (the panel, parsing, ranking rules).
- `content-prefix.js`: about 20 lines that connect the script to the browser's storage and to `background.js`.

## Turning it off
Click **⏻** in the panel header (or the add-on's toolbar button, or Tampermonkey's menu → *Loot check: turn on / off*).
All badges disappear, lookups stop and OpenDKP looks exactly as normal; a small faded **⚖ off** tab at the top right
turns it back on. The setting is remembered.

## Permissions (manifest.json)
| Permission | Why |
|---|---|
| `https://*.opendkp.com/*` | show the panel on OpenDKP pages |
| `https://raidloot.com/*`, `https://www.raidloot.com/*` | look items up |
| `storage` | remember your settings |

## Ways to use it (pick the one you trust most)

1. **Signed add-on from Releases (easiest).** Download `OpenDKP-Loot-Check-signed.xpi` from the
   [Releases page](../../releases) and open it in Firefox. GitHub builds it from this source, and
   Mozilla signs it (unlisted: it isn't on the add-on store). You can check it against the source
   with `./verify.sh` (see 5).
2. **Userscript (no add-on at all).** Install Tampermonkey or Violentmonkey, then add
   `opendkp-raidloot-rank.user.js`. You can read and edit the script in the manager.
3. **Load it from source in Firefox (no building, no signing).**
   `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → choose `src/manifest.json`.
   It's removed when Firefox restarts. (Normal Firefox refuses to *install* an unsigned `.xpi`. This is
   the way to run one.)
4. **Build and sign your own copy (permanent, fully yours).**
   ```sh
   ADDON_ID=loot-check@your-name ./build.sh      # your own ID, so your Mozilla account can sign it
   npx web-ext sign --source-dir src --channel unlisted \
       --api-key USER:xxxx --api-secret yyyy     # keys: https://addons.mozilla.org/developers/addon/api/key/
   ```
   Mozilla signs it automatically (free; it isn't published on the add-on store). Open the signed
   `.xpi` in Firefox to install it.
5. **Check any release file against this source:**
   ```sh
   ./verify.sh path/to/OpenDKP-Loot-Check-signed.xpi
   ```
   This rebuilds from this source and compares every file. Mozilla's signature (`META-INF/`)
   is ignored; any other difference is listed. The build is reproducible, so the SHA-256 printed by
   `./build.sh` also matches the unsigned release file exactly.

## Publishing a release (maintainer)
One-time: create API keys at https://addons.mozilla.org/developers/addon/api/key/ and add them as
repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`.
Then bump `@version` in the `.user.js`, commit, and push a tag such as `v1.2.1`. The release workflow
builds, signs and publishes. Mozilla only signs each version number once.

Requirements to build: `sh`, `sed`, `zip`, `unzip` (on Windows, use Git Bash or WSL).

## Making changes
Edit `opendkp-raidloot-rank.user.js` (it's both the userscript and the add-on's code), bump its
`@version`, run `./build.sh`. Settings are in the panel's ⚙ menu.

## Being polite to RaidLoot
Lookups happen only for items open in an auction or that you click, at most two at a time with a
pause between, and verdicts are remembered for 3 days. Remnants, Dream Fragments and containers
(crates, boxes, bags) are handled locally with no requests.

## Files
```
opendkp-raidloot-rank.user.js   the code (also usable as a userscript)
content-prefix.js               browser shims for the add-on
background.js → src/            the only network code
manifest.template.json          add-on manifest (build stamps version + ID)
build.sh / verify.sh            reproducible build / check a given .xpi
src/                            built add-on (load this folder directly in Firefox)
```
