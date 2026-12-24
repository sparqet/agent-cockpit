import type { Task } from '../../shared/types.ts';
import { t } from '../../shared/texts/index.ts';

/** Steps the agent itself declared. Nothing is shown when it declared none. */
export function Progress({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) return null;
  const done = tasks.filter((task) => task.status === 'completed').length;
  const step = tasks.find((task) => task.status === 'in_progress')?.title;
  return (
    <div className="progress" role="img" aria-label={t.agents.steps(done, tasks.length)}>
      <div>
        {tasks.map((task, index) => (
          <i key={index} className={task.status} title={task.title} />
        ))}
      </div>
      <span>
        {done}/{tasks.length}
        {step && ` · ${step}`}
      </span>
    </div>
  );
}

export function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <ol className="tasks">
      {tasks.map((task, index) => (
        <li key={index} className={task.status}>
          <i />
          {task.title}
        </li>
      ))}
    </ol>
  );
}
