# Befehle des Bots

Endnutzer-Sicht: siehe [guide-discord.md#anmeldung](guide-discord.md#anmeldung), [guide-discord.md#übersicht--nachschlagen](guide-discord.md#übersicht--nachschlagen).

## How the Command System Works

`bot.js` `start()` calls `loadCommands()`, which reads every `.js` file from every subfolder of `src/commands/` through the shared loader `src/commands/loader.js` (`loadCommandModules()`). Files directly in `src/commands/` (the loader, `componentRoute.js`) and folders starting with `_` are not modules. **A name used twice throws** at start — before #413 the second file silently replaced the first. Each file must export:

```javascript
module.exports = {
    name: "commandname",       // Must match the slash command name registered in Discord
    description: "...",        // German, shown in Einstellungen → Berechtigungen → Bot-Befehle
    group: "raids",            // a group id from src/config/botCommands.js
    defaultAccess: "admins",   // "everyone" | "admins" | { roles: [roleId, …] }
    data: new SlashCommandBuilder()   // only a slash command / context menu: what Discord registers
        .setName("commandname")
        .setDescription("..."),
    async execute(interaction, client) {
        // ...
    },
};
```

A button, select or modal that belongs to a command declares `accessOf: "<command name>"` instead of `group`/`defaultAccess` and inherits that command's access. A component that only hands the interaction to its logic in `src/services/` is built with `componentRoute({ name, description, accessOf, handler })` from `src/commands/componentRoute.js` (checks first via `guildFor` that it comes from a configured server; `guild: false` skips that, `onGuildError: "update"` answers by replacing the message).

**Commands and components:** a module with `data` is a **command** (slash command or context menu), one without is a **component** — `kindOf()` in `loader.js`. Both sit in `client.commands`, keyed by name resp. customId prefix; the router lets a slash command, context menu or autocomplete reach only a command, a button/select/modal reaches either (the buttons of old overview messages call `update-events` etc.). A few components carry their own `group` because they are the entry point of a flow (`apply`, `event-btn`, `event-join`, `event-signup`, `talk-signup`); `test/commands/loader.test.js` keeps that list explicit.

**Sprache des Bots (Deutsch / Englisch).** Was ein Raider im Discord liest, steht im Code auf Englisch und läuft durch `tr(lang, "English sentence {x}", vars)` (`src/utils/i18n/botText.js`). Für „de“ kommt der deutsche Text aus dem Katalog `src/config/botText/de/<bereich>.js` (`{ "English": "Deutsch" }`, zusammengeführt in `index.js`); der englische Satz ist der Schlüssel, fehlt ein deutscher, bleibt der englische stehen.
- **Welche Sprache** (`src/services/discord/botLanguage.js`): `serverLang(config)` = `config.botLanguage` (Server-Einstellungen → Bot-Auftritt → *Bot-Sprache*, Standard **Deutsch**) für jede **öffentliche** Nachricht, sofern die Kategorie des Events keine eigene Sprache hat (siehe nächster Punkt) — Anmelde-Nachricht, Setup-Nachricht, Talk-Übersicht, Panels, Ankündigung, Discord-Event, öffentliche Event-Seite, Notiz im Orga-Kanal: eine Nachricht im Kanal ist für alle dieselbe. `langOf(userId)` / `langOfInteraction(i)` für alles, was nur **einer** liest (ephemere Antworten, Modals, DMs): die eigene Wahl aus `userPrefsStore` (`/language`, im deutschen Client „sprache“, oder der DE/EN-Schalter im Web-Menü — dieselbe Einstellung), sonst die **Discord-Client-Sprache** (`interaction.locale`: „de…“ wird Deutsch, alles andere Englisch; `bot.js` merkt sie sich bei jeder Interaktion als `clientLang` im `userPrefsStore`, getrennt von `lang` und nur bei Änderung geschrieben, damit DMs und Erinnerungen ohne Klick ebenfalls folgen; `langOfInteraction` nimmt die Locale der laufenden Interaktion vor der gemerkten), zuletzt die Server-Sprache. `/language` → „Automatisch“ löscht die eigene Wahl. Das Web-Menü bekommt nur die gewählte `lang` (`/api/session`), die erkannte Client-Sprache ändert dort nichts. DMs an viele (`pingDelivery.sendDms`, `deliverUserPing`) nehmen `(lang) => payload` und bauen den Text einmal je Sprache.
- **Sprache pro Kategorie** (`config.categoryLanguage = { [categoryId]: "de" | "en" }`, Einstellungen → Kategorien → Karte → Tab *Anmelde-Nachricht* → „Sprache der Posts“: Wie Server / Deutsch / English): `eventLang(event)` (= `categoryLang(event.categoryId)`, sonst `serverLang`) entscheidet über alles, was ein **Event** öffentlich postet — Anmelde-Nachricht (`eventMessage`), Abwesenheits-Notiz darin, Setup-Nachricht und Ping-Text (`setupMessage`, `setupPing`), Raid-Suche, Raidplan-Link, Ankündigung, Fehlende-Ping und Ping in den Kanal (`missingPing`, `pingDelivery`), Discord-Event, öffentliche Event-Seite, Orga-Notiz (`signupNotes`); das Abwesenheits-Panel einer Kategorie nimmt `categoryLang`. So laufen PuGs auf Englisch neben deutschen Gildenraids. Nur die Talk-Übersicht (mehrere Events in einer Nachricht) bleibt bei der Server-Sprache. Der Store merged die Map, `""` = zurück zur Server-Sprache (fällt heraus). Eine Änderung zeichnet wie ein Wechsel der Server-Sprache alles neu (`languageChange.afterServerLangChange`; der Hash der Anmelde-Nachricht enthält die Sprache, also werden nur betroffene Nachrichten bearbeitet).
- **Deutsche Meldungen der Dienste** (`signupService`, `raiderProfileStore`, `characterNames`, Ab-/Anwesenheit …) bleiben auf Deutsch deutsch; `serviceText(lang, text)` übersetzt sie nur für Englisch über `utils/signup/botEnglish.js` `toEnglish()` (wer dort einen Satz ändert, trägt ihn in `RULES` nach). `signupReply.answer*(text, { lang })` macht das Zeile für Zeile — immer `lang` mitgeben. Spec-/Klassennamen: `specLabel(lang, info)` (`label` deutsch, `labelEn` englisch); ausgeschriebene Daten: `dateLocale(lang)`; Discord-Timestamps lokalisiert Discord selbst.
- **Sprachwechsel des Servers** (`src/services/discord/languageChange.js`, von `PATCH /api/settings` angestoßen, nicht abgewartet): Panels neu zeichnen, die Anmelde-Nachrichten (die Sprache steckt im `payloadHash`, der Sweep zeichnet jede neu), die Talk-Übersicht (ebenso im Hash) und die geposteten Setup-Nachrichten (`refreshSetupMessages`). **Nach einem Deploy** zeichnen sich Anmelde-Nachrichten und Talk-Übersicht über ihren Hash selbst neu; die Panels merken sich dafür ebenfalls einen Fingerabdruck (`hash` im `availabilityStore`), und der Job `availabilityPanels` (`startPanelRefresh`, eine Minute nach dem Start) zeichnet jedes Panel neu, dessen Text oder Knöpfe sich geändert haben. Vorher blieben die vor #586 geposteten Panels englisch, bis jemand die Sprache umstellte.
- **Wächter:** `test/config/botText/de.test.js` sucht jedes `tr(…, "…")` in `src/` und verlangt einen deutschen Text, verbietet unbenutzte Einträge und abweichende Platzhalter; derselbe englische Satz mit zwei deutschen Texten lässt `index.js` abbrechen. Ein neuer Bereich = neue Katalogdatei + Zeile in `index.js` + Zeile in `AREAS` des Tests.
- **Deutsch bleiben** die Orga-Texte im Bot (`/event`, Event verwalten, Logcheck, Lookups, Rückmeldungen an die Orga) und die `description`-Felder der Module; Slash-Befehle für Raider haben Name und Beschreibung in beiden Sprachen (`setNameLocalizations`/`setDescriptionLocalizations`, Discord zeigt sie nach der Client-Sprache). Gespeicherte Werte (Status-Keys, Spec-Keys, customIds) ändern sich nie.

The `name` field is used as the lookup key in `client.commands`. This same mechanism handles both slash commands (`interaction.commandName`) and button interactions (`interaction.customId`). The button custom IDs of the old overview messages (`update-events`, `show-signups`, `show-mysetups`, `show-allsetups`; `createOverview.js` no longer posts them, the messages in the channels still carry them) must exactly match the `name` fields of the corresponding command files.

The router (`handleInteraction` in `bot.js`) passes slash commands, buttons, modals and **every select menu kind** (string, user, role, channel, mentionable) to `execute()`, looked up by `name` or by the customId before `:`. **Autocomplete** goes to the command's optional `autocomplete(interaction)` instead; a command without one (or one that throws) answers an empty list — Discord allows no other reply to an autocomplete.

### Who may run a command (bot command access, issue #252)

**Access is checked once, in `bot.js`, before `execute`** — `guardInteraction()` from `src/services/discord/botAccess.js`. No command file checks permissions itself anymore; `checkForPermission` is gone. The order is: **admin** (`ADMIN_USER_ID`/`LOGCHECK_ADMIN_IDS` or an admin role from *Zugang*) → the setting stored in `config.botCommandAccess = { [commandName]: { mode, roleIds } }` → the file's `defaultAccess` → **admin-only (fail-closed)**. `resolveBotAccess(commandName, member, { commands, config })` is the pure part and is what the tests drive.

- **Buttons, selects and modals inherit** through `accessOf`; there is no separate setting per component, and a rule stored under a component's own name is ignored. The `apply` button is the one exception with its own `defaultAccess: "everyone"`: it is posted by admin-only commands but must be usable by every applicant.
- **Roles are resolved against the event guild** (the first server of the list, `serverIds()[0]` in `botAccess.js`, falling back to `config.guildId`), whichever server the interaction came from — the interaction's own member when it happened there, else the cached member list (`discord.fetchGuildMembersCached`), else a single fetch; a failed lookup means no roles, never an exception. A rule of `"everyone"` asks Discord nothing.
- **A refusal** is one ephemeral line: „Dafür brauchst du @Orga oder @Raidleiter.“ resp. „Dieser Befehl ist Admins vorbehalten.“ (an autocomplete gets an empty choice list).
- **Configured** in Einstellungen → Berechtigungen, segment *Bot-Befehle* (`?perm=bot`, `pages/settings/access/BotCommandAccess.tsx`, rules in `lib/settings/botCommandAccess.ts`): one folded line per group, a modal per command (Jeder · Nur Rollen · Nur Admins, the default with „Zurücksetzen“, „für alle Befehle der Gruppe übernehmen“). A rule equal to the default is not stored, so a later change of `defaultAccess` still reaches it. Data from `GET /api/bot-commands` (full admins; groups, commands with default/stored/effective rule and what inherits it, the event guild's roles with member counts); saved via `PATCH /api/settings { botCommandAccess }` — full-admin-only (`ACCESS_KEYS`), normalised by `normalizeBotCommandAccess()` in `src/config/botCommands.js` (invalid role ids dropped, a role rule without roles becomes admins).
- `test/commands/access.test.js` scans every command file: `defaultAccess` + a known `group`, or an `accessOf` pointing at a real command — never both, never neither.

When adding a new command:
1. Create the file in the appropriate `src/commands/<category>/` folder, with `group` + `defaultAccess` (or `accessOf` for a component)
2. Give it `data` (a `SlashCommandBuilder`, or a `ContextMenuCommandBuilder` for a context menu — no magic option numbers) and re-run `npm run register`. The definition lives **only in the module**: `scripts/register-commands.js` collects the `data` of every module with the same loader the bot uses (`commandDefinitions()`), prints the names it registers and puts them on **every configured server** (event + talk, see docs/discord-servers.md); `--guild <id>` for exactly one, `--global` globally, `--clear` removes them, `--dev` reads `.env.dev`. Requiring the script does nothing; only running it talks to Discord.
3. `test/commands/loader.test.js` checks that every command is collected exactly once, that every `accessOf` points at a module with `group`, and that every backticked `/befehl` in [guide-discord.md](guide-discord.md) exists.

### Lookups with a link into the web menu (issue #265) and `/kanal` (#259)

Short answers in Discord, the big view one click away: every reply is **ephemeral**, one compact embed (the headline number large, a few lines of detail) and an „Im Web öffnen“ link button to the page with the full view (`publicBaseUrl` from `config/variables.js`, i.e. `PUBLIC_BASE_URL`). The shared pieces — `lookupReply()`, `clampEmbed()` (Discord's embed limits), `linkRow()`, `respondChoices()` (autocomplete, ranked and capped at 25), `discordTime()` — are in `src/utils/discord/botLookup.js`. **No second logic:** the data comes from the functions the API uses.

| Command | Default | Reads | Links to |
|---|---|---|---|
| `/loot ich · item <Item> · raider <Name>` | everyone | `lootStore.listByCharacter`, `lootStats.itemCatalog`, `services/characters/userCharacters.js` | `/history/char?name=`, `/history?tab=items` |
| `/raid <Event>` | everyone | `services/events/eventLookup.js` → `loadEventGroups()` with the lookback window (so own events from #254 arrive too) | `/raids/detail?event=`, the Discord channel |
| `/meineraids` | everyone | `services/signups/myRaids.js` → per server of the network `loadEventGroups()` (Raid-Helper only from the sync snapshot) + the approved setup per raid (`approvedSetupOf`); all versions, raids without an answer only where `signupAccess` allows and the member's roles are known (unknown = no); Components V2 card (`card()` with `section` parts), capped at 40 components / 4000 characters. The buttons are the event post's own: `event-signup:<id>` (signup dialog) for a tentative/late answer, `event-btn:<id>:quick` for a raid without an answer, so they run the post's handlers and gates. Optional `filter` (`alle` / `angemeldet` / `setup`) filters in the service (`matchesFilter`, the same rule as the profile tab), so counts and „Außerdem“ come filtered; the header names it („Deine Raids · nur im Setup“), and three buttons (`meineraids:f:<filter>`) switch it in place; the raid hub's *Meine Raids* opens the same card (`openMyRaids`) | `/profile` |
| `/anwesenheit [version]` | everyone | `services/characters/attendanceLookup.js` → `rosterAttendance` (own characters only), within the version of the channel's category or the picked `version` (#740) | `/roster/char?name=` |
| `/anwesenheit-raider <Name> [version]` | admins | same, any character | `/roster/char?name=` |
| `/report` | everyone | `reportStore.listReports` + `reportList.prepareReportList` | `/r/<id>` |
| `/council <Item>` | admins | `tbcLootNames.RAID_ITEMS` + `lootStats.itemCatalog` | `/lootcouncil/drop/<itemId>` |
| `/kanal umbenennen · archivieren · anlegen` | admins | `discordChannels.js`, `channelArchiveStore.js`, `utils/channelNames.js` | `/channels` |

- „Mein" is `services/characters/userCharacters.js`'s `myCharacters()`: the raider→character assignment (Einstellungen → Kategorien, `charactersForUser()`) first, then the characters from the raider's own profile (`/profil`, #255). Without either the reply says so instead of guessing from names.
- Own attendance and others' are **two commands** because access is per command: everyone may see themselves, the raid lead decides who sees others.
- `/kanal` never deletes (that stays in the menu, from the archive); archiving logs who did it like the page does, `anlegen` takes a name or a schema (`{tag}-{dd}-{mm}-{raid}`; empty = named and copied like the category's previous event channel, #285) plus `datum` (`24.09.` or `2026-09-24`).
- **Autocomplete passes the access gate too** (`handleAutocomplete` in `bot.js`): a command someone may not run does not list its items or raiders to them. `test/commands/access.test.js` checks every registered autocomplete option has a handler.

## Core Utilities

`src/utils/` is split by area (#427); a new helper goes into the folder of its area, not next to it:

| Folder | What lives there |
|---|---|
| `utils/discord/` | `card.js`: `card`, `cardFromEmbed` (every message is one card, see below); `reply.js`: `botReply`, `botEditReply`, `botFollowup` (each with an `{ embed }` option), `buildEmbed`, `embedPayload`, `findServerEmoji`, `getCharacterIcon`; `botLookup.js`: the embeds of the lookup commands (`lookupReply`, `linkRow`, `respondChoices`, …) |
| `utils/signup/` | Signup buttons, dialog, multi-signup, join picker, character-name rule, `botEnglish.js` (German service messages → English for English readers); the language layer is `utils/i18n/botText.js` |
| `utils/setup/` | Setup proposal (`model`, `proposal`, `score`, …), `fillSetup.js`, `setupView.js`, `raidsheets.js`, `sheetCleanup.js`, `response.js` (the line per raid of `/mysetups`) |
| `utils/raidhelper/` | `client.js` (`createRaidhelperClient`, switch-off), `fixture.js` (dev stand-in), `queries.js` (signups/setups of a category), `channelEvents.js` (events of a category from both sources) |
| `utils/loot/` | `lootImport.js`, `lootReasons.js`, `softres.js`, `wowhead.js` |
| `utils/logcheck/` | The log analyzers and `wclRoster.js` (docs/logcheck.md) |
| `utils/recruitment/` | `recruitmentSpecs.js`, `applicationState.js`, `applyVersion.js` (game version of an application, #553) |
| `utils/time/` | One module (`index.js`): German date formats and parsers, Discord timestamps and server-time texts, raid duration (`durationOf`, `eventEndTime`, `plannedEndOrDefault` — optional, see docs/events.md); the zone is `config/timezone.js` |
| `utils/wowsims/` | The WoWSims engine and presets |
| flat | `format.js` (`formatSpecs`, `formatSignUps` of `/signup`), `text.js`, `ids.js`, `publicUrl.js`, `httpAgent.js`, `attendance.js`, `channelNames.js` |

### `botReply(interaction, title, message, timeout, ephemeral, components)`
Standard way to send a Discord reply (`utils/discord/reply.js`). Sends an embed with `title` and `description`. Default: ephemeral=true, timeout=60000ms (auto-deletes). Pass `timeout=0` to keep permanently.

### `botEditReply(interaction, title, message, timeout, ephemeral, components)`
Used after `interaction.deferReply()`. Call this when the command needs more than 3 seconds to respond. `timeout` and `ephemeral` have no effect on an edit; they only keep `components` in sixth place.

### Embed option: `botReply(interaction, { embed, components, ephemeral, timeout })` (#508)
All three helpers (`botReply`, `botEditReply`, `botFollowup`) also take one options object instead of the positional arguments: `embed` is `{ title, description, fields, color, footer, timestamp, url }`, built by `buildEmbed()` through discord.js' `EmbedBuilder` — accent colour (`embedAccentColor`) unless `color` is given, every text clipped with „…“ to Discord's limits (`EMBED_LIMITS`: title 256, description 4096, field name 256 / value 1024, 25 fields, 6000 in all), so an overlong text never makes Discord refuse the reply. Ephemeral by default (`ephemeral: false` for a public one), `timeout` as before; `botEditReply` sets `content: ""` so no old text stays above the embed. `embedPayload(embed, { ephemeral, components })` gives the same payload for code that calls `interaction.reply/followUp` itself. Callers without `embed` behave exactly as before. The signup flow's answers use it through `utils/signup/signupReply.js` (docs/signups.md).

### Every message is a card: `card()` (Oct 2026)
Direction C of the "Bot-Nachrichten" canvas: every message of the bot — public post, personal answer, DM, orga reply — is ONE
Components V2 container built by `utils/discord/card.js`, never plain `content`. `card({ kind, color, kicker, title, text, facts,
fields, thumbnail, buttons, note, mentions, allowedMentions, ephemeral })`:

- `kind`: `info` (accent `#8A7CFF`), `ok` (`#57A55A`), `warn` (`#E0A33A`), `error` (`#E5534B`), `raid` (pass the event's `color`); the
  bar of the card. No colour constants of their own in a module any more (`KIND_COLORS`).
- Layout: `kicker` (small grey line: the raid, the area) over the `## title`, the `text`, a facts line (`facts: [[name, value]]`
  → "**Gruppe** 3 · **Rolle** Heiler"; `fields` of an embed spec: inline ones join the facts, the others are bold name + value),
  `thumbnail` (a picture right of the heading), then a divider, the `buttons` INSIDE the card (ButtonBuilders five to a row, or
  ready rows, select menus too) and the `note` (small grey). Text is cut to Discord's 4000 characters per message.
- Pings: `mentions` ("<@1> <@2>") is the card's first line and pings — tried on the dev test server: a mention in a
  container's text notifies like one in `content`. Without `mentions` nothing in a card pings (`allowedMentions: { parse: [] }`).
- One payload for send and edit: it carries `content: ""` and `embeds: []`, so editing an old text or embed message turns it into
  the card (tried on the dev server, as the organizer panel already did).
- `cardFromEmbed(spec, opts)` takes a `buildEmbed` spec (title, description, fields, color, footer, author).
- `botReply` / `botEditReply` / `botFollowup` and the signup answers (`signupReply.answerPayload` / `answerUpdate`) send
  cards; the link posts (`discord.buildLinkMessage`: raid plan, raidsheet, softres), the announcement, `postNotice` and the
  recruitment post too. Extra buttons go in through the helper's `components` / the card's `buttons`.
- Never `{ ...payload, flags: MessageFlags.Ephemeral }` or `{ ...payload, components: [...] }` on a card: the first drops the
  Components V2 flag (Discord refuses the container), the second wipes the card. `asEphemeral(payload)` keeps the flags.
- Dates SHORT: `shortWhen(value, { relative })` (utils/time) = `<t:…:d> <t:…:t>` (+ ` · <t:…:R>`), never the long `:F`.
- Reading a card in a test: `test/helpers/card.js` (`asEmbed`, `cardButtons`, `cardTexts`).
- Tests: `test/utils/discord/card.test.js`.

### Names before mentions: `mentionName` (Oct 2026)
Rule: **never a bare `<@id>` in a message that pings nobody.** With `allowedMentions: { parse: [] }` Discord leaves the
message's `mentions` empty, and a client that has not loaded the member shows "@unknown-user". `utils/discord/mentionName.js`:

- `nameAndMention(name, userId)` → `**Name** · <@id>` (the name always readable, escaped, no `@` ping); just the mention
  without a name. `nameOrMention` for the same person a second time in a card (the name, the mention only without one).
  `nameFromSignups(signups, userId)` takes the newest signup row WITH a name (`character`, Raid-Helper `name`).
- **Silent mention edit:** Discord fills `mentions` only from the text of a create or of an edit that changes the text. So
  `discord.postPayload(…, { silentMentions: true })` posts the card without the mentions (`parse: []`) and edits them in with
  `allowedMentions: { parse: [], users }` (at most 100 ids); `editPayload(…, { silentMentions: true })` sends the same users
  on every later edit. An edit with `allowedMentions.users` resolves the name and does **not** ping (no push, no badge, no
  entry under "Mentions") — checked on the dev server on 31.10.2026. A failed follow-up edit only logs. The follow-up edit
  leaves `files`/`attachments` out (the post carries them); a line left with just a label ("An:") is dropped in the first post.
- Wired up: guild bank orga card (`guildBank.js`), orga notice for signups with a Vermerk (`orgaSignupNotice.js`), raid
  overviews (`raidOverview.js`). Embeds (`postNotice`, event post) do not need it; they show the name first.
- Tests: `test/utils/discord/mentionName.test.js`, `test/services/discord/discord.test.js`.

## API Clients

**`classes/httpClient.js` is the base of every HTTP client in `src/classes`** (#429): `createClient({ service, baseURL, timeout, headers?, retry? })` is an `axios.create` instance with the shared `utils/httpAgent.js` (certificate checks only in `NODE_ENV=production`), a mandatory timeout and one response interceptor. It retries only a 5xx, a network error or a timeout, only for idempotent methods unless the client lists more (`retry.methods`), never a 4xx (default: 2 retries, 250 ms → 500 ms; `retry: { timeouts: false }` for a server that hangs rather than fails), and turns everything that still fails into an **`ApiError { service, status, code, kind, message, cause, data }`** (`kind`: `timeout` | `network` | `http` | `canceled`; `err.response` stays readable for old callers). What a failure means for the caller is each client's own contract, written in its file head — they are deliberately not unified, because the callers rely on them:

| Client | Contract |
|---|---|
| `classes/raidhelper.js` | The body decides, whatever the HTTP status. Event-list reads reject (the `status: "failed"` payload as-is, else an Error), `getTemplates` → `[]`, `getSetup` → `undefined`, `createEvent`/`getEvent` resolve the parsed body. POSTs and timeouts (20 s) are never retried. Always obtained through `utils/raidhelper/client.js` (switch-off, fixture). |
| `classes/warcraftlogs.js` (v1) | Throws the `ApiError`. The workhorse of the log check; the head lists every importer and why it stays on v1. |
| `classes/warcraftlogsV2.js` | Never throws: `null` + `lastError` (`not_configured`, `graphql`, `{ status, message }`). A 401 on a query refreshes the token once. |
| `classes/blizzard.js` | Never throws (except `getToken`): `null` + `lastError { status, message, namespace }`, so the UI falls back to the armory link. |
| `classes/anthropic.js` | Only creates the SDK client (`createAnthropicClient({ apiKey })`); the SDK has its own transport and retries. |

In tests, `test/helpers/axiosMock.js` replaces only axios' adapter (`jest.mock("axios", () => require("../helpers/axiosMock").mockAxios())`), so retry, translation and transforms run for real and no request leaves the process. The remaining direct axios users (`utils/loot/softres.js`, `utils/loot/wowhead.js`, `web/http/deployStatus.js`) use the shared agent as well.

## Common Patterns

### Lookup commands and the game version (#743)

`/raid`, `/loot`, `/council`, `/report` and `/anwesenheit`, `/anwesenheit-raider` (#740: attendance counts only raids of that version) answer for one game version (`services/versions/commandVersion.js`): the optional `version` choice (`addVersionOption`), else the version of the category of the channel the command runs in (a thread counts as its parent channel's category), else the main version. A hidden version falls back to the main version. Every reply names the version in its footer ("Version: WoW Forever"). Adding or changing the option needs `npm run register`.

### Deferred replies for slow operations
```javascript
await interaction.deferReply({ ephemeral: true });
// ... async work ...
await botEditReply(interaction, "Title", "Result");
```

### Permission-gated commands
Nothing in the command: declare `defaultAccess` (and `group`) in its module and let `bot.js` check it — see "Who may run a command" above.

### Guard against missing parent category
```javascript
if (!interaction.channel.parent) {
    return botReply(interaction, "Fehler", "Dieser Befehl muss in einem Kanal mit einer Kategorie ausgeführt werden.");
}
const categoryId = interaction.channel.parent.id;
```

