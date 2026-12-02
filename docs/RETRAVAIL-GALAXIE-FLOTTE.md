# Retravail Galaxie et Flotte — brief pour Gemini Neon

Statut : **Galaxie terminée** (voir [REFONTE-GALAXIE-TABLE-DE-GUERRE.md](REFONTE-GALAXIE-TABLE-DE-GUERRE.md)), **Flotte à faire** dans le lot suivant.

Origine : retour utilisateur du 1er décembre 2026. Performance 3D validée (capture : 60 fps, 6 draw calls, 7 géométries) ; en revanche « je ne comprends pas l'intérêt de la Galaxie », et Flotte est à revoir dans la même passe.

---

## 1. Ce qui est acquis

- La carte 3D tient 60 fps sur le poste de l'utilisateur, sans réglage. Le budget de rendu n'est donc pas le sujet de ce retravail.
- 60/30 fps n'ont pas été mesurés ailleurs (pas de WebGL sur le serveur) : voir `BACKLOG.md` P1.
- Les données nécessaires existent déjà côté simulation (propriétaires, relations, puissance publique, renseignements datés, flottes en vol). Aucun besoin de nouvelles règles de jeu.

## 2. Galaxie : ce que l'écran fait aujourd'hui (vérifié dans le code)

Trois modes dans `apps/web/src/screens/Galaxy.tsx` :

| Mode | Composant | Contenu |
|---|---|---|
| Carte 3D | `map3d/GalaxyMap3D.tsx` | 250 systèmes en spirale déterministe, planètes, flottes en vol interpolées, panneau latéral 340 px |
| 3D cinéma | `Viewport3D.tsx` + `render/simTo3DAdapter.ts` | vue galaxie, puis vue système au clic |
| Liste 2D | table `Galaxy.tsx` | coordonnée, propriétaire, relation, température, puissance, renseignements, colonisation, bouton « Cibler » |

- Couches disponibles sur la carte : Militaire, Économique, Relations, Activité, Heatmap.
- Panneau latéral : légende heatmap (puissance publique par empire) et liste des systèmes habités.
- Clic système → vue système ; clic planète → sélection ; « Cibler » → `#/fleet?target=…`.
- Positions déterministes (`model.ts`, `systemCenter`), mêmes pour tous les clients ; le brouillard ne montre que ce qui a été observé.
- État actuel du monde : 10 planètes habitées sur 250 systèmes, 1 galaxie simulée.

## 3. Pourquoi l'écran ne convainc pas

Faits observables sur la capture :

1. Rien ne se lit sans cliquer : des points colorés, sans nom, sans coordonnée, sans échelle, sans légende visible dans le cadre.
2. Les cinq cases à cocher changent la couleur et la visibilité des points, pas la question à laquelle la carte répond. Sans énoncé d'usage, elles ressemblent à des réglages décoratifs.
3. La carte ne sert à aucune décision : distance, temps de trajet, carburant, force de la cible et comparaison sont absents de la carte et vivent dans la liste 2D ou dans Flotte.
4. La 3D est le mode par défaut dès 640 px de large : le décor passe devant l'outil.
5. Avec 10 planètes pour 250 systèmes, la carte est vide à 96 % ; la spirale met en avant des emplacements qui n'existent pas.

Diagnostic proposé (**inférence**, à confirmer ou écarter en session) : l'intérêt d'une carte galactique n'est pas de montrer la galaxie, mais de répondre vite à trois questions — qui est où, qu'est-ce que je peux atteindre et en combien de temps, qu'est-ce qui bouge. Aujourd'hui, aucune des trois n'a de réponse lisible.

## 4. Trois options à trancher

| Option | Ce que devient la carte | Coût | Effet |
|---|---|---|---|
| A. Carte-outil | Point d'entrée des missions : clic planète → panneau avec distance, ETA, carburant, soute, bouton d'envoi | Élevé | Forte valeur si le playtest montre qu'on cible depuis la carte |
| B. Carte-lecture | Reste une visualisation, mais avec légende, noms au survol, échelle, et lien « voir dans la liste » filtré | Moyen | Rend l'écran compréhensible sans changer le parcours |
| C. Carte-décor | 3D cinéma uniquement, liste 2D par défaut | Faible | Assume le décor, ne prétend plus servir à décider |

