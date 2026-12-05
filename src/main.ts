import { Actor, log } from 'apify';
import { runPodcastHostIntel } from './runner.js';
import type { ActorInput } from './types.js';

await Actor.init();

try {
  const rawInput = (await Actor.getInput<Partial<ActorInput>>()) ?? {};

  const stats = await runPodcastHostIntel(rawInput, {
    chargeFn: async ({ eventName, count }) => {
      const res = await Actor.charge({ eventName, count });
      return {
        eventChargeLimitReached: Boolean(res?.eventChargeLimitReached),
        chargedCount: typeof res?.chargedCount === 'number' ? res.chargedCount : 0,
      };
    },
    pushDataFn: async (data) => {
      await Actor.pushData(data);
    },
    log: {
      info: (msg) => log.info(msg),
      warning: (msg) => log.warning(msg),
    },
  });

  const statusMsg = `Discovered ${stats.candidatesDiscovered} podcasts, emitted ${stats.podcastsEmitted} leads (filtered: ${stats.podcastsFilteredOut}, errors: ${stats.errorsCount}, charged: ${stats.eventsCharged}${stats.chargeLimitReached ? ', max charge limit reached' : ''})`;
  log.info(statusMsg);
  await Actor.exit({ statusMessage: statusMsg });
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  log.error(`Actor failed: ${message}`);
  await Actor.fail(message);
}
