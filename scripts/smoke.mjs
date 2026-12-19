import assert from "node:assert/strict";
import { log } from "node:console";
import { SCHEMA_VERSION } from "@agentmesh/contracts";

assert.equal(SCHEMA_VERSION, 1);
log("Smoke passed: Node can import the compiled workspace package.");
