import { useEffect, useState } from "react";
import { useT } from "../../i18n";
import {
    addTwitchStreamer, approveTwitchRequest, searchTwitchMembers, updateTwitchStreamer,
    type ApiError, type Role, type TextChannel, type TwitchLastUsed, type TwitchLimits, type TwitchMember, type TwitchMention,
    type TwitchOwner, type TwitchRequest, type TwitchStreamer, type TwitchStreamerInput, type TwitchView,
} from "../../api";
import { useToast } from "../../components/shell/Jobs";
import { Modal } from "../../components/ui/overlay/Modal";
import { Button } from "../../components/ui/Button";
import Chip from "../../components/ui/Chip";
import Field from "../../components/ui/form/Field";
import Switch from "../../components/ui/form/Switch";
import { CheckIcon, PlusIcon, SaveIcon, XIcon } from "../../components/ui/icons/icons";
import { ChannelPicker, RolePicker } from "../../components/settings/settingsUi";
import { addTwitchGame, TWITCH_PLACEHOLDERS, twitchErrorText, twitchRequestErrorText, twitchRoleWontPing } from "../../lib/settings/twitch";

/** How long the raider search waits after the last key before it asks the server. */
const SEARCH_DELAY_MS = 250;
const SEARCH_MIN = 2;

export type StreamerDialogMode = "add" | "edit" | "assign" | "approve";

/**
 * One dialog for a Twitch entry (docs/twitch.md): adding, editing, assigning a raider and
 * approving a raider's request. The raider is a member of the server; picking one counts as
 * the approval of a request (the raider sees the channel as approved in the profile and can
 * take it out), "ohne Raider" keeps an entry of the orga. The name stays fixed once saved, it
 * identifies the entry. A new entry starts with the values the orga used last.
 */
