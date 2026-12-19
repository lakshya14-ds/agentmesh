import { GoogleGenAI } from "@google/genai";
import { AiExtractionError, GEMINI_MODEL_ID, type ExtractionProvider } from "./extract.js";

/**
 * Build the live provider. The credential is read here, at call time, and is
 * only ever handed to the official SDK client — it is never logged or sent to
 * any other destination.
 */
export function createGeminiProvider(options: { apiKey?: string; model?: string } = {}): ExtractionProvider {
  const apiKey = options.apiKey ?? process.env["GEMINI_API_KEY"];
  if (!apiKey || apiKey.trim().length === 0) {
    throw new AiExtractionError(
      "missing-api-key",
      "GEMINI_API_KEY is not configured. Set it in the environment and retry the --ai route.",
    );
  }
  const model = options.model ?? GEMINI_MODEL_ID;
  const client = new GoogleGenAI({ apiKey });
  return async ({ systemInstruction, userContent, responseJsonSchema, signal }) => {
    const response = await client.models.generateContent({
      model,
      contents: userContent,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseJsonSchema,
        abortSignal: signal,
      },
    });
    const text = response.text;
    if (!text || text.trim().length === 0) {
      throw new AiExtractionError("malformed-output", "The model returned an empty response.");
    }
    return text;
  };
}
