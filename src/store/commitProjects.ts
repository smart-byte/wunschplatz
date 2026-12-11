import { v4 as uuid } from 'uuid';
import type { Project } from '@/types';
import { normalizeLabel } from '@/forms/normalizeLabel';
import { useProjectsStore } from './useProjectsStore';
import { useStudentsStore } from './useStudentsStore';
import { useAssignmentsStore } from './useAssignmentsStore';
import { assertEditable } from './session';

export type ProjectImportMode = 'append' | 'merge' | 'replace';

/** Plan a validated sheet once so the preview and the final write use the same matches. */
export function planProjectImport(incoming: Omit<Project, 'id'>[], existing: Project[]) {
  const byName = new Map<string, Project | null>();
  for (const project of existing) {
    const key = normalizeLabel(project.name);
    // Older rounds or concurrent edits can leave more than one candidate.
    byName.set(key, byName.has(key) ? null : project);
  }

  const updates = new Map<string, Project>();
  const additions: Omit<Project, 'id'>[] = [];
  const ambiguous: string[] = [];
  for (const row of incoming) {
    const match = byName.get(normalizeLabel(row.name));
    if (match === null) ambiguous.push(row.name);
    else if (!match) additions.push(row);
    else {
      updates.set(match.id, {
        ...row,
        id: match.id,
        description: row.description ?? match.description,
      });
    }
  }

  function resolve(mode: ProjectImportMode): Project[] {
    if (ambiguous.length) throw new Error('Ambiguous project names in this round');
    if (mode === 'replace') {
      return incoming.map((row) => ({
        ...row,
        id: byName.get(normalizeLabel(row.name))?.id ?? uuid(),
      }));
    }
    const kept = mode === 'merge' ? existing.map((p) => updates.get(p.id) ?? p) : existing;
    return [...kept, ...additions.map((row) => ({ ...row, id: uuid() }))];
  }

  return {
    matches: [...updates.values()].map((p) => p.name),
    newCount: additions.length,
    removedOnReplace: existing.filter((p) => !updates.has(p.id)).map((p) => p.name),
    ambiguous,
    resolve,
  };
}

export function commitProjects(projects: Project[]): void {
  assertEditable();
  const ids = new Set(projects.map((p) => p.id));
  const removed = useProjectsStore.getState().projects.some((p) => !ids.has(p.id));
  if (removed) {
    // Removing one wish would silently promote the ranks of later wishes.
    useStudentsStore.setState((s) => ({
      students: s.students.map((student) =>
        student.priorities.some((id) => !ids.has(id)) ? { ...student, priorities: [] } : student,
      ),
    }));
    useAssignmentsStore.getState().clear();
  }
  useProjectsStore.getState().setProjects(projects);
}
