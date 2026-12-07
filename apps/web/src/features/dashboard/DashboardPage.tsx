import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  academicWorkspaceSchema,
  profileSchema,
  taskListResponseSchema,
  type Profile,
  type Task,
} from "@syllabussync/shared";
import { apiUrl } from "../../lib/api";
import { useAuth } from "../auth/useAuth";
import { FormMessage } from "../auth/components/AuthLayout";
import { AcademicWorkspace } from "./AcademicWorkspace";
import {
  dateInTimeZone,
  formatTaskDeadline,
  isTaskOverdue,
} from "../tasks/task-date-time.js";

class DashboardLoadError extends Error {}

function addLocalDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days),
  );
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, "0")}-${String(result.getUTCDate()).padStart(2, "0")}`;
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

export function DashboardPage({ now = new Date() }: { now?: Date }) {
  const { client, session } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [preferredTimezone, setPreferredTimezone] = useState("Asia/Manila");
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [profileErrorMessage, setProfileErrorMessage] = useState<string | null>(
    null,
  );

  useEffect(() => {
    const authClient = client;
    if (!authClient || !session) {
      setIsLoading(false);
      return;
    }
    const profileClient = authClient;
    let active = true;
    setIsLoading(true);
    setErrorMessage(null);
    setProfileErrorMessage(null);

    async function loadDashboard() {
      const {
        data: { session: currentSession },
        error: sessionError,
      } = await profileClient.auth.getSession();
      if (sessionError || !currentSession) {
        await profileClient.auth.signOut();
        return;
      }
      const headers = {
        Authorization: `Bearer ${currentSession.access_token}`,
      };
      const [profileResponse, taskResponse, workspaceResponse] =
        await Promise.all([
          fetch(apiUrl("/api/profile"), { headers }).catch(() => null),
          fetch(apiUrl("/api/tasks?view=active&limit=100&sort=due_date_asc"), {
            headers,
          }),
          fetch(apiUrl("/api/academic/workspace"), { headers }),
        ]);
      if (profileResponse?.status === 401) {
        await profileClient.auth.signOut();
        return;
      }
      if (!taskResponse.ok)
        throw new DashboardLoadError(
          "Your active tasks could not be loaded. Please try again.",
        );
      if (!workspaceResponse.ok)
        throw new DashboardLoadError(
          "Your academic workspace could not be loaded. Please try again.",
        );
      const [taskData, workspaceData] = await Promise.all([
        taskResponse.json(),
        workspaceResponse.json(),
      ]);
      const profileData = profileResponse?.ok
        ? await profileResponse.json().catch(() => null)
        : null;
      const parsedProfile = profileSchema.safeParse(profileData);
      const parsedTasks = taskListResponseSchema.safeParse(taskData);
      const parsedWorkspace = academicWorkspaceSchema.safeParse(workspaceData);
      if (!parsedTasks.success || !parsedWorkspace.success) {
        throw new DashboardLoadError(
          "Dashboard data was invalid. Please try again.",
        );
      }
      if (active) {
        setProfile(parsedProfile.success ? parsedProfile.data : null);
        setProfileErrorMessage(
          parsedProfile.success
            ? null
            : "Your profile details are unavailable. You can still use the dashboard.",
        );
        setTasks(parsedTasks.data.tasks);
        setPreferredTimezone(parsedTasks.data.preferred_timezone);
        setSubjectNames(
          Object.fromEntries(
            parsedWorkspace.data.subjects.map((subject) => [
              subject.id,
              subject.name,
            ]),
          ),
        );
      }
    }

    void loadDashboard()
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof DashboardLoadError
              ? error.message
              : "Unable to complete the request. Please try again.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, session]);

  const today = dateInTimeZone(now, preferredTimezone);
  const weekEnd = addLocalDays(today, 7);
  const activeTasks = tasks.filter((task) => task.status !== "Completed");
  const overdueTasks = activeTasks.filter((task) =>
    isTaskOverdue(task, preferredTimezone, now),
  );
  const dueTodayTasks = activeTasks.filter((task) => task.due_date === today);
  const upcomingTasks = activeTasks
    .filter((task) => task.due_date >= today && task.due_date <= weekEnd)
    .sort((left, right) =>
      left.due_date === right.due_date
        ? left.title.localeCompare(right.title)
        : left.due_date.localeCompare(right.due_date),
    );
  const nextSevenMinutes = upcomingTasks.reduce(
    (total, task) => total + (task.estimated_duration_minutes ?? 0),
    0,
  );
  const subjectMinutes = new Map<string, number>();
  for (const task of upcomingTasks) {
    subjectMinutes.set(
      task.subject_id,
      (subjectMinutes.get(task.subject_id) ?? 0) +
        (task.estimated_duration_minutes ?? 0),
    );
  }
  const workloadBySubject = [...subjectMinutes.entries()]
    .map(([subjectId, minutes]) => ({
      name: subjectNames[subjectId] ?? "Subject",
      minutes,
    }))
    .sort(
      (left, right) =>
        right.minutes - left.minutes || left.name.localeCompare(right.name),
    );

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold tracking-wide text-slate-500">
              SYLLABUSSYNC
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
              Academic workspace
            </h1>
            {profile && (
              <p className="mt-2 text-sm text-slate-700">
                Signed in as{" "}
                <span className="font-semibold">{profile.display_name}</span>
              </p>
            )}
            {isLoading && (
              <p className="mt-2 text-sm text-slate-600" role="status">
                Loading your profile…
              </p>
            )}
          </div>
          <Link
            className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
            to="/tasks"
          >
            Manage tasks
          </Link>
        </header>
        {profileErrorMessage && (
          <FormMessage kind="error">{profileErrorMessage}</FormMessage>
        )}
        {errorMessage && <FormMessage kind="error">{errorMessage}</FormMessage>}
        {!isLoading && !errorMessage && (
          <section aria-labelledby="workload-heading" className="mb-8">
            <h2
              className="text-xl font-semibold text-slate-900"
              id="workload-heading"
            >
              Workload overview
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <article className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">Active tasks</p>
                <p className="mt-1 text-3xl font-semibold text-slate-900">
                  {activeTasks.length}
                </p>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">Due today</p>
                <p className="mt-1 text-3xl font-semibold text-slate-900">
                  {dueTodayTasks.length}
                </p>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">Overdue</p>
                <p className="mt-1 text-3xl font-semibold text-red-700">
                  {overdueTasks.length}
                </p>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">Next 7 days</p>
                <p className="mt-1 text-3xl font-semibold text-slate-900">
                  {formatMinutes(nextSevenMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  estimated work across {upcomingTasks.length} task
                  {upcomingTasks.length === 1 ? "" : "s"}
                </p>
              </article>
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <article className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="font-semibold text-slate-900">
                  Upcoming deadlines
                </h3>
                {upcomingTasks.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-600">
                    No active deadlines in the next 7 days.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {upcomingTasks.slice(0, 6).map((task) => (
                      <li
                        className="flex items-center justify-between gap-3 py-3"
                        key={task.id}
                      >
                        <div>
                          <Link
                            className="font-medium text-indigo-700 hover:underline"
                            to={`/tasks/${task.id}`}
                          >
                            {task.title}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {subjectNames[task.subject_id] ?? "Subject"}
                          </p>
                        </div>
                        <p className="shrink-0 text-right text-sm text-slate-700">
                          {formatTaskDeadline(task)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="font-semibold text-slate-900">
                  Estimated work by subject
                </h3>
                {workloadBySubject.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-600">
                    Add estimated durations to tasks to see a subject breakdown.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {workloadBySubject.map((subject) => (
                      <li
                        className="flex items-center justify-between gap-3"
                        key={subject.name}
                      >
                        <span className="text-sm text-slate-700">
                          {subject.name}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {formatMinutes(subject.minutes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
          </section>
        )}
        <AcademicWorkspace />
      </div>
    </main>
  );
}
