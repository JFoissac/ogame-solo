import { useState, type JSX } from 'react';
import {
  catalog,
  type BuildingId,
  type DefenseId,
  type ResearchId,
  type ShipId,
  type UnitId,
} from '@ogame/data';
import { Modal } from './ui.tsx';
import { buildingName, researchName, unitName } from '../labels.ts';

function formatNum(value: number): string {
  return Math.floor(value).toLocaleString('fr-FR');
}

type EntityKind = 'building' | 'research' | 'ship' | 'defense';

const TACTICAL_TIPS: Partial<Record<string, string>> = {
  metalMine: 'Base de votre économie : privilégiez-la en début de partie tout en surveillant votre solde d’énergie.',
  crystalMine: 'Indispensable pour les recherches et les vaisseaux avancés. Coûte plus cher que le métal mais a une valeur d’échange double.',
  deuteriumSynthesizer: 'Produit plus vite sur les planètes froides (positions 12–15). Essentiel pour le carburant et la technologie.',
  solarPlant: 'Énergie gratuite et invulnérable aux raids. À monter tant que le coût reste raisonnable avant les satellites ou la fusion.',
  fusionReactor: 'Énergie massive indépendante de la température, mais consomme du deutérium en continu et s’arrête à 0 deut.',
  roboticsFactory: 'Divise le temps de construction de tous les bâtiments par (1 + niveau). Prérequis de l’Usine de nanites.',
  shipyard: 'Permet de construire vaisseaux et défenses, et réduit leur temps de production.',
  researchLab: 'Accélère toutes vos recherches. Reliez plusieurs labos avec le Réseau de recherche intergalactique.',
  naniteFactory: 'Divise par 2 par niveau tous les temps de bâtiments et de chantier. Objectif majeur de mi-partie.',
  terraformer: 'Ajoute 5 cases constructibles par niveau sur une planète saturée.',
  lunarBase: 'Sur une lune, ajoute 3 cases utilisables par niveau pour poser Phalange et Porte spatiale.',
  sensorPhalanx: 'Scanne un système à portée (L² − 1) pour 5 000 deutérium afin de voir les flottes en vol vers/depuis les planètes.',
  jumpGate: 'Téléporte instantanément une flotte entre deux de vos lunes sans carburant (recharge 1 h).',
  plasmaTechnology: 'Augmente durablement toute votre production : +1 % métal, +0,66 % cristal et +0,33 % deutérium par niveau.',
  astrophysics: 'Augmente votre limite de colonies (+1 tous les 2 niveaux) et vos emplacements d’expédition.',
  computerTechnology: 'Ajoute +1 emplacement de flotte simultané par niveau et étend la portée opérationnelle.',
  espionageTechnology: 'Débloque les sondes et améliore la détection dans la galaxie.',
  gravitonTechnology: 'Nécessite 100 000 d’énergie nette sur la planète (via satellites solaires) pour débloquer l’Étoile de la mort.',
  lightFighter: 'Écran bon marché : absorbe les tirs ennemis pour protéger vos vaisseaux lourds. Vulnérable aux croiseurs.',
  cruiser: 'Chasseur d’écrans : tir rapide dévastateur contre les chasseurs légers et lance-missiles.',
  battleship: 'Colonne vertébrale de la flotte de ligne : excellente coque et bonne vitesse.',
  battlecruiser: 'Spécialiste anti-flotte : tir rapide redoutable contre les cuirassés, croiseurs et transporteurs.',
  bomber: 'Unité de siège conçue pour pulvériser les lignes de défenses planétaires.',
  destroyer: 'Tueur de traqueurs et de tourelles plasma grâce à son énorme bouclier et sa puissance de feu.',
  deathstar: 'Arme ultime : tir rapide massif contre presque tout et capable de détruire une lune, mais très lente.',
  solarSatellite: 'Produit de l’énergie selon la température maximale de la planète. Destructible en cas de raid.',
  miningDrone: 'Drone minier rapide (Chantier 1) : +0,15 % de production minière par unité, plafonné à 10 × le nombre total d’exemplaires de mines construits.',
  combatDrone: 'Essaim de combat bon marché dès le Jour 1 (Chantier 1) : faible coque mais constructible en masse pour escorter ou saturer.',
  smallCargo: 'Idéal pour les raids rapides et la logistique légère (passe en moteur impulsion au niveau 5).',
  largeCargo: 'Grande capacité de soute (25 000) pour piller des planètes riches ou ravitailler vos colonies.',
  recycler: 'Récolte le métal et le cristal des champs de débris créés après les batailles spatiales.',
  espionageProbe: 'Ultra-rapide : révèle ressources, flottes et défenses d’une planète étrangère.',
  colonyShip: 'Fonde une nouvelle colonie sur une coordonnée libre (le vaisseau est consommé à l’arrivée).',
  llmCore: 'Produit des Tokens utilisés pour pré-commander des bâtiments. Il consomme beaucoup d’énergie et ne s’installe que sur la capitale.',
  aiInference: 'Débloque le Large Language Model, agrandit la fenêtre de contexte (+250 Tokens/niv.) et ouvre un slot de pré-commande aux niveaux 1, 4 et 7.',
};

