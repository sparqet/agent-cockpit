import { t } from '../../shared/texts/index.ts';
import { Dialog } from './dialog.tsx';

/** Read when the help is shown: its words and the names of the keys follow the language. */
function groups(): { title: string; keys: [string[], string][] }[] {
  const { keys } = t;
  return [
    {
      title: keys.anywhere,
      keys: [
        [['N'], keys.newAgent],
        [['Cmd', 'K'], keys.command],
        [['/'], keys.search],
        [['C'], keys.compact],
        [[keys.escape], keys.close],
        [['?'], keys.help],
      ],
    },
    {
      title: keys.wall,
      keys: [
        [['J'], keys.nextTile],
        [['K'], keys.previousTile],
        [['←', '↑', '→', '↓'], keys.neighbour],
        [[keys.enter], keys.enlarge],
        [['R'], keys.write],
        [['P'], keys.pin],
        [['T'], keys.putAway],
        [['L'], keys.later],
        [['B'], keys.beside],
      ],
    },
    {
      title: keys.box,
      keys: [
        [[keys.enter], keys.send],
        [['Cmd', keys.enter], keys.queue],
        [[keys.shift, keys.enter], keys.newLine],
        [['Tab'], keys.takeReply],
        [['↑'], keys.recall],
        [['Alt', 'M'], keys.dictate],
      ],
    },
    {
      title: keys.enlarged,
      keys: [
        [['Alt', '↑'], keys.previousSession],
        [['Alt', '↓'], keys.nextSession],
      ],
    },
    {
      title: t.bar.review,
      keys: [
        [['1', '2', '3'], keys.answer],
        [['→'], keys.skip],
        [['Cmd', 'Z'], keys.takeBack],
      ],
    },
    {
      title: t.desk.title,
      keys: [[['Alt', '1'], keys.pane]],
    },
  ];
}

/** What the keyboard does: nothing here is needed, all of it is faster. */
export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title={t.bar.shortcuts} onClose={onClose}>
      {groups().map(({ title, keys }) => (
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
