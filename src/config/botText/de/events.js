// German bot texts of the public event messages: the signup message
// (services/events/eventMessage.js, utils/signup/capacity.js), the
// announcement, the Discord event, the pings and reminders, the cancel/delete
// DMs and the public event page (web/pages/eventPublicPage.js).
module.exports = {
    // the raid plan's link post (services/raidplan/raidplanPost.js)
    "Raid assignments": "Raid-Einteilungen",
    "Open assignments": "Einteilung öffnen",
    "Start": "Start",
    "You'll find the raid assignments at the link below. Please take a look before the raid starts.": "Die Raid-Einteilungen findet ihr unten im Link. Bitte vor Raidstart reinschauen.",
    "The raid assignments are not shared right now.": "Die Raid-Einteilung ist gerade nicht freigegeben.",
    // the signup message
    "{count} signed up": "{count} angemeldet",
    // a raid group (#811): one signup for several raids of the evening
    "**{count} raids** · {places} places": "**{count} Raids** · {places} Plätze",
    "+{count} more": "+{count} weitere",
    "**Cancelled**": "**Abgesagt**",
    "**Signups closed**": "**Anmeldung geschlossen**",
    "you can still sign off.": "du kannst dich noch abmelden.",
    "The raid has started – signups are closed.": "Der Raid hat begonnen – die Anmeldung ist geschlossen.",
    "The signup deadline has passed – only “Late” or Absence now.": "Der Anmeldeschluss ist vorbei – nur noch „Spät“ oder Absagen.",
    "Cancelled: {title}": "Abgesagt: {title}",
    "My characters …": "Meine Charaktere …",
    "from your profile – up to {max} at once": "aus deinem Profil – bis zu {max} auf einmal",
    "from your profile": "aus deinem Profil",
    "Another character or class …": "Anderer Charakter oder Klasse …",
    // the orga's button at the end of the status row (services/events/missingPingBot.js)
    "Ping missing": "Fehlende pingen",
    // the announcement of a new raid (services/events/eventAnnounce.js)
    "New raid: {title}": "Neuer Raid: {title}",
    "[Sign up]({url})": "[Anmelden]({url})",
    "A new raid is on the calendar.": "Ein neuer Raid steht im Kalender.",
    // the Discord event's description (services/discord/discordEvent.js)
    "❌ Cancelled: {reason}": "❌ Abgesagt: {reason}",
    "❌ Cancelled": "❌ Abgesagt",
    "Sign up only through the message in the channel – “Interested” here does not count.": "Anmelden nur über die Nachricht im Kanal – „Interessiert“ zählt hier nicht.",
    // pings (services/discord/pingDelivery.js) without a text of the orga
    "Please sign up or sign off for the raid, so the roster is complete.": "Bitte melde dich für den Raid an oder ab, damit das Roster vollständig ist.",
    "Please sign up or sign off for the raid.": "Bitte melde dich für den Raid an oder ab.",
    // reminders (web/events/reminders.js)
    "Reminder: {title} starts {when}. See you soon!": "Erinnerung: {title} startet {when}. Bis gleich!",
    "Reminder: the raid starts {when}. See you soon!": "Erinnerung: Der Raid startet {when}. Bis gleich!",
    "signup deadline {when}": "Anmeldeschluss {when}",
    "raid start {when}": "Raidbeginn {when}",
    "Reminder: please sign up or sign off for {title} ({until}).": "Erinnerung: Bitte melde dich für {title} an oder ab ({until}).",
    "Reminder: please sign up or sign off for the raid ({until}).": "Erinnerung: Bitte melde dich für den Raid an oder ab ({until}).",
    // the event management (services/events/eventManage.js): the note on a move, the DMs
    "📅 **{title}** has been moved: now {when} ({relative}).": "📅 **{title}** wurde verschoben: jetzt {when} ({relative}).",
    "{title} has been cancelled": "{title} wurde abgesagt",
    "{title} will not take place": "{title} findet nicht statt",
    "The event has been removed.": "Das Event wurde entfernt.",
    "Go to the raid channel": "Zum Raid-Kanal",
    // the public event page (web/pages/eventPublicPage.js)
    "Cancelled": "Abgesagt",
    "Raid in progress": "Raid läuft",
    "Signups closed": "Anmeldung geschlossen",
    "Signup deadline passed": "Anmeldeschluss vorbei",
    "{size}-man": "{size}er",
    "until {time} server time": "bis {time} Serverzeit",
    "Cancelled.": "Abgesagt.",
    "Nobody has signed up yet.": "Noch niemand angemeldet.",
    "Add to calendar": "Zum Kalender hinzufügen",
    "Edit setup": "Setup bearbeiten",
    "signed up": "angemeldet",
    "You are signed up as {character} ({spec})": "Du bist angemeldet als {character} ({spec})",
    "You are signed up as {character}": "Du bist angemeldet als {character}",
    "Change signup": "Anmeldung ändern",
    "Sign up with Discord": "Mit Discord anmelden",
    "Join the PuG server": "PuG-Server beitreten",
    "Not on the PuG server yet?": "Noch nicht auf dem PuG-Server?",
    "To sign up you need to be on the PuG server first.": "Zum Anmelden musst du zuerst auf dem PuG-Server sein.",
    "The raid is full – new signups go to the waiting list.": "Der Raid ist voll – neue Anmeldungen kommen auf die Warteliste.",
    "The raid is full – no new signups.": "Der Raid ist voll – keine neuen Anmeldungen.",
    "EventHelper · Public event view": "EventHelper · Öffentliche Event-Ansicht",
};
