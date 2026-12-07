import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { taskListResponseSchema, type Task } from "@syllabussync/shared";
import { apiUrl } from "../../lib/api";
import { useAuth } from "../auth/useAuth";

const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function sameMonth(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth()
  );
}

export function CalendarPage({ now = new Date() }: { now?: Date }) {
  const { client, session } = useAuth();
  const [month, setMonth] = useState(
    () => new Date(now.getFullYear(), now.getMonth(), 1),
  );
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadTasks() {
      if (!client || !session) {
        if (active) setIsLoading(false);
        return;
      }
      const {
        data: { session: currentSession },
        error,
      } = await client.auth.getSession();
      if (error || !currentSession) throw new Error("Session unavailable.");
      const response = await fetch(
        apiUrl("/api/tasks?view=active&limit=100&sort=due_date_asc"),
        {
          headers: {
            Authorization: `Bearer ${currentSession.access_token}`,
          },
        },
      );
      if (!response.ok) throw new Error("Calendar tasks could not be loaded.");
      const parsed = taskListResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Calendar response was invalid.");
      if (active) setTasks(parsed.data.tasks);
    }
    setIsLoading(true);
    setErrorMessage(null);
    void loadTasks()
      .catch((error: unknown) => {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Calendar tasks could not be loaded.",
          );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, session]);

  const days = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const gridStart = new Date(
      month.getFullYear(),
      month.getMonth(),
      1 - first.getDay(),
    );
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + index,
      );
      return date;
    });
  }, [month]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks) {
      const items = map.get(task.due_date) ?? [];
      items.push(task);
      map.set(task.due_date, items);
    }
    return map;
  }, [tasks]);

  function moveMonth(offset: number) {
    setMonth(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() + offset, 1),
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold tracking-wide text-slate-500">
              ACADEMIC CALENDAR
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
              {month.toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
              })}
            </h1>
          </div>
          <div className="flex gap-2">
            <button
              className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              onClick={() =>
                setMonth(new Date(now.getFullYear(), now.getMonth(), 1))
              }
              type="button"
            >
              Today
            </button>
            <button
              aria-label="Previous month"
              className="min-h-11 rounded-lg border border-slate-300 px-3 text-lg font-semibold text-slate-700 hover:bg-slate-100"
              onClick={() => moveMonth(-1)}
              type="button"
            >
              ‹
            </button>
            <button
              aria-label="Next month"
              className="min-h-11 rounded-lg border border-slate-300 px-3 text-lg font-semibold text-slate-700 hover:bg-slate-100"
              onClick={() => moveMonth(1)}
              type="button"
            >
              ›
            </button>
          </div>
        </header>

        {errorMessage && (
          <p
            className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            role="alert"
          >
            {errorMessage}
          </p>
        )}

        {isLoading ? (
          <p className="mt-6 text-sm text-slate-600" role="status">
            Loading calendar…
          </p>
        ) : (
          <section
            aria-label="Monthly task calendar"
            className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
              {weekDays.map((day) => (
                <div
                  className="px-2 py-2 text-center text-xs font-semibold uppercase text-slate-500"
                  key={day}
                >
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {days.map((day) => {
                const key = dateKey(day);
                const dayTasks = tasksByDate.get(key) ?? [];
                const isToday = key === dateKey(now);
                return (
                  <article
                    className={`min-h-28 border-b border-r border-slate-100 p-2 ${sameMonth(day, month) ? "bg-white" : "bg-slate-50 text-slate-400"}`}
                    key={key}
                  >
                    <p
                      className={`grid size-7 place-items-center rounded-full text-xs font-semibold ${isToday ? "bg-indigo-700 text-white" : ""}`}
                    >
                      {day.getDate()}
                    </p>
                    <ul className="mt-1 space-y-1">
                      {dayTasks.slice(0, 3).map((task) => (
                        <li key={task.id}>
                          <Link
                            className="block truncate rounded bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                            title={task.title}
                            to={`/tasks/${task.id}`}
                          >
                            {task.title}
                          </Link>
                        </li>
                      ))}
                      {dayTasks.length > 3 && (
                        <li className="text-xs text-slate-500">
                          +{dayTasks.length - 3} more
                        </li>
                      )}
                    </ul>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
