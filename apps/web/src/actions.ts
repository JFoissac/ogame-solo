import type { ClientSession } from './session/types.ts';
import type { PlayerCommand } from './session/types.ts';
import { audio } from './audio.ts';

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
    audio.play('uiError');
    notify(result.message, 'error');
    return false;
  }
  // Retour sonore de l'action acceptée (les fins de file passent par AudioBridge).
  switch (command.type) {
    case 'enqueueBuilding':
      audio.play('buildStart');
      break;
    case 'enqueueResearch':
    case 'queueResearch':
      audio.play('researchStart');
      break;
    case 'enqueueUnit':
      audio.play('shipLaunch');
      break;
    case 'launchFleet':
      audio.play('fleetDepart');
      break;
    case 'claimDailyGift':
    case 'claimOrder':
      audio.play('dailyReward');
      break;
    case 'chooseDecree':
      audio.play('decreeActivate');
      break;
    default:
      break;
  }
  return true;
}
