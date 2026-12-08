import type { UnitId } from '@ogame/data';
import type { CombatReplayLog, World } from '@ogame/sim';
import { capitalPlanet, listEmpireChoices } from '@ogame/sim';
import { buildPreviews, fleetPreview, unitPreview } from './previews.ts';
import { LATEST_CHANGELOG } from '../changelog.ts';
import type {
  ClientSession,
  CommandErrorCode,
  CommandResult,
  FlightInput,
  FlightPreviewView,
  GameView,
  LlmPublicState,
  LoadResult,
  PlayerCommand,
  Previews,
  UnitPreview,
} from './types.ts';

interface ServerState {
  saveVersion: number;
  seq: number;
  hash: string;
  gameMs: number;
  started?: boolean;
  world: World;
  changelogSeen?: string | null;
  llm?: LlmPublicState;
}

interface WsState {
  type: 'state';
  seq: number;
  saveVersion: number;
  world: World;
  hash: string;
  gameMs: number;
  started?: boolean;
  llm?: LlmPublicState;
}

type ConnectionState = 'online' | 'offline' | 'auth';

const RECONNECT_STEPS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

function selectedDefault(world: World, playerEmpireId: number): number {
  try {
    return capitalPlanet(world, playerEmpireId).id;
  } catch {
    return world.planets.find((planet) => planet.ownerId === playerEmpireId)?.id ?? 0;
  }
}

/**
 * Session cliente d'un serveur autoritaire. Elle ne calcule jamais le temps ni
 * les coûts : elle affiche les snapshots reçus et envoie des commandes.
 */
export class RemoteGameSession implements ClientSession {
  readonly mode = 'server' as const;
  private world: World | null = null;
  private changelogSeenValue: string | null = null;
  private changelogEligibleValue = false;
  private playerEmpireId = 0;
  private selectedPlanetId = 0;
  private seq = 0;
  private version = 0;
  private started = false;
  private llm: LlmPublicState | null = null;
  private viewCache: GameView | null = null;
  private previewsCache: { version: number; value: Previews } | null = null;
  private readonly listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectIndex = 0;
  private connection: ConnectionState = 'offline';
  private authRequired = false;
  private playerRequired = false;
  private playerPseudo: string | null = null;
  private isDefaultPlayer = false;
  private stopped = false;

  getView(): GameView {
    if (this.world === null) throw new Error('Aucun monde serveur chargé');
    if (this.viewCache !== null && this.viewCache.version === this.version) return this.viewCache;
    this.viewCache = {
      version: this.version,
      world: this.world,
      playerEmpireId: this.playerEmpireId,
      selectedPlanetId: this.selectedPlanetId,
      saveStatus: 'saved',
      saveError: null,
      timeScale: 1,
      catchup: null,
      readOnly: this.connection !== 'online',
      notice: null,
      ...(this.llm === null ? {} : { llm: this.llm }),
    };
    return this.viewCache;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  needsLogin(): boolean {
    return this.authRequired;
  }

  needsPlayer(): boolean {
    return this.playerRequired;
  }

  getPlayerPseudo(): string | null {
    return this.playerPseudo;
  }

  getTutorialScope(): string | null {
    if (this.playerPseudo === null || this.isDefaultPlayer) return null;
    return this.playerPseudo;
  }

  get changelogSeen(): string | null {
    return this.changelogSeenValue;
  }

  get changelogEligible(): boolean {
    return this.changelogEligibleValue;
  }

  async markChangelogSeen(version: string): Promise<void> {
    const response = await fetch('/api/changelog/seen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ version }),
    });
    if (!response.ok) throw new Error(`Enregistrement refusé (${response.status}).`);
    this.changelogSeenValue = version;
    this.notify();
  }

  needsNewGame(): boolean {
    return this.world !== null && !this.started;
  }

  isConnected(): boolean {
    return this.connection === 'online';
  }

