// The bot process's background jobs (#424): every periodic sweep and every
// listener that keeps a Discord message current, started in one place.
// server.js only serves HTTP; bot.js calls startJobs(client) right after
// startWebServer(client), so the jobs come up where they did when the server
// started them itself — after the web server, before the Discord login.
//
// Each job's own start function is idempotent and unref's its timers, so a job
// never keeps the process alive on its own. The order below is the old order
// in server.js, with the application sweep (formerly started by bot.js) last;
// the jobs that need the Discord gateway (role sync, talk overview, event
// series) wait for it themselves with a delayed first run.
//
// Every job starts inside budget.runInBackground(): the async context carries
// over to its timers, so whatever a job asks Raid-Helper counts as background
// work and stops first when the day's requests run short (utils/raidhelper/budget.js).
const discord = require("../../services/discord/discord");
const budget = require("../../utils/raidhelper/budget");
const sheetCleanup = require("../../utils/setup/sheetCleanup");
const raidhelperSync = require("../../services/events/raidhelperSync");
const logAutoLink = require("../../services/logcheck/logAutoLink");
const wclGuildSync = require("../../services/logcheck/wclGuildSync");
const raiderLogsFetch = require("../../services/logcheck/raiderLogsFetch");
const twitchJob = require("../../services/twitch/twitchJob");
const eventMessage = require("../../services/events/eventMessage");
const reminders = require("../events/reminders");
const roleSync = require("../../services/discord/roles/roleSync");
const rosterRoleSync = require("../../services/roster/rosterRoleSync");
const talkOverview = require("../../services/talk/talkOverview");
const newestRaids = require("../../services/talk/newestRaids");
const eventSeries = require("../events/eventSeries");
const applicationState = require("../../utils/recruitment/applicationState");
const availabilityPanel = require("../../services/signups/availabilityPanel");
const orgaHub = require("../../services/orgaHub/orgaHub");
const orgaSignupNotice = require("../../services/vermerke/orgaSignupNotice");
const raidOverview = require("../../services/events/overview/raidOverview");
const rosterImageLive = require("../roster/rosterImageLive");
const addonCenter = require("../../services/addons/addonCenter");
const softresDetect = require("../../services/loot/softresDetect");
const softresStatus = require("../../services/loot/softresStatus");
const guildBankItemMeta = require("../../services/guildbank/itemMeta");
const systemMonitor = require("../../services/system/systemMonitor");
const backupSnapshots = require("../../services/backup/snapshotJob");
const backupAlerts = require("../../services/backup/backupAlerts");
const backupRestoreTest = require("../../services/backup/restoreTestJob");
const tempVoiceJob = require("../../services/voice/tempVoiceJob");
const gameDataJob = require("../../services/gameData/gameDataJob");
const { versionInfo } = require("./version");

