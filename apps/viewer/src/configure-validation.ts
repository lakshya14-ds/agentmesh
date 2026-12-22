import { z } from "zod";

// Set this before loading report schemas so Zod skips its eval capability probe.
z.config({ jitless: true });
