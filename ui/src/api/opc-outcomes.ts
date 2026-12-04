import type { CreateOutcome, ProjectOutcome, UpdateOutcome } from "@paperclipai/shared/opc-outcomes";
import { api } from "./client";

const path = (projectId: string) => "/projects/" + encodeURIComponent(projectId) + "/opc/outcomes";
export const outcomesApi = {
  list: (projectId: string) => api.get<ProjectOutcome[]>(path(projectId), { fresh: true }),
  create: (projectId: string, value: CreateOutcome) => api.post<ProjectOutcome>(path(projectId), value),
  update: (projectId: string, id: string, value: UpdateOutcome) =>
    api.patch<ProjectOutcome>(path(projectId) + "/" + encodeURIComponent(id), value),
};
