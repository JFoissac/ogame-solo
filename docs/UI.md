# Interface — schémas et composants

Version 1 — 28/11/2026. Maquette textuelle de l'interface, écrans, composants et règles d'interaction.

---

## 1. Principes

- **Menu-first** : la 3D est un onglet ou un fond, jamais un obstacle aux menus.
- **Une action principale par écran** : construire, rechercher, lancer, réclamer.
- **Densité contrôlée** : les chiffres importants en gros, le reste en détail.
- **Tout est cliquable** : une ressource ouvre sa production, une flotte ouvre son rapport.
- **Pas de modale inutile** : les confirmations ne servent qu'aux actions destructrices.
- **Clavier** : `1-9` pour la navigation, `Échap` pour fermer, `Espace` pour pause en 3D.
- **Responsive** : desktop 1440×900 en priorité, tablette 1024, mobile pour le rituel quotidien et les rapports.

---

## 2. Layout global

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ M 1 245 300   C 803 200   D 121 400   E 452/600   │ 03:45:12 │ 3 ⚑ │ ⚙ │
├──────────────┬─────────────────────────────────────────────┬───────────────┤
│ NAV          │ MAIN                                        │ CONTEXTE      │
│              │                                             │               │
│ Aujourd'hui  │  Titre de l'écran                           │ File          │
│ Empire       │  Sous-titre / filtres                       │ ─────────     │
│ Ressources   │                                             │ Messages      │
│ Bâtiments    │  Contenu principal                          │ ─────────     │
│ Recherche    │                                             │ Sélection     │
│ Chantier     │                                             │               │
│ Défenses     │                                             │               │
│ Flotte       │                                             │               │
│ Galaxie      │                                             │               │
│ Diplomatie   │                                             │               │
│ Rapports     │                                             │               │
│ Réglages     │                                             │               │
├──────────────┴─────────────────────────────────────────────┴───────────────┤
│ Ticker : événement, ETA, alerte, récompense                                 │
└────────────────────────────────────────────────────────────────────────────┘
```

### 2.1 Barre haute

- Métal, cristal, deutérium, énergie.
- Heure serveur.
- Badge d'alertes.
- Bouton réglages.
- Au clic sur une ressource : panneau de production et de stockage.

### 2.2 Navigation

- `Aujourd'hui` : cadeau, série, ordres, rapport.
- `Empire` : planètes, lunes, vues d'ensemble.
- `Ressources` : mines, énergie, stockage.
- `Bâtiments` : usines, chantier, labo, nanites, terraformer.
- `Recherche` : arbre et files.
- `Chantier` : vaisseaux.
- `Défenses` : tourelles et dômes.
- `Flotte` : composer, envoyer, suivre.
- `Galaxie` : carte 3D et liste des systèmes.
- `Diplomatie` : empires, relations, messages.
- `Rapports` : combats, espionnage, expéditions, retour.
- `Réglages`.

### 2.3 Panneau de contexte

- File de construction/recherche en cours.
- Messages non lus.
- Sélection courante (planète, flotte, rapport).
- Actions rapides.

### 2.4 Ticker

- Défilement lent des événements.
- Une alerte rouge clignote si une attaque arrive.
- Clic : ouvre le rapport.

---

