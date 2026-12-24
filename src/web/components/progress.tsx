import type { Task } from '../../shared/types.ts';

/** Steps the agent itself declared. Nothing is shown when it declared none. */
export function Progress({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) return null;
  const done = tasks.filter((task) => task.status === 'completed').length;
  return (
    <div className="progress" role="img" aria-label={`${done} étapes sur ${tasks.length}`}>
      {tasks.map((task, index) => (
        <i key={index} className={task.status} title={task.title} />
      ))}
      <span>
        {done}/{tasks.length}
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
