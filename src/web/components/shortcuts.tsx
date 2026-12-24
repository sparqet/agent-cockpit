import { Dialog } from './dialog.tsx';

const GROUPS: { title: string; keys: [string[], string][] }[] = [
  {
    title: 'Partout',
    keys: [
      [['N'], 'Lancer un nouvel agent'],
      [['/'], 'Chercher une session'],
      [['Échap'], 'Fermer ce qui est ouvert, ou vider la recherche'],
      [['?'], 'Afficher cette aide'],
    ],
  },
  {
    title: 'Dans une zone de message',
    keys: [
      [['Entrée'], 'Envoyer'],
      [['Maj', 'Entrée'], 'Aller à la ligne'],
      [['Tab'], 'Prendre la réponse proposée, puis la suivante'],
      [['↑'], 'Reprendre un message déjà envoyé'],
      [['Alt', 'M'], 'Dicter, puis arrêter la dictée'],
    ],
  },
  {
    title: 'Dans une session agrandie',
    keys: [
      [['Alt', '↑'], 'Passer à la session précédente'],
      [['Alt', '↓'], 'Passer à la session suivante'],
    ],
  },
];

/** What the keyboard does: nothing here is needed, all of it is faster. */
export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Raccourcis clavier" onClose={onClose}>
      {GROUPS.map(({ title, keys }) => (
        <section key={title} className="keys">
          <h2>{title}</h2>
          <dl>
            {keys.map(([combination, effect]) => (
              <div key={effect}>
                <dt>
                  {combination.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dt>
                <dd>{effect}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Dialog>
  );
}
