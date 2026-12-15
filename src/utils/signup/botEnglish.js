// The raider-facing Discord texts are English (the community mostly is), while
// the shared services — signupService, raiderProfileStore — answer the web
// admin in German. The bot's signup flows run every message they pass on to a
// raider through `toEnglish()`: a known service sentence becomes its English
// counterpart, anything unknown passes unchanged (better a German sentence than
// none at all).
//
// Keep this table in step with the `fail(...)` / `error:` / `notice` texts of
// services/signups/signupService.js and stores/roster/raiderProfileStore.js; the test runs the real
// service refusals through it and fails on a German leftover.

const RULES = [
    // signupService.validateSignup / submitSignup / submitSignups
    [/^Event nicht gefunden\.?$/, "This event no longer exists."],
    [/^Dieser Raid ist archiviert \((.+) ist ausgeblendet\) – Anmeldungen sind geschlossen\.$/, "This raid is archived ($1 is no longer shown) – signups are closed."],
    [/^Für dieses Event meldest du dich über Raid-Helper im Discord an\.$/, "Sign up for this event through Raid-Helper in Discord."],
    [/^Anmeldung läuft über Raid-Helper\.$/, "Signups for this raid run through Raid-Helper."],
    [/^Unbekannter Anmeldestatus „(.*)“\.$/, "Unknown signup status “$1”."],
    [/^Das Event wurde abgesagt – Anmeldungen sind nicht mehr möglich\.$/, "The event was cancelled – signups are no longer possible."],
    [/^Der Raid hat schon begonnen – Anmeldungen sind geschlossen\.$/, "The raid has already started – signups are closed."],
    [/^Die Anmeldung ist geschlossen – du kannst dich nur noch abmelden\.$/, "Signups are closed – you can only sign off now."],
    [/^Der Anmeldeschluss ist vorbei – du kannst dich nur noch abmelden oder „Spät“ angeben\.$/, "The signup deadline has passed – you can only sign off or sign up as “Late” now."],
    [/^Höchstens (\d+) Charaktere je Anmeldung in dieser Kategorie\.$/, "At most $1 characters per signup in this category."],
    [/^mehr als (\d+) Charaktere je Anmeldung in dieser Kategorie$/, "more than $1 characters per signup in this category"],
    [/^Höchstens (\d+) Charaktere je Anmeldung\.$/, "At most $1 characters per signup."],
    [/^Höchstens (\d+) Charaktere\.$/, "At most $1 characters."],
    [/^Dieser Charakter steht nicht in deinem Profil\.$/, "This character is not in your profile."],
    [/^(.+) steht nicht in deinem Profil\.$/, "$1 is not in your profile."],
    [/^(.+) gehört zu (.+) – lege einen (.+)-Charakter im Profil an\.$/, "$1 belongs to $2 – create a $3 character in your profile."],
    [/^Charakter aus einer anderen Spielversion – dieser Raid ist (.+)$/, "character of another game version – this raid is $1"],
    [/^Bitte eine Spezialisierung wählen\.$/, "Please pick a spec."],
    [/^Diese Spezialisierung ist für (.+) nicht im Profil hinterlegt\.$/, "This spec is not in your profile for $1."],
    [/^Der Raid ist voll \((\d+)\/(\d+)\) – es geht keine Anmeldung mehr\. Frag die Raidleitung\.$/, "The raid is full ($1/$2) – no more signups. Ask the raid lead."],
    [/^Der Raid ist voll \((\d+)\/(\d+)\) – du stehst auf der Warteliste \(Ersatz\)\. Ob jemand nachrückt, entscheidet die Raidleitung\.$/,
        "The raid is full ($1/$2) – you are on the waiting list (reserve). The raid lead decides who moves up."],
    [/^Der Raid ist damit voll – die Anmeldung ist jetzt geschlossen\.$/, "The raid is now full – signups are closed."],
    [/^Für diesen Raid brauchst du eine Raider-Rolle\.$/, "You need a raider role for this raid."],
    [/^Für diesen Raid melden sich nur Mitglieder des Rosters an \(Stamm, Probe oder Ersatz\)\. Frag die Raidleitung\.$/,
        "Only members of the roster (core, trial or bench) sign up for this raid. Ask the raid lead."],
    [/^Kein Nutzer\.$/, "No user."],
    [/^Keiner der gewählten Charaktere passt$/, "None of the picked characters fits"],
    [/^Kein Charakter gewählt$/, "No character picked"],
    [/^Klasse passt nicht zu diesem Raid$/, "class does not fit this raid"],
    [/^laut Profil ohne brauchbares Gear$/, "no usable gear according to your profile"],
    // utils/setup/reasons.js — the bench reasons a setup DM passes on
    [/^Von der Orga auf die Bank gesetzt$/, "Benched by the raid lead"],
    [/^Keine Spec mit brauchbarem Gear$/, "No spec with usable gear"],
    [/^Abgemeldet$/, "Signed off"],
    [/^Keine Spezialisierung angegeben$/, "No spec given"],
    [/^Tank voll \((\d+)\/(\d+)\)$/, "Tanks full ($1/$2)"],
    [/^Heiler voll \((\d+)\/(\d+)\)$/, "Healers full ($1/$2)"],
    [/^Nahkampf voll \((\d+)\/(\d+)\)$/, "Melee full ($1/$2)"],
    [/^Fernkampf voll \((\d+)\/(\d+)\)$/, "Ranged full ($1/$2)"],
    [/^Raid voll \((\d+)\/(\d+)\)$/, "Raid full ($1/$2)"],
    [/^Kommt später$/, "Joining late"],
    [/^Nur „Vielleicht“ angemeldet$/, "Only signed up as “Tentative”"],
    [/^Als Ersatz angemeldet$/, "Signed up as a backup"],
    [/^War zuletzt dabei$/, "Was in the last raid"],
    [/^Anwesenheit (\d+) %$/, "Attendance $1%"],
    [/^Andere passten besser in die Aufstellung$/, "Others fitted the lineup better"],
    [/^Schon in einem anderen Raid dieser ID$/, "Already in another raid of this lockout"],
    [/^(.+): schon in einem anderen Raid dieser ID$/, "$1: already in another raid of this lockout"],
    // utils/setup/reasons.signupReasons: a continuation, the character carries the lockout already
    [/^Hat die ID aus (.+)$/, "Has the lockout from $1"],
    [/^Stand in (.+) auf der Bank$/, "Was on the bench in $1"],
    // utils/setup/reasons.characterChoiceReason: the first choice is saved in another raid of this ID
    ...[["Tank", "Tank"], ["Heiler", "Healer"], ["Nahkampf", "Melee"], ["Fernkampf", "Ranged"]].flatMap(([de, en]) => [
        [new RegExp(String.raw`^Mit (.+) als ${de} statt (.+) \((.+) ist in dieser ID schon in einem anderen Raid\)$`),
            `With $1 as ${en} instead of $2 ($3 is already in another raid of this lockout)`],
        [new RegExp(String.raw`^Als ${de} statt 1\. Wahl \((.+) ist in dieser ID schon in einem anderen Raid\)$`),
            `As ${en} instead of the first choice ($1 is already in another raid of this lockout)`],
    ]),
    // raiderProfileStore.addCharacter
    [/^Kein Konto\.$/, "No account."],
    [/^Bitte eine Klasse angeben\.$/, "Please pick a class."],
    [/^Bitte einen Namen angeben\.$/, "Please enter a name."],
    // utils/characterNames.validateCharacterName (via addCharacter)
    [/^Höchstens Vor- und Nachname – ein Leerzeichen dazwischen\.$/, "At most a first and a last name – one space between them."],
    [/^In WoW Forever braucht der Charakter Vor- und Nachname – ein Leerzeichen dazwischen\.$/,
        "In WoW Forever a character needs a first and a last name – one space between them."],
    [/^Der Name darf kein Leerzeichen haben – Vor- und Nachname gibt es nur in WoW Forever\.$/,
        "The name must not contain a space – first and last names exist only in WoW Forever."],
    [/^Der Name darf nur Buchstaben haben\.$/, "The name may only contain letters."],
    [/^Der Vorname darf nur Buchstaben haben\.$/, "The first name may only contain letters."],
    [/^Der Nachname darf nur Buchstaben haben\.$/, "The last name may only contain letters."],
    [/^Der Name braucht mindestens (\d+) Buchstaben\.$/, "The name needs at least $1 letters."],
    [/^Der Vorname braucht mindestens (\d+) Buchstaben\.$/, "The first name needs at least $1 letters."],
    [/^Der Nachname braucht mindestens (\d+) Buchstaben\.$/, "The last name needs at least $1 letters."],
    [/^Der Name hat (\d+) Buchstaben – höchstens (\d+)\.$/, "The name has $1 letters – at most $2."],
    [/^Der Vorname hat (\d+) Buchstaben – höchstens (\d+)\.$/, "The first name has $1 letters – at most $2."],
    [/^Der Nachname hat (\d+) Buchstaben – höchstens (\d+)\.$/, "The last name has $1 letters – at most $2."],
    [/^Dieser Name ist nicht erlaubt – bitte einen anderen wählen\.$/, "This name is not allowed – please pick another one."],
    // services/signups/availability.js + stores/events/availabilityStore.js (absences and attendances)
    [/^Unbekannte Art – Abwesenheit oder Anwesenheit\.$/, "Unknown kind – absence or attendance."],
    [/^Bitte ein gültiges Von- und Bis-Datum angeben\.$/, "Please enter a valid start and end date (e.g. 24.10. or 2026-10-24)."],
    [/^Das Bis-Datum liegt vor dem Von-Datum\.$/, "The end date lies before the start date."],
    [/^Für eine Anwesenheit bitte Charakter und Spec wählen\.$/, "Pick a character and spec for an attendance."],
    [/^Kein Raider\.$/, "No raider."],
    [/^Höchstens (\d+) Einträge – lösche zuerst einen alten\.$/, "At most $1 entries – delete an old one first."],
    [/^Der Zeitraum liegt schon in der Vergangenheit\.$/, "That period is already over."],
    [/^Höchstens (\d+) Tage auf einmal\.$/, "At most $1 days at once."],
    // the organizer's links (availabilityStore.checkLinks)
    [/^Keine Kategorie gewählt\.$/, "No category picked."],
    [/^Höchstens (\d+) Links je Kategorie\.$/, "At most $1 links per category."],
    [/^Der Link „(.+)“ braucht einen Text\.$/, "The link “$1” needs a label."],
    [/^„(.+)“ ist zu lang \(höchstens (\d+) Zeichen\)\.$/, "“$1” is too long (at most $2 characters)."],
    [/^„(.+)“ braucht eine Adresse mit https:\/\/\.$/, "“$1” needs an address starting with https://."],
    // the hub switches (availabilityStore.checkFeatures, #969)
    [/^Die Schalter fehlen\.$/, "The switches are missing."],
    [/^Den Bereich „(.+)“ gibt es nicht\.$/, "There is no section “$1”."],
    [/^Der Schalter „(.+)“ muss an oder aus sein\.$/, "The switch “$1” must be on or off."],
    [/^Diese Spec hat der Charakter im Profil nicht\.$/, "Your profile does not have this spec for the character."],
    [/^Eintrag nicht gefunden\.$/, "Entry not found."],
    [/^Diesen Eintrag gibt es nicht \(mehr\)\.$/, "This entry does not exist (any more)."],
    [/^Bitte mindestens einen Server oder eine Kategorie wählen\.$/, "Pick at least one server or category."],
    [/^Diesen Server gibt es hier nicht\.$/, "There is no such server here."],
    [/^Die Kategorie gehört nicht zu diesem Server\.$/, "The category does not belong to this server."],
    // services/signups/guildBank.js + stores/loot/guildBankStore.js (guild bank requests)
    [/^Die Gildenbank ist gerade nicht eingerichtet\.$/, "The guild bank is not set up right now."],
    [/^Bitte angeben, was du brauchst\.$/, "Please say what you need."],
    [/^Die Menge muss eine ganze Zahl von (\d+) bis (\d+) sein\.$/, "The amount must be a whole number from $1 to $2."],
    [/^Höchstens (\d+) offene Anfragen – warte, bis die Orga eine erledigt hat\.$/, "At most $1 open requests – wait until the orga has handled one."],
    [/^Die Anfrage konnte nicht gepostet werden – versuch es später noch einmal\.$/, "The request could not be posted – try again later."],
    [/^Anfrage nicht gefunden\.$/, "Request not found."],
    [/^Diese Anfrage ist schon erledigt\.$/, "This request has already been handled."],
    [/^Unbekannter Status\.$/, "Unknown status."],
    [/^Diesen Gegenstand gibt es gerade nicht in der Gildenbank\.$/, "This item is not available in the guild bank right now."],
    [/^Höchstens (\d+) pro Anfrage\.$/, "At most $1 per request."],
    [/^Höchstens (\d+) Einträge auf der Warteliste – warte, bis einer drankommt\.$/, "At most $1 entries on the waiting list – wait until one is your turn."],
    [/^Kein Raider und kein Charakter\.$/, "No raider and no character."],
    [/^Nur Gegenstände aus dem Bestand haben eine Warteliste\.$/, "Only items from the stock have a waiting list."],
    [/^Kein Eintrag der Warteliste\.$/, "Not an entry of the waiting list."],
    [/^Nichts zu verteilen\.$/, "Nothing to hand out."],
    [/^Unbekannte Richtung\.$/, "Unknown direction."],
    [/^Diese Anfrage ist keine aus dem Bestand\.$/, "This request is not one from the stock."],
    [/^Diese Anfrage ist noch nicht vorgemerkt\.$/, "This request has not been confirmed yet."],
    [/^Diese Anfrage ist schon vorgemerkt\.$/, "This request has already been confirmed."],
    [/^Diese Anfrage ist schon ausgegeben\.$/, "This request has already been handed out."],
    [/^Die Anfrage nennt keinen Charakter – erst verknüpfen\.$/, "The request names no character – link one first."],
];

/**
 * One service sentence in English. Several sentences joined by line breaks
 * (a waiting-list notice plus "now full") are translated line by line.
 */
function toEnglish(text) {
    const s = text === null || text === undefined ? "" : String(text);
    if (!s) return s;
    return s.split("\n").map((line) => {
        // A leading "⚠️ " / "⏳ " / "✅ " stays; the sentence after it is looked up.
        const [, lead, sentence] = line.match(/^([^\p{L}]*)(.*?)\s*$/u);
        for (const [pattern, english] of RULES) {
            if (pattern.test(sentence)) return `${lead}${sentence.replace(pattern, english)}`;
        }
        return line;
    }).join("\n");
}

module.exports = { toEnglish, RULES };