Recommandation : **B d'abord**, puis A seulement si le playtest montre que la carte est réellement utilisée pour cibler. C est le repli si le temps manque.

Questions ouvertes pour Neon : la galaxie doit-elle être une vue ou un outil ? Faut-il montrer les 250 systèmes ou seulement les habités et leurs environs ? Quel niveau de renseignement afficher sans sonde ?

## 5. Flotte : état actuel et points à revoir

- Parcours annoncé en 1-2-3 : Cible, Composition, Résumé. Dans le DOM, le panneau « 2. Composition » précède « 1. Cible » ; sur une seule colonne (mobile), l'ordre se lit donc 2 → 1 → 3.
- Composition : une ligne par vaisseau (quantité, Max, Tout), sans total visible (vaisseaux, soute, carburant) avant le résumé.
- Flottes en vol : liste texte, sans barre de progression ni regroupement des arrivées.
- Lien avec la galaxie : « Choisir dans la galaxie » quitte le formulaire ; à vérifier en usage si la composition saisie est conservée.
- Les chiffres (distance, ETA, carburant, soute, emplacements) sont exacts et déjà calculés par le serveur avant envoi.
- **Popup récapitulatif à l'envoi** : au moment d'envoyer, une fenêtre récapitule la cible, la mission, la composition, la soute utilisée et restante, le carburant et l'ETA aller/retour, avec Envoyer / Annuler. À trancher en design : confirmation avant envoi ou reçu juste après.
- **Flotte envoyée visible dans le panneau latéral droit** : après l'envoi, la flotte apparaît dans le panneau contextuel de droite (mission, cible, composition, progression, ETA, Rappeler), sans quitter l'écran Flotte.

> **Implémenté (D115)** : popup récapitulatif avant envoi (mission, cible, vaisseaux, cargaison, carburant, ETA), flottes en vol dans le panneau droit avec cible, statut, temps restant et Rappeler, aide `!` sur les missions, et exclusion des satellites solaires/crawlers (vitesse nulle) de la composition. Le bug `previewFlight: vitesse nulle` venait de leur sélection ; l'aperçu renvoie maintenant un message clair.

Questions : envoi en un écran ou en trois ? popup récapitulatif avant ou après l'envoi ? modèles de flotte réutilisables ? gestion des rappels et des allers-retours ? Où afficher la capacité de soute restante pendant la composition ?

## 6. Contraintes à conserver

- **60 fps** : budget actuel de la carte (6 draw calls, 7 géométries au HUD), instancing, bascule qualité, repli 2D.
- **Aucune ressource externe** : pas d'image ni de fichier audio chargé (audio procédural, illustrations SVG), pas de CDN.
- **Déterminisme** des positions et **brouillard** : la carte n'invente rien et ne montre que l'observé.
- **Accessibilité** : la liste 2D reste l'équivalent clavier et lecteur d'écran ; le repli 2D ne perd aucune fonction.
- **Tests** : `pnpm verify` (59 fichiers, 466 tests) reste vert ; tout nouveau comportement vient avec son test.

## 7. Périmètre et suite

Fichiers concernés : `apps/web/src/screens/Galaxy.tsx`, `apps/web/src/map3d/GalaxyMap3D.tsx`, `apps/web/src/map3d/model.ts`, `apps/web/src/screens/Fleet.tsx`, `apps/web/src/components/Viewport3D.tsx`, `apps/web/src/render/simTo3DAdapter.ts`, `apps/web/src/styles.css` (`.map3d`, `.fleet-step`).

Hors périmètre : règles de jeu, simulation, serveur, schéma de sauvegarde.

Suite : session de design avec Gemini Neon sur ce document, décisions consignées dans `DECISIONS.md`, puis **un seul lot** de développement (pas de correctifs au passage), staging, vérification, production.

Non vérifiable ici : le rendu sur GPU réel et l'usage réel de la carte pendant un playtest humain.
