import type { ClientSession } from './session/types.ts';
import type { PlayerCommand } from './session/types.ts';

export async function runCommand(
  session: ClientSession,
  command: PlayerCommand,
  notify: (message: string, kind?: 'info' | 'success' | 'error') => void,
): Promise<boolean> {
  if (session.mode === 'server' && session.getView().readOnly) {
    notify('Reconnexion au serveur : action désactivée.', 'error');
    return false;
  }
  const result = await session.command(command);
  if (!result.ok) {
    notify(result.message, 'error');
    return false;
  }
  return true;
}