## 3. Écran Aujourd'hui

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ AUJOURD'HUI                                    Série : 12 jours  [Détail] │
│                                                                          │
│ ┌────────────────┐ ┌────────────────┐ ┌────────────────────────────────┐ │
│ │ CADEAU DU JOUR │ │ DÉCRET DU JOUR │ │ RAPPORT DE LA NUIT             │ │
│ │ 30 min prod.   │ │ ○ Production   │ │ 2 raids subis, 1 expédition    │ │
│ │ + 1 fragment   │ │ ○ Recherche    │ │ 1 colonie fondée               │ │
│ │ [Réclamer]     │ │ ○ Carburant    │ │ [Tout réclamer]  [Voir]        │ │
│ └────────────────┘ └────────────────┘ └────────────────────────────────┘ │
│                                                                          │
│ ORDRES DU JOUR                                                           │
│ [ ] Construire ou améliorer un bâtiment           + 2 000 M   [Aller]    │
│ [ ] Espionner une planète                         + 1 fragment [Aller]    │
│ [ ] Lancer une expédition                         + 1 relique  [Aller]    │
│                                                                          │
│ SECTEUR DU JOUR : 3:45:8   +20 % de butin d'expédition   [Y aller]       │
└──────────────────────────────────────────────────────────────────────────┘
```

Règles :

- Le cadeau est réclamable une fois par jour, à partir de 04:00.
- La série se voit mais ne bloque rien.
- Les ordres sont réalisables en 2 à 5 minutes.
- Le rapport de la nuit est résumé ; le détail est dans `Rapports`.

---

### 3.1 Implémentation du rituel (Sprint 10)

Le rituel est rendu dans le **Tableau de bord**, sans nouveau menu à gauche.
Il regroupe en cartes le cadeau, le rapport de retour, le décret, les ordres,
le secteur, l'événement et la collection. Toutes les actions sont des boutons
natifs accessibles au clavier ; les états « déjà réclamé », « ordre non
terminé » et « pack indisponible » sont lisibles. Les quatre menus d'une partie
neuve restent Tableau de bord, Empire, Bâtiments, Recherche ; les autres
écrans se débloquent selon Q39.

Depuis D114, un popup « Rapport de retour » s'ouvre en plus après 4 h
d'inactivité (onglet resté ouvert) ou 4 jours si l'onglet a été fermé :
variation nette des ressources, files terminées, unités, combats et
améliorations finançables. Il passe avant le cadeau quotidien.

## 4. Ressources

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ RESSOURCES                                    Énergie : 452 / 600  [+20] │
│ ┌──────────────────────────────┐ ┌──────────────────────────────┐        │
│ │ MINE DE MÉTAL          Niv. 24│ │ MINE DE CRISTAL       Niv. 22│        │
│ │ 4 820 / h            +12,4 % │ │ 2 910 / h            +12,4 % │        │
│ │ Énergie : 1 240              │ │ Énergie : 980                │        │
│ │ Coût : 1,2 M M / 300 k C     │ │ Coût : 980 k M / 420 k C     │        │
│ │ Temps : 2 h 14               │ │ Temps : 1 h 48               │        │
│ │ [Améliorer]                  │ │ [Améliorer]                  │        │
│ └──────────────────────────────┘ └──────────────────────────────┘        │
│ ┌──────────────────────────────┐ ┌──────────────────────────────┐        │
│ │ SYNTHÉ DEUTÉRIUM      Niv. 20│ │ CENTRALE SOLAIRE      Niv. 21│        │
│ │ 1 240 / h            +12,4 % │ │ 2 100 énergie                │        │
│ │ ...                          │ │ ...                          │        │
│ └──────────────────────────────┘ └──────────────────────────────┘        │
│                                                                          │
│ FILE : Mine de métal 25  ██████████░░░░  1 h 42 restantes   [Annuler]    │
└──────────────────────────────────────────────────────────────────────────┘
```

Chaque carte montre : niveau, production, bonus, consommation, coût, temps, bouton. Le détail s'ouvre au clic.

---

## 5. Recherche

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ RECHERCHE                                      Labo 8 · File : 1/1       │
│ [Arbre] [Liste]                                      Filtre : [Tout]     │
│                                                                          │
│ ÉCONOMIE                    COMBAT                     EXPANSION          │
│ ┌──────────────┐            ┌──────────────┐           ┌──────────────┐  │
│ │ Énergie  8   │            │ Armes    6   │           │ Astroph. 4   │  │
│ │ +8 % fusion  │            │ +60 % attaque│           │ 2 colonies   │  │
│ │ [Niv. 9]     │            │ [Niv. 7]     │           │ [Niv. 5]     │  │
│ └──────────────┘            └──────────────┘           └──────────────┘  │
│ ┌──────────────┐            ┌──────────────┐           ┌──────────────┐  │
│ │ Plasma   5   │            │ Bouclier 5   │           │ Hyperesp. 5  │  │
│ │ +5 % métal   │            │ +50 % boucl. │           │ +25 % soute  │  │
│ │ [Niv. 6]     │            │ [Niv. 6]     │           │ [Niv. 6]     │  │
│ └──────────────┘            └──────────────┘           └──────────────┘  │
│                                                                          │
│ DÉTAIL : Plasma 6 · 64 k M / 128 k C / 32 k D · 8 h 12 · [Rechercher]    │
└──────────────────────────────────────────────────────────────────────────┘
```

- Une technologie verrouillée affiche ses prérequis.
- Le clic ouvre un panneau de détail avec l'effet exact.
- La file de recherche est unique par empire.

---

## 6. Chantier

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ CHANTIER SPATIAL 8                              File : 0/1  [Vaisseaux]  │
│ [Vaisseaux] [Défenses]                         Filtre : [Combat]         │
│                                                                          │
│ ┌────────────────────────────┐ ┌────────────────────────────┐            │
│ │ CHASSEUR LÉGER             │ │ CROISEUR                   │            │
│ │ 3 000 M · 1 000 C          │ │ 20 000 M · 7 000 C · 2 000 D│           │
│ │ 4 000 PV · 10 boucl. · 50  │ │ 27 000 PV · 50 · 400        │           │
│ │ 48 min                     │ │ 1 h 48                      │           │
│ │ [−] [ 10 ] [+]  [Construire]│ │ [−] [ 5 ] [+]  [Construire] │           │
│ └────────────────────────────┘ └────────────────────────────┘            │
│                                                                          │
│ DÉTAIL : Croiseur · anti-écran · RF 6 vs chasseur léger · RF 10 vs roquette│
└──────────────────────────────────────────────────────────────────────────┘
```

