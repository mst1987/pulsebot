// "Namen korrigieren" from the setup's raider panel (raider/RaiderPanel): the same dialog
// as on the profile page ("Charakter bearbeiten"), opened on its armory way. It
// changes the character in the raider's profile, so rosters, signups and the
// setups of the coming raids follow (services/characters/characterEdit.js).
import { useEffect } from "react";
import { editCharacterOf, getLogCharactersOf } from "../../../api";
import { checkArmoryOf, getCharacterOf } from "../../../api/events/setupGear";
import EditCharacterDialog from "../../../components/character/EditCharacterDialog";
import { useApi } from "../../../hooks/useApi";
import { editToast } from "../../../lib/profile/allCharacters";

export function RenameCharacter({ userId, profileKey, before, onDone, onFailed }: {
    userId: string; profileKey: string;
    /** what must be through first: the moves still on their way to the server */
    before: () => Promise<unknown>;
    /** saved, with the line that says what came along; or closed without a change */
    onDone: (message?: string) => void;
    onFailed: (message: string) => void;
}) {
    const target = useApi(() => getCharacterOf(userId, profileKey), [userId, profileKey]);
    const failed = target.error?.message || "";
    useEffect(() => {
        if (failed) onFailed(failed);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per failure, the callback is new on every render
    }, [failed]);
    const { data } = target;
    if (!data) return null;
    return (
        <EditCharacterDialog
            character={data.character} classes={data.classes} lastName={data.lastName} owner={data.owner}
            checkArmory={(q) => checkArmoryOf(userId, profileKey, q)} armoryFirst
            loadLog={(q) => getLogCharactersOf(userId, profileKey, q)}
            onClose={() => onDone()}
            onSave={async (input) => {
                await before();
                const res = await editCharacterOf(userId, profileKey, input);
                onDone(editToast(data.character.name, res.renamed ? res.renamed.toName : null, res.moved));
            }}
        />
    );
}
