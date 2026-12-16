// The NPC portraits shipped with the client: public/mobs/<npc>.png and public/bosses/<npc>.jpg. Only these are
// requested; any other mob:<npc>/boss:<npc> goes straight to its model sprite or the fallback, so no 404 lands in
// the console. A test (portraitFiles.test.ts) keeps both lists equal to the folders: add a file, add its id here.

/** NPC ids with a portrait in public/mobs (PNG). */
export const MOB_PORTRAITS: ReadonlySet<string> = new Set([
    "16151", "17646", "17864", "17895", "17897", "17898", "17899", "20060", "20062", "20063", "20064", "21958", "21964",
    "21965", "21966", "22009", "22035", "22036", "22056", "22853", "22855", "22949", "22950", "22951", "22952", "22954",
    "22997", "23109", "23111", "23197", "23215", "23216", "23318", "23339", "23375", "23418", "23419", "23420", "23421",
    "23498", "23523", "24892", "25772",
]);

/** Ids with a picture in public/bosses (JPG). */
export const BOSS_PORTRAITS: ReadonlySet<string> = new Set([
    "601", "602", "603", "604", "605", "606", "607", "608", "609", "618", "619", "620", "621", "622", "623", "624", "625",
    "626", "627", "628", "649", "650", "651", "652", "653", "654", "655", "656", "657", "658", "659", "661", "662", "724",
    "725", "726", "727", "728", "729", "730", "731", "732", "733", "1189", "1190", "1191", "1192", "1193", "1194", "3337",
    "3338", "3339", "3340", "3341", "3342", "3343", "3344", "3345", "3346", "3347", "3348", "3349", "3483", "3484", "3485",
    "3486", "3487", "3488", "3489", "3490", "3491", "251084",
]);