- Le détail affiche les statistiques, les tirs rapides et le rôle.
- Le coût et le temps se mettent à jour avec la quantité.
- Les vaisseaux verrouillés affichent le prérequis exact.

---

## 7. Flotte

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ FLOTTE                                                    Slots : 4 / 8  │
│ ┌────────────────────────────┐ ┌──────────────────────────────────────┐ │
│ │ VOS VAISSEAUX              │ │ MISSION                              │ │
│ │ Petit transporteur   120   │ │ [Attaque] [Transport] [Stationner]   │ │
│ │ Grand transporteur    40   │ │ [Espionner] [Coloniser] [Recycler]   │ │
│ │ Chasseur léger       300   │ │ [Expédition]                         │ │
│ │ Croiseur              60   │ │                                      │ │
│ │ Recycleur             20   │ │ Cible : 3:45:8                       │ │
│ │                            │ │ Vitesse : [====|====] 100 %          │ │
│ │ [Tout] [Combat] [Civil]    │ │ Carburant : 12 400 D                 │ │
│ │                            │ │ Distance : 2 795                     │ │
│ │                            │ │ Temps : 1 h 12 · Retour : 2 h 24     │ │
│ │                            │ │ Soute : 1,2 M · [Envoyer]            │ │
│ └────────────────────────────┘ └──────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

- Le composeur affiche en permanence le carburant, l'ETA et la soute.
- Un avertissement s'affiche si la cible est une lune, si la flotte est trop lente ou si la soute est insuffisante.
- Le bouton « Envoyer la flotte » ouvre un récapitulatif (mission, cible, vaisseaux, cargaison, carburant, ETA) avant confirmation.
- Le bouton `!` du panneau Mission ouvre l'aide : cible, vaisseaux à envoyer et conseil pour chaque mission.
- Les satellites solaires et les crawlers ont une vitesse nulle : ils ne sont pas proposés dans la composition et restent sur la planète.
- Si les vaisseaux sont en vol ou sur une autre planète, l'état vide le dit et propose « Voir les flottes en vol » ou « Voir mes planètes ». Le message « Construire mon premier vaisseau » ne s'affiche que si aucun vaisseau mobile n'existe.
- Les flottes en vol apparaissent dans le panneau de contexte avec la cible, le nombre de vaisseaux, le statut, le temps restant et un bouton Rappeler.

---

