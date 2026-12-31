import type { RememberedName } from './types';

/** Two names with the same key are the same player. */
export function playerKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Two names with the same key are the same PokerNow alias, allowing for OCR look-alikes. */
export function pokerNowKey(name: string): string {
  return playerKey(name).replace(/[i1|]/g, 'l');
}

/** One name per player, keeping the first spelling. */
function distinctPlayers(names: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of names) {
    const key = playerKey(name);
    if (key && !byKey.has(key)) byKey.set(key, name);
  }
  return Array.from(byKey.values());
}

/** Returns '' when the user has to choose. */
export function suggestPlayer(
  pokerNowName: string | null,
  remembered: RememberedName[],
  knownNames: string[]
): string {
  if (!pokerNowName || !playerKey(pokerNowName)) return '';
  const alias = pokerNowKey(pokerNowName);
  const known = distinctPlayers(knownNames);
  const findKnown = (name: string) => known.find((k) => playerKey(k) === playerKey(name));

  // OCR cannot tell look-alike players apart, so not even an exact match is certain.
  const similar = known.filter((k) => pokerNowKey(k) === alias);
  if (similar.length > 1) return '';

  const matches = distinctPlayers(
    remembered.filter((r) => pokerNowKey(r.pokerNowName) === alias).map((r) => r.playerName)
  );
  if (matches.length > 1) return '';
  if (matches.length === 1) return findKnown(matches[0]) ?? matches[0];

  return similar[0] ?? pokerNowName.trim();
}

export function playerStatus(playerName: string, knownNames: string[]): 'existing' | 'new' | 'empty' {
  const key = playerKey(playerName);
  if (!key) return 'empty';
  return knownNames.some((name) => playerKey(name) === key) ? 'existing' : 'new';
}