  async load(): Promise<LoadResult> {
    // Après un logout, la session peut se reconnecter sans rechargement de
    // page : le drapeau d'arrêt ne doit pas rester armé et bloquer la WebSocket.
    this.stopped = false;
    try {
      const me = await fetch('/api/player/me', { credentials: 'same-origin' });
      if (me.ok) {
        const identity = (await me.json()) as {
          pseudo?: unknown;
          isDefault?: unknown;
        };
        this.playerPseudo = typeof identity.pseudo === 'string' ? identity.pseudo : null;
        this.isDefaultPlayer = identity.isDefault === true;
      }
    } catch {
      // Le bootstrap /api/world donnera l'erreur utile.
    }
    const response = await fetch('/api/world', { credentials: 'same-origin' });
    if (response.status === 401) {
      const body = (await response.json().catch(() => ({}))) as { code?: string };
      if (body.code === 'PLAYER_REQUIRED') {
        this.playerRequired = true;
        this.authRequired = false;
        this.connection = 'auth';
        this.notify();
        return { status: 'error', message: 'Choisissez un pseudo pour entrer.' };
      }
      this.authRequired = true;
      this.connection = 'auth';
      this.notify();
      return { status: 'error', message: 'Connexion au serveur requise.' };
    }
    if (!response.ok) return { status: 'error', message: `Serveur indisponible (${response.status}).` };
    const state = (await response.json()) as ServerState;
    this.applyState(state);
    // Un monde chargé depuis un cookie existait déjà : le changelog s'applique.
    this.changelogEligibleValue = true;
    this.changelogSeenValue = state.changelogSeen ?? this.changelogSeenValue;
    this.authRequired = false;
    this.connect();
    return { status: 'loaded' };
  }