## 8. Galaxie et système

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ GALAXIE 1 · SYSTÈME 45                                    [2D] [3D]      │
│                                                                          │
│              ✦        ✦           ✦                                     │
│         ✦        ┌──────────────┐        ✦                              │
│                  │  3D CANVAS   │                                       │
│         ✦        │  systèmes    │           ✦                           │
│                  │  flottes     │                                       │
│                  └──────────────┘                                       │
│                                                                          │
│ LÉGENDE : ● vous  ● allié  ● hostile  ● inconnu  → flotte               │
│ FILTRES : [Militaire] [Économie] [Relations] [Activité]                 │
│                                                                          │
│ SÉLECTION : 3:45:8 · Planète tellurique · Joueur X · Puissance 12,4 k    │
│ [Cibler dans Flotte]                                                     │
└──────────────────────────────────────────────────────────────────────────┘
```

- La carte 3D est interactive : glisser pour tourner, molette pour zoomer, clic
  sur un système ou une planète. `Échap` revient à la galaxie, `Espace` met en
  pause, et les listes du panneau latéral sont des boutons navigables au clavier.
- Une vue 2D de secours est toujours disponible via `Liste 2D` ; c'est le mode
  par défaut sur mobile 390 px. `Vue 2D` sort aussi d'un échec WebGL.
- Les flottes du joueur et les menaces qui le ciblent ont une trajectoire
  courbe, une traînée et une ETA. Une flotte IA vers une autre IA reste
  invisible (Q46).
- Le brouillard de guerre masque ce que le joueur n'a pas scanné : le panneau
  d'une planète étrangère jamais sondée affiche « Jamais observée » sans aucune
  flotte, défense ni ressource (D73/D81).
- La heatmap affiche la puissance publique par système et la présence (nombre
  de planètes) ; ce sont des visualisations, pas des scores officiels (Q47).
- Le mode basse qualité coupe le post-processing, réduit la résolution de rendu
  et allège les géométries ; `prefers-reduced-motion` coupe l'auto-rotation.
- Le bouton d'action contextuel est « Cibler dans Flotte », qui ouvre le
  composeur prérempli ; aucune action de jeu n'est lancée depuis la carte.

---

## 9. Combat

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ RAPPORT DE COMBAT · 3:45:8                              [Rejouer en 3D]  │
│                                                                          │
│ ┌──────────────────────────────────────────────┐ ┌─────────────────────┐ │
│ │             3D COMBAT VIEWER                 │ │ FORCE               │ │
│ │   escadrons · lasers · boucliers · explosions│ │ Vous   ███████ 62 % │ │
│ │                                              │ │ Ennemi █████   38 % │ │
│ │                                              │ │ Round 3 / 6         │ │
│ └──────────────────────────────────────────────┘ └─────────────────────┘ │
│ [◀] [▶] [⏸] [Round −] [Round +] [Vitesse 1× 2× 4×]                     │
│                                                                          │
│ PERTES : 12 croiseurs, 40 chasseurs · BUTIN : 120 k M, 80 k C           │
│ DÉBRIS : 240 k M, 120 k C · LUNE : non                                  │
└──────────────────────────────────────────────────────────────────────────┘
```

- Le viewer est synchronisé sur le journal de combat : chaque `CombatEvent`
  (round, camp, tireur, cible, attaque, bouclier absorbé, coque, destruction,
  explosion, tir rapide) est rejoué dans l'ordre. La visionneuse ne fabrique
  aucun événement ; un journal tronqué s'arrête au dernier tir et l'indique.
- Les barres de force évoluent round par round ; la timeline permet de revenir
  au début, de choisir un round ou de faire round précédent/suivant.
- Commandes : lecture/pause, vitesses 0,5×, 1×, 2×, 4×, curseur de position
  dans le journal. Quitter puis rouvrir reprend au même round.
- Le mode analyse met en pause et permet de sélectionner une unité (liste
  accessible ou clic dans la scène) avec une fiche camp, type, coque,
  bouclier, tirs émis et dernière cible. Le mode cinématique lit
  automatiquement avec une caméra stable.
- Les pertes finales affichées (vaisseaux, défenses, reconstructions, débris)
  viennent du rapport de combat, pas d'un recalcul de la présentation.
- Clavier : `Espace` lecture/pause, `←`/`→` round précédent/suivant,
  `Maj+←`/`Maj+→` pas-à-pas en analyse, `Échap` ferme la visionneuse.
- `prefers-reduced-motion` démarre en pause, coupe les particules et garde une
  caméra fixe. En mobile 390 px, la scène passe en une colonne sans
  débordement.
- Le journal 2D existant reste affiché sous la visionneuse et sert de repli si
  WebGL échoue ou si le contexte est perdu.

---

