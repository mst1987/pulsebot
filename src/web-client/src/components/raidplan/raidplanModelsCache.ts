// The shared answer of useRaidplanModels, apart from the hook so the model upload under "System" can forget it
// without pulling the stage code (and its classes) into its page (stylesheetReach.test.js).

export const modelsCache: { data: unknown; pending: Promise<unknown> | null } = { data: null, pending: null };

/** Forget the shared answer: tests, and the model upload under "System" after it changed the models. */
export function resetRaidplanModels(): void {
    modelsCache.data = null;
    modelsCache.pending = null;
}
