import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TimelogClient } from "../client.js";

export function registerDeleteTimeRegistration(server: McpServer, client: TimelogClient) {
  server.registerTool(
    "delete_time_registration",
    {
      description: "Delete a time registration by its ID (numeric TimeRegistrationID or GUID).",
      inputSchema: z.object({
        id: z
          .union([z.string().uuid(), z.number().int().positive(), z.string().regex(/^\d+$/)])
          .describe("TimeRegistrationID (number) or GUID of the time registration to delete"),
      }),
    },
    async ({ id }) => {
      await client.delete(`/v1/time-registration/${encodeURIComponent(String(id))}`);
      return {
        content: [{ type: "text" as const, text: `Time registration ${id} deleted.` }],
      };
    },
  );
}