## 10. Diplomatie

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ DIPLOMATIE                                                               │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ Empire        Relation   Puissance   Distance   Dernière action      │ │
│ │ Xenar         Hostile    18 400      4 systèmes  Raid il y a 2 h     │ │
│ │ Maison Kori   Neutre      9 800      9 systèmes  Message il y a 1 j  │ │
│ │ Essaim        Guerre     31 200      12 systèmes Attaque il y a 3 h  │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
│ [Proposer la paix] [Pacte de non-agression] [Message]                    │
└──────────────────────────────────────────────────────────────────────────┘
```

- Les relations vont de −100 à +100.
- Les traités ont une durée et des conditions.
- Les messages sont générés par le LLM et validés par le serveur.

---

## 11. Rapports

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ RAPPORTS                                                    [Tout lu]    │
│ [Combat] [Espionnage] [Expédition] [Retour] [Système]                    │
│                                                                          │
│ ● Combat 3:45:8      victoire      + 120 k M / 80 k C      il y a 2 h   │
│ ● Espionnage 4:12:3  rapport       défense 12 tourelles     il y a 4 h   │
│ ● Expédition         réussie       + 1 relique              il y a 6 h   │
│ ● Retour             rapport       2 raids, 1 colonie       cette nuit  │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 12. Composants

- `ResourceBar` : ressources, énergie, alertes.
- `NavItem` : icône SVG, label, badge.
- `Panel` : carte avec titre, contenu, action.
- `Stat` : libellé, valeur, variation.
- `ProgressBar` : file, énergie, bouclier.
- `QueueItem` : action, temps restant, annuler.
- `DataTable` : tri, filtre, pagination.
- `Modal` : confirmation, détail.
- `Tabs` : sections.
- `Slider` : vitesse de flotte.
- `Toggle` : options.
- `Toast` : succès, erreur.
- `Ticker` : événements.
- `Viewport3D` : canvas, contrôles, overlay.

---

## 13. Tokens visuels

```css
--bg-950: #050a14;
--bg-900: #08111f;
--bg-800: #0d1a2e;
--panel: rgba(13, 26, 46, 0.82);
--line: rgba(120, 220, 255, 0.18);
--text: #e6f1ff;
--muted: #8ba3bf;
--cyan: #4fd8ff;
--amber: #ffb547;
--red: #ff5d6c;
--green: #5dffa8;
--radius: 10px;
--space-1: 4px;
--space-2: 8px;
--space-3: 12px;
--space-4: 16px;
--space-5: 24px;
```

Typographie : sans-serif condensée pour les chiffres, sans-serif lisible pour le texte. Les chiffres utilisent `font-variant-numeric: tabular-nums`.

---

## 14. Responsive

- **Desktop** : layout complet, 3D grande.
- **Tablette** : navigation en icônes, panneau de contexte repliable.
- **Mobile** : écran `Aujourd'hui`, rapports, files et flotte simplifiée. La carte 3D passe en 2D ou en basse qualité. Le composeur de flotte reste utilisable en trois étapes.

---

## 15. Accessibilité

- Contraste minimum 4,5:1, vérifié automatiquement par `pnpm verify:contrast`
  sur les tokens de la section 13 (`--text`, `--muted`, `--cyan`, `--amber`,
  `--red`, `--green` sur `--bg-950`, `--bg-900`, `--bg-800`). Les états
  désactivés conservent un texte lisible et ajoutent une bordure pointillée ;
  les états verrouillés portent le mot « Verrouillé » en plus de la couleur.
- Focus visible sur tous les contrôles.
- Navigation clavier complète : lien d'évitement vers `main`, ordre de
  tabulation logique, piège de focus dans les dialogues, `Échap` pour fermer
  et restitution du focus au déclencheur.
- Raccourcis `1`–`9`, `0`, `s` et `?` actifs uniquement hors champ de saisie,
  sans modificateur, et jamais derrière un dialogue.
- `prefers-reduced-motion` : pas de secousse, transitions courtes ; la secousse
  du toast d'erreur est neutralisée comme les autres animations.
- Alternatives textuelles aux icônes ; les icônes décoratives sont
  `aria-hidden`.
- Les minuteries de file ne sont pas annoncées chaque seconde : une région
  `aria-live="polite"` annonce les fins de construction, de recherche, les
  nouveaux rapports de combat et les récompenses réclamées.
- `prefers-contrast: more` renforce les gris et les lignes sans changer la
  palette d'identité.
- Les couleurs ne sont jamais le seul indicateur.

---

## 16. Aide, états vides, audio

- L'aide et le glossaire restent dans une fenêtre ouverte depuis n'importe quel écran ; les termes affichés dans les écrans (énergie, champs, file, carburant, verrouillage) ouvrent une définition courte sans quitter la page.
- Chaque état vide propose une action : ouvrir le Chantier depuis Flotte, composer une flotte depuis Rapports, ouvrir les rapports depuis Lune, réinitialiser les filtres depuis Galaxie.
- L'audio est synthétisé, discret et jamais indispensable : la coupure et le volume vivent dans le panneau « Affichage » des Réglages. Aucun nouveau menu de gauche.
