/**
 * Journal des nouveautés affiché une fois par compte (D120).
 * Chaque fusion sur `master` ajoute une entrée en tête, triée du plus récent
 * au plus ancien ; `LATEST_CHANGELOG` sert de référence au popup.
 */
export interface ChangelogSection {
  title: string;
  items: string[];
}

export interface ChangelogEntry {
  /** Version au format `AAAA-MM-JJ` (ou suffixe `.n`). */
  version: string;
  date: string;
  title: string;
  sections: ChangelogSection[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '2026-12-07.1',
    date: '2026-12-07',
    title: 'Vos données : export et suppression',
    sections: [
      {
        title: 'Confidentialité',
        items: [
          'Un bandeau explique à la première visite les cookies strictement nécessaires ; aucun traceur publicitaire ou analytique.',
          'La page « Données et confidentialité » de l’aide détaille ce qui est stocké, pourquoi et comment l’effacer.',
        ],
      },
      {
        title: 'Compte',
        items: [
          '« Exporter toutes mes données (JSON) » réunit le monde, les commandes et les messages LLM du compte.',
          '« Supprimer mon compte » efface définitivement le monde, les commandes, les messages, le cookie et le stockage local, sans toucher aux autres joueurs.',
        ],
      },
    ],
  },
  {
    version: '2026-12-06.3',
    date: '2026-12-06',
    title: 'Défaite : sept jours sans vaisseau',
    sections: [
      {
        title: 'Défaite',
        items: [
          'Un empire sans aucun vaisseau pendant sept jours de jeu est éliminé ; un avertissement apparaît dès le premier jour et le compteur repart si un vaisseau revient.',
          'Ses planètes sont rasées puis rendues à la galaxie : elles redeviennent colonisables.',
          'Le joueur éliminé voit un écran de défaite avec le jour, sa puissance finale, la cause et les planètes perdues ; il peut exporter la sauvegarde ou recommencer.',
        ],
      },
      {
        title: 'Monde',
        items: [
          'Les empires éliminés sortent des classements, des cibles de raid, de la diplomatie et ne peuvent plus être espionnés.',
          'Le monde continue pour les autres empires ; l’historique conserve le nom du disparu.',
        ],
      },
    ],
  },
  {
    version: '2026-12-06.2',
    date: '2026-12-06',
    title: 'Objets : de nouvelles sources en jeu',
    sections: [
      {
        title: 'Sources d’objets',
        items: [
          'Épave : une chance sur deux d’y récupérer un kit de réparation.',
          'Nid pirate : un contrat mercenaire après la victoire.',
          'Espionnage niveau 8 : une clé de déchiffrement.',
          'Expédition lunaire : la cellule de saut ne tombe plus que depuis une lune.',
        ],
      },
      {
        title: 'Progression',
        items: [
          'Première colonie : un pack colonial.',
          'Série de jours, jour 30 : dix fragments, soit un blueprint complet.',
        ],
      },
    ],
  },
  {
    version: '2026-12-06.1',
    date: '2026-12-06',
    title: 'Retours prod : galaxie, tableau de bord et événements',
    sections: [
      {
        title: 'Galaxie',
        items: [
          'Le champ de coordonnée et le bouton Aller ont la même hauteur sur mobile, avec un texte d’aide lisible.',
          'Les sites connus affichent la coordonnée, le métal, le cristal et le bouton Recycler sur une ligne claire.',
          'La case Heatmap est lisible : cochée en cyan, avec un focus clavier visible.',
          'Les secteurs verrouillés indiquent le prérequis exact : Ordinateur ou Astrophysique au niveau demandé.',
        ],
      },
      {
        title: 'Tableau de bord',
        items: [
          'Le décret actif s’affiche sous l’en-tête, sans recouvrir le contenu.',
          'L’ordre de lecture devient : cœur et indicateurs, pendant votre absence, à faire maintenant, en cours.',
          'Le bouton « Marquer comme lu », sans effet visible côté serveur, est retiré.',
        ],
      },
      {
        title: 'Événements',
        items: [
          'Les prochains événements nomment le bâtiment, la recherche ou l’unité concernée, avec son niveau ou sa quantité.',
          'Les durées sont alignées et la police suit celle du reste de l’interface.',
        ],
      },
    ],
  },
  {
    version: '2026-12-06',
    date: '2026-12-06',
    title: 'Consolidation UI, 3D actionnable, responsive 2K/mobile et admin',
    sections: [
      {
        title: 'Gameplay et simulation',
        items: [
          'Cascade multi-exemplaires : la modernisation peut traiter tous les exemplaires d’un bâtiment d’un seul ordre.',
          'Drones de masse (extraction et combat) et overclock déterministe à 6 % avec retour visuel et sonore.',
          'Micro-modules instantanés en un clic depuis Bâtiments et Recherche.',
          'Réglages admin branchés dans le simulateur et expéditions réconciliées avec le scénario 7 jours.',
        ],
      },
      {
        title: 'Interface et responsive',
        items: [
          'Cartes de bâtiment à quatre zones, Cœur Planétaire 3D interactif et nombres flottants sur les gains.',
          'Animations d’entrée et de sortie symétriques, popovers ancrés et respect de « réduire les animations ».',
          'Correctifs UI/UX : modale dans un portail, libellé mobile ACCUEIL, état « En modernisation », heure de Paris dans Réglages.',
          'Cadrage 2K et mobile : shell centré, tableau de bord réorganisé, grilles bâtiments sur trois colonnes, zéro débordement horizontal.',
        ],
      },
      {
        title: '3D et galaxie',
        items: [
          'Rendu 3D v2 : étoiles rondes, planètes texturées, étiquettes sans chevauchement et repli 2D sans WebGL2.',
          'Sélection et actions en deux clics sur Galaxie, Système et Combat (cinématique, analyse, tactique).',
          'Envoi de flotte et suivi depuis la Galaxie 3D, radar de détection réel et diplomatie directe.',
        ],
      },
      {
        title: 'Console d’administration',
        items: [
          'Navigation latérale structurée entre Serveur et Monde actif.',
          'Onglets Ops, Mondes, LLM, IA et LiveOps retravaillés, avec libellés français et icônes dédiées.',
        ],
      },
      {
        title: 'Qualité et tests',
        items: [
          'Mise en conformité ESLint React 19 sur les vues 3D et Galaxie.',
          'Couverture renforcée sur l’évolution, les étiquettes 3D, la détection galactique et le branchement du tuning.',
          'Typecheck, lint et build verts ; 727 tests Vitest au vert sur web, sim et data.',
        ],
      },
    ],
  },
  {
    version: '2026-12-04.6',
    date: '2026-12-04',
    title: 'Nouveautés — bâtiments multi-exemplaires',
    sections: [
      {
        title: 'Bâtiments',
        items: [
          'Mines de métal, de cristal, de deutérium et centrale solaire : jusqu’à 15 exemplaires par planète.',
          '« Construire +1 / +5 / MAX » ajoute des exemplaires au niveau 1, un champ chacun ; le coût monte de 25 % par exemplaire.',
          'La production et l’énergie additionnent tous les exemplaires ; la carte affiche le parc, le gain d’un exemplaire et la barre 15 slots.',
          '« Moderniser » améliore l’exemplaire le plus bas : il s’arrête pendant les travaux, les autres continuent.',
        ],
      },
    ],
  },
  {
    version: '2026-12-04.5',
    date: '2026-12-04',
    title: 'Récapitulatif de la nuit',
    sections: [
      {
        title: 'Flottes',
        items: [
          'Chaque flotte qui rentre laisse un rapport : heure de retour, vaisseaux rentrés et butin crédité.',
          'Une flotte anéantie produit un rapport « Détruite » au lieu de disparaître sans trace.',
          'Un récap de mission agrégé s’affiche au chargement, avec un lien direct vers chaque rapport.',
          'Le débordement de stockage au retour est mesuré et affiché, sans faux « stockage plein ».',
        ],
      },
      {
        title: 'Énergie et cellules',
        items: [
          'La cellule d’énergie lit consommée / produite, avec repère à 100 % et tons vert, ambre, rouge.',
          'Le détail par source et le bouton « Produire N satellites » ouvrent le Chantier prérempli.',
          'Le compteur ⚡ passe dans l’entête ; les cellules ne viennent plus que du cadeau et des ordres du jour.',
        ],
      },
      {
        title: 'Files de production',
        items: [
          'Une seule rangée d’actions par file : ⚡ −30 min à gauche si stock, Annuler à droite, sinon un statut lisible.',
          'Même composant sur la construction, la pré-commande, la recherche, le chantier et la défense.',
        ],
      },
      {
        title: 'Entêtes, tableau de bord et alertes',
        items: [
          'Un entête d’écran unique : mêmes marges, titre à la même hauteur sur les douze écrans.',
          'Tableau de bord en trois bandes : à faire maintenant, en cours, en attente de toi.',
          'Le badge d’alerte s’ouvre : raids, stockage plein et déficit d’énergie, chacun avec son lien.',
          'Une seule horloge, l’heure de jeu, dans l’entête et le pied de page ; l’heure de Paris reste dans Réglages.',
          'Sélecteur de planète groupé par système, avec « Coloniser un système… » dès qu’un vaisseau colon est prêt.',
        ],
      },
      {
        title: 'Diplomatie et radar',
        items: [
          'Diplomatie artificielle (48 h fixes) puis Comptoir diplomatique (80 h, empire de 10 jours) ouvrent la Diplomatie.',
          'Inférence IA et Large Language Model passent de 8 h à 100 h selon le niveau, sans réduction de laboratoire.',
          'Le Radar de détection prévient des raids IA dans sa portée ; sans radar, aucune alerte avant l’impact.',
        ],
      },
      {
        title: 'Combat 3D',
        items: [
          'Un résumé de bataille s’affiche d’abord : issue, rounds, tirs, pertes chiffrées, butin, débris et lune.',
          'Le replay 3D passe derrière le bouton « Revoir en 3D » ; « Résumé » ramène au texte.',
        ],
      },
    ],
  },
  {
    version: '2026-12-04.4',
    date: '2026-12-04',
    title: 'Nouveautés — diplomatie et radar',
    sections: [
      {
        title: 'Diplomatie',
        items: [
          'La recherche Diplomatie artificielle (labo 10) se termine en 48 h fixes.',
          'Le Comptoir diplomatique (empire de 10 jours, 80 h fixes) ouvre l’écran Diplomatie.',
          'La Diplomatie est désormais réservée aux empires dotés d’un Comptoir.',
        ],
      },
      {
        title: 'Temps IA',
        items: [
          'Inférence IA et Large Language Model passent de 8 h au niveau 1 à 100 h au niveau 10.',
        ],
      },
      {
        title: 'Radar de détection',
        items: [
          'Nouvelle défense de niveaux 1 à 5 : elle prévient des raids IA dans sa portée, même galaxie.',
          'Sans radar sur la planète visée, aucune alerte ni bandeau avant l’impact.',
        ],
      },
    ],
  },
  {
    version: '2026-12-04.3',
    date: '2026-12-04',
    title: 'Nouveautés — entêtes, tableau de bord et alertes',
    sections: [
      {
        title: 'Entête unique',
        items: [
          'Tous les écrans partagent la même entête : les actions et les puces Flotte/Galaxie sont centrées verticalement avec le titre.',
          'Les titres démarrent au même point, même quand l’eyebrow est absent.',
        ],
      },
      {
        title: 'Tableau de bord en trois bandes',
        items: [
          '« À faire maintenant » regroupe au maximum trois actions : prochaine étape, première alerte et cadeau du jour.',
          '« En cours » montre la construction, la recherche et le chantier avec leur temps restant.',
          '« En attente de toi » rassemble les rapports récents, les ordres du jour et l’événement.',
          'Le rituel passe en lignes compactes sous les bandes, sans perdre aucun bouton.',
        ],
      },
      {
        title: 'Badge d’alerte cliquable',
        items: [
          'Le badge de l’entête ouvre un popover : raids, stockage plein et déficit énergétique, chacun avec son action.',
          'Fermeture au clic extérieur, à Échap ou après une action ; le compteur suit les alertes réelles.',
        ],
      },
      {
        title: 'Horloge de jeu unique',
        items: [
          'L’entête affiche l’heure de jeu (J<n> · HH:MM) et non plus l’heure de Paris.',
          'L’heure de Paris reste disponible dans Profil joueur des Réglages, rafraîchie toutes les 30 secondes.',
        ],
      },
      {
        title: 'Sélecteur de planète groupé',
        items: [
          'Les planètes sont rangées par système, chaque lune juste après sa planète.',
          'Avec un vaisseau de colonisation, « Coloniser un système… » ouvre la Galaxie filtrée sur les cibles de colonisation.',
        ],
      },
    ],
  },
  {
    version: '2026-12-04.2',
    date: '2026-12-04',
    title: 'Nouveautés — énergie et files de production',
    sections: [
      {
        title: 'Énergie',
        items: [
          'La cellule d’énergie lit désormais consommée / produite (63 / 159) : la barre montre la couverture réelle, avec un repère à 100 %.',
          'Vert sous 85 %, ambre de 85 à 99 %, rouge à 100 % : un déficit ne passe plus pour une barre pleine.',
          'Un clic ouvre le détail par source : centrale solaire, satellites, fusion, réacteur colonial, consommation et déficit.',
          'En déficit, un bouton « Produire N satellites » ouvre le Chantier avec la quantité calculée à votre température.',
          'Le Satellite solaire passe en tête du groupe Énergie du Chantier ; il n’occupe aucun champ.',
        ],
      },
      {
        title: 'Cellules d’accélération',
        items: [
          'Le compteur ⚡ passe dans l’entête, après les Tokens.',
          'Le bouton « ⚡ −30 min » n’apparaît que s’il reste une cellule ; plus de « ⚡ 0 ».',
          'Les cellules ne sortent plus des expéditions ni de la forge : cadeau du jour et ordres du jour seulement.',
        ],
      },
      {
        title: 'Files de production',
        items: [
          'Une seule rangée d’actions par carte : accélération à gauche si stock, Annuler à droite, sinon un statut lisible.',
          'Même alignement pour la construction, les pré-commandes, la recherche, le chantier et les défenses.',
        ],
      },
    ],
  },
  {
    version: '2026-12-04',
    date: '2026-12-04',
    title: 'Nouveautés — mise à jour du 4 décembre 2026',
    sections: [
      {
        title: 'Flottes',
        items: [
          'Chaque flotte qui rentre le signale : le rapport indique l’heure de rentrée, les vaisseaux revenus et le butin réellement crédité.',
          'Un récap « Retour de mission » regroupe tous les retours depuis votre dernière visite, avec un lien direct vers chaque rapport.',
          'Une flotte anéantie donne désormais un rapport « Détruite » : plus de disparition silencieuse.',
          'Le retour reste gratuit et le butin est crédité à l’atterrissage ; ce qui dépasse le stockage est affiché, pas caché.',
          'Rapports : badge « Rentrée » ou « Détruite » et ligne de retour sur chaque mission.',
          'Sauvegarde v13 : la migration est automatique, aucune partie perdue.',
        ],
      },
    ],
  },
  {
    version: '2026-12-03',
    date: '2026-12-03',
    title: 'Nouveautés — mise à jour du 3 décembre 2026',
    sections: [
      {
        title: 'Réglages',
        items: [
          "L'écran Réglages passe en bento : Profil, Affichage, Partie, Serveur et Zone dangereuse s'organisent en tuiles lisibles.",
          'Nouveau header illustré : les archives cristallines aux mondes lumineux.',
          'Les réglages eux-mêmes ne changent pas : pseudo, animations, densité, sons et volume restent au même endroit.',
        ],
      },
      {
        title: 'Lisibilité sur mobile',
        items: [
          "Les headers d'écran sont plus hauts et mieux protégés : le titre et le sous-titre restent nets, même sur les zones claires de l'image.",
          'Les puces « Disponibles / Tout afficher » passent en haut à droite et restent lisibles.',
          "L'illustration reste visible : plus de bande noire à la place de l'image.",
          "Le header Bâtiments est réparé : l'image est bien servie, plus de 404.",
        ],
      },
      {
        title: 'Sentinelle Orbitale Cinétique — défense endgame',
        items: [
          'Nouvelle défense orbitale, trois exemplaires maximum par planète.',
          'Coût : 8 000 000 métal, 6 000 000 cristal, 3 000 000 deutérium. Bouclier 35 000, attaque 120 000.',
          "Environ 5,6 jours par unité au Chantier 12 avec l'Usine de nanites 1 ; deux fois moins avec Nanites 2.",
          'Prérequis : Chantier 12, Nanites 2, Silo à missiles 6, Armes 12, Bouclier 10, Blindage 12, Ordinateur 10, Plasma 7, Hyperespace 6, Balistique orbitale 5, Propulsion cinétique hypervéloce 3.',
          'Deux nouvelles recherches : Balistique orbitale (laboratoire 10) et Propulsion cinétique hypervéloce (laboratoire 12).',
          "Tirs rapides contre sondes, satellites, chasseurs, croiseurs, cuirassés, bombardiers et destructeurs. L'Étoile de la mort n'a aucun tir rapide contre elle.",
          'Carte illustrée dans Chantier → Défenses, avec le badge de plafond « 0 / 3 ».',
          "Les prérequis s'affichent dans une liste déroulante quand ils sont nombreux, avec le nombre déjà acquis.",
          'Sauvegarde v12 : la migration est automatique, aucune partie perdue.',
        ],
      },
      {
        title: 'Aide et arbre',
        items: [
          "Les deux nouvelles technologies apparaissent dans l'onglet Recherche, dans l'arbre technologique et dans le glossaire.",
          "L'arbre compte désormais 63 entités.",
          'Le glossaire reçoit la Sentinelle et les deux technologies endgame.',
        ],
      },
      {
        title: 'Accès et sécurité',
        items: [
          "Le formulaire d'entrée ne suggère plus aucun pseudo existant.",
          "Validation stricte du pseudo, noms réservés bloqués, messages d'erreur clairs.",
          'Protections renforcées contre les essais répétés et la création massive de mondes.',
          "Aucune information interne n'est plus renvoyée en cas d'erreur serveur.",
        ],
      },
      {
        title: "Déjà en ligne plus tôt aujourd'hui",
        items: [
          'Tableau de bord en bento : récapitulatif, alertes et rapports, rituel et cadeau.',
          'Header Bâtiments illustré.',
          'Sept illustrations de recherche, plus les cartes LLM et Inférence IA.',
        ],
      },
      {
        title: 'Correctifs',
        items: [
          'Plus de 404 sur les images de header.',
          'Contraste du texte sur les headers mobiles.',
          'Fin de lignes des feuilles de style restaurée.',
          "Compteur d'entités de l'aide remis à jour.",
        ],
      },
    ],
  },
];

const firstEntry = CHANGELOG[0];
if (firstEntry === undefined) throw new Error('CHANGELOG vide');
export const LATEST_CHANGELOG: ChangelogEntry = firstEntry;
