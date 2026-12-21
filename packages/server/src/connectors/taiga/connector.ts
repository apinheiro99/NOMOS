import type { NomosConnector } from "../connector.js";
import type { TaigaClient } from "./client.js";
import { TAIGA_READS, taigaMutations } from "./mutations.js";
import type { CardContracts } from "./tools/description.js";
import { registerSearchTools } from "./tools/search.js";
import { registerResolverTools } from "./tools/resolver.js";
import { registerUserTools } from "./tools/users.js";
import { registerWikiTools } from "./tools/wiki.js";
import { registerTimelineTools } from "./tools/timeline.js";
import { registerWebhookTools } from "./tools/webhooks.js";
import { registerRoleTools } from "./tools/roles.js";
import { registerMembershipTools } from "./tools/memberships.js";
import { registerStatusTools } from "./tools/statuses.js";
import { registerExportImportTools } from "./tools/export-import.js";
import { registerCustomAttributeTools } from "./tools/custom-attributes.js";
import { registerProjectTools } from "./tools/projects.js";
import { registerEpicTools } from "./tools/epics.js";
import { registerUserStoryTools } from "./tools/userstories.js";
import { registerTaskTools } from "./tools/tasks.js";
import { registerIssueTools } from "./tools/issues.js";
import { registerHistoryTools } from "./tools/history.js";
import { registerMoveTools } from "./tools/move.js";
import { registerMilestoneTools } from "./tools/milestones.js";

export function createTaigaConnector(client: TaigaClient, contracts: CardContracts = {}): NomosConnector {
  return {
    id: "taiga",
    mutates: taigaMutations(client),
    reads: TAIGA_READS,
    register(server) {
      registerSearchTools(server, client);
      registerResolverTools(server, client);
      registerUserTools(server, client);
      registerWikiTools(server, client);
      registerTimelineTools(server, client);
      registerWebhookTools(server, client);
      registerRoleTools(server, client);
      registerMembershipTools(server, client);
      registerStatusTools(server, client);
      registerExportImportTools(server, client);
      registerCustomAttributeTools(server, client);
      registerProjectTools(server, client);
      registerEpicTools(server, client);
      registerUserStoryTools(server, client, contracts);
      registerTaskTools(server, client, contracts);
      registerIssueTools(server, client);
      registerHistoryTools(server, client);
      registerMoveTools(server, client);
      registerMilestoneTools(server, client);
    },
  };
}
