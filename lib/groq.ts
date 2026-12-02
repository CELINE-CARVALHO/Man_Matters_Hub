
import type { z } from "zod";
import { AppError } from "./http";

const GROQ_ENDPOINT =
  "https://api.groq.com/openai/v1/chat/completions";

export async function groqJSON<T>(
  system: string,
  user: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
) {
  const key = process.env.GROQ_API_KEY?.trim();

  if (!key) {
    throw new AppError(
      500,
      "AI is not configured. Set GROQ_API_KEY on the server."
    );
  }

  const model =
    process.env.GROQ_MODEL?.trim() ||
    "llama-3.3-70b-versatile";

  let response: Response;

  try {
    response = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: {
          type: "json_object",
        },
        messages: [
          {
            role: "system",
            content: system,
          },
          {
            role: "user",
            content: user,
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    console.error("Groq connection failed:", {
      message:
        error instanceof Error
          ? error.message
          : "Unknown connection error",
    });

    throw new AppError(
      504,
      "Could not connect to the AI provider. Check your internet connection and try again."
    );
  }

  if (!response.ok) {
    const errorBody = await response.text();

    // Log provider diagnostics, but never log the API key
    // or the interview prompt/data.
    console.error("Groq API error:", {
      status: response.status,
      model,
      providerMessage: errorBody.slice(0, 1000),
    });

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        502,
        "Groq rejected the API key. Check GROQ_API_KEY in .env.local."
      );
    }

    if (response.status === 404) {
      throw new AppError(
        502,
        `Groq returned 404. Check the configured model: ${model}.`
      );
    }

    if (response.status === 429) {
      throw new AppError(
        429,
        "Groq rate limit reached. Wait a moment and try again."
      );
    }

    throw new AppError(
      502,
      `Groq API request failed with status ${response.status}. Check the server terminal for details.`
    );
  }

  let json: any;

  try {
    json = await response.json();
  } catch {
    console.error("Groq returned invalid response JSON.");

    throw new AppError(
      502,
      "Groq returned an invalid response. Please try again."
    );
  }

  const content = json?.choices?.[0]?.message?.content;

  if (typeof content !== "string" || !content.trim()) {
    console.error("Groq response contained no message content:", {
      model,
      finishReason: json?.choices?.[0]?.finish_reason,
    });

    throw new AppError(
      502,
      "Groq returned an empty response. Please try again."
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch {
    console.error("Groq returned malformed JSON:", {
      model,
      responsePreview: content.slice(0, 300),
    });

    throw new AppError(
      502,
      "Groq returned invalid JSON. Please run the analysis again."
    );
  }

  try {
    const data = schema.parse(parsed);
    return { data, model };
  } catch (error) {
    console.error("Groq response failed schema validation:", {
      model,
      validationError:
        error instanceof Error
          ? error.message
          : "Unknown validation error",
    });

    throw new AppError(
      502,
      "Groq's response did not match the expected analysis format. Please try again."
    );
  }
}