export default function StreamerDialog({
    guildId, mode, streamer = null, request = null, limits, mention, lastUsed, channels, roles,
    onClose, onSaved, onGone, onStale, onSwitched,
}: {
    guildId: string;
    mode: StreamerDialogMode;
    streamer?: TwitchStreamer | null;
    request?: TwitchRequest | null;
    limits: TwitchLimits;
    mention: TwitchMention;
    lastUsed?: TwitchLastUsed;
    channels: TextChannel[];
    roles: Role[];
    onClose: () => void;
    onSaved: (view: TwitchView, login: string) => void;
    /** The request does not exist any more, or is not the one the orga saw. */
    onGone?: () => void;
    /** The list behind the dialog is out of date; the dialog stays. */
    onStale?: () => void;
    onSwitched: () => void;
}) {
    const t = useT();
    const toast = useToast();
    const fresh = !streamer;
    const known = (id: string) => channels.some((c) => c.id === id);
    const startChannel = streamer?.channelId || (lastUsed && known(lastUsed.channelId) ? lastUsed.channelId : "");
    const startRole = streamer ? streamer.roleId : (lastUsed && (!lastUsed.roleId || roles.some((r) => r.id === lastUsed.roleId)) ? lastUsed.roleId : "");
    const initialOwner: TwitchOwner | null = request ? { userId: request.userId, userName: request.userName } : streamer?.owner || null;
    const initialOwnerId = streamer?.owner?.userId || "";

    const [login, setLogin] = useState(request?.login || streamer?.login || "");
    const [channelId, setChannelId] = useState(startChannel);
    const [roleId, setRoleId] = useState(startRole);
    const [text, setText] = useState(streamer?.text || "");
    const [textShown, setTextShown] = useState(!!streamer?.text);
    const [games, setGames] = useState<string[]>(streamer ? streamer.games : lastUsed?.games || []);
    const [gameInput, setGameInput] = useState("");
    const [gameError, setGameError] = useState("");
    const [owner, setOwner] = useState<TwitchOwner | null>(initialOwner);
    // an existing entry without a raider is "ohne Raider"; assigning means looking for one
    const [noRaider, setNoRaider] = useState(!!streamer && !streamer.owner && mode !== "assign");
    const [query, setQuery] = useState("");
    const [search, setSearch] = useState<{ query: string; results: TwitchMember[]; failed: boolean } | null>(null);
    const [busy, setBusy] = useState(false);

    const trimmed = query.trim();
    const searching = !owner && !noRaider && trimmed.length >= SEARCH_MIN;
    useEffect(() => {
        if (!searching) return undefined;
        let live = true;
        const timer = setTimeout(() => {
            searchTwitchMembers(trimmed)
                .then((found) => { if (live) setSearch({ query: trimmed, results: found.results, failed: false }); })
                .catch(() => { if (live) setSearch({ query: trimmed, results: [], failed: true }); });
        }, SEARCH_DELAY_MS);
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [searching, trimmed]);

    const textOver = text.length > limits.textLength;
    /** The raider the entry will have: an id, "" for none, undefined while undecided. */
    const nextOwnerId = request ? request.userId : owner ? owner.userId : noRaider ? "" : undefined;
    const grants = !!owner && owner.userId !== initialOwnerId && !request;
    const releases = !!initialOwnerId && nextOwnerId === "";
    const ownLogin = (streamer?.login || "").toLowerCase();

    function addGame() {
        const next = addTwitchGame(games, gameInput, limits);
        setGameError(next.error);
        if (next.error) return;
        setGames(next.games);
        setGameInput("");
    }

    async function save() {
        // a name still in the input counts: the dialog must not drop it without a word
        const pending = addTwitchGame(games, gameInput, limits);
        setGameError(pending.error);
        if (pending.error || nextOwnerId === undefined) return;
        setBusy(true);
        try {
            const input: TwitchStreamerInput = { login: login.trim(), channelId, roleId, text: textShown ? text : "", games: pending.games };
            if (fresh || nextOwnerId !== initialOwnerId) {
                input.userId = nextOwnerId;
                input.userName = owner?.userName || "";
            }
            let view: TwitchView;
            if (request) view = await approveTwitchRequest(guildId, { userId: request.userId, login: request.login, channelId, roleId, text: input.text || "", games: pending.games });
            else if (streamer) view = await updateTwitchStreamer(guildId, input);
            else view = await addTwitchStreamer(guildId, input);
            onSaved(view, login.trim());
        } catch (e) {
            const err = e as ApiError;
            if (err.code === "server_switched") onSwitched();
            if (request && (err.code === "not_found" || err.code === "request_changed")) onGone?.();
            if (request && (err.code === "duplicate_streamer" || err.code === "too_many")) onStale?.();
            toast(request ? twitchRequestErrorText(err) : twitchErrorText(err), "err");
        } finally {
            setBusy(false);
        }
    }

    const title = mode === "approve" ? t("settings.twitch.modal.approveTitle")
        : mode === "assign" ? t("twitch.dialog.assignTitle")
            : mode === "edit" ? t("settings.twitch.modal.editTitle") : t("settings.twitch.modal.addTitle");
    const results = search && search.query === trimmed ? search : null;

    return (
        <Modal
            open
            onClose={onClose}
            icon="twitch"
            tone="settings"
            title={title}
            width={480}
            initialFocus={mode === "assign" ? "#tws-raider" : request ? "#tws-channel" : "input"}
            footer={(
                <>
                    <Button variant="ghost" onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
                    <Button
                        variant={request ? "yes" : "go"}
                        icon={request ? <CheckIcon /> : <SaveIcon />}
                        onClick={() => void save()}
                        disabled={busy || !login.trim() || !channelId || textOver || nextOwnerId === undefined}
                    >
                        {busy ? t("settings.saving") : request ? t("settings.twitch.modal.approveAction") : t("common.save")}
                    </Button>
                </>
            )}
        >
            <Field
                label={request ? t("settings.twitch.modal.requestLogin") : t("settings.twitch.modal.login")}
                htmlFor="tws-login"
                className="tws-field"
            >
                <input
                    id="tws-login"
                    value={login}
                    readOnly={!!streamer || !!request}
                    placeholder={t("settings.twitch.modal.loginPlaceholder")}
                    onChange={(e) => setLogin(e.target.value)}
                />
            </Field>

            <Field
                label={t("twitch.dialog.raider")}
                htmlFor={owner || noRaider || request ? undefined : "tws-raider"}
                className="tws-field"
                hint={owner || noRaider || request ? undefined : t("twitch.dialog.raiderHint")}
            >
                {owner ? (
                    <div className="tws-owner">
                        <span className="tws-owner-name">{owner.userName || owner.userId}</span>
                        {!request && (
                            <>
                                <Button size="sm" variant="ghost" onClick={() => { setOwner(null); setNoRaider(false); setQuery(""); }}>
                                    {t("twitch.dialog.change")}
                                </Button>
                                <Button size="sm" variant="no" icon={<XIcon />} data-tip={t("twitch.dialog.releaseTip")} onClick={() => { setOwner(null); setNoRaider(true); }}>
                                    {t("twitch.dialog.release")}
                                </Button>
                            </>
                        )}
                    </div>
                ) : !noRaider && (
                    <div className="tws-search">
                        <input
                            id="tws-raider"
                            value={query}
                            autoComplete="off"
                            placeholder={t("twitch.dialog.raiderPlaceholder")}
                            onChange={(e) => setQuery(e.target.value)}
                        />
                        {searching && (
                            <div className="tws-results" role="listbox" aria-label={t("twitch.dialog.raider")}>
                                {!results && <p className="tws-results-note">{t("twitch.dialog.searching")}</p>}
                                {results?.failed && <p className="tws-results-note" role="alert">{t("twitch.dialog.searchFailed")}</p>}
                                {results && !results.failed && !results.results.length && <p className="tws-results-note">{t("twitch.dialog.noResults")}</p>}
                                {results?.results.map((m) => {
                                    const taken = !!m.login && m.login.toLowerCase() !== ownLogin;
                                    return (
                                        <button
                                            key={m.userId}
                                            type="button"
                                            role="option"
                                            aria-selected={false}
                                            className="tws-result"
                                            disabled={taken}
                                            onClick={() => setOwner({ userId: m.userId, userName: m.displayName })}
                                        >
                                            <span className="tws-cut">{m.displayName}</span>
                                            {taken && <span className="tws-result-note">{t("twitch.dialog.hasChannel", { login: m.login })}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
                {!request && !owner && (
                    <Switch checked={noRaider} onChange={setNoRaider} label={t("twitch.dialog.noRaider")} className="tws-noraider" />
                )}
                {grants && <p className="tws-grant" role="status">{t("twitch.dialog.grant", { name: owner.userName || owner.userId })}</p>}
                {releases && <p className="tws-grant" role="status">{t("twitch.dialog.released", { name: streamer?.owner?.userName || initialOwnerId })}</p>}
                {nextOwnerId === undefined && !trimmed && <p className="tws-hint">{t("twitch.dialog.needsRaider")}</p>}
            </Field>

            <Field
                label={t("settings.twitch.modal.channel")}
                htmlFor="tws-channel"
                className="tws-field"
                hint={request && !channelId ? t("settings.twitch.modal.approveNeedsChannel") : undefined}
            >
                <ChannelPicker id="tws-channel" value={channelId} channels={channels} onChange={setChannelId} placeholder={t("settings.twitch.modal.channelPlaceholder")} />
            </Field>
            <Field label={t("settings.twitch.modal.role")} htmlFor="tws-role" className="tws-field">
                <RolePicker id="tws-role" value={roleId} roles={roles} onChange={setRoleId} placeholder={t("settings.twitch.modal.rolePlaceholder")} />
                {twitchRoleWontPing(mention, roleId) && <p className="tws-noping-hint" role="status">{t("settings.twitch.modal.roleNoPing")}</p>}
            </Field>
            <Field
                label={t("settings.twitch.modal.games")}
                htmlFor="tws-game"
                className="tws-field"
                hint={t("settings.twitch.modal.gamesHint")}
                error={gameError || undefined}
            >
                <div className="tws-game-add">
                    <input
                        id="tws-game"
                        value={gameInput}
                        placeholder={t("settings.twitch.modal.gamesPlaceholder")}
                        onChange={(e) => {
                            setGameInput(e.target.value);
                            setGameError("");
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                addGame();
                            }
                        }}
                    />
                    <Button variant="ghost" icon={<PlusIcon />} onClick={addGame} disabled={!gameInput.trim()}>{t("settings.twitch.modal.gamesAdd")}</Button>
                </div>
                {games.length > 0 && (
                    <div className="tws-games">
                        {games.map((game) => (
                            <Chip
                                key={game}
                                className="tws-game"
                                removeLabel={t("settings.twitch.modal.gamesRemove", { game })}
                                onRemove={() => setGames(games.filter((g) => g !== game))}
                            >
                                {game}
                            </Chip>
                        ))}
                    </div>
                )}
                <span className="tws-counter">{t("settings.twitch.modal.gamesCount", { count: games.length, max: limits.games })}</span>
            </Field>

            {textShown ? (
                <Field
                    label={t("twitch.dialog.textToggle")}
                    htmlFor="tws-text"
                    className="tws-field"
                    hint={t("settings.twitch.modal.textHint", { placeholders: TWITCH_PLACEHOLDERS })}
                >
                    <textarea id="tws-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
                    <span className="tws-text-foot">
                        <span className={`tws-counter${textOver ? " tws-counter-over" : ""}`}>
                            {t("settings.twitch.modal.textCount", { count: text.length, max: limits.textLength })}
                        </span>
                        <Button size="sm" variant="ghost" icon={<XIcon />} onClick={() => { setText(""); setTextShown(false); }}>{t("twitch.dialog.textClose")}</Button>
                    </span>
                </Field>
            ) : (
                <Button variant="ghost" icon={<PlusIcon />} className="tws-text-open" onClick={() => setTextShown(true)}>{t("twitch.dialog.textOpen")}</Button>
            )}
        </Modal>
    );
}
