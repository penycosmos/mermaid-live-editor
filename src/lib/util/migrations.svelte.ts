import { injectHistoryIDs } from '$lib/components/History/historyState.svelte';
import { persisted } from '$lib/util/persist.svelte';
import { clearDefaultThemeConfig } from './state.svelte';

const migrationState = persisted('migrations', { version: -1 });

// Applied in insertion order and tracked by index, so only ever append here.
// Resolved lazily: the state module imports util.ts, which imports this file,
// so exports such as clearDefaultThemeConfig are not initialised yet while this
// module is being evaluated.
export const applyMigrations = (): void => {
  const { version } = migrationState.value;
  const allMigrations = Object.entries({ injectHistoryIDs, clearDefaultThemeConfig });
  if (version === allMigrations.length - 1) return;
  console.log(`Current migration version: v${version}. Migrating to v${allMigrations.length - 1}.`);
  for (let i = version + 1; i < allMigrations.length; i++) {
    const [name, fn] = allMigrations[i];
    console.log(`Applying migration ${i}: ${name}.`);
    fn();

    migrationState.value = { version: i };
  }
};
