/**
 * Plain JSON Schema sent to the model as the structured-output boundary.
 *
 * This mirrors the v1 checkpoint draft shape without the fields that local
 * capture supplies (checkpoint ID, timestamp, Git baseline and captured file
 * evidence). The parsed model output is sanitized and then validated against
 * `checkpointInputSchema` from `@agentmesh/contracts`, which remains the final
 * application boundary.
 */
export const draftJsonSchema = {
  type: "object",
  description: "A structured handoff draft derived only from the approved notes.",
  properties: {
    schemaVersion: { type: "integer", const: 1, description: "Always 1." },
    task: {
      type: "object",
      description: "The task the handoff carries forward.",
      properties: {
        title: { type: "string", description: "Short task title from the notes." },
        goal: { type: "string", description: "What done looks like, from the notes." },
      },
      required: ["title", "goal"],
      additionalProperties: false,
    },
    authoringAgent: { type: "string", description: "The agent that produced the notes." },
    notes: { type: "string", description: "Optional short excerpt of the approved notes." },
    claims: {
      type: "array",
      description:
        "Ordered claims. file-unchanged needs paths. test-passed needs namedCheck. " +
        "workflow needs workflowState pending or historical. assertion carries narrative only.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Stable claim identifier, unique within the draft." },
          kind: {
            type: "string",
            enum: ["file-unchanged", "test-passed", "workflow", "assertion"],
          },
          text: { type: "string", description: "Original claim wording from the notes." },
          evidenceIds: {
            type: "array",
            description: "Only IDs listed in the supplied catalog. Use [] when none applies.",
            items: { type: "string" },
          },
          paths: {
            type: "array",
            description: "Required for file-unchanged: literal repo-relative paths.",
            items: { type: "string" },
          },
          namedCheck: { type: "string", description: "Required for test-passed: the named check." },
          workflowState: {
            type: "string",
            enum: ["pending", "historical"],
            description: "Required for workflow: pending work stays pending.",
          },
        },
        required: ["id", "kind", "text", "evidenceIds"],
        additionalProperties: false,
      },
    },
    constraints: { type: "array", items: { type: "string" } },
    failedAttempts: { type: "array", items: { type: "string" } },
    nextActions: { type: "array", items: { type: "string" } },
  },
  required: [
    "schemaVersion",
    "task",
    "authoringAgent",
    "claims",
    "constraints",
    "failedAttempts",
    "nextActions",
  ],
  additionalProperties: false,
} as const;