const JOBS = [
    // The "Systemstatus" page's samples (docs/system-status.md): host and process figures every 15 s, kept 24 h in memory.
    // First, so it measures everything the other jobs start.
    { name: "systemMonitor", start: () => systemMonitor.start(), stop: () => systemMonitor.stop() },
    // Sweep due raid-sheet copies (deleted a few days after each raid).
    { name: "sheetCleanup", start: () => sheetCleanup.startSheetCleanup(), stop: () => sheetCleanup.stopSheetCleanup() },
    // The only reader of Raid-Helper's event list (#608): fetch it every few
    // minutes into a store every page reads, then snapshot the finished raids
    // into raidEventStore, so a raid stays on the dashboard after Raid-Helper drops it.
    { name: "raidhelperSync", start: () => raidhelperSync.startRaidhelperSync(), stop: () => raidhelperSync.stopRaidhelperSync() },
    // Assign detected Warcraft-Logs to their raid in the background, so a log the
    // listener could not place at detection time (Raid-Helper unreachable, event
    // not yet known) still ends up linked without an admin clicking anything. Each pass
    // ends with the re-sort: logs a log intake or the guild fetch could not place yet
    // get posted into their log channel once raid or first boss decide (wclGuildSync).
    {
        name: "logAutoLink",
        start: () => logAutoLink.startLogAutoLink({ afterSweep: () => wclGuildSync.resortAllGuilds() }),
        stop: () => logAutoLink.stopLogAutoLink(),
    },
    // Every server's Warcraft Logs guild (#922): each minute the due entries ask
    // WCL for new reports, one after another; a new one becomes a log like a posted link.
    { name: "wclGuildSync", start: () => wclGuildSync.startWclGuildSync(), stop: () => wclGuildSync.stopWclGuildSync() },
    // The raiders' Warcraft Logs parses for the setup editor's boss row (docs/setup.md): the raids of the next three
    // days, at most ten characters an hour; live bot only.
    { name: "raiderLogsFetch", start: () => raiderLogsFetch.startRaiderLogsFetch(), stop: () => raiderLogsFetch.stopRaiderLogsFetch() },
    // Twitch stream announcements (docs/twitch.md): one poll every 2 minutes for all servers, live bot only.
    { name: "twitchJob", start: () => twitchJob.startTwitchJob(), stop: () => twitchJob.stopTwitchJob() },
    // Keep the bot's event messages of EventHelper events current as signups change.
    { name: "eventMessageSync", start: () => eventMessage.startEventMessageSync(), stop: () => eventMessage.stopEventMessageSync() },
    // Automatic reminders per raid category and the role sync between paired
    // servers (#264, #896). Both do nothing until configured.
    { name: "reminders", start: () => reminders.startReminders(), stop: () => reminders.stopReminders() },
    { name: "roleSync", start: () => roleSync.startRoleSync(), stop: () => roleSync.stopRoleSync() },
    // Rosters and their Discord roles (#656): the reconcile at start and every 10 minutes; nothing without a roster with roles.
    { name: "rosterRoleSync", start: () => rosterRoleSync.startRosterRoleSync(), stop: () => rosterRoleSync.stopRosterRoleSync() },
    // The raid list of every link (#257, #892); does nothing until configured.
    { name: "talkOverview", start: () => talkOverview.startTalkOverview(), stop: () => talkOverview.stopTalkOverview() },
    // A PuG server's newest raids (docs/discord-servers.md) in every overview and link channel: swept every
    // 5 minutes (posting a new raid, deleting after 48 h); nothing without a PuG server.
    { name: "newestRaids", start: () => newestRaids.startNewestRaids(), stop: () => newestRaids.stopNewestRaids() },
    // Recurring events per category (#289): creates each date's event in time; nothing until a series exists.
    { name: "eventSeries", start: () => eventSeries.startEventSeries(), stop: () => eventSeries.stopEventSeries() },
    // Drop /apply applications that were started and then abandoned.
    { name: "applicationState", start: () => applicationState.start(), stop: () => applicationState.stop() },
    // Once after the start: redraw the absence/attendance panels whose text a deploy changed.
    { name: "availabilityPanels", start: () => availabilityPanel.startPanelRefresh(), stop: () => availabilityPanel.stopPanelRefresh() },
    // The Orga-Zentrale per raid category: redrawn on every change of an own event or a signup, and swept every 5 minutes.
    { name: "orgaHubs", start: () => orgaHub.startOrgaHubs(), stop: () => orgaHub.stopOrgaHubs() },
    // The orga's hint when somebody with a warning or a shadowban signs up (docs/vermerke.md, #983): the signup
    // path only queues first signups; this registers what checks the Vermerke and posts after two minutes.
    { name: "orgaSignupNotice", start: () => orgaSignupNotice.startOrgaSignupNotice(), stop: () => orgaSignupNotice.stopOrgaSignupNotice() },
    // The raid overviews /createoverview posted per category: redrawn on every change and swept every 5 minutes; old ones are adopted once.
    { name: "raidOverviews", start: () => raidOverview.startRaidOverviews(), stop: () => raidOverview.stopRaidOverviews() },
    // The posted roster pictures (docs/roster-profile.md): checked every minute, the same message edited on a change; nothing until one is posted.
    { name: "rosterImageLive", start: () => rosterImageLive.startRosterImageLive(), stop: () => rosterImageLive.stopRosterImageLive() },
    // The addon download centre in Discord (docs/addons.md): new versions checked every 15 minutes, announced and
    // marked "NEU", the centre redrawn or posted anew; nothing until a centre is posted.
    { name: "addonCenter", start: () => addonCenter.startAddonCenter(), stop: () => addonCenter.stopAddonCenter() },
    // Once after the start: guild bank items without a current name (none yet, or the
    // German ones stored before the names turned English) are looked up again.
    { name: "guildBankItemMeta", start: () => guildBankItemMeta.startMetaRefresh(), stop: () => guildBankItemMeta.stopMetaRefresh() },
    // Softres lists the raid leads made on softres.it and posted into the raid channel while the bot was away.
    { name: "softresDetect", start: () => softresDetect.startSoftresDetect(), stop: () => softresDetect.stopSoftresDetect() },
    // the softres cards in the raid channels: "Signed up x / y" kept current (every 10 min)
    { name: "softresStatus", start: () => softresStatus.startSoftresStatus(), stop: () => softresStatus.stopSoftresStatus() },
    // Hourly snapshot of DATA_DIR into BACKUP_DIR (#691, docs/data-storage.md); only on the live bot unless BACKUP_ENABLED=1.
    { name: "backupSnapshots", start: () => backupSnapshots.startBackupJob({ commit: () => versionInfo().commit }), stop: () => backupSnapshots.stopBackupJob() },
    // Every 30 minutes: DM to ADMIN_USER_ID when a backup part failed or turned red (#696), at most once a day per part.
    // Weekly restore probe (#694, docs/backup.md): the newest snapshot played back into a scratch directory and read by
    // every store; on the slot of the settings (default Wednesday 04:30), never on a raid evening. Same switch as the snapshots.
    { name: "backupRestoreTest", start: () => backupRestoreTest.startRestoreTestJob(), stop: () => backupRestoreTest.stopRestoreTestJob() },
    { name: "backupAlerts", start: () => backupAlerts.startBackupAlerts(), stop: () => backupAlerts.stopBackupAlerts() },
    // Every minute (and right after an event changes): the raids' temporary voice channels are opened ahead of the
    // start and closed when empty after the end or at the latest close (docs/channels.md); the state survives restarts.
    { name: "tempVoice", start: () => tempVoiceJob.startTempVoice(), stop: () => tempVoiceJob.stopTempVoice() },
    // Daily at 07:00 Berlin, live instance only: the game-data watch checks the hotfix pages, the simulator release,
    // the BiS guides and the open data PRs and posts its report to the admin channel (docs/game-data-watch.md).
    { name: "gameDataWatch", start: () => gameDataJob.startGameDataJob(), stop: () => gameDataJob.stopGameDataJob() },
];

let running = false;

/**
 * Start every background job once (idempotent: a second call starts nothing).
 * Pass the bot client, so the jobs that talk to Discord find it.
 * @returns {string[]} the names of the jobs, in start order
 */
function startJobs(client) {
    if (client) discord.setClient(client);
    const names = JOBS.map((job) => job.name);
    if (running) return names;
    running = true;
    for (const job of JOBS) budget.runInBackground(() => job.start());
    console.log(`Background jobs started: ${names.join(", ")}`);
    return names;
}

/** Stop every background job, in reverse start order (idempotent). */
function stopJobs() {
    for (const job of [...JOBS].reverse()) job.stop();
    running = false;
}

module.exports = { startJobs, stopJobs, JOBS };