  async enterPlayer(pseudo: string): Promise<void> {
    const response = await fetch('/api/player/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ pseudo }),
    });
    const body = (await response.json().catch(() => ({}))) as ServerState & {
      ok?: boolean;
      pseudo?: string;
      existing?: boolean;
      isDefault?: boolean;
      changelogSeen?: string | null;
      message?: string;
    };
    if (!response.ok || body.ok !== true || typeof body.pseudo !== 'string') {
      throw new Error(body.message ?? `Entrée refusée (${response.status}).`);
    }
    this.playerPseudo = body.pseudo;
    this.isDefaultPlayer = body.isDefault === true;
    this.changelogEligibleValue = body.existing === true;
    this.changelogSeenValue = body.changelogSeen ?? null;
    if (body.existing !== true) {
      // Nouveau monde : le changelog courant est marqué lu pour ne pas
      // s'afficher au prochain chargement par-dessus le tutoriel (D120).
      try {
        await this.markChangelogSeen(LATEST_CHANGELOG.version);
      } catch {
        // Best effort : le popup ne doit jamais bloquer l'entrée.
      }
    }
    this.playerRequired = false;
    this.authRequired = false;
    this.stopped = false;
    if (body.world !== undefined) this.applyState(body);
    else await this.load();
    if (this.socket === null) this.connect();
  }

  async logoutPlayer(): Promise<void> {
    await fetch('/api/player/logout', { method: 'POST', credentials: 'same-origin' });
    this.disconnect();
    this.playerPseudo = null;
    this.isDefaultPlayer = false;
    this.playerRequired = true;
    this.authRequired = false;
    this.world = null;
    this.connection = 'auth';
    this.notify();
  }

  async login(password: string): Promise<void> {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password }),
    });
    if (!response.ok) throw new Error('Mot de passe refusé.');
    const result = await this.load();
    if (result.status !== 'loaded') throw new Error(result.message ?? 'Connexion impossible.');
  }

  async logout(): Promise<void> {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    this.disconnect();
    this.authRequired = true;
    this.world = null;
    this.connection = 'auth';
    this.notify();
  }

  async refresh(): Promise<void> {
    if (this.world === null) return;
    let response: Response;
    try {
      response = await fetch('/api/world', { credentials: 'same-origin' });
    } catch {
      this.connection = 'offline';
      this.notify();
      return;
    }
    if (response.status === 401) {
      await this.handleUnauthorized(response);
      return;
    }
    if (!response.ok) {
      this.connection = 'offline';
      this.notify();
      return;
    }
    this.applyState((await response.json()) as ServerState);
    if (this.socket === null) this.connect();
  }

  async command(command: PlayerCommand): Promise<CommandResult> {
    if (this.world === null) return { ok: false, code: 'UNKNOWN', message: 'Aucun monde chargé.' };
    if (command.type === 'selectPlanet') {
      const planet = this.world.planets.find((item) => item.id === command.planetId);
      if (planet === undefined || planet.ownerId !== this.playerEmpireId) {
        return { ok: false, code: 'TARGET', message: 'Planète inconnue ou étrangère.' };
      }
      this.selectedPlanetId = planet.id;
      this.notify();
      return { ok: true, at: this.world.nowMs };
    }
    if (this.connection !== 'online') {
      return { ok: false, code: 'UNKNOWN', message: 'Serveur hors ligne : action impossible.' };
    }
    const commandId = crypto.randomUUID();
    try {
      let response: Response | null = null;
      // Un timeout peut cacher une commande déjà commitée : le même commandId
      // est rejoué une fois, le serveur renverra alors le résultat mémorisé.
      for (let attempt = 0; attempt < 2 && response === null; attempt += 1) {
        try {
          response = await fetch('/api/command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ commandId, command, baseSeq: this.seq }),
          });
        } catch {
          if (attempt === 1) throw new Error('fetch failed');
        }
      }
      if (response === null) throw new Error('fetch failed');
      if (response.status === 401) {
        await this.handleUnauthorized(response);
        return { ok: false, code: 'UNKNOWN', message: 'Session expirée.' };
      }
      const body = (await response.json()) as {
        ok?: boolean;
        seq?: number;
        code?: string;
        message?: string;
      };
      if (response.status === 409) {
        await this.refresh();
        return {
          ok: false,
          code: 'UNKNOWN',
          message: body.message ?? 'État périmé : resynchronisation effectuée.',
        };
      }
      if (body.ok !== true) {
        return {
          ok: false,
          code: (body.code as CommandErrorCode | undefined) ?? 'UNKNOWN',
          message: body.message ?? 'Commande refusée.',
        };
      }
      await this.refresh();
      return { ok: true, at: this.world?.nowMs ?? 0 };
    } catch {
      this.connection = 'offline';
      this.notify();
      return { ok: false, code: 'UNKNOWN', message: 'Serveur injoignable.' };
    }
  }

  getPreviews(): Previews {
    if (this.world === null) throw new Error('Aucun monde serveur chargé');
    if (this.previewsCache !== null && this.previewsCache.version === this.version) {
      return this.previewsCache.value;
    }
    const value = buildPreviews(this.world, this.playerEmpireId, this.selectedPlanetId);
    this.previewsCache = { version: this.version, value: { ...value, version: this.version } };
    return this.previewsCache.value;
  }

  previewUnit(planetId: number, unitId: UnitId, count: number): UnitPreview {
    if (this.world === null) throw new Error('Aucun monde serveur chargé');
    return unitPreview(this.world, planetId, unitId, count);
  }

  previewFlight(input: FlightInput): FlightPreviewView | { error: string } {
    if (this.world === null) return { error: 'Aucun monde serveur chargé' };
    return fleetPreview(this.world, this.playerEmpireId, input);
  }

  /** Rejeu exact demandé au serveur : les snapshots ne l'embarquent plus. */
  async combatReplay(id: number): Promise<CombatReplayLog | null> {
    const response = await fetch(`/api/combats/${id}/replay`, { credentials: 'same-origin' });
    if (!response.ok) return null;
    const body = (await response.json()) as { replayLog?: CombatReplayLog };
    return body.replayLog ?? null;
  }

  startAutoSave(): void {
    // Le serveur est autoritaire : aucun autosave local.
  }

  stopAutoSave(): void {
    // Le serveur pousse l'état ; fermer la WebSocket au démontage React
    // provoquerait une boucle en développement (StrictMode).
  }

  async saveNow(): Promise<void> {
    // no-op : le serveur sauvegarde.
  }

  advanceBy(): Promise<void> {
    return Promise.reject(new Error('Le temps est contrôlé par le serveur.'));
  }

  markSeen(): void {
    // no-op
  }

  setTimeScale(): void {
    // Le mode serveur ignore l'échelle locale.
  }

  setReadOnly(): void {
    // La lecture seule est déterminée par l'état de connexion.
  }

  listEmpires(seed: number): { id: number; name: string; personality: string }[] {
    return listEmpireChoices(seed);
  }

  async newGame(options: { seed: number; empireId: number }): Promise<void> {
    const response = await fetch('/api/newgame', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ seed: options.seed, empireId: options.empireId }),
    });
    if (response.status === 401) {
      await this.handleUnauthorized(response);
      throw new Error('Session expirée : reconnectez-vous.');
    }
    const body = (await response.json().catch(() => ({}))) as ServerState & {
      ok?: boolean;
      message?: string;
    };
    if (!response.ok || body.ok !== true) {
      throw new Error(body.message ?? `Nouvelle partie refusée (${response.status}).`);
    }
    this.selectedPlanetId = 0;
    this.applyState(body);
    if (this.socket === null) this.connect();
  }

  async replaceGame(): Promise<{ backup: string }> {
    const response = await fetch('/api/replace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ confirm: 'replace' }),
    });
    if (response.status === 401) {
      await this.handleUnauthorized(response);
      throw new Error('Session expirée : reconnectez-vous.');
    }
    const body = (await response.json().catch(() => ({}))) as ServerState & {
      ok?: boolean;
      message?: string;
      backup?: string;
    };
    if (!response.ok || body.ok !== true) {
      throw new Error(body.message ?? `Remplacement refusé (${response.status}).`);
    }
    this.selectedPlanetId = 0;
    this.applyState(body);
    return { backup: body.backup ?? '' };
  }

  hasSave(): Promise<boolean> {
    return Promise.resolve(this.world !== null);
  }

  reset(): Promise<void> {
    return Promise.reject(new Error('Réinitialisation locale indisponible en mode serveur.'));
  }

  clearNotice(): void {
    // Le serveur ne pousse pas de notice locale.
  }

  getLastSeenAtGameMs(): number {
    return 0;
  }

  getSaveSizeBytes(): number {
    return 0;
  }

  getCommandLog(): { at: number; command: PlayerCommand }[] {
    return [];
  }

  async exportSave(): Promise<string> {
    const response = await fetch('/api/export', { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`Export impossible (${response.status}).`);
    }
    return response.text();
  }

  async exportAccount(): Promise<string> {
    const response = await fetch('/api/account/export', { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`Export du compte impossible (${response.status}).`);
    }
    return response.text();
  }

  async deleteAccount(): Promise<void> {
    const response = await fetch('/api/account/delete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'SUPPRIMER' }),
    });
    const parsed = (await response.json().catch(() => ({}))) as { message?: unknown };
    if (!response.ok) {
      throw new Error(
        typeof parsed.message === 'string' ? parsed.message : `Suppression impossible (${response.status}).`,
      );
    }
  }

  importSave(): Promise<void> {
    return Promise.reject(new Error('Import local indisponible en mode serveur.'));
  }

  private applyState(state: ServerState): void {
    if (!Number.isInteger(state.seq) || state.world === undefined) return;
    if (this.world !== null && state.seq < this.seq) return;
    this.world = state.world;
    this.playerEmpireId = state.world.humanEmpireId ?? 0;
    if (state.started !== undefined) this.started = state.started;
    // Le serveur omet `llm` quand le worker est éteint : on efface alors un
    // éventuel état précédent pour ne pas laisser les panneaux LLM affichés.
    this.llm = state.llm ?? null;
    this.selectedPlanetId =
      this.selectedPlanetId > 0 &&
      state.world.planets.some(
        (planet) => planet.id === this.selectedPlanetId && planet.ownerId === this.playerEmpireId,
      )
        ? this.selectedPlanetId
        : selectedDefault(state.world, this.playerEmpireId);
    this.seq = state.seq;
    this.connection = 'online';
    this.authRequired = false;
    this.playerRequired = false;
    this.version += 1;
    this.viewCache = null;
    this.previewsCache = null;
    for (const listener of this.listeners) listener();
  }

  /** Horloge d'affichage seule : ni état, ni connexion, ni recul du temps. */
  private applyTick(seq: number | undefined, gameMs: number | undefined): void {
    if (this.world === null || !Number.isInteger(seq) || !Number.isInteger(gameMs)) return;
    if (seq === undefined || gameMs === undefined) return;
    if (seq > this.seq + 1) {
      void this.refresh();
      return;
    }
    if (seq !== this.seq || gameMs <= this.world.nowMs) return;
    this.world = { ...this.world, nowMs: gameMs };
    this.notify();
  }

  private async handleUnauthorized(response: Response): Promise<void> {
    const body = (await response.json().catch(() => ({}))) as { code?: string };
    this.playerRequired = body.code === 'PLAYER_REQUIRED';
    this.authRequired = !this.playerRequired;
    this.connection = 'auth';
    this.notify();
  }

  private connect(): void {
    if (this.stopped || this.socket !== null || this.playerRequired) return;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      try {
        const message: unknown = JSON.parse(String(event.data));
        if (typeof message !== 'object' || message === null) return;
        const record = message as Partial<Omit<WsState, 'type'>> & { type?: string };
        if (record.type === 'tick') {
          this.applyTick(record.seq, record.gameMs);
          return;
        }
        if (record.type === 'state' && record.world !== undefined) {
          const snapshot = record as WsState;
          if (snapshot.seq > this.seq + 1) {
            void this.refresh();
            return;
          }
          // Un événement de file (fin de construction, message LLM) pousse un
          // `state` sans changer `seq` : même seq accepté si l'horloge n'a pas reculé.
          const sameSeqNewer =
            snapshot.seq === this.seq &&
            this.world !== null &&
            snapshot.world.nowMs >= this.world.nowMs;
          if (snapshot.seq > this.seq || sameSeqNewer) {
            this.applyState({
              saveVersion: snapshot.saveVersion,
              seq: snapshot.seq,
              hash: snapshot.hash,
              gameMs: snapshot.gameMs,
              ...(snapshot.started === undefined ? {} : { started: snapshot.started }),
              world: snapshot.world,
              ...(snapshot.llm === undefined ? {} : { llm: snapshot.llm }),
            });
          }
        }
      } catch {
        // message ignoré
      }
    });
    socket.addEventListener('open', () => {
      this.connection = 'online';
      this.reconnectIndex = 0;
      this.notify();
    });
    socket.addEventListener('close', () => {
      this.socket = null;
      if (this.stopped || this.authRequired) return;
      this.connection = 'offline';
      this.notify();
      this.scheduleReconnect();
    });
    socket.addEventListener('error', () => {
      this.connection = 'offline';
      this.notify();
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.stopped) return;
    const delay = RECONNECT_STEPS[Math.min(this.reconnectIndex, RECONNECT_STEPS.length - 1)] ?? 30_000;
    this.reconnectIndex += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.refresh().then(() => this.connect());
    }, delay);
  }

  private disconnect(): void {
    this.stopped = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.socket?.close();
    this.socket = null;
  }

  private notify(): void {
    this.version += 1;
    this.viewCache = null;
    this.previewsCache = null;
    for (const listener of this.listeners) listener();
  }
}
