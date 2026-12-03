export type GlossaryTheme =
  | 'resources'
  | 'buildings'
  | 'fleets'
  | 'combat'
  | 'intel'
  | 'rituals';

export const GLOSSARY_THEMES: readonly { id: GlossaryTheme; label: string }[] = [
  { id: 'resources', label: 'Ressources & Énergie' },
  { id: 'buildings', label: 'Bâtiments & Technologies' },
  { id: 'fleets', label: 'Flottes & Missions' },
  { id: 'combat', label: 'Combat & Lune' },
  { id: 'intel', label: 'Espionnage & Diplomatie' },
  { id: 'rituals', label: 'Rituels & Univers' },
];

export interface GlossaryEntry {
  id: string;
  term: string;
  theme: GlossaryTheme;
  definition: string;
  aliases?: string[];
}

/**
 * Glossaire en langage simple, une phrase par terme. Il couvre les mots
 * réellement affichés dans l'interface, pas le vocabulaire interne du moteur.
 */
export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: 'serie',
    term: 'Série',
    theme: 'rituals',
    definition: 'Jours consécutifs où le cadeau est réclamé ; un sceau peut couvrir un jour manqué.',
    aliases: ['série', 'streak'],
  },
  {
    id: 'sceau',
    term: 'Sceau de continuité',
    theme: 'rituals',
    definition: 'Objet qui protège la série pendant un jour manqué, deux au maximum en stock.',
    aliases: ['sceau'],
  },
  {
    id: 'rituel',
    term: 'Rituel du jour',
    theme: 'rituals',
    definition: 'Cadeau, ordres, décret et secteur : quelques clics par jour, sans obligation.',
    aliases: ['rituel'],
  },
  {
    id: 'metal',
    term: 'Métal',
    theme: 'resources',
    definition: 'La ressource de base pour construire bâtiments et vaisseaux.',
    aliases: ['M'],
  },
  {
    id: 'crystal',
    term: 'Cristal',
    theme: 'resources',
    definition: 'Une ressource rare qui débloque les technologies et les unités avancées.',
    aliases: ['C'],
  },
  {
    id: 'deuterium',
    term: 'Deutérium',
    theme: 'resources',
    definition: 'Le carburant des flottes et des réacteurs à fusion.',
    aliases: ['D', 'deut'],
  },
  {
    id: 'energy',
    term: 'Énergie',
    theme: 'resources',
    definition: 'Produite par les centrales, elle alimente les mines ; sans elle la production baisse.',
    aliases: ['E'],
  },
  {
    id: 'fields',
    term: 'Champs',
    theme: 'resources',
    definition: 'Les emplacements libres d’une planète ; chaque niveau de bâtiment en occupe un.',
    aliases: ['champ'],
  },
  {
    id: 'queue',
    term: 'File',
    theme: 'buildings',
    definition: 'La liste des constructions ou vaisseaux qui attendent leur tour.',
    aliases: ['file d’attente'],
  },
  {
    id: 'lock',
    term: 'Verrouillage',
    theme: 'buildings',
    definition: 'Un écran reste absent du menu tant que son prérequis n’est pas rempli ; l’aide indique le seuil et l’écran où agir.',
    aliases: ['verrouillé', 'déverrouillage', 'prérequis'],
  },
  {
    id: 'slot',
    term: 'Emplacement de flotte',
    theme: 'fleets',
    definition: 'Chaque flotte en vol ou stationnée occupe un emplacement ; Ordinateur en ajoute.',
    aliases: ['slot', 'slots'],
  },
  {
    id: 'fuel',
    term: 'Carburant',
    theme: 'fleets',
    definition: 'Le deutérium consommé au départ d’une flotte, selon la distance et la vitesse.',
    aliases: ['carburant'],
  },
  {
    id: 'cargo',
    term: 'Soute',
    theme: 'fleets',
    definition: 'La quantité maximale de ressources qu’une flotte peut transporter.',
    aliases: ['soute', 'capacité cargo'],
  },
  {
    id: 'mission',
    term: 'Mission',
    theme: 'fleets',
    definition: 'L’objectif d’une flotte : transporter, attaquer, espionner, coloniser, recycler, explorer ou stationner.',
  },
  {
    id: 'debris',
    term: 'Champ de débris',
    theme: 'fleets',
    definition: 'Les restes d’un combat, récupérables avec un recycleur à la même position.',
    aliases: ['débris', 'champ de débris'],
  },
  {
    id: 'expedition',
    term: 'Expédition',
    theme: 'fleets',
    definition: 'Une mission vers la position 16 qui peut rapporter des ressources, des vaisseaux ou rien.',
  },
  {
    id: 'station',
    term: 'Stationnement',
    theme: 'fleets',
    definition: 'Laisser une flotte en orbite d’une planète alliée ou de la sienne, en occupant un emplacement.',
    aliases: ['stationner', 'stationnement'],
  },
  {
    id: 'recall',
    term: 'Rappel',
    theme: 'fleets',
    definition: 'Faire revenir une flotte en vol ; le carburant de la portion non parcourue est remboursé.',
    aliases: ['rappeler', 'rappel'],
  },
  {
    id: 'astrophysics',
    term: 'Astrophysique',
    theme: 'buildings',
    definition: 'La technologie qui autorise les colonies, les expéditions et les positions lointaines.',
  },
  {
    id: 'computer',
    term: 'Ordinateur',
    theme: 'fleets',
    definition: 'La technologie qui ajoute un emplacement de flotte par niveau.',
  },
  {
    id: 'laboratory',
    term: 'Laboratoire',
    theme: 'buildings',
    definition: 'Le bâtiment qui permet de lancer les recherches ; seul le meilleur labo compte.',
    aliases: ['labo'],
  },
  {
    id: 'shipyard',
    term: 'Chantier spatial',
    theme: 'buildings',
    definition: 'Le bâtiment où l’on construit vaisseaux et défenses.',
    aliases: ['chantier'],
  },
  {
    id: 'robotics',
    term: 'Usine robotique',
    theme: 'buildings',
    definition: 'Elle accélère les constructions et débloque les nanites.',
    aliases: ['robotique'],
  },
  {
    id: 'nanite',
    term: 'Nanites',
    theme: 'buildings',
    definition: 'Une usine avancée qui divise les temps de construction et de chantier.',
    aliases: ['nanite'],
  },
  {
    id: 'storage',
    term: 'Stockage',
    theme: 'resources',
    definition: 'La capacité maximale d’une ressource sur une planète ; au-delà, la production est perdue.',
    aliases: ['capacité', 'stockage plein'],
  },
  {
    id: 'production',
    term: 'Production',
    theme: 'resources',
    definition: 'La quantité de ressources produite par heure sur la planète sélectionnée.',
  },
  {
    id: 'power',
    term: 'Puissance',
    theme: 'combat',
    definition: 'Une estimation de la force militaire d’un empire, planètes et flottes comprises.',
  },
  {
    id: 'alliance',
    term: 'Alliance',
    theme: 'intel',
    definition: 'Un pacte entre deux empires qui les empêche de s’attaquer ; le joueur peut la proposer, l’accepter ou la refuser.',
  },
  {
    id: 'fog',
    term: 'Brouillard',
    theme: 'intel',
    definition: 'Ce que votre empire ignore : une planète étrangère n’affiche ni flotte, ni défenses, ni ressources avant une sonde.',
    aliases: ['brouillard joueur', 'vision'],
  },
  {
    id: 'observation',
    term: 'Observation',
    theme: 'intel',
    definition: 'Un renseignement daté sur une planète étrangère ; il vieillit et seule une nouvelle sonde le rafraîchit.',
    aliases: ['observation datée', 'rapport daté'],
  },
  {
    id: 'espionageReport',
    term: 'Rapport d’espionnage',
    theme: 'intel',
    definition: 'Le détail par type de vaisseau et de défense, les ressources observées, la date et la source du scan.',
    aliases: ['rapport d’espionnage détaillé'],
  },
  {
    id: 'proposal',
    term: 'Proposition diplomatique',
    theme: 'intel',
    definition: 'Une offre de paix ou d’alliance, en attente, acceptée ou refusée ; l’IA répond selon ses relations et sa mémoire.',
    aliases: ['proposition', 'paix proposée', 'alliance proposée'],
  },
  {
    id: 'war',
    term: 'Guerre',
    theme: 'intel',
    definition: 'Un état hostile qui autorise les attaques ; le joueur peut la déclarer ou proposer la paix.',
    aliases: ['déclaration de guerre'],
  },
  {
    id: 'intel',
    term: 'Renseignement',
    theme: 'intel',
    definition: 'Ce qu’un espion a observé d’une planète ennemie, daté au moment du scan.',
    aliases: ['espionnage'],
  },
  {
    id: 'moon',
    term: 'Lune',
    theme: 'combat',
    definition: 'Un satellite qui se forme parfois après un combat, à la même position que sa planète.',
    aliases: ['lune', 'lunes'],
  },
  {
    id: 'lunarBase',
    term: 'Base lunaire',
    theme: 'combat',
    definition: 'Le bâtiment qui ajoute 3 champs par niveau sur une lune et débloque la phalange et la porte spatiale.',
  },
  {
    id: 'phalanx',
    term: 'Phalange de capteurs',
    theme: 'combat',
    definition: 'Un bâtiment lunaire qui observe les flottes en vol dans un rayon de L²−1 systèmes, pour 5 000 deutérium par scan.',
    aliases: ['phalange', 'scan phalange'],
  },
  {
    id: 'jumpGate',
    term: 'Porte spatiale',
    theme: 'combat',
    definition: 'Un bâtiment lunaire qui déplace instantanément des vaisseaux entre deux lunes, avec une recharge d’une heure.',
    aliases: ['porte spatiale', 'saut'],
  },
  {
    id: 'moonDestruction',
    term: 'Destruction de lune',
    theme: 'combat',
    definition: 'Une attaque d’étoiles de la mort peut détruire une lune ; la chance dépend du diamètre et du nombre d’étoiles.',
  },
  {
    id: 'combatJournal',
    term: 'Journal de combat',
    theme: 'combat',
    definition: 'Le détail tir par tir d’un combat : round, tireur, cible, bouclier, coque, explosion et tir rapide.',
    aliases: ['journal de combat', 'visionneuse'],
  },
  {
    id: 'seed',
    term: 'Graine',
    theme: 'rituals',
    definition: 'Le nombre qui fixe le monde : même graine et mêmes actions donnent le même univers.',
  },
  {
    id: 'hash',
    term: 'Hash du monde',
    theme: 'rituals',
    definition: 'Une empreinte courte de l’état, utilisée pour vérifier que deux parties sont identiques.',
  },
  {
    id: 'determinism',
    term: 'Déterminisme',
    theme: 'rituals',
    definition: 'La garantie que le jeu rejoue exactement la même histoire avec les mêmes entrées.',
  },
  {
    id: 'orbitalSentinel',
    term: 'Sentinelle orbitale cinétique',
    theme: 'buildings',
    definition:
      'Défense orbitale de fin de partie, trois au maximum par planète (8 M métal, 6 M cristal, 3 M deutérium), avec des tirs rapides contre sondes, satellites et chasseurs.',
    aliases: ['sentinelle', 'défense orbitale', 'orbitalSentinel'],
  },
  {
    id: 'orbitalBallistics',
    term: 'Balistique orbitale',
    theme: 'buildings',
    definition:
      'Recherche endgame (laboratoire 10) qui ouvre la Sentinelle orbitale cinétique ; son niveau 5 est exigé.',
    aliases: ['balistique', 'orbitalBallistics'],
  },
  {
    id: 'hypervelocityKinetics',
    term: 'Propulsion cinétique hypervéloce',
    theme: 'buildings',
    definition:
      'Recherche ultime (laboratoire 12) qui débloque la Sentinelle orbitale cinétique à son niveau 3.',
    aliases: ['propulsion cinétique', 'hypervelocityKinetics'],
  },
];

const BY_ID = new Map(GLOSSARY.map((entry) => [entry.id, entry]));

export function glossary(id: string): GlossaryEntry | undefined {
  return BY_ID.get(id);
}
