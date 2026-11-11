import { eq } from "drizzle-orm";
import { database } from "./client";
import { lastfmProfile, syncState } from "./schema";

export interface BackfillState {
  profileId: number;
  startedAt: Date;
  nextPage: number;
  totalPages: number;
  done: boolean;
}

/** Creates the profile and a fixed backfill window on the first run. */
export async function getOrStartBackfill(username: string): Promise<BackfillState> {
  return database.transaction(async (transaction) => {
    const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
    const [profile] = await transaction
      .insert(lastfmProfile)
      .values({ username: normalizedUsername })
      .onConflictDoUpdate({
        target: lastfmProfile.username,
        set: { username: normalizedUsername },
      })
      .returning({ id: lastfmProfile.id });

    await transaction.insert(syncState)
      .values({ profileId: profile.id, backfillStartedAt: new Date() })
      .onConflictDoNothing();

    const [state] = await transaction.select().from(syncState).where(eq(syncState.profileId, profile.id));
    if (!state?.backfillStartedAt) throw new Error("Não foi possível inicializar o estado do backfill.");

    return {
      profileId: profile.id,
      startedAt: state.backfillStartedAt,
      nextPage: state.backfillNextPage,
      totalPages: state.backfillTotalPages,
      done: state.backfillDone,
    };
  });
}

export async function saveBackfillProgress(
  profileId: number,
  progress: { nextPage: number; totalPages: number; done: boolean },
): Promise<void> {
  await database.update(syncState)
    .set({
      backfillNextPage: progress.nextPage,
      backfillTotalPages: progress.totalPages,
      backfillDone: progress.done,
      updatedAt: new Date(),
    })
    .where(eq(syncState.profileId, profileId));
}
