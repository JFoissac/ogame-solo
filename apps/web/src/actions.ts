import type { LocalGameSession } from './session/localSession.ts';
import type { PlayerCommand } from './session/types.ts';

export async function runCommand(
  session: LocalGameSession,
  command: PlayerCommand,
  notify: (message: string, kind?: 'info' | 'success' | 'error') => void,
): Promise<boolean> {
  const result = await session.command(command);
  if (!result.ok) {
    notify(result.message, 'error');
    return false;
  }
  return true;
}
