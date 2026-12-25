/**
 * Parts of the game that are set aside for now. Nothing of them is deleted: their code stays where it is, their files lie in `stored`.
 * `node scripts/extras.cjs intro on` (or `guard on`) brings one back, `off` sets it aside again; then build the game anew.
 */
/** The film of how it began, and "Watch the intro" in the menu. */
export const INTRO: boolean = false;
/** The security guard who runs after the player, catches them, and his black cars on the road. */
export const GUARD: boolean = false;