function formatPrereq(req: { kind: string; id?: string; level?: number }): string {
  if (req.kind === 'moon') return 'Lune requise';
  if (req.kind === 'energy') return `${formatNum(req.level ?? 0)} énergie`;
  const id = req.id ?? '';
  const label =
    req.kind === 'building'
      ? buildingName(id)
      : req.kind === 'research'
        ? researchName(id)
        : unitName(id);
  return `${label} niv. ${req.level ?? 1}`;
}

export function EntityInfoButton({
  kind,
  id,
  energyPerUnit,
  label = '!',
  ariaLabel,
  className,
  title = 'Voir le rôle et les formules',
}: {
  kind: EntityKind;
  id: string;
  energyPerUnit?: number;
  label?: string;
  ariaLabel?: string;
  className?: string;
  title?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);

  const renderBody = (): { title: string; content: JSX.Element } => {
    if (kind === 'building') {
      const def = catalog.buildings[id as BuildingId];
      if (!def) return { title: id, content: <p>Élément inconnu.</p> };
      return {
        title: `${def.name} — Fiche détaillée`,
        content: (
          <div style={{ display: 'grid', gap: 10 }}>
            <p>{def.effect}</p>
            <dl className="kv">
              <dt>Facteur de coût</dt>
              <dd>×{(def.factor[0] / def.factor[1]).toFixed(2)} par niveau</dd>
              <dt>Coût de base (niv. 1)</dt>
              <dd>
                {formatNum(def.cost.metal)} M · {formatNum(def.cost.crystal)} C ·{' '}
                {formatNum(def.cost.deuterium)} D
              </dd>
              <dt>Prérequis</dt>
              <dd>
                {def.prerequisites.length === 0
                  ? 'Aucun'
                  : def.prerequisites.map(formatPrereq).join(', ')}
              </dd>
            </dl>
            {TACTICAL_TIPS[id] ? (
              <p className="small muted" style={{ borderLeft: '3px solid #4fd8ff', paddingLeft: 10 }}>
                <strong>Conseil :</strong> {TACTICAL_TIPS[id]}
              </p>
            ) : null}
          </div>
        ),
      };
    }

    if (kind === 'research') {
      const def = catalog.research[id as ResearchId];
      if (!def) return { title: id, content: <p>Recherche inconnue.</p> };
      return {
        title: `${def.name} — Fiche détaillée`,
        content: (
          <div style={{ display: 'grid', gap: 10 }}>
            <p>{def.effect}</p>
            <dl className="kv">
              <dt>Laboratoire requis</dt>
              <dd>Niveau {def.laboratory}</dd>
              <dt>Facteur de coût</dt>
              <dd>×{(def.factor[0] / def.factor[1]).toFixed(2)} par niveau</dd>
              <dt>Coût de base (niv. 1)</dt>
              <dd>
                {formatNum(def.cost.metal)} M · {formatNum(def.cost.crystal)} C ·{' '}
                {formatNum(def.cost.deuterium)} D
              </dd>
              <dt>Prérequis</dt>
              <dd>
                {def.prerequisites.length === 0
                  ? 'Aucun'
                  : def.prerequisites.map(formatPrereq).join(', ')}
              </dd>
            </dl>
            {TACTICAL_TIPS[id] ? (
              <p className="small muted" style={{ borderLeft: '3px solid #4fd8ff', paddingLeft: 10 }}>
                <strong>Conseil :</strong> {TACTICAL_TIPS[id]}
              </p>
            ) : null}
          </div>
        ),
      };
    }

    if (kind === 'ship') {
      const def = catalog.ships[id as ShipId];
      if (!def) return { title: id, content: <p>Vaisseau inconnu.</p> };
      const rfEntries = Object.entries(def.rapidFire ?? {});
      return {
        title: `${def.name} — Fiche tactique`,
        content: (
          <div style={{ display: 'grid', gap: 10 }}>
            <p>
              <strong>Rôle :</strong> {def.role}
            </p>
            <dl className="kv">
              <dt>Structure / Bouclier / Attaque</dt>
              <dd>
                {formatNum(def.structure)} / {formatNum(def.shield)} / {formatNum(def.attack)}
              </dd>
              {energyPerUnit !== undefined ? (
                <>
                  <dt>Énergie sur cette planète</dt>
                  <dd>+{formatNum(energyPerUnit)} énergie / unité</dd>
                </>
              ) : (
                <>
                  <dt>Soute / Vitesse / Carburant</dt>
                  <dd>
                    {formatNum(def.cargo)} / {formatNum(def.speed)} ({def.drive}) /{' '}
                    {formatNum(def.fuel)} D
                  </dd>
                </>
              )}
              <dt>Prérequis</dt>
              <dd>
                {def.prerequisites.length === 0
                  ? 'Aucun'
                  : def.prerequisites.map(formatPrereq).join(', ')}
              </dd>
            </dl>
            {rfEntries.length > 0 ? (
              <div>
                <strong className="small">Tirs rapides contre :</strong>
                <ul className="small muted" style={{ marginTop: 4, paddingLeft: 18 }}>
                  {rfEntries.map(([target, value]) => (
                    <li key={target}>
                      {unitName(target as UnitId)} : <strong>×{value}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {TACTICAL_TIPS[id] ? (
              <p className="small muted" style={{ borderLeft: '3px solid #4fd8ff', paddingLeft: 10 }}>
                <strong>Conseil :</strong> {TACTICAL_TIPS[id]}
              </p>
            ) : null}
          </div>
        ),
      };
    }

    const def = catalog.defenses[id as DefenseId];
    if (!def) return { title: id, content: <p>Défense inconnue.</p> };
    return {
      title: `${def.name} — Fiche défensive`,
      content: (
        <div style={{ display: 'grid', gap: 10 }}>
          <p>
            <strong>Rôle :</strong> {def.role} (70 % de reconstruction automatique après combat).
          </p>
          <dl className="kv">
            <dt>Structure / Bouclier / Attaque</dt>
            <dd>
              {formatNum(def.structure)} / {formatNum(def.shield)} / {formatNum(def.attack)}
            </dd>
            <dt>Prérequis</dt>
            <dd>
              {def.prerequisites.length === 0
                ? 'Aucun'
                : def.prerequisites.map(formatPrereq).join(', ')}
            </dd>
          </dl>
          <p className="small muted" style={{ borderLeft: '3px solid #ffb547', paddingLeft: 10 }}>
            <strong>Conseil :</strong> La défense dissuade les raids opportunistes mais ne remplace pas
            le ghostsave de vos flottes.
          </p>
        </div>
      ),
    };
  };

  const info = open ? renderBody() : null;

  return (
    <>
      <button
        type="button"
        className={className ?? 'btn btn--ghost'}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label={ariaLabel ?? `Détails sur ${id}`}
        title={title}
        style={
          className !== undefined
            ? undefined
            : {
                minWidth: 26,
                height: 26,
                padding: '0 6px',
                borderRadius: '50%',
                fontWeight: 700,
                fontSize: 12,
                lineHeight: 1,
                border: '1px solid rgba(79, 216, 255, 0.45)',
                color: '#4fd8ff',
              }
        }
      >
        {label}
      </button>
      {open && info ? (
        <Modal open={open} title={info.title} onClose={() => setOpen(false)}>
          {info.content}
        </Modal>
      ) : null}
    </>
  );
}
